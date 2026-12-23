// The shipped ways to cancel workers, to keep a controller out and to restore the active state, run side by side on the same work.
// Run directly to write the record: node tests/trace/b48/_l3-stop-primitives.mjs <out.json> <checkout of the commit before, 6bb8586db>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchEnd, dispatchStart, foldCached, goalStatus, resumeGoal, stopGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { appendEvents, ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

// The rule, fixed before the runs. `current` is what UKit uses today for that job.
export const RULE = 'An option that misses one obligation is out. Of the options that meet all, the one with the lowest median wins, but the current one is replaced only when the gain is larger than the spread (middle half of the samples) of both.';
// Added after the first run, where the two log sizes disagreed: one code path serves every size, so the sizes are weighed together.
export const RESTORE_RULE = 'Of the options that rebuild the same state for both log sizes, the lowest sum of the two medians wins.';
export const JOBS = {
  'cancel-workers': { current: 'mark-stopped', obligations: ['newLaunchRefused', 'lateResultKept', 'slotsFreeAfterResume', 'launchAfterResume'] },
  'keep-out-stopped-owner': { current: 'stopped-flag', obligations: ['ownerLaunchRefused', 'launchAfterResume'] },
  'keep-out-replaced-controller': { current: 'lease-generation', obligations: ['oldRefused', 'oldCannotReopenItself', 'newAdmitted'] },
  'restore-short-log': { current: 'snapshot-and-tail', obligations: ['sameState', 'sameWithoutSnapshot'] },
  'restore-long-log': { current: 'snapshot-and-tail', obligations: ['sameState', 'sameWithoutSnapshot'] },
};

export const spreadOf = (ms) => { const s = [...ms].sort((a, b) => a - b); const at = (q) => s[Math.floor((s.length - 1) * q)]; return { median: at(0.5), spread: at(0.75) - at(0.25) }; };
export function decide(job, options, jobs = JOBS) {
  const { current, obligations } = jobs[job];
  const missed = Object.fromEntries(Object.entries(options).map(([k, o]) => [k, obligations.filter((x) => !o.facts.every((f) => f[x] === true))]));
  const able = Object.keys(options).filter((k) => missed[k].length === 0);
  const stat = Object.fromEntries(Object.entries(options).map(([k, o]) => [k, spreadOf(o.ms)]));
  if (!able.length) return { choice: null, why: 'no option meets every obligation', missed, stat };
  const best = [...able].sort((a, b) => stat[a].median - stat[b].median)[0];
  if (!able.includes(current)) return { choice: best, why: 'the current one misses an obligation', missed, stat };
  const gain = stat[current].median - stat[best].median;
  const replace = best !== current && gain > Math.max(stat[current].spread, stat[best].spread);
  return { choice: replace ? best : current, why: able.length === 1 ? 'the only one that meets every obligation' : replace ? 'faster by more than the spread' : best === current ? 'meets every obligation and is the fastest' : 'no other one is faster by more than the spread', missed, stat };
}

export function decideRestore(jobs) {
  const [a, b] = ['restore-short-log', 'restore-long-log'].map((k) => decide(k, jobs[k].options)); const sums = {};
  for (const k of Object.keys(a.stat)) if (!a.missed[k].length && !b.missed[k].length) sums[k] = a.stat[k].median + b.stat[k].median;
  return { choice: Object.keys(sums).sort((x, y) => sums[x] - sums[y])[0] ?? null, sums };
}

const S = 'S'; const N = 'N';
async function mission(root) {
  const projectRoot = fs.mkdtempSync(path.join(root, 'm-'));
  return { projectRoot, missionId: ensureMission({ projectRoot, sessionKey: S }).missionId };
}
const launch = async (m, id, sessionKey = S) => {
  const r = await dispatchStart({ ...m, sessionKey, engine: 'claude', toolUseId: id, description: id, background: true, criticalFreeMb: 0 });
  return r.ok === true && goalStatus(m.projectRoot, m.missionId, sessionKey)?.dispatches.some((d) => d.toolUseId === id && d.status === 'running') === true;
};
const timed = async (fn) => { const t = performance.now(); await fn(); return performance.now() - t; };
const end = (m, id, status) => dispatchEnd({ ...m, toolUseId: id, status, sessionKey: S, force: true });
const running = (m) => goalStatus(m.projectRoot, m.missionId, S).dispatches.filter((d) => d.status === 'running').length;

