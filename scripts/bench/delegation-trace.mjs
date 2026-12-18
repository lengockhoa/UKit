// V5-12 delegation trace analysis (pure functions, no I/O). Input is a list of lifecycle spans of one delegated task:
//   { id, kind, startMs, endMs, deps?: [id], outcome?: 'useful'|'duplicate'|'abandoned', output?: boolean, verified?: boolean }
// kind is one of SPAN_KINDS. Everything is derived from the recorded spans; nothing is estimated.
export const SPAN_KINDS = Object.freeze(['queue', 'provider', 'review', 'integration', 'execution', 'collection', 'fixture-setup', 'process-creation', 'completion']);
const DELAY_KINDS = ['queue', 'provider', 'review', 'integration', 'execution'];
const OVERHEAD_KINDS = ['collection', 'fixture-setup', 'process-creation', 'execution', 'completion'];

function check(spans) {
  if (!Array.isArray(spans) || spans.length === 0) throw new Error('spans must be a non-empty array');
  const ids = new Set();
  for (const s of spans) {
    if (!s || typeof s.id !== 'string' || !s.id) throw new Error('span id required');
    if (ids.has(s.id)) throw new Error(`duplicate span id ${s.id}`);
    ids.add(s.id);
    if (!SPAN_KINDS.includes(s.kind)) throw new Error(`unknown span kind ${s.kind} (${s.id})`);
    if (!Number.isFinite(s.startMs) || !Number.isFinite(s.endMs) || s.endMs < s.startMs) throw new Error(`invalid interval for span ${s.id}`);
  }
  for (const s of spans) for (const d of s.deps ?? []) if (!ids.has(d)) throw new Error(`span ${s.id} depends on unknown span ${d}`);
}

/** Union length of intervals (overlapping spans of one kind are not double counted). */
function unionMs(intervals) {
  const xs = intervals.map((s) => [s.startMs, s.endMs]).sort((a, b) => a[0] - b[0]);
  let total = 0; let curS = null; let curE = null;
  for (const [s, e] of xs) {
    if (curE === null || s > curE) { if (curE !== null) total += curE - curS; curS = s; curE = e; } else if (e > curE) curE = e;
  }
  return curE === null ? 0 : total + (curE - curS);
}

/** Time from actual delegation (earliest span start) to the verified deliverable boundary (end of the verified span). */
export function delegationTiming(spans) {
  check(spans);
  const t0 = Math.min(...spans.map((s) => s.startMs));
  const verified = spans.filter((s) => s.verified === true);
  if (verified.length === 0) return { startMs: t0, verifiedAtMs: null, totalMs: null, firstUsefulOutputMs: firstUseful(spans, t0), status: 'unverified' };
  const tv = Math.max(...verified.map((s) => s.endMs));
  return { startMs: t0, verifiedAtMs: tv, totalMs: tv - t0, firstUsefulOutputMs: firstUseful(spans, t0), status: 'verified' };
}
function firstUseful(spans, t0) {
  const outs = spans.filter((s) => s.output === true && (s.outcome ?? 'useful') === 'useful');
  return outs.length ? Math.min(...outs.map((s) => s.endMs)) - t0 : null;
}

/** Wall time per delay kind (union of overlapping spans of that kind). */
export function delayBreakdown(spans, kinds = DELAY_KINDS) {
  check(spans);
  return Object.fromEntries(kinds.map((k) => [k, unionMs(spans.filter((s) => s.kind === k))]));
}

/** Setup/collection/process-creation/execution/completion overhead of a run. */
export function overheadBreakdown(spans) {
  return delayBreakdown(spans, OVERHEAD_KINDS);
}

/** Longest dependency path by summed span duration. Throws on a dependency cycle. */
export function criticalPath(spans) {
  check(spans);
  const byId = new Map(spans.map((s) => [s.id, s]));
  const memo = new Map(); const visiting = new Set();
  const best = (id) => {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) throw new Error(`dependency cycle at ${id}`);
    visiting.add(id);
    const s = byId.get(id);
    let prev = null; let prevMs = 0;
    for (const d of s.deps ?? []) { const b = best(d); if (b.ms > prevMs || prev === null) { prev = d; prevMs = b.ms; } }
    visiting.delete(id);
    const r = { ms: prevMs + (s.endMs - s.startMs), prev };
    memo.set(id, r);
    return r;
  };
  let tail = null;
  for (const s of spans) { const b = best(s.id); if (tail === null || b.ms > best(tail).ms) tail = s.id; }
  const path = [];
  for (let id = tail; id !== null; id = memo.get(id).prev) path.unshift(id);
  return { path, totalMs: memo.get(tail).ms };
}

