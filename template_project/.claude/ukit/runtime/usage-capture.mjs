#!/usr/bin/env node
// usage-capture.mjs — C100 MB-1b: SHADOW capture of per-call usage metadata.
//
// Attached to the EXISTING Stop event (stop-coordinator.mjs) — no extra hook
// invocation. Stage-gated by `.ukit/storage/config.json` -> usageCapture.stage;
// absent / 'off' / anything but 'shadow' emits nothing. Observation only: it
// never changes a routing, stop or tool decision, makes no network or LLM call.
//
// Reads the host transcript INCREMENTALLY: a per-session byte cursor means each
// Stop reads only bytes appended since the previous Stop (first Stop: at most
// the last MAX_READ_BYTES). Rows are metadata only — no prompt, response,
// tool input, credential or credentialId is ever copied.
//
// Cache metadata is never inferred: absent != 0 (cacheMetadataStatus), and the
// provider/gateway comes only from explicit record keys, never the model name.
// Engines: Claude Code transcripts (snake_case usage) are supported; omp's
// camelCase shape is parsed when its transcript is handed in, but the omp
// bridge does not call this module yet; Codex is explicitly unsupported.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { withAsyncLock } from './async-lock.mjs';

export const USAGE_ROW_VERSION = 1;
export const MAX_READ_BYTES = 1024 * 1024;
export const MAX_ROWS_PER_STOP = 200;
export const MAX_LOG_BYTES = 256 * 1024;
const LOCK_DEADLINE_MS = 150;

const CACHE_STATUS = Object.freeze({ ZERO: 'present_zero', POSITIVE: 'present_positive', ABSENT: 'absent', INVALID: 'invalid' });
const READ_KEYS = ['cache_read_input_tokens', 'cache_read_tokens', 'cacheRead'];
const WRITE_KEYS = ['cache_creation_input_tokens', 'cache_creation_tokens', 'cacheWrite'];
const SAFE_ID = /^[A-Za-z0-9._:/@-]{1,128}$/;
const SECRET_LIKE = /sk-[A-Za-z0-9]{8,}|bearer|secret|passw|token=|key=|api[_-]?key/i;
const PROVIDER_KEYS = ['providerId', 'provider_id', 'provider', 'apiProvider'];
const GATEWAY_KEYS = ['gatewayId', 'gateway_id', 'gatewayName', 'gateway'];

export function resolveUsageCaptureStage(config) {
  const stage = config?.usageCapture?.stage;
  return stage === 'shadow' ? 'shadow' : 'off';
}

export function classifyCache(usage, keys) {
  if (!usage || typeof usage !== 'object') return { status: CACHE_STATUS.ABSENT, value: null };
  for (const key of keys) {
    const raw = usage[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return { status: CACHE_STATUS.INVALID, value: null };
    return { status: raw === 0 ? CACHE_STATUS.ZERO : CACHE_STATUS.POSITIVE, value: raw };
  }
  return { status: CACHE_STATUS.ABSENT, value: null };
}

export function cacheMetadataStatus(read, write) {
  if (read.status === CACHE_STATUS.INVALID || write.status === CACHE_STATUS.INVALID) return CACHE_STATUS.INVALID;
  if (read.status === CACHE_STATUS.ABSENT) return CACHE_STATUS.ABSENT;
  return read.status;
}

function safeId(record, message, keys) {
  for (const holder of [message, record]) {
    for (const key of keys) {
      const value = holder?.[key];
      if (typeof value !== 'string') continue;
      if (SAFE_ID.test(value) && !SECRET_LIKE.test(value)) return value;
      return null;
    }
  }
  return null;
}

const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function buildUsageRow(record, { harness = 'claude-code', now = Date.now() } = {}) {
  if (!record || record.type !== 'assistant' && record.role !== 'assistant') return null;
  const message = record.message && typeof record.message === 'object' ? record.message : record;
  const usage = message.usage && typeof message.usage === 'object' && !Array.isArray(message.usage) ? message.usage : null;
  if (!usage) return null;
  const read = classifyCache(usage, READ_KEYS);
  const write = classifyCache(usage, WRITE_KEYS);
  const providerId = safeId(record, message, PROVIDER_KEYS);
  const gatewayId = safeId(record, message, GATEWAY_KEYS);
  const provenance = providerId ? 'PROVIDER' : gatewayId ? 'GATEWAY' : 'HOST_TRANSCRIPT';
  const model = typeof message.model === 'string' && SAFE_ID.test(message.model) ? message.model : null;
  const id = typeof message.id === 'string' && SAFE_ID.test(message.id) ? message.id : null;
  return {
    v: USAGE_ROW_VERSION,
    ts: new Date(now).toISOString(),
    harness,
    provenance,
    messageId: id,
    model,
    providerId,
    gatewayId,
    inputTokens: count(usage.input_tokens ?? usage.input),
    outputTokens: count(usage.output_tokens ?? usage.output),
    cacheReadTokens: read.value,
    cacheWriteTokens: write.value,
    cacheReadStatus: read.status,
    cacheWriteStatus: write.status,
    cacheMetadataStatus: cacheMetadataStatus(read, write),
  };
}

async function readConfig(projectRoot) {
  try {
    return JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8'));
  } catch {
    return null;
  }
}

const sessionFile = (value) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);

