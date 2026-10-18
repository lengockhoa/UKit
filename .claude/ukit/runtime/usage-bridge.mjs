#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withAsyncLock } from './async-lock.mjs';

const MAX_CAPTURE_BYTES = 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_BRIDGE_BYTES = 256 * 1024;
const SAFE_ID = /^[A-Za-z0-9._:/@-]{1,128}$/;
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const safeSegment = (value) => String(value || 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
const sessionIdentity = (payload = {}) => {
  const explicit = typeof payload.session_id === 'string' ? payload.session_id.trim() : '';
  if (explicit) return safeSegment(explicit);
  if (typeof payload.transcript_path === 'string' && payload.transcript_path) {
    return `transcript-${crypto.createHash('sha256').update(payload.transcript_path).digest('hex').slice(0, 20)}`;
  }
  return 'default';
};
const usageFileKey = (identity) => crypto.createHash('sha256').update(identity).digest('hex').slice(0, 16);
const safeMetadata = (value) => typeof value === 'string' && SAFE_ID.test(value) ? value : null;

async function appendCoverage(projectRoot, row) {
  const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'usage-bridge');
  const file = path.join(dir, 'log.jsonl');
  const lock = await withAsyncLock(file, { deadlineMs: 150 }, async () => {
    await fs.mkdir(dir, { recursive: true });
    const text = `${JSON.stringify({ v: 1, ts: new Date().toISOString(), ...row })}\n`;
    try { if ((await fs.stat(file)).size + Buffer.byteLength(text) > MAX_BRIDGE_BYTES) await fs.rename(file, `${file}.1`); } catch { /* no prior file */ }
    await fs.appendFile(file, text, 'utf8');
  });
  return lock?.ok !== false;
}

async function readCaptureRows(projectRoot, identity) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'cache', 'usage-capture', `${usageFileKey(identity)}.jsonl`);
  let handle;
  let text;
  try {
    handle = await fs.open(file, 'r');
    const { size } = await handle.stat();
    const start = Math.max(0, size - MAX_CAPTURE_BYTES);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    text = buffer.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
  } catch { return []; } finally { await handle?.close().catch(() => {}); }
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line || rows.length >= MAX_ROWS) continue;
    try {
      const row = JSON.parse(line);
      if (row?.kind === 'usage' && typeof row.dedupeKey === 'string') rows.push(row);
    } catch { /* torn JSONL lines are ignored */ }
  }
  return rows;
}

function modelFromRows(rows, previous) {
  const categories = {};
  const fields = [['inputTokens', 'freshInput'], ['cacheReadTokens', 'cacheRead'], ['cacheWriteTokens', 'cacheWrite'], ['outputTokens', 'output'], ['reasoningTokens', 'reasoning']];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.dedupeKey)) continue;
    seen.add(row.dedupeKey);
    for (const [field, category] of fields) {
      if (integer(row[field])) categories[category] = (categories[category] || 0) + row[field];
    }
  }
  const totalParts = rows.map((row) => [row.inputTokens, row.outputTokens, row.cacheReadTokens, row.cacheWriteTokens]);
  const totalTokens = totalParts.length && totalParts.every((parts) => parts.every(integer))
    ? totalParts.reduce((sum, parts) => sum + parts.reduce((a, b) => a + b, 0), 0) : undefined;
  const first = rows.find((row) => safeMetadata(row.model) || safeMetadata(row.providerId) || safeMetadata(row.gatewayId)) || {};
  const model = {
    model: safeMetadata(first.model) || previous?.model || null,
    providerId: safeMetadata(first.providerId) || previous?.providerId || null,
    gatewayId: safeMetadata(first.gatewayId) || previous?.gatewayId || null,
    failed: false,
    usage: { source: 'PROVIDER', ...(totalTokens === undefined ? {} : { totalTokens }), categories },
  };
  return model;
}

export async function forwardUsageToLedger({ projectRoot, payload = {} } = {}) {
  if (!projectRoot) return { skipped: 'error' };
  let config;
  try { config = JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')); } catch { return { skipped: 'stage_off' }; }
  if (!['shadow', 'canary', 'default'].includes(config?.usageCapture?.stage)) return { skipped: 'stage_off' };
  const sessionKey = sessionIdentity(payload);
  const captureIdentity = typeof payload.session_id === 'string' && payload.session_id.trim() ? payload.session_id.trim()
    : typeof payload.transcript_path === 'string' && payload.transcript_path ? payload.transcript_path : sessionKey;
  const rows = await readCaptureRows(projectRoot, captureIdentity);
  if (!rows.length) return { matched: false, rows: 0 };
  const ledgerPath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionKey}.json`);
  try { await fs.access(ledgerPath); } catch (error) {
    if (error?.code === 'ENOENT') {
      await appendCoverage(projectRoot, { kind: 'coverage', reason: 'no-ledger-match', rows: rows.length });
      return { matched: false };
    }
    return { skipped: 'ledger-unreadable' };
  }
  const lock = await withAsyncLock(ledgerPath, { deadlineMs: 150 }, async () => {
    let current;
    try { current = JSON.parse(await fs.readFile(ledgerPath, 'utf8')); } catch (error) {
      if (error?.code === 'ENOENT') return { noMatch: true };
      return { unreadable: true };
    }
    // The ledger's own session/request keys are the only accepted join evidence.
    if (!current || current.sessionKey !== sessionKey || !current.requestKey) return { noMatch: true };
    const model = modelFromRows(rows, current.model);
    current.model = model;
    current.updatedAt = Date.now();
    const temp = `${ledgerPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(temp, JSON.stringify(current));
    await fs.rename(temp, ledgerPath);
    return { matched: true };
  });
  if (lock?.ok === false) return { skipped: 'error' };
  if (lock?.value?.unreadable) return { skipped: 'ledger-unreadable' };
  if (lock?.value?.noMatch) {
    await appendCoverage(projectRoot, { kind: 'coverage', reason: 'no-ledger-match', rows: rows.length });
    return { matched: false };
  }
  await appendCoverage(projectRoot, { kind: 'ok', rows: rows.length });
  return { matched: true, rows: rows.length };
}