const WORKERS = ['w0', 'w1', 'w2', 'w3'];
const endEach = async (m) => { for (const w of WORKERS) await end(m, w, 'killed'); };
const CANCEL = {
  'mark-stopped': (m) => stopGoal({ ...m, sessionKey: S }),
  'end-each-worker': endEach,
  'mark-stopped-and-end-each': async (m) => { await stopGoal({ ...m, sessionKey: S }); await endEach(m); },
};
async function cancel(root, act) {
  const m = await mission(root);
  for (const w of WORKERS) if (!await launch(m, w)) throw new Error(`worker ${w} not started`);
  const ms = await timed(() => act(m));
  const newLaunchRefused = !await launch(m, 'early');
  await end(m, 'w0', 'completed'); // the host reports the finished result of a worker after the STOP
  const lateResultKept = readEvents(m.projectRoot, m.missionId).some((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'w0' && e.data.status === 'completed');
  await resumeGoal({ ...m, sessionKey: S });
  await end(m, 'early', 'killed');
  return { ms, facts: { newLaunchRefused, lateResultKept, slotsFreeAfterResume: running(m) === 0, launchAfterResume: await launch(m, 'later') } };
}

const past = () => Date.now() - 3600e3;
const FENCE = {
  'stopped-flag': { stop: (m) => stopGoal({ ...m, sessionKey: S }), replace: (m) => stopGoal({ ...m, sessionKey: S }) },
  // STOP: the owner's own session renews its generation; replaced: another session takes the lapsed lease.
  'lease-generation': { stop: (m) => acquireController({ ...m, sessionKey: S }), replace: (m) => acquireController({ ...m, sessionKey: N }) },
};
async function fence(root, how, scene) {
  const m = await mission(root);
  if (!await launch(m, 'w0')) throw new Error('worker not started');
  if (how === 'lease-generation' && scene === 'replace') await acquireController({ ...m, sessionKey: S, ttlMs: 1000, now: past() });
  const ms = await timed(() => FENCE[how][scene](m));
  if (scene === 'stop') {
    const ownerLaunchRefused = !await launch(m, 'early'); await resumeGoal({ ...m, sessionKey: S });
    return { ms, facts: { ownerLaunchRefused, launchAfterResume: await launch(m, 'later') } };
  }
  const oldRefused = !await launch(m, 'early'); const newAdmitted = await launch(m, 'n0', N);
  await resumeGoal({ ...m, sessionKey: S });
  return { ms, facts: { oldRefused, newAdmitted, oldCannotReopenItself: !await launch(m, 'again') } };
}

// One session, `workers` finished workers in the log plus two that still run; one new event before each read, as in a live session.
// `old` is the runtime of before this comparison, whose snapshot was forced to the disk (fsync) at every read with news.
async function restore(root, workers, samples, old) {
  const m = await mission(root);
  await launch(m, 'first'); const { goalId } = goalStatus(m.projectRoot, m.missionId, S);
  const pair = (id, open) => [{ kind: 'dispatch', dedupeKey: `d:${id}`, sessionKey: S, data: { goalId, toolUseId: id, description: `build module ${id}`, startedAt: Date.now() } },
    ...(open ? [] : [{ kind: 'dispatch.end', dedupeKey: `e:${id}`, sessionKey: S, data: { goalId, toolUseId: id, status: 'completed' } }])];
  const all = Array.from({ length: workers }, (_, i) => pair(`x${i}`, i >= workers - 2)).flat();
  for (let i = 0; i < all.length; i += 200) await appendEvents(m.projectRoot, m.missionId, all.slice(i, i + 200), { deadlineMs: 20000 });
  const at = (fold, session) => () => fold(m.projectRoot, m.missionId, session);
  const read = { 'snapshot-and-tail': at(foldCached, S), 'whole-log': at(foldCached, null), ...(old ? { 'snapshot-forced-to-disk': at(old, S) } : {}) };
  const names = Object.keys(read); const out = Object.fromEntries(names.map((k) => [k, { ms: [], facts: [] }]));
  read['snapshot-and-tail']();
  for (let s = 0; s < samples; s += 1) for (let i = 0; i < names.length; i += 1) {
    const k = names[(i + s) % names.length]; const note = `step ${s} ${k}`; let seen;
    await appendEvents(m.projectRoot, m.missionId, [{ kind: 'goal.work', dedupeKey: `w:${note}`, sessionKey: S, data: { goalId, note } }], { deadlineMs: 20000 });
    out[k].ms.push(await timed(() => { seen = read[k](); }));
    out[k].facts.push({ sameState: isDeepStrictEqual(seen, read['whole-log']()) && seen.dispatches.length === workers + 1 && seen.work.at(-1).note === note });
  }
  // the snapshot is lost, and cut off in the middle as after a power loss
  const whole = read['whole-log'](); const file = path.join(m.projectRoot, '.ukit', 'storage', 'mission', m.missionId, 'goal-fold.json'); const text = fs.readFileSync(file, 'utf8');
  for (const k of names) { let again = true; for (const left of [null, '', text.slice(0, text.length / 2)]) { if (left === null) fs.rmSync(file); else fs.writeFileSync(file, left); again &&= isDeepStrictEqual(read[k](), whole); fs.writeFileSync(file, text); } for (const f of out[k].facts) f.sameWithoutSnapshot = again; }
  return { events: readEvents(m.projectRoot, m.missionId).length, options: out };
}

export async function measure({ samples = 15, long = 1500, old = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-stop-')); const jobs = {};
  const run = async (job, names, one) => {
    const options = Object.fromEntries(names.map((k) => [k, { ms: [], facts: [] }]));
    for (let s = 0; s < samples; s += 1) for (let i = 0; i < names.length; i += 1) { const k = names[(i + s) % names.length]; const r = await one(k); options[k].ms.push(r.ms); options[k].facts.push(r.facts); }
    jobs[job] = { options };
  };
  try {
    await run('cancel-workers', Object.keys(CANCEL), (k) => cancel(root, CANCEL[k]));
    await run('keep-out-stopped-owner', Object.keys(FENCE), (k) => fence(root, k, 'stop'));
    await run('keep-out-replaced-controller', Object.keys(FENCE), (k) => fence(root, k, 'replace'));
    jobs['restore-short-log'] = await restore(root, 20, samples, old);
    jobs['restore-long-log'] = await restore(root, long, samples, old);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  for (const [k, j] of Object.entries(jobs)) j.decision = decide(k, j.options);
  return jobs;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { execFileSync } = await import('node:child_process');
  const load = os.loadavg().map((x) => Math.round(x * 10) / 10);
  const { foldCached: old } = await import(pathToFileURL(path.resolve(process.argv[3], 'template_project/.claude/ukit/runtime/mission/goal.mjs')).href);
  const jobs = await measure({ old });
  fs.writeFileSync(process.argv[2], `${JSON.stringify({ kind: 'stop-primitives-comparison', date: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), platform: `${process.platform}-${process.arch}`, node: process.version, before: process.argv[4], load, rule: RULE, restoreRule: RESTORE_RULE, restore: decideRestore(jobs), jobs }, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v), 1)}\n`);
  for (const [k, j] of Object.entries(jobs)) console.log(k, j.events ?? '', JSON.stringify(j.decision));
  console.log(JSON.stringify(decideRestore(jobs)));
}
