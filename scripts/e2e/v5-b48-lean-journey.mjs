#!/usr/bin/env node
// Repo-only: the comparison that docs/release/evidence/v5-b48-l4-lean-contract.json asks for, recorded as raw
// observations (tests/trace/b48/l4-lean-*.test.js judge them). Every arm is `npm pack` of a tree made from git, installed
// with npm into its own prefix, HOME and CODEX_HOME, and driven through its installed files.
// Usage: node scripts/e2e/v5-b48-lean-journey.mjs --out <json> [--only variants,guard,...] [--reps 9]
import { spawn, spawnSync } from 'node:child_process';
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
const HEAD = gitR('log', '--format=%H', '-1', '--diff-filter=D', '--', 'template_project/.claude/ukit/runtime/handoff-queue.mjs'); // the lean change itself, so nothing that was merged later is measured with it
function tree(name, sha) { const d = path.join(BASE, name); fs.mkdirSync(d); const r = spawnSync('sh', ['-c', 'git archive "$2" | tar -x -C "$1"', 'sh', d, sha], { cwd: REPO, timeout: 170000 }); if (r.status !== 0) throw new Error(`archive ${sha}`); return d; }
/** Pack a tree and install the tarball with npm into a world of its own. */
function installed(name, dir, unpack = false) {
  const w = mkWorld(BASE, name); if (process.env.npm_config_cache) w.cache = process.env.npm_config_cache; w.extra = { npm_config_prefer_offline: 'true' };
  const packs = path.join(w.root, 'packs'); fs.mkdirSync(packs); const info = JSON.parse(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: dir, env: envFor(w) }).stdout)[0];
  const tgz = path.join(packs, info.filename.replace('@', '').replace('/', '-')); const lay = () => { const pkg = path.join(w.prefix, 'lib/node_modules/@ngockhoale/ukit'); fs.mkdirSync(pkg, { recursive: true }); const t = sh('tar', ['-xzf', tgz, '--strip-components', '1', '-C', pkg], { env: envFor(w) }); fs.cpSync(fs.realpathSync(path.join(REPO, 'node_modules/yaml')), path.join(pkg, 'node_modules/yaml'), { recursive: true }); fs.mkdirSync(path.join(w.prefix, 'bin'), { recursive: true }); fs.symlinkSync(path.join(pkg, readJson(path.join(pkg, 'package.json')).bin.ukit), path.join(w.prefix, 'bin/ukit')); return t; };
  const r = unpack ? lay() : sh('npm', ['install', '-g', tgz], { env: envFor(w) }); if (r.exit !== 0) throw new Error(`npm install ${name}: ${cap(r.out)}`);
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

