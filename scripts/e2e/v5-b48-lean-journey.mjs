#!/usr/bin/env node
// Repo-only: the comparison that docs/release/evidence/v5-b48-l4-lean-contract.json asks for, recorded as raw
// observations (tests/trace/b48/l4-lean-*.test.js judge them). Every arm is `npm pack` of a tree made from git, installed
// with npm into its own prefix, HOME and CODEX_HOME, and driven through its installed files.
// Usage: node scripts/e2e/v5-b48-lean-journey.mjs --out <json> [--only variants,guard,...] [--reps 9]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { applyVariant, sharedFunctions, RUNTIME } from './lib/lean-variants.mjs';
import { sha256, readJson, readText, exists, walk, mkWorld, envFor, sh, globalVersion, projectVersion, ukit, mkProject, hook } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const CONTRACT = 'docs/release/evidence/v5-b48-l4-lean-contract.json'; const REPS = Number(opt('--reps') || 9); const OUT = opt('--out');
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lj-'))); const load = () => Number(os.loadavg()[0].toFixed(1));
const rec = { kind: 'ukit-v5-b48-lean-journey', startedAt: new Date().toISOString(), command: `node scripts/e2e/v5-b48-lean-journey.mjs ${argv.join(' ')}`, scenarios: {} };
const cap = (s, n = 900) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; }; const say = (m) => console.error(`[lean load ${load()}] ${m}`);
const gitR = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', timeout: 120000 }).stdout.trim();
const FROM = gitR('log', '--format=%H', '-1', '--diff-filter=A', '--', CONTRACT); // the commit that holds the contract and the unchanged product
const HEAD = gitR('rev-parse', 'HEAD');
function tree(name, sha) { const d = path.join(BASE, name); fs.mkdirSync(d); const r = spawnSync('sh', ['-c', 'git archive "$2" | tar -x -C "$1"', 'sh', d, sha], { cwd: REPO, timeout: 170000 }); if (r.status !== 0) throw new Error(`archive ${sha}`); return d; }
/** Pack a tree and install the tarball with npm into a world of its own. */
function installed(name, dir) {
  const w = mkWorld(BASE, name); if (process.env.npm_config_cache) w.cache = process.env.npm_config_cache; w.extra = { npm_config_prefer_offline: 'true' };
  const packs = path.join(w.root, 'packs'); fs.mkdirSync(packs); const info = JSON.parse(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: dir, env: envFor(w) }).stdout)[0];
  const tgz = path.join(packs, info.filename.replace('@', '').replace('/', '-')); const r = sh('npm', ['install', '-g', tgz], { env: envFor(w) }); if (r.exit !== 0) throw new Error(`npm install ${name}: ${cap(r.out)}`);
  w.pack = { tgz, sha256: sha256(fs.readFileSync(tgz)), tarballBytes: info.size, unpackedBytes: info.unpackedSize, version: globalVersion(w) }; return w;
}
function project(w, name) { const p = mkProject(w, name); const r = ukit(w, p, ['install']); if (r.exit !== 0) throw new Error(`ukit install ${name}: ${cap(r.out)}`); return p; }

const H8 = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n'; const row = (id, st) => `| ${id} | t | P1 | S | ${st} | - | r | tasks/${id}.md |\n`;
const bp = (slug, header) => ({ [`queued/${slug}/HANDOFF.md`]: `# ${slug}\n${header}\n`, [`queued/${slug}/tasks/TASK-001.md`]: '# TASK-001\n- Status: queued_blueprint\n' });
const arch = { 'ARCHIVE/cycle-01/TASK-001.md': '# TASK-001\n', 'ARCHIVE/cycle-01/INDEX.md': `# Archived INDEX snapshot (cycle-01)\n\n${H8}${row('TASK-001', 'done')}` };
const STATES = {
  empty: { files: {}, args: [] }, pending: { files: bp('p-pending', ''), args: [] }, future: { files: { ...bp('p-future', 'QueueIntent: deliberate-future'), ...bp('p-pending', '') }, args: [] },
  superseded: { files: { ...bp('p-stale', 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-01'), ...bp('p-sup', 'QueueIntent: superseded\nQueueSupersededBy: queue:p-pending'), ...bp('p-pending', ''), ...arch }, args: [] },
  invalid: { files: { ...bp('p-bad', 'QueueIntent: superseded'), ...bp('p-loop', 'QueueIntent: superseded\nQueueSupersededBy: queue:p-loop') }, args: [] }, scoped: { files: { ...bp('p-one', ''), ...bp('p-two', '') }, args: ['--scope', 'p-one'] },
};
const RUNS = { open: { index: `# Handoff Task Index\n\n${H8}${row('TASK-001', 'ready')}`, run: 'Command: handoff-fullstack\nGoal: all\nPhase: implement\nNext: TASK-001\n' }, finished: { index: `# Handoff Task Index\n\n${H8}${row('TASK-001', 'done')}`, run: 'Command: handoff-fullstack\nGoal: all\nPhase: done\n' } };
const putAll = (p, files) => { const ai = path.join(p, 'docs/AI_HANDOFF'); fs.rmSync(ai, { recursive: true, force: true }); fs.mkdirSync(ai, { recursive: true }); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(ai, f)), { recursive: true }); fs.writeFileSync(path.join(ai, f), t); } };
const queueStatus = (w, p, args) => sh('node', ['.claude/ukit/runtime/resumable-run.mjs', 'queue-status', '.', ...args], { cwd: p, env: envFor(w, { CLAUDE_PROJECT_DIR: p }) });
function answers(w, p) {
  const o = { queue: {}, stop: {} }; for (const [k, s] of Object.entries(STATES)) { putAll(p, s.files); const r = queueStatus(w, p, s.args); o.queue[k] = { exit: r.exit, sha: sha256(r.out.split(p).join('<P>')), out: cap(r.out.split(p).join('<P>'), 420) }; }
  for (const [k, s] of Object.entries(RUNS)) { putAll(p, { 'INDEX.md': s.index, 'RUN.md': s.run, 'tasks/TASK-001.md': '# TASK-001\n- Status: ready\n' }); o.stop[k] = hook(w, p, 'Stop', '', { session_id: `s-${k}` }).map((r) => ({ exit: r.exit, decision: r.decision })); }
  return o;
}
const runtimeBytes = (p) => walk(path.join(p, '.claude/ukit/runtime')).reduce((n, f) => n + fs.statSync(f).size, 0);
/** How many shipped runtime modules define each of the functions the two base modules shared. */
function definitions(p, names) { const files = walk(path.join(p, '.claude/ukit/runtime')).filter((f) => f.endsWith('.mjs')); const o = {}; for (const n of names) o[n] = files.filter((f) => new RegExp(`^(export )?(async )?function ${n}\\s*\\(`, 'm').test(readText(f))).map((f) => path.basename(f)); return o; }

