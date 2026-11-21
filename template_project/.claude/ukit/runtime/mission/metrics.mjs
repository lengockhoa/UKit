// Mission metrics (WP3). Advisory only: nothing here triggers compaction.
//   pressureBand(tokens, window) -> {pct, band, advisory:true}  band: normal(<30) consolidate(30-40) prefer-compact(40-50)
//        strong-prefer(50-60) native-fallback(>60); 'unknown' on bad input. Policy bands, not hard thresholds.
//   recordCompaction({projectRoot, missionId, ts?}) -> {ok}      stores toolCallsSince previous compaction
//   noteToolCall({projectRoot, missionId}) -> {ok}               counter only (no transcript scans)
//   recordInjection(size, {projectRoot, missionId, hash?, deduped?, ts?}) -> {ok}
//   thrash({projectRoot, missionId, now?}) -> boolean            >=3 compactions in 10 min OR <5 tool calls between the last two
//   repeatedInjection({projectRoot, missionId}) -> {repeated, count, bytes}   same non-deduped hash injected consecutively
//   readMetrics(projectRoot, missionId) -> {compactions[], toolCalls, injections[]}
import path from 'node:path';
import { missionDir, readJsonFile, writeJsonAtomicFile } from './store.mjs';

export const THRASH_WINDOW_MS = 10 * 60 * 1000;
export const THRASH_COMPACTIONS = 3;
export const THRASH_MIN_TOOL_CALLS = 5;

export function pressureBand(tokens, window) {
  const t = Number(tokens); const w = Number(window);
  if (!Number.isFinite(t) || !Number.isFinite(w) || w <= 0 || t < 0) return { pct: null, band: 'unknown', advisory: true };
  const pct = Math.round((t / w) * 1000) / 10;
  const band = pct < 30 ? 'normal' : pct < 40 ? 'consolidate' : pct < 50 ? 'prefer-compact' : pct <= 60 ? 'strong-prefer' : 'native-fallback';
  return { pct, band, advisory: true };
}

const file = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'metrics.json');
export function readMetrics(projectRoot, missionId) {
  const m = readJsonFile(file(projectRoot, missionId), null) || {};
  return { compactions: m.compactions || [], toolCalls: m.toolCalls || 0, injections: m.injections || [] };
}
function update({ projectRoot, missionId }, fn) {
  try { const m = readMetrics(projectRoot, missionId); fn(m); writeJsonAtomicFile(file(projectRoot, missionId), m); return { ok: true }; } catch { return { ok: false }; }
}

export function noteToolCall(ctx = {}) { return update(ctx, (m) => { m.toolCalls += 1; }); }
export function recordCompaction(ctx = {}) {
  return update(ctx, (m) => {
    m.compactions.push({ ts: ctx.ts || Date.now(), toolCallsSince: m.toolCalls });
    m.compactions = m.compactions.slice(-50);
    m.toolCalls = 0;
  });
}
export function recordInjection(size, ctx = {}) {
  return update(ctx, (m) => {
    m.injections.push({ ts: ctx.ts || Date.now(), size: Number(size) || 0, hash: ctx.hash || null, deduped: Boolean(ctx.deduped) });
    m.injections = m.injections.slice(-50);
  });
}
export function thrash({ projectRoot, missionId, now = Date.now() } = {}) {
  try {
    const { compactions } = readMetrics(projectRoot, missionId);
    if (compactions.filter((c) => now - c.ts <= THRASH_WINDOW_MS).length >= THRASH_COMPACTIONS) return true;
    return compactions.length >= 2 && compactions[compactions.length - 1].toolCallsSince < THRASH_MIN_TOOL_CALLS;
  } catch { return false; }
}
export function repeatedInjection({ projectRoot, missionId } = {}) {
  try {
    const inj = readMetrics(projectRoot, missionId).injections.filter((i) => !i.deduped && i.hash);
    const last = inj[inj.length - 1];
    if (!last) return { repeated: false, count: 0, bytes: 0 };
    let count = 0;
    for (let i = inj.length - 1; i >= 0 && inj[i].hash === last.hash; i -= 1) count += 1;
    return { repeated: count >= 2, count, bytes: last.size * count };
  } catch { return { repeated: false, count: 0, bytes: 0 }; }
}