// ---- the same faults put into the code before and after the change, and the case ids that notice them
const NODE_TESTS = ['claimCycleFencing', 'queueLifecycleAcceptance', 'queueLifecycleRepro', 'scopeQueueRuntime'].map((x) => `tests/handoff/${x}.test.mjs`);
const HOOK_TESTS = ['', '.prune', '.reset', '.verification'].map((x) => `tests/hooks/autoPermissionHooks${x}.test.js`); const VITEST = [...HOOK_TESTS, 'tests/mission/w106AcceptedScope.test.js', 'tests/mission/w106RecoveryIdentity.test.js'];
const FAULTS = [
  { id: 'done-not-delivered', file: 'template_project/.claude/ukit/runtime/stop-coordinator.mjs', old: "if (st === 'done') return 'delivered';", now: "if (st === 'done') return 'unresolved';" },
  { id: 'deny-tokens-dropped', file: 'template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs', old: '.split(/\\s+/).filter(Boolean),', now: '.split(/\\s+/).filter(() => false),' },
  { id: 'prune-cutoff', file: 'template_project/.claude/hooks/auto-prune-bash.sh', old: 'const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;', now: 'const cutoff = 0;' },
  { id: 'verification-guard-silent', file: 'template_project/.claude/ukit/runtime/verification-guard-core.mjs', old: 'if (!command) {\n    return', now: 'if (command) {\n    return' },
  { id: 'reset-keeps-rules', file: 'template_project/.claude/ukit/index/reset-auto-permissions.mjs', old: 'const meta = managedRules[rule];', now: 'const meta = undefined;' },
];
function cases(dir, label) {
  const env = { ...envFor({ prefix: path.join(BASE, 'none'), home: path.join(BASE, 'guard-home'), cache: path.join(BASE, 'c'), tmp: BASE, extra: {} }) }; fs.mkdirSync(path.join(BASE, 'guard-home'), { recursive: true }); const o = {};
  const n = sh('node', ['--test', '--test-reporter=tap', ...NODE_TESTS], { cwd: dir, env }); for (const m of n.stdout.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)) { const id = `node > ${m[2]}`; (o[id] ??= []).push(m[1] === 'ok' ? 'passed' : 'failed'); }
  const rep = path.join(BASE, `rep-${label}.json`); const v = sh('npx', ['vitest', 'run', '--maxWorkers=2', '--reporter=json', `--outputFile=${rep}`, ...VITEST], { cwd: dir, env }); for (const f of readJson(rep)?.testResults || []) for (const a of f.assertionResults) (o[`${path.relative(fs.realpathSync(dir), f.name)} > ${a.fullName}`] ??= []).push(a.status);
  return { cases: o, ms: { node: n.ms, vitest: v.ms } };
}
function guardScenario() {
  const o = { before: FROM, after: HEAD, files: [...NODE_TESTS, ...VITEST], arms: {}, faults: {} }; const dirs = { before: tree('g-before', FROM), after: tree('g-after', HEAD) };
  for (const [k, d] of Object.entries(dirs)) { fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(d, 'node_modules')); const lines = [...HOOK_TESTS, 'tests/hooks/_autoPermissionHarness.js', ...NODE_TESTS].reduce((x, f) => x + readText(path.join(d, f)).split('\n').length - 1, 0); o.arms[k] = { lines, ...cases(d, k) }; say(`guard ${k}: ${Object.keys(o.arms[k].cases).length} cases`); }
  for (const f of FAULTS) { o.faults[f.id] = { file: f.file }; for (const [k, d] of Object.entries(dirs)) { const p = path.join(d, f.file); const good = readText(p); if (good.split(f.old).length !== 2) throw new Error(`fault ${f.id} does not apply in ${k}`); fs.writeFileSync(p, good.replace(f.old, () => f.now)); const r = cases(d, `${f.id}-${k}`); fs.writeFileSync(p, good); const total = Object.keys(r.cases).length; o.faults[f.id][k] = { cases: total, failed: Object.keys(r.cases).filter((c) => r.cases[c].includes('failed')).sort() }; say(`fault ${f.id} ${k}: ${o.faults[f.id][k].failed.length}/${total}`); } }
  o.timing = { load: [load()], totalMs: { before: [], after: [] } }; for (let i = 0; i < 3; i++) for (const k of i % 2 ? ['after', 'before'] : ['before', 'after']) { const r = cases(dirs[k], `t${i}-${k}`); if (Object.values(r.cases).flat().includes('failed')) throw new Error(`timed verifier run failed in ${k}`); o.timing.totalMs[k].push(r.ms.node + r.ms.vitest); } o.timing.load.push(load());
  return o;
}

