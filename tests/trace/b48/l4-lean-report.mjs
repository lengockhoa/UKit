// b48 lane 4: the raw observations of the lean comparison put together, and the statements that follow from them.
//   node tests/trace/b48/l4-lean-report.mjs <out.json> <capture.json>...
// Nothing is averaged away: a difference is stated only when the two ranges do not touch.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const range = (v) => [Math.min(...v), Math.max(...v)];
export const NONE = 'no difference supported';
/** `a` before, `b` after, lower is better. */
export function compareRanges(a, b) { const [x, y] = [range(a), range(b)]; return { before: x, after: y, says: y[1] < x[0] ? 'lower' : y[0] > x[1] ? 'higher' : NONE }; }
export const GROUPS = {
  launch: ['launch'], investigation: ['inventory-build', 'inventory-query', 'binding'], coordination: ['dispatch', 'claim-other', 'claim-own', 'claim-taken', 'denied-edit'], edit: ['alternative-edit'], rework: ['rework-edit'],
  verification: ['close-before-work', 'verify-failing', 'close-after-failure', 'verify', 'final-check', 'close'], wait: ['job-start', 'close-while-job-runs', 'independent-work', 'job-end'], review: ['review'], integration: ['integration'],
};
export function report(S) {
  const of = (arm) => S.journey.runs.filter((r) => r.arm === arm); const group = (r, ids) => r.steps.filter((s) => ids.includes(s.id)).reduce((n, s) => n + s.ms, 0); const q = S.variants.timing.queueStatusMs;
  return {
    journey: { total: compareRanges(of('base').map((r) => r.wallMs), of('cand').map((r) => r.wallMs)), groups: Object.fromEntries(Object.entries(GROUPS).map(([k, ids]) => [k, compareRanges(of('base').map((r) => group(r, ids)), of('cand').map((r) => group(r, ids)))])),
      firstFeedback: compareRanges(...['base', 'cand'].map((a) => of(a).map((r) => group(r, ['alternative-edit', 'verify-failing'])))) },
    queueStatus: compareRanges(q.base, q.delete), stopHook: compareRanges(S.variants.timing.stopHookMs.base, S.variants.timing.stopHookMs.delete),
    guardTests: compareRanges(S.guard.timing.totalMs.before, S.guard.timing.totalMs.after), parityTests: compareRanges(S.parity.timing.ms.before, S.parity.timing.ms.after),
    size: { runtimeBytes: S.variants.arms.delete.runtimeBytes - S.variants.arms.base.runtimeBytes, unpackedBytes: S.variants.arms.delete.pack.unpackedBytes - S.variants.arms.base.pack.unpackedBytes, testLines: S.guard.arms.after.lines - S.guard.arms.before.lines },
    faultsSeen: Object.fromEntries([...Object.entries(S.guard.faults).map(([k, f]) => [k, [f.before.failed.length, f.after.failed.length]]), ...Object.entries(S.parity.faults).map(([k, f]) => [k, [f.before.length, f.after.length]])]),
    caches: Object.fromEntries(Object.entries(S.caching).filter(([, c]) => c?.decision).map(([k, c]) => [k, c.decision.persistentReuse])),
  };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [out, ...from] = process.argv.slice(2); const scenarios = {};
  for (const f of from) { const { scenarios: s, ...run } = JSON.parse(fs.readFileSync(f, 'utf8')); for (const [k, v] of Object.entries(s)) scenarios[k] = { run: { command: run.command.replace(/--out \S+/, '--out <file>'), startedAt: run.startedAt, finishedAt: run.finishedAt, head: run.head, contract: run.contract, host: run.host }, ...v }; }
  for (const a of Object.values(scenarios.guard.arms)) a.cases = Object.fromEntries(Object.entries(a.cases).map(([k, v]) => [k, v.length === 1 ? v[0] : v]));
  const limits = { platform: 'one machine, darwin-arm64, Node 22; nothing here speaks for Linux or Windows', mode: 'hook payloads and commands of an installed package without a model (replay); the sessions with a model are in v5-b48-l4-lean-live.json', configuration: 'a fresh `ukit install` with default settings, plus one update from the package before the change', policy: 'no owner question, no push, no publish; permissions of the project stay as they were', cache: 'no cache was added for any of the three steps; the default of the runner is not touched, but this record gives no reason for it', load: 'the machine ran other work at the same time; the load is noted beside every timing' };
  fs.writeFileSync(out, `${JSON.stringify({ kind: 'ukit-v5-b48-lean-journey', note: 'Expected by the contract: the queue tests stay green while the shipped copy is broken. Seen: one case (the queue-status command itself) already failed; the other cases did not notice.', limits, report: report(scenarios), scenarios }, null, 1)}\n`);
}
