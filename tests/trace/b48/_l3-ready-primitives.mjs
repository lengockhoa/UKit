// How the next ready task is picked and how a written file is owned: this checkout, the published 5.2.63 and simpler settings on the same
// work, with workers of one fixed length. Every start and end goes through the real dispatchStart and dispatchEnd.
// Record: node tests/trace/b48/_l3-ready-primitives.mjs <out.json> <unpacked 5.2.63 package>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decide, RULE } from './_l3-stop-primitives.mjs';

export { RULE };
const HERE = path.resolve(import.meta.dirname, '../../..');
const MISSION = 'template_project/.claude/ukit/runtime/mission';
const load = async (dir) => { const at = (n) => import(pathToFileURL(path.join(dir, MISSION, `${n}.mjs`)).href); return { ...await at('store'), ...await at('goal'), ...await at('graph') }; };
export const JOBS = {
  'pick-with-a-chain': { current: 'longest-chain-first', obligations: ['allDone', 'neverBeforeItsInput', 'neverOverTheCap'] },
  'pick-without-a-chain': { current: 'longest-chain-first', obligations: ['allDone', 'neverBeforeItsInput', 'neverOverTheCap'] },
  'own-file-in-own-worktrees': { current: 'owned-per-tree', obligations: ['bothChangesKept'] },
  'own-file-in-one-tree': { current: 'owned-per-tree', obligations: ['bothChangesKept'] },
  'separate-files-in-one-tree': { current: 'owned-per-tree', obligations: ['bothChangesKept'] },
};
const S = 'S'; const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const running = (api, m) => api.goalStatus(m.projectRoot, m.missionId, S)?.dispatches.filter((d) => d.status === 'running') || [];
function mission(api, root) { const projectRoot = fs.mkdtempSync(path.join(root, 'm-')); return { projectRoot, missionId: api.ensureMission({ projectRoot, sessionKey: S }).missionId }; }

// Eight tasks, two slots. T-1..T-4 stand alone; with a chain, T-6 needs T-5, T-7 needs T-6 and T-8 needs T-7.
export async function pick(api, root, chain, unit) {
  const m = mission(api, root); const g = api.createGraph(); const needs = chain ? { 'T-6': 'T-5', 'T-7': 'T-6', 'T-8': 'T-7' } : {};
  for (let i = 1; i <= 8; i += 1) { const r = g.addRequirement({ promptId: 'P-1', text: `write module ${i}` }); const t = g.addTask({ reqIds: [r.id], title: `module ${i}`, paths: [`src/m${i}.js`] }); g.addAc({ taskId: t.id, reqId: r.id }); }
  for (const [from, to] of Object.entries(needs)) g.addEdge({ from, to, type: 'DEPENDS_ON' });
  const order = []; const live = new Map(); let early = false; let over = false; const t0 = performance.now();
  for (;;) {
    for (const t of g.readySet()) {
      if (live.size >= 2) break;
      const r = await api.dispatchStart({ ...m, sessionKey: S, engine: 'claude', toolUseId: t.id, description: t.title, taskId: t.id, cap: 2, files: t.paths, criticalFreeMb: 0 });
      if (!r.ok || r.overCap || r.fileConflict) throw new Error(`start of ${t.id} refused`);
      early ||= Boolean(needs[t.id]) && g.state.tasks[needs[t.id]].status !== 'verified'; over ||= running(api, m).length > 2;
      g.setTaskStatus(t.id, 'in_progress'); order.push(t.id); live.set(t.id, wait(unit).then(() => t.id));
    }
    if (!live.size) break;
    const id = await Promise.race(live.values()); live.delete(id);
    await api.dispatchEnd({ ...m, toolUseId: id, status: 'completed', sessionKey: S });
    for (const ac of g.state.tasks[id].acIds) g.recordEvidence(ac, { kind: 'test', ref: `run of ${id}` });
  }
  return { ms: performance.now() - t0, order, facts: { allDone: Object.values(g.state.tasks).every((t) => t.status === 'verified'), neverBeforeItsInput: !early, neverOverTheCap: !over } };
}
/** Time of one pick from a plan of 300 tasks, 100 of them in chains of ten. */
export function pickCost(api, reads = 15) {
  const g = api.createGraph(); for (let i = 1; i <= 300; i += 1) { const r = g.addRequirement({ promptId: 'P-1', text: `m ${i}` }); g.addTask({ reqIds: [r.id], title: `m ${i}` }); }
  for (let i = 2; i <= 100; i += 1) if (i % 10 !== 1) g.addEdge({ from: `T-${i}`, to: `T-${i - 1}`, type: 'DEPENDS_ON' });
  return Array.from({ length: reads }, () => { const t = performance.now(); g.readySet(); return performance.now() - t; });
}

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd, stdio: 'pipe', encoding: 'utf8' });
const START = Array.from({ length: 20 }, (_, i) => `line ${i}`);
// Two workers each change one line. `how`: files = declare what is written, cap = workers at once.
export async function own(api, root, scene, how, unit) {
  const m = mission(api, root); const repo = fs.mkdtempSync(path.join(root, 'r-')); const trees = scene === 'own-file-in-own-worktrees';
  const file = [0, 1].map((i) => (scene === 'separate-files-in-one-tree' ? `f${i}.txt` : 'f0.txt'));
  git(repo, 'init', '-q', '-b', 'main'); for (const f of ['f0.txt', 'f1.txt']) fs.writeFileSync(path.join(repo, f), `${START.join('\n')}\n`); git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'start');
  const tree = [0, 1].map((i) => { if (!trees) return repo; const t = `${repo}-w${i}`; git(repo, 'worktree', 'add', '-q', '-b', `w${i}`, t); return t; });
  let refused = 0;
  const body = async (i) => { // one worker: admitted (again after a refusal under a new call id), read, work, write, end
    let id;
    for (let n = 0; ; n += 1) {
      id = n ? `w${i}-${n}` : `w${i}`;
      const r = await api.dispatchStart({ ...m, sessionKey: S, engine: 'claude', toolUseId: id, description: `line ${i}`, cap: how.cap ?? 8, files: how.files === false ? null : [file[i]], isolated: trees ? tree[i] : null, criticalFreeMb: 0 });
      if (r.ok && !r.fileConflict && !r.overCap) break;
      refused += 1; if (n > 400) throw new Error('never admitted'); await wait(10);
    }
    const f = path.join(tree[i], file[i]); const lines = fs.readFileSync(f, 'utf8').split('\n'); await wait(unit); lines[i * 15] = `changed by ${i}`; fs.writeFileSync(f, lines.join('\n'));
    await api.dispatchEnd({ ...m, toolUseId: id, status: 'completed', sessionKey: S });
  };
  const t0 = performance.now(); await Promise.all([body(0), body(1)]);
  if (trees) for (const i of [0, 1]) { git(tree[i], 'commit', '-qam', `w${i}`); git(repo, 'merge', '-q', '--no-edit', `w${i}`); }
  const ms = performance.now() - t0; const text = (i) => fs.readFileSync(path.join(repo, file[i]), 'utf8').split('\n')[i * 15];
  return { ms, refused, facts: { bothChangesKept: text(0) === 'changed by 0' && text(1) === 'changed by 1' } };
}