// ---- the narrow index case of nativeStrip.test.js, before and after its sources moved into the native parity suite
const PTESTS = ['tests/native/nativeStrip.test.js', 'tests/native/nativeAdoptionParity.test.js']; const NLIB = 'template_project/.claude/ukit/index/lib/native.mjs'; const SET = "out.set(file.path, file.stripped);";
const PFAULTS = { 'answers-shifted-between-files': 'out.set(relPaths[(i + 1) % relPaths.length], file.stripped);', 'answers-cut-in-half': 'out.set(file.path, file.stripped.slice(0, file.stripped.length >> 1));', 'imports-lost': "out.set(file.path, file.stripped.replace(/import|require/g, ''));", 'comment-kept': "out.set(file.path, `${file.stripped}\nimport ghost from './b.js';\n`);" };
function parityScenario() {
  const AFTER = gitR('log', '--format=%H', '-1', '--diff-filter=A', '--', 'tests/native/helpers/stripSamples.js'); const BEFORE = gitR('rev-parse', `${AFTER}^`); const o = { before: BEFORE, after: AFTER, files: PTESTS, arms: {}, faults: {}, timing: { load: [load()], ms: { before: [], after: [] } } }; const dirs = { before: tree('p-before', BEFORE), after: tree('p-after', AFTER) };
  const run = (k, label) => { const rep = path.join(BASE, `p-${label}.json`); const env = envFor({ prefix: path.join(BASE, 'none'), home: path.join(BASE, 'guard-home'), cache: path.join(BASE, 'c'), tmp: BASE, extra: {} }); const v = sh('npx', ['vitest', 'run', '--maxWorkers=1', '--reporter=json', `--outputFile=${rep}`, ...PTESTS], { cwd: dirs[k], env }); const c = (readJson(rep)?.testResults || []).flatMap((f) => f.assertionResults.map((a) => ({ id: `${path.basename(f.name)} > ${a.fullName}`, status: a.status, ms: Math.round(a.duration ?? 0) }))); return { ms: v.ms, cases: c }; };
  fs.mkdirSync(path.join(BASE, 'guard-home'), { recursive: true }); for (const [k, d] of Object.entries(dirs)) { fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(d, 'node_modules')); o.arms[k] = run(k, k); say(`parity ${k}: ${o.arms[k].cases.length}`); }
  for (const [id, now] of Object.entries(PFAULTS)) { o.faults[id] = {}; for (const [k, d] of Object.entries(dirs)) { const f = path.join(d, NLIB); const good = readText(f); if (good.split(SET).length !== 2) throw new Error(`fault ${id} does not apply in ${k}`); fs.writeFileSync(f, good.replace(SET, () => now)); const r = run(k, `${k}-${id}`); fs.writeFileSync(f, good); o.faults[id][k] = r.cases.filter((c) => c.status === 'failed').map((c) => c.id); } say(`fault ${id} ${o.faults[id].before.length}/${o.faults[id].after.length}`); }
  for (let i = 0; i < 5; i++) for (const k of i % 2 ? ['after', 'before'] : ['before', 'after']) { const r = run(k, `t${i}-${k}`); if (r.cases.some((c) => c.status === 'failed')) throw new Error('timed parity run failed'); o.timing.ms[k].push(r.cases.reduce((a, c) => a + c.ms, 0)); } o.timing.load.push(load()); return o;
}

let WORLDS; const worlds = () => (WORLDS ??= { base: installed('u-base', tree('t-base', FROM)), cand: installed('u-cand', tree('t-cand', HEAD)) });
const packOf = (w) => { const { tgz, ...x } = w.pack; return x; };
/** A project installed from the base package, with owner edits and work in progress, then updated by the candidate. */
function updateScenario() {
  const W = worlds(); const p = project(W.base, 'work'); const RT = path.join(p, '.claude/ukit/runtime'); const o = { packs: { base: packOf(W.base), cand: packOf(W.cand) } };
  const cfg = path.join(p, '.ukit/storage/config.json'); fs.writeFileSync(cfg, JSON.stringify({ ...readJson(cfg), ownerKey: 'mine' }, null, 2)); const st = path.join(p, '.claude/settings.json'); const s = readJson(st); s.permissions = { ...s.permissions, deny: [...(s.permissions?.deny || []), 'Bash(owner-tool:*)'] }; fs.writeFileSync(st, JSON.stringify(s, null, 2)); fs.appendFileSync(path.join(p, 'CLAUDE.md'), '\n## Owner rule\nInvoices stay in cents.\n'); fs.mkdirSync(path.join(p, '.claude/skills/owner'), { recursive: true }); fs.writeFileSync(path.join(p, '.claude/skills/owner/SKILL.md'), '---\nname: owner\ndescription: mine\n---\nkeep\n'); fs.writeFileSync(path.join(p, 'notes.txt'), 'owner\n');
  putAll(p, { ...STATES.superseded.files, 'INDEX.md': RUNS.open.index, 'RUN.md': RUNS.open.run, 'tasks/TASK-001.md': '# TASK-001\n- Status: ready\n' }); hook(W.base, p, 'UserPromptSubmit', '', { session_id: 'upd', prompt: 'Fix add in a.js so that it also accepts numeric strings.' });
  const seen = (w) => { const q = queueStatus(w, p, []); const r = ukit(w, p, ['mission', '--session', 'upd', 'status']); return { queue: { exit: q.exit, sha: sha256(q.out.split(p).join('<P>')) }, missionExit: r.exit, mission: (r.out.match(/M-[\w-]+/) || [null])[0], definitions: definitions(p, ['classifyTaskStatus', 'parseRunCursor', 'classifyQueuedBlueprints']), retired: exists(path.join(RT, 'handoff-queue.mjs')), ownerKey: readJson(cfg)?.ownerKey ?? null, deny: Boolean(readJson(st)?.permissions?.deny?.includes('Bash(owner-tool:*)')), permissionsSha: sha256(JSON.stringify(readJson(st)?.permissions ?? null)), ownerRule: readText(path.join(p, 'CLAUDE.md')).includes('Invoices stay in cents.'), ownerSkill: exists(path.join(p, '.claude/skills/owner/SKILL.md')), notes: readText(path.join(p, 'notes.txt')), runSha: sha256(readText(path.join(p, 'docs/AI_HANDOFF/RUN.md'))) }; };
  o.before = seen(W.base); const w2 = { ...W.cand, home: W.base.home }; const r = ukit(w2, p, ['install']); o.update = { command: 'ukit install (package of the candidate)', exit: r.exit, ms: r.ms, out: cap(r.out, 500) }; o.after = seen(w2); const again = ukit(w2, p, ['install']); o.again = { exit: again.exit, ...seen(w2) };
  o.fresh = { definitions: definitions(project(W.cand, 'fresh'), ['classifyTaskStatus', 'parseRunCursor', 'classifyQueuedBlueprints']) }; return o;
}

