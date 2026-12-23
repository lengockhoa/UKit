#!/usr/bin/env node
// V5-04 301-320 / 340: measure real subagent concurrency from the mission journal.
// Pairs `dispatch` (start) with `dispatch.end` by data.toolUseId and reports the peak number of
// simultaneously open dispatches, how long that peak held, and over-cap denials.
// Usage: node scripts/bench/v5-04-dispatch-overlap.mjs --mission <dir> [--since <epochMs>] [--until <epochMs>] [--session <id>]
// Output is JSON with no absolute paths (safe to commit as evidence).
import fs from 'node:fs';
import path from 'node:path';

// A refused start never ran, whatever the reason (same list as mission/schedule.mjs).
const REFUSED = new Set(['over-cap', 'heavy-cap', 'file-conflict', 'owner-stop', 'route-blocked', 'memory-pressure', 'invalid-config']);

export function readDispatchEvents(missionDir) {
  const out = [];
  for (const f of fs.readdirSync(missionDir).filter((n) => /^events.*\.jsonl$/.test(n)).sort()) {
    for (const line of fs.readFileSync(path.join(missionDir, f), 'utf8').split('\n')) {
      if (!line.includes('"dispatch')) continue;
      try {
        const e = JSON.parse(line);
        if (e.kind === 'dispatch' || e.kind === 'dispatch.end') out.push(e);
      } catch { /* torn line */ }
    }
  }
  return out;
}

export function measureOverlap(events, { since = 0, until = Infinity, session = null } = {}) {
  const starts = new Map();
  const ends = new Map();
  const denied = [];
  for (const e of events) {
    // A drained spool entry reached the journal late; its spooledAt is when the host actually reported it.
    const at = Number.isFinite(e.spooledAt) ? e.spooledAt : e.ts;
    if (at < since || at > until) continue;
    if (session && e.sessionKey && e.sessionKey !== session) continue;
    const id = e.data?.toolUseId;
    if (!id) continue;
    if (e.kind === 'dispatch') starts.set(id, { ...e, ts: at });
    else {
      if (e.data?.reason === 'over-cap') denied.push({ toolUseId: id, ts: at });
      if (!ends.has(id)) ends.set(id, { ...e, ts: at });
    }
  }
  const intervals = [];
  for (const [id, s] of starts) {
    const end = ends.get(id);
    intervals.push({
      toolUseId: id,
      description: s.data?.description ?? null,
      background: Boolean(s.data?.background),
      start: s.ts,
      end: end ? end.ts : null,
      status: end ? (end.data?.reason ?? end.data?.status ?? 'ended') : 'open',
    });
  }
  const points = [];
  for (const iv of intervals) {
    if (REFUSED.has(iv.status)) continue; // denied before it ever ran
    points.push([iv.start, 1]);
    if (iv.end != null) points.push([iv.end, -1]);
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0; let peak = 0;
  for (const [, d] of points) { cur += d; if (cur > peak) peak = cur; }
  // second pass: total time spent at the peak level
  let peakMs = 0; let prev = null; cur = 0;
  for (const [t, d] of points) {
    if (cur === peak && prev != null) peakMs += t - prev;
    cur += d; prev = t;
  }
  return {
    dispatches: intervals.length,
    completed: intervals.filter((i) => i.end != null && !REFUSED.has(i.status)).length,
    stillOpen: intervals.filter((i) => i.end == null).length,
    overCapDenied: denied.length,
    peakConcurrent: peak,
    peakHeldMs: peakMs,
    intervals: intervals.map((i) => ({ ...i, start: i.start - (intervals[0]?.start ?? 0), end: i.end == null ? null : i.end - (intervals[0]?.start ?? 0) })),
  };
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const dir = arg('--mission');
  if (!dir) { console.error('usage: --mission <dir> [--since ms] [--until ms] [--session id]'); return 1; }
  const r = measureOverlap(readDispatchEvents(dir), {
    since: Number(arg('--since') ?? 0), until: Number(arg('--until') ?? Infinity), session: arg('--session') ?? null,
  });
  console.log(JSON.stringify({ mission: path.basename(dir), ...r }, null, 2));
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
