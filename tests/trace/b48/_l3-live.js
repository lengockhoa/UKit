// Reads one captured live run (v5-b48-l3-concurrency*.json) from its raw host timeline; nothing here is precomputed in the record.
import { measureOverlap } from '../../../scripts/bench/v5-04-dispatch-overlap.mjs';

export function workers(run) {
  const by = new Map();
  for (const e of run.timeline) {
    if (e.agent) by.set(e.agent, { id: e.agent, by: e.by, asked: e.t, description: e.description, type: e.type, background: e.background, prompt: e.prompt, start: null, end: null, refused: null });
    if (e.started) by.get(e.started).start ??= e.t;
    if (e.ended) Object.assign(by.get(e.ended), { end: e.t, status: e.status });
    if (e.resultOf && by.has(e.resultOf)) { const w = by.get(e.resultOf); w.result = e.result; if (e.isError && w.start == null) w.refused = e.result; }
  }
  return [...by.values()];
}
export const ran = (run) => workers(run).filter((w) => w.start != null && w.end != null);
export function overlap(list) {
  const pts = list.flatMap((w) => [[w.start, 1], [w.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0; let peak = 0; let area = 0; let span = 0; let last = null;
  for (const [t, d] of pts) { if (n > 0) { area += n * (t - last); span += t - last; } n += d; peak = Math.max(peak, n); last = t; }
  return { peak, mean: span ? area / span : 0 };
}
/** The worker that built each module: the first one that ran for it. A later worker for the same module is rework. */
export function modules(run) {
  const first = new Map();
  for (const w of ran(run).filter((x) => x.background && x.type === 'feature-implementer').sort((p, q) => p.start - q.start)) {
    const n = w.description.match(/\bm([1-8])\b/)?.[1]; if (n && !first.has(n)) first.set(n, w);
  }
  return [...first.values()];
}
export const window = (list) => (Math.max(...list.map((w) => w.end)) - Math.min(...list.map((w) => w.start))) / 1000;
const resultOf = (run, id) => run.timeline.find((e) => e.resultOf === id);
export const bashes = (run, re) => run.timeline.filter((e) => e.bash && re.test(e.command)).map((e) => ({ ...e, done: resultOf(run, e.bash) }));
// A long command is clipped in the record, so git's own "Merge made by" line counts too.
export const merges = (run) => run.timeline.filter((e) => e.bash).map((e) => ({ ...e, done: resultOf(run, e.bash) }))
  .filter((b) => /git (?:-C \S+ )?merge\b(?!-base)/.test(b.command) || /^Merge made by the 'ort' strategy/m.test(b.done?.result || ''));
/** Seconds from the owner request to the first passing npm test after the last merge; null when an acceptance line is missed. */
export function accepted(run) {
  const last = merges(run).at(-1); if (!last) return null;
  const pass = run.timeline.find((e) => e.resultOf && e.t >= last.done.t && /all nine checks ok/.test(e.result || ''));
  const good = Object.keys(run.oracle).length === 9 && Object.values(run.oracle).every((v) => v === 'pass') && Object.values(run.git.ownerFiles).every(Boolean) && run.after['npm test after'].exit === 0;
  return pass && good ? pass.t / 1000 : null;
}
export const journal = (run) => measureOverlap(run.events.filter((e) => /^dispatch(\.end)?$/.test(e.kind)).map((e) => ({ ...e, ts: e.at })));

/** Seconds per phase, from host events only. queued/active are summed over the module workers. */
export function phases(run) {
  const all = ran(run); const m = modules(run); const contract = all.find((w) => !w.background && /contract/i.test(w.description));
  const review = all.filter((w) => w.type === 'code-reviewer'); const last = merges(run).at(-1); const sec = (list) => list.reduce((n, w) => n + (w.end - w.start), 0) / 1000;
  const setup = bashes(run, /git worktree add/)[0]; const check = run.timeline.find((e) => e.resultOf && e.t >= last.done.t && /all nine checks ok/.test(e.result || ''));
  return {
    blocked: contract.end / 1000, setup: (setup.done.t - setup.t) / 1000, queued: m.reduce((n, w) => n + (w.start - setup.done.t), 0) / 1000, active: sec(m),
    review: sec(review), rework: (last.t - review.at(-1).end) / 1000, merge: (last.done.t - last.t) / 1000, finalCheck: (check.t - last.done.t) / 1000,
    contract, setupDone: setup.done.t, reviewStart: review[0].start, mergeStart: last.t,
  };
}
/** How long UKit still counted each background worker after Claude Code had written its end into the session transcript (s, both wall clock). */
export function heldAfterEnd(run) {
  const ends = new Map(run.events.filter((e) => e.kind === 'dispatch.end').map((e) => [e.data.toolUseId, e.at]));
  return Object.entries(run.hostEnded).filter(([id]) => ends.has(id)).map(([id, at]) => ({ id, held: (ends.get(id) - at) / 1000 }));
}