/** Alternating trials with and without a compile cache; the installed decision function judges them. */
async function cachingScenario() {
  const W = worlds(); const p = project(W.cand, 'cache'); const src = path.join(BASE, 't-cand'); const nm = path.join(src, 'node_modules'); if (!exists(nm)) fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), nm); const gs = (...x) => { const r = sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', '-c', 'core.hooksPath=/dev/null', ...x], { cwd: src, env: envFor(W.cand) }); if (r.exit !== 0) throw new Error(cap(r.out)); };
  // the audit of a normal change looks at the changed test files; a whole-repository audit imports every test and takes minutes per sample
  if (!exists(path.join(src, '.git'))) { gs('init', '-q'); gs('add', '-A'); gs('commit', '-qm', 'tree'); for (const f of HOOK_TESTS) fs.appendFileSync(path.join(src, f), '\n'); }
  const TB = path.join(p, '.claude/ukit/index/test-batches.mjs'); const env = envFor(W.cand, { CLAUDE_PROJECT_DIR: src }); const dir = path.join(BASE, 'ncc');
  const parity = path.join(BASE, 'parity.mjs'); fs.writeFileSync(parity, `import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';const [a,b]=process.argv.slice(2);let n=0;const bad=[];const h=(f)=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='node_modules')continue;const f=path.join(d,e.name);if(e.isDirectory())w(f);else{n+=1;const r=path.relative(b,f);if(!fs.existsSync(path.join(a,r))||h(path.join(a,r))!==h(f))bad.push(r)}}})(b);console.log(JSON.stringify({files:n,differ:bad}));process.exit(bad.length?1:0)`);
  const HT = [...HOOK_TESTS.slice(1, 3), 'tests/mission/w106RecoveryIdentity.test.js', 'tests/mission/w106AcceptedScope.test.js']; const pkgDir = path.join(W.cand.prefix, 'lib/node_modules/@ngockhoale/ukit');
  const verdict = (r) => { const j = (() => { try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))); } catch { return null; } })(); return j ? { verdict: j.verdict ?? null, counts: j.counts ?? null, files: j.files ?? j.inventory?.files ?? null, differ: j.differ ?? null, overBudget: j.overBudget?.length ?? null } : { text: sha256(r.out.replace(/\d+(\.\d+)? ?m?s\b/g, 'T')) }; };
  const STEPS = {
    characterization: { command: `node .claude/ukit/index/test-batches.mjs run --json -- ${HT.join(' ')}`, args: [TB, 'run', '--root', src, '--json', '--', ...HT], off: { UKIT_NODE_COMPILE_CACHE: '0' }, on: {} },
    audit: { command: 'node .claude/ukit/index/test-batches.mjs audit --changed --json', args: [TB, 'audit', '--changed', '--root', src, '--json'], off: {}, on: { NODE_COMPILE_CACHE: dir } },
    packaged: { command: 'node parity.mjs <tree> <installed package>', args: [parity, src, pkgDir], off: {}, on: { NODE_COMPILE_CACHE: dir } },
  };
  const { benchReuseDecision } = await import(TB); const o = {}; const N = Math.max(3, Number(opt('--cache-reps') || 5));
  for (const [k, s] of Object.entries(STEPS)) { const run = (m) => { const r = sh('node', s.args, { cwd: src, env: { ...env, ...s[m] } }); return { ms: r.ms, exit: r.exit, result: verdict(r) }; }; run('off'); run('on'); const t = { off: [], on: [] }; const l = [load()]; for (let i = 0; i < N; i++) for (const m of i % 2 ? ['on', 'off'] : ['off', 'on']) t[m].push(run(m)); l.push(load()); const id = (x) => JSON.stringify([x.exit, x.result]); const diff = t.on.filter((x) => id(x) !== id(t.off[0])).map((x) => id(x)); o[k] = { command: s.command, load: l, samples: t, decision: benchReuseDecision({ batchMs: t.off.map((x) => x.ms), reuseMs: t.on.map((x) => x.ms), orderDiffs: { reuseVsFresh: diff, reuseForwardVsReversed: [] }, batchCode: t.off[0].exit, reuseCodes: t.on.map((x) => x.exit) }) }; say(`${k} ${JSON.stringify(o[k].decision)}`); }
  return o;
}