async function variantsScenario() {
  const src = tree('base', FROM); const names = sharedFunctions(readText(path.join(src, RUNTIME, 'handoff-queue.mjs')), readText(path.join(src, RUNTIME, 'stop-coordinator.mjs'))); const W = { base: installed('w-base', src) };
  for (const k of ['delete', 'owner']) { const d = tree(k, FROM); applyVariant(d, k); W[k] = installed(`w-${k}`, d); }
  const o = { from: FROM, shared: names, arms: {}, timing: { load: [load()], queueStatusMs: { base: [], delete: [], owner: [] }, stopHookMs: { base: [], delete: [], owner: [] } } }; const P = {};
  for (const [k, w] of Object.entries(W)) { say(k); P[k] = project(w, 'app'); const { tgz, ...pack } = w.pack; o.arms[k] = { pack, runtimeBytes: runtimeBytes(P[k]), definitions: definitions(P[k], names), ...answers(w, P[k]) }; }
  const keys = Object.keys(W); for (const k of keys) putAll(P[k], STATES.superseded.files);
  for (let i = 0; i < REPS; i++) for (const k of i % 2 ? [...keys].reverse() : keys) { const r = queueStatus(W[k], P[k], []); if (r.exit !== 0) throw new Error(`timed run ${k}: ${cap(r.out)}`); o.timing.queueStatusMs[k].push(r.ms); const t = Date.now(); hook(W[k], P[k], 'Stop', '', { session_id: 's-time' }); o.timing.stopHookMs[k].push(Date.now() - t); }
  o.timing.load.push(load()); const best = (a) => Math.min(...a); const q = o.timing.queueStatusMs; const same = (k) => JSON.stringify([o.arms[k].queue, o.arms[k].stop]) === JSON.stringify([o.arms.base.queue, o.arms.base.stop]);
  o.rule = { sameAnswers: { delete: same('delete'), owner: same('owner') }, bestMs: { base: best(q.base), delete: best(q.delete), owner: best(q.owner) } }; o.rule.chosen = o.rule.sameAnswers.owner && o.rule.bestMs.owner <= 0.8 * o.rule.bestMs.delete ? 'owner' : 'delete';
  const f = (rel) => readText(path.join(src, 'template_project/.claude/ukit', rel)); const size = (a, b) => { const s = sharedFunctions(f(a), f(b)); return { files: [a, b], sharedFunctions: s.length, names: s.slice(0, 40) }; };
  o.broader = [size('index/route-task.mjs', 'runtime/skill-router-core.mjs'), size('index/route-task.mjs', 'runtime/reinject-context.mjs')].filter((x) => exists(path.join(src, 'template_project/.claude/ukit', x.files[1])));
  return o;
}

const all = { variants: variantsScenario };
try {
  rec.head = HEAD; rec.contract = { path: CONTRACT, commit: FROM, sha256: sha256(gitR('show', `${FROM}:${CONTRACT}`)) }; rec.host = { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length, load: load(), note: 'the machine runs other work at the same time' };
  for (const k of (opt('--only') || Object.keys(all).join(',')).split(',')) { say(k); try { rec.scenarios[k] = { startedAt: new Date().toISOString(), ...await all[k]() }; } catch (e) { rec.scenarios[k] = { harnessError: cap(e?.stack || e, 1500) }; say(`${k}: ${cap(e?.stack, 700)}`); process.exitCode = 1; } }
} finally {
  rec.finishedAt = new Date().toISOString(); const text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>'); const red = redactEvidence(text); const s = typeof red === 'string' ? red : JSON.stringify(red, null, 1); if (OUT) fs.writeFileSync(OUT, `${s}\n`); else console.log(s);
  if (!argv.includes('--keep')) { spawnSync('find', [BASE, '-name', 'node_modules', '-type', 'l', '-delete'], { timeout: 120000 }); fs.rmSync(BASE, { recursive: true, force: true }); } else say(`kept ${BASE}`);
}