/** Useful progress separated from duplicate or abandoned work. Spans without an outcome count as useful. */
export function workSplit(spans) {
  check(spans);
  const out = { usefulMs: 0, duplicateMs: 0, abandonedMs: 0, duplicateCount: 0, abandonedCount: 0, usefulCount: 0 };
  for (const s of spans) {
    const ms = s.endMs - s.startMs; const o = s.outcome ?? 'useful';
    if (o === 'duplicate') { out.duplicateMs += ms; out.duplicateCount += 1; } else if (o === 'abandoned') { out.abandonedMs += ms; out.abandonedCount += 1; } else { out.usefulMs += ms; out.usefulCount += 1; }
  }
  return out;
}

/**
 * Lifecycle spans of one delegated task derived from the REAL mission event journal (events.jsonl of the installed
 * runtime). Nothing is synthesised: every span starts and ends on a recorded event time.
 *   queue        user prompt (command)            -> first dispatch start
 *   execution    dispatch start / goal.job start  -> its dispatch.end / goal.job.end (open spans are skipped)
 *   integration  last prerequisite end            -> ac.update evidence (verified: true)
 * Dispatches killed by the runtime count as abandoned work. Integration depends on every span that ended before it.
 */
export function spansFromMissionEvents(events) {
  const ev = [...(events || [])].sort((a, b) => a.seq - b.seq);
  const prompt = ev.find((e) => e.kind === 'prompt' && e.data?.origin === 'user');
  if (!prompt) throw new Error('no user prompt in the mission journal');
  const spans = []; const open = new Map();
  for (const e of ev) {
    const d = e.data || {};
    if (e.kind === 'dispatch') open.set(`d:${d.toolUseId}`, { id: `dispatch:${d.toolUseId}`, start: d.startedAt ?? e.ts });
    else if (e.kind === 'goal.job') open.set(`j:${d.taskId}`, { id: `job:${d.taskId}`, start: d.startedAt ?? e.ts });
    else if (e.kind === 'dispatch.end' || e.kind === 'goal.job.end') {
      const key = e.kind === 'dispatch.end' ? `d:${d.toolUseId}` : `j:${d.taskId}`;
      const o = open.get(key); if (!o) continue; open.delete(key);
      spans.push({ id: o.id, kind: 'execution', startMs: o.start, endMs: e.ts, output: d.status === 'completed', ...(d.status === 'killed' ? { outcome: 'abandoned' } : {}) });
    }
  }
  const starts = spans.map((s) => s.startMs);
  const q = { id: 'queue:prompt', kind: 'queue', startMs: prompt.ts, endMs: starts.length ? Math.max(prompt.ts, Math.min(...starts)) : prompt.ts };
  for (const s of spans) s.deps = ['queue:prompt'];
  const out = [q, ...spans];
  const verify = ev.find((e) => e.kind === 'ac.update' && e.data?.evidence);
  if (verify) {
    const before = spans.filter((s) => s.endMs <= verify.ts && s.outcome !== 'abandoned');
    const startMs = Math.max(q.endMs, ...before.map((s) => s.endMs));
    out.push({ id: `verify:${verify.data.id}`, kind: 'integration', startMs, endMs: verify.ts, deps: before.length ? before.map((s) => s.id) : ['queue:prompt'], verified: true });
  }
  return out;
}

/** The prerequisite that controls late completion: the critical-path predecessor of the verified span. */
export function lateCompletionControl(spans) {
  const cp = criticalPath(spans);
  const vi = cp.path.findIndex((id) => spans.find((s) => s.id === id)?.verified === true);
  if (vi < 0) return { controller: null, reason: 'no verified deliverable on the critical path', path: cp.path };
  return { controller: vi > 0 ? cp.path[vi - 1] : null, path: cp.path, totalMs: cp.totalMs, reason: null };
}