// ---- one ordinary task through the installed entry points, once per package and repetition
const TASK = 'Fix round2 in src/round.js: round2(1.005) must return 1.01. Keep the output of src/format.js the same.';
const BAD = 'export const round2 = (n) => Math.round(n * 100) / 100;\n'; const WRONG = 'export const round2 = (n) => Math.ceil(n * 100) / 100;\n'; const GOOD = 'export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;\n';
const FILES = { 'package.json': '{"name":"money","version":"1.0.0","type":"module","scripts":{"test":"node --test tests/round.test.mjs"}}\n', 'src/round.js': BAD, 'src/format.js': "import { round2 } from './round.js';\nexport const format = (n) => `${round2(n).toFixed(2)} EUR`;\n", 'src/invoice.js': "import { round2 } from './round.js';\nexport const total = (rows) => round2(rows.reduce((a, b) => a + b, 0));\n", 'tests/round.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { round2 } from '../src/round.js';\nimport { format } from '../src/format.js';\ntest('half cents go up', () => assert.equal(round2(1.005), 1.01));\ntest('format stays', () => { assert.equal(format(2), '2.00 EUR'); assert.equal(format(2.331), '2.33 EUR'); });\n" };
function journeyOnce(w, arm, i) {
  const p = mkProject(w, `j${i}`); for (const [f, t] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); fs.writeFileSync(path.join(p, f), t); } const g = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: envFor(w) }); g('add', '-A'); g('commit', '-qm', 'app'); const S = `j-${arm}-${i}`; const T = []; const T0 = Date.now(); const L0 = load();
  const step = (id, f) => { const t = Date.now(); const r = f(); T.push({ id, ms: Date.now() - t, ...(r && typeof r === 'object' ? r : { value: r }) }); return r; }; const m = (...a) => { const r = ukit(w, p, ['mission', '--session', S, ...a]); return { exit: r.exit, out: cap(r.out, 700) }; }; const close = (...a) => { const r = ukit(w, p, ['mission', '--session', S, 'close-check', '--json', ...a]); try { const c = JSON.parse(r.stdout); return { exit: r.exit, verdict: c.verdict, satisfied: c.requirements.satisfied, total: c.requirements.total, goalClosed: c.goalClosed, items: c.items.slice(0, 6) }; } catch { return { exit: r.exit, text: cap(r.out, 300) }; } };
  const edit = (rel, text) => { const f = path.join(p, rel); const old = readText(f); const pl = { session_id: S, tool_use_id: `e-${sha256(text).slice(0, 6)}`, tool_input: { file_path: f, old_string: old, new_string: text } }; const pre = hook(w, p, 'PreToolUse', 'Edit', pl); const denied = pre.filter((h) => h.decision === 'deny' || h.decision === 'block' || h.exit === 2).map((h) => cap(h.out, 420)); if (!denied.length) { fs.writeFileSync(f, text); hook(w, p, 'PostToolUse', 'Edit', { ...pl, tool_response: { success: true } }); } return { denied, bytesChanged: readText(f) !== old }; };
  step('launch', () => { const r = ukit(w, p, ['install']); return { exit: r.exit }; }); g('add', '-A'); g('commit', '-qm', 'ukit'); const kept = {}; for (const f of ['.claude/settings.json', '.ukit/storage/config.json']) kept[f] = sha256(readText(path.join(p, f)));
  step('inventory-build', () => ({ exit: sh('node', ['.claude/ukit/index/refresh-index.mjs'], { cwd: p, env: envFor(w) }).exit })); step('inventory-query', () => { const r = sh('node', ['.claude/ukit/index/query-index.mjs', 'round2'], { cwd: p, env: envFor(w) }); return { exit: r.exit, callers: ['src/format.js', 'src/invoice.js', 'src/round.js', 'tests/round.test.mjs'].filter((f) => r.out.includes(f)) }; });
  step('binding', () => { const h = hook(w, p, 'UserPromptSubmit', '', { session_id: S, prompt: TASK }); const a = readJson(path.join(p, '.ukit/storage/mission/active.json')); const id = a?.sessions?.[S]?.missionId ?? null; const dir = path.join(p, '.ukit/storage/mission', id || 'none'); const raw = walk(dir).filter((f) => /journal[^/]*\.jsonl$/.test(f)).map(readText).join('\n'); return { exits: h.map((x) => x.exit), mission: id, promptStored: raw.includes('round2(1.005) must return 1.01') }; });
  step('close-before-work', () => close());
  // another task owns src/invoice.js while a fullstack run is in its implement phase
  putAll(p, { 'INDEX.md': `# Handoff Task Index\n\n${H8}${row('TASK-001', 'in_progress')}${row('TASK-002', 'ready')}`, 'RUN.md': 'Command: handoff-fullstack\nGoal: all\nPhase: I2\n', 'tasks/TASK-001.md': '# TASK-001\n- Status: in_progress\n- Files: src/invoice.js\n', 'tasks/TASK-002.md': '# TASK-002\n- Status: ready\n- Files: src/round.js\n' }); const claim = (id, own) => { const r = sh('node', ['.claude/ukit/runtime/resumable-run.mjs', 'claim', '.', id, '--owner', own], { cwd: p, env: envFor(w) }); return { exit: r.exit, out: cap(r.out, 200) }; };
  step('dispatch', () => ({ start: m('dispatch', 'start', 'd1', 'list the callers of round2'), end: m('dispatch', 'end', 'd1', 'completed') }));
  step('claim-other', () => claim('TASK-001', 'main:other-session')); step('denied-edit', () => edit('src/invoice.js', `${FILES['src/invoice.js']}// changed\n`)); step('claim-own', () => claim('TASK-002', `main:${S}`)); step('claim-taken', () => claim('TASK-001', `main:${S}`));
  step('alternative-edit', () => edit('src/round.js', WRONG)); step('verify-failing', () => m('verify', 'all', 'test', 'npm test', '--run')); step('close-after-failure', () => close()); step('rework-edit', () => edit('src/round.js', GOOD)); step('verify', () => m('verify', 'all', 'test', 'npm test', '--run'));
  const c = spawn(process.execPath, ['-e', 'setTimeout(()=>{},600000)'], { stdio: 'ignore' }); step('job-start', () => m('job', 'start', 'job-1', 'node worker.js', '--pid', String(c.pid))); step('close-while-job-runs', () => close('--close')); step('independent-work', () => { const r = sh('node', ['.claude/ukit/index/query-index.mjs', 'format'], { cwd: p, env: envFor(w) }); return { exit: r.exit }; }); step('job-end', () => { c.kill('SIGKILL'); return m('job', 'end', 'job-1', 'completed'); });
  step('review', () => { const d = g('diff', '--name-only', 'HEAD', '--', '.', ':!docs', ':!.ukit', ':!.claude', ':!.cache').stdout.split('\n').filter(Boolean); const ck = g('diff', '--check', 'HEAD', '--', 'src'); return { kind: 'scope and whitespace check of the diff, no model', files: d, exit: ck.exit }; }); step('integration', () => { g('add', 'src'); const r = g('commit', '-qm', 'fix round2'); return { exit: r.exit }; }); step('final-check', () => m('verify', 'all', 'test', 'npm test', '--run')); step('close', () => close('--close'));
  const metrics = (() => { try { return JSON.parse(ukit(w, p, ['mission', '--session', S, 'metrics', '--json', '--replay']).stdout); } catch { return null; } })();
  return { arm, i, load: [L0, load()], wallMs: Date.now() - T0, steps: T, metrics, stateKept: Object.entries(kept).every(([f, h]) => sha256(readText(path.join(p, f))) === h), kept: Object.keys(kept), p };
}
function journeyScenario() {
  const W = worlds(); const o = { task: TASK, mode: 'replay: hook payloads of the host and installed commands, no model', packs: { base: packOf(W.base), cand: packOf(W.cand) }, runs: [] }; const n = Number(opt('--journey-reps') || 3); for (let i = 0; i < n; i++) for (const a of i % 2 ? ['cand', 'base'] : ['base', 'cand']) { say(`journey ${i} ${a}`); o.runs.push(journeyOnce(W[a], a, i)); }
  const last = (a) => o.runs.filter((r) => r.arm === a).at(-1); const c = last('cand'); const files = ['base', 'cand'].map((a) => { const f = path.join(c.p, `${a}.json`); fs.writeFileSync(f, JSON.stringify(last(a).metrics)); return f; }); const r = ukit(W.cand, c.p, ['mission', 'metrics', '--compare', ...files, '--json']); try { o.compare = JSON.parse(r.stdout); } catch { o.compare = { text: cap(r.out) }; } const bad = path.join(c.p, 'other.json'); fs.writeFileSync(bad, JSON.stringify({ ...last('base').metrics, completion: { closed: false }, requirements: 9 })); try { o.compareOther = JSON.parse(ukit(W.cand, c.p, ['mission', 'metrics', '--compare', bad, files[1], '--json']).stdout); } catch { o.compareOther = null; }
  for (const x of o.runs) delete x.p; return o;
}