export async function measure({ samples = 15, unit = 400, old = null } = {}) {
  const now = await load(HERE); const before = old ? await load(old) : null; const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-ready-')); const jobs = {};
  const run = async (job, options, one) => {
    const names = Object.keys(options); const out = Object.fromEntries(names.map((k) => [k, { ms: [], facts: [], more: null }]));
    for (let s = 0; s < samples; s += 1) for (let i = 0; i < names.length; i += 1) { const k = names[(i + s) % names.length]; const { ms, facts, ...more } = await one(options[k]); out[k].ms.push(ms); out[k].facts.push(facts); out[k].more ??= more; }
    jobs[job] = { options: out, decision: decide(job, out, JOBS) };
  };
  try {
    for (const chain of [true, false]) await run(chain ? 'pick-with-a-chain' : 'pick-without-a-chain', { 'longest-chain-first': now, ...(before ? { 'plan-order-5.2.63': before } : {}) }, (api) => pick(api, root, chain, unit));
    for (const scene of Object.keys(JOBS).slice(2)) {
      await run(scene, { 'owned-per-tree': [now, {}], ...(before ? { 'owned-per-mission-5.2.63': [before, {}] } : {}), 'one-worker-at-a-time': [now, { cap: 1 }], 'not-declared': [now, { files: false }] }, ([api, how]) => own(api, root, scene, how, unit));
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  return { unit, jobs, pickCostMs: { 'longest-chain-first': pickCost(now), ...(before ? { 'plan-order-5.2.63': pickCost(before) } : {}) } };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const load1 = os.loadavg().map((x) => Math.round(x * 10) / 10); const old = path.resolve(process.argv[3]);
  const r = await measure({ old });
  const version = JSON.parse(fs.readFileSync(path.join(old, 'package.json'), 'utf8')).version;
  fs.writeFileSync(process.argv[2], `${JSON.stringify({ kind: 'ready-and-ownership-comparison', date: new Date().toISOString(), commit: git(HERE, 'rev-parse', 'HEAD').trim(), before: version, platform: `${process.platform}-${process.arch}`, node: process.version, load: load1, rule: RULE, ...r }, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v), 1)}\n`);
  for (const [k, j] of Object.entries(r.jobs)) console.log(k, JSON.stringify(j.decision));
  console.log(JSON.stringify(r.pickCostMs));
}