async function rotateIfNeeded(file, incoming) {
  try {
    const { size } = await fs.stat(file);
    if (size + incoming > MAX_LOG_BYTES) await fs.rename(file, `${file}.1`);
  } catch { /* ENOENT or race: append recreates */ }
}

/**
 * Capture usage rows appended to the transcript since the last Stop.
 * Never throws. Returns { stage, rows, bytesRead, skipped? }.
 */
export async function captureUsageShadow({ projectRoot, payload = {}, harness, now = Date.now() } = {}) {
  const result = { stage: 'off', rows: 0, bytesRead: 0 };
  try {
    const config = await readConfig(projectRoot);
    result.stage = resolveUsageCaptureStage(config);
    if (result.stage !== 'shadow') return result;
    const engine = harness || process.env.UKIT_HARNESS || 'claude-code';
    if (engine === 'codex') return { ...result, skipped: 'unsupported-engine' };
    const transcript = payload?.transcript_path;
    if (typeof transcript !== 'string' || !transcript) return { ...result, skipped: 'no-transcript-path' };

    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'usage-capture');
    const key = sessionFile(payload.session_id || transcript);
    const cursorFile = path.join(dir, `${key}.cursor.json`);
    const logFile = path.join(dir, `${key}.jsonl`);

    const handle = await fs.open(transcript, 'r');
    try {
      const { size } = await handle.stat();
      let offset = 0;
      try {
        const cursor = JSON.parse(await fs.readFile(cursorFile, 'utf8'));
        if (Number.isInteger(cursor?.offset) && cursor.offset >= 0 && cursor.offset <= size) offset = cursor.offset;
      } catch { /* no/corrupt cursor: first-run window */ }
      if (offset === 0 && size > MAX_READ_BYTES) offset = size - MAX_READ_BYTES;
      const length = Math.min(size - offset, MAX_READ_BYTES);
      if (length <= 0) return result;
      const buf = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buf, 0, length, offset);
      result.bytesRead = bytesRead;
      const text = buf.subarray(0, bytesRead).toString('utf8');
      const lastNl = text.lastIndexOf('\n');
      if (lastNl < 0) return result; // no complete line yet; cursor unchanged
      const consumed = Buffer.byteLength(text.slice(0, lastNl + 1), 'utf8');
      let lines = text.slice(0, lastNl + 1).split('\n');
      // A window starting mid-file may begin inside a line: drop the fragment.
      if (offset > 0 && !(await startsAtLineBoundary(handle, offset))) lines = lines.slice(1);

      const byId = new Map();
      const anonymous = [];
      for (const line of lines) {
        if (!line.includes('"usage"')) continue;
        let record;
        try { record = JSON.parse(line); } catch { continue; }
        const row = buildUsageRow(record, { harness: engine, now });
        if (!row) continue;
        if (row.messageId) byId.set(row.messageId, row); else anonymous.push(row);
      }
      const rows = [...byId.values(), ...anonymous].slice(-MAX_ROWS_PER_STOP);
      const nextOffset = offset + consumed;
      await fs.mkdir(dir, { recursive: true });
      const lock = await withAsyncLock(logFile, { deadlineMs: LOCK_DEADLINE_MS }, async () => {
        if (rows.length) {
          const body = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
          await rotateIfNeeded(logFile, Buffer.byteLength(body));
          await fs.appendFile(logFile, body, 'utf8');
        }
        const tmp = `${cursorFile}.${process.pid}.tmp`;
        await fs.writeFile(tmp, JSON.stringify({ v: 1, offset: nextOffset }));
        await fs.rename(tmp, cursorFile);
      });
      if (lock?.ok === false) return { ...result, skipped: 'lock-timeout' };
      result.rows = rows.length;
      return result;
    } finally {
      await handle.close();
    }
  } catch (error) {
    return { ...result, skipped: 'error' };
  }
}

async function startsAtLineBoundary(handle, offset) {
  const b = Buffer.alloc(1);
  const { bytesRead } = await handle.read(b, 0, 1, offset - 1);
  return bytesRead === 1 && b[0] === 0x0a;
}