/** This checkout as it is now (used by the test): the same task once, the six queue states, the two Stop answers and one definition of each function. No timing claim. */
function nowScenario() {
  const w = installed('now', REPO, true); const run = journeyOnce(w, 'now', 0); delete run.p; const p = project(w, 'q');
  return { packs: { now: packOf(w) }, run, ...answers(w, p), definitions: definitions(p, ['classifyTaskStatus', 'parseRunCursor', 'classifyQueuedBlueprints']) };
}

const all = { now: nowScenario,  variants: variantsScenario, guard: guardScenario, parity: parityScenario, update: updateScenario, caching: cachingScenario, journey: journeyScenario };
try {
  rec.head = HEAD; rec.contract = { path: CONTRACT, commit: FROM, sha256: sha256(gitR('show', `${FROM}:${CONTRACT}`)) }; rec.host = { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length, load: load(), note: 'the machine runs other work at the same time' };
  for (const k of (opt('--only') || Object.keys(all).filter((k) => k !== 'now').join(',')).split(',')) { say(k); try { rec.scenarios[k] = { startedAt: new Date().toISOString(), ...await all[k]() }; } catch (e) { rec.scenarios[k] = { harnessError: cap(e?.stack || e, 1500) }; say(`${k}: ${cap(e?.stack, 700)}`); process.exitCode = 1; } }
} finally {
  rec.finishedAt = new Date().toISOString(); const text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>'); const red = redactEvidence(text); const s = typeof red === 'string' ? red : JSON.stringify(red, null, 1); if (OUT) fs.writeFileSync(OUT, `${s}\n`); else console.log(s);
  if (!argv.includes('--keep')) { spawnSync('find', [BASE, '-name', 'node_modules', '-type', 'l', '-delete'], { timeout: 120000 }); fs.rmSync(BASE, { recursive: true, force: true }); } else say(`kept ${BASE}`);
}
