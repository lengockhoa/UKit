// One real project driven through the shipped test runner, edit selection, slots and native loader (no test cases).
// The capture in docs/release/evidence/v5-b48-l4-speed-journey.json measures the installed release; this drive fails when the shipped code stops behaving that way.
import fs from 'node:fs';
import path from 'node:path';
import { REPO, repo, sh } from '../b27/_uve-fixture.js';

const S = path.join(REPO, 'template_project/.claude/ukit/index');
const T = (n, dep) => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\nit('${n}', () => expect(${dep}).toBeGreaterThan(0));\n`;
const small = (r) => ({ exit: r.status, verdict: r.body.verdict, counts: r.body.counts, files: Object.keys(r.body.fileResults || {}).sort(), failed: r.body.failedIds ?? [], workers: r.body.workers, rss: r.body.maxBatchRssMb ?? null, ms: r.body.durationMs, warnings: (r.body.warnings || []).map(String), batches: r.body.batches, selection: r.body.selection ?? null, plan: Object.fromEntries(Object.entries(r.body.plan?.files ?? {}).map(([k, v]) => [k, v.status])) });
const mod = (rel, body, root, env = {}) => sh(['--input-type=module', '-e', `const m = await import(${JSON.stringify(path.join(S, rel))}); const out = await (async () => { ${body} })(); process.stdout.write('\\n@@' + JSON.stringify(out)); process.exit(0);`], root, env).then((r) => JSON.parse(r.stdout.split('@@').at(-1)));

export async function speedDrive() {
  delete process.env.NODE_COMPILE_CACHE; // set when UKit's own runner runs this file; the runs below must choose their own
  const p = await repo({ 'src/leaf.js': 'export const leaf = 1;\n', 'src/shared.js': 'export const shared = 1;\n', 'src/two.js': "import { shared } from './shared.js';\nexport const two = shared + 1;\n", 'docs/guide.md': '# guide\n',
    'tests/leaf.test.js': T('leaf', 'leaf'), 'tests/shared.test.js': T('shared', 'shared'), 'tests/two.test.js': T('two', 'two') });
  const o = { cleanup: p.cleanup }; const settings = path.join(p.root, '.ukit/storage/test-batches.json'); const owner = '{\n  "batchFiles": 2,\n  "workers": 1,\n  "ownerNote": "keep"\n}\n';
  const run = async (...a) => small(await p.json(['run', ...a])); const pick = (f, root = p.root) => mod('post-edit-verify.mjs', `return m.selectTestsForEdit(process.cwd(), ${JSON.stringify(f)})`, root, { ...p.env, UKIT_POST_EDIT_SELECTION_MS: '20000' });
  const put = async (f, t) => { p.write(f, t); await p.refresh(f); };
  fs.mkdirSync(path.dirname(settings), { recursive: true }); fs.writeFileSync(settings, owner);
  o.full = await run(); o.history = fs.existsSync(path.join(p.root, '.ukit/storage/test-batches/history.json'));
  // the scope an edit needs
  o.pick = { leaf: await pick('src/leaf.js'), shared: await pick('src/shared.js'), docs: await pick('docs/guide.md') };
  // a changed input: only what depends on it runs again, the rest stays usable
  await put('src/shared.js', 'export const shared = 2;\n'); const proof = () => p.evidence().filter((e) => JSON.stringify(e.rec).includes('tests/leaf.test.js')).map((e) => e.name); const kept = proof(); const plan = async () => Object.fromEntries(Object.entries((await p.json(['plan', '--changed'])).body.plan.files).map(([k, v]) => [k.slice(6, -8), { status: v.status, key: v.key, why: v.reasons.join(' | ') }])); o.planned = await plan(); o.changed = await run('--changed'); o.same = await run('--changed'); o.leafProof = [kept, proof()]; o.plannedAfter = await plan();
  await put('src/shared.js', 'export const shared = -5;\n'); o.plannedBroken = await plan(); o.broken = await run('--changed'); o.brokenAll = await run();
  await put('src/shared.js', 'export const shared = 2;\n'); o.plannedRepaired = await plan(); o.repaired = await run('--changed');
  // the input changes between the plan and its use
  o.between = await mod('uve.mjs', `const fs = await import('node:fs'); const plan = await m.planWithUve({ root: process.cwd(), universe: ['tests/leaf.test.js', 'tests/shared.test.js', 'tests/two.test.js'], changed: ['src/shared.js'], runner: {} }); const before = m.planStillCurrent(process.cwd(), plan); fs.appendFileSync('src/shared.js', '// later\\n'); const after = m.planStillCurrent(process.cwd(), plan); return { before, after }`, p.root, p.env);
  // a proof that is incomplete is never a pass
  const okFile = { count: 1, passed: 1, failed: 0, collectionError: null, batchComplete: true, batchExit: 0 };
  o.receipt = await mod('uve.mjs', `const ok = ${JSON.stringify(okFile)}; return { full: m.reconcileReceipt(['a', 'b'], { verdict: 'PASS', fileResults: { a: ok, b: ok } }), missing: m.reconcileReceipt(['a', 'b'], { verdict: 'PASS', fileResults: { a: ok } }) }`, p.root, p.env);
  o.noTest = small(await sh([path.join(S, 'test-batches.mjs'), 'run', '--json', '--root', p.root, '--', 'tests/none.test.js'], p.root, p.env).then((r) => ({ ...r, body: JSON.parse(r.stdout) })));
  o.settingsSame = fs.readFileSync(settings, 'utf8') === owner;
  // slots: eight equal jobs at three limits
  o.slots = {}; for (const n of [1, 4, 8]) o.slots[n] = await mod('uve-slots.mjs', `const fs = await import('node:fs'); let on = 0, peak = 0, done = 0; const T0 = Date.now(); await Promise.all(Array.from({ length: 8 }, async (_, i) => { const h = await m.acquireSlot({ project: 'job-' + i, pollMs: 10, installHandlers: false, memory: () => ({ availableMb: 1e6, pressure: 'normal' }) }); peak = Math.max(peak, ++on); await new Promise((r) => setTimeout(r, 120)); on--; done++; h.release(); })); const rows = fs.readFileSync(process.env.UKIT_UVE_SLOTS_DIR + '/metrics.jsonl', 'utf8').trim().split('\\n').map(JSON.parse); return { peak, done, ms: Date.now() - T0, waited: rows.filter((r) => r.queuedMs >= 100).length, rows: rows.length }`, p.root, { ...p.env, UKIT_UVE_SLOTS_DIR: path.join(p.home, `slots-${n}`), UKIT_UVE_MAX_SLOTS: String(n) });
  o.cache = { normal: fs.existsSync(path.join(p.root, '.ukit/storage/cache/node-compile')), ...await mod('test-batches.mjs', "const v = { name: 'vitest' }; const has = (e) => 'NODE_COMPILE_CACHE' in m.compileCacheEnv({ root: '/p' }, v, e); return { off: has({ UKIT_NODE_COMPILE_CACHE: '0' }), owner: has({ NODE_COMPILE_CACHE: '/mine' }) };", p.root, p.env) };
  // capacity follows the resource that is short: critical memory holds a job back, plenty lets it in
  o.capacity = await mod('uve-slots.mjs', `const mem = (availableMb, pressure = 'normal') => () => ({ availableMb, pressure, source: 'test' }); const get = (a) => m.acquireSlot({ pollMs: 10, installHandlers: false, ...a }); const env = process.env;
    const caps = { cpu: m.maxSlots({ env: {}, cpus: 16, freeMb: 1e6 }), memory: m.maxSlots({ env: {}, cpus: 16, freeMb: 4200 }), owner: m.maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '3' }, cpus: 16, freeMb: 4200 }) };
    const first = await get({ project: 'a', memory: mem(1e6), exclusiveResources: ['db'] }); const noMemory = await get({ project: 'b', memory: mem(100), timeoutMs: 80 }); const sameResource = await get({ project: 'c', memory: mem(1e6), exclusiveResources: ['db'], timeoutMs: 80 }); const other = await get({ project: 'd', memory: mem(1e6) }); first.release(); other.release(); const critical = await get({ project: 'e', memory: mem(1e6, 'critical'), timeoutMs: 80 }); const again = await get({ project: 'b', memory: mem(1e6) }); again.release();
    const s = (h) => ({ ok: h.ok !== false, reason: h.reason ?? null }); return { caps, noMemory: s(noMemory), sameResource: s(sameResource), other: s(other), critical: s(critical), again: s(again) }`, p.root, { ...p.env, UKIT_UVE_SLOTS_DIR: path.join(p.home, 'slots-cap'), UKIT_UVE_MAX_SLOTS: '4' });
  o.watch = await mod('../runtime/shell-watch.mjs', `const lib = await import(${JSON.stringify(path.join(S, 'test-batches.mjs'))}); const row = (pid, ppid, ageMin, command) => ({ pid, ppid, uid: 1, ageMin, command }); const b = (...l) => l.map((x) => ({ peakRss: x * 1048576 })); return { shells: m.classifyShells([row(11, 1, 90, 'node /p/node_modules/.bin/vitest run'), row(12, 1, 2, 'node /p/node_modules/.bin/vitest run'), row(13, 1, 90, 'zsh -c until ! pgrep -f "npm test"; do sleep 5; done')], { staleMinutes: 30, uid: 1, selfPid: 999 }).map((x) => [x.pid, x.kind]), growing: lib.rssGrowthWarnings(b(200, 210, 600, 700)).map((x) => x.kind), steady: lib.rssGrowthWarnings(b(200, 210, 205, 220)) }`, p.root, p.env);
  // native and JavaScript: same answer, and a broken program falls back with its reason
  const bad = path.join(p.home, 'broken-native'); fs.writeFileSync(bad, '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  const index = async (env) => { const r = await sh([path.join(S, 'refresh-index.mjs'), '--root', p.root, '--force'], p.root, { ...p.env, ...env }); const f = (n) => JSON.parse(fs.readFileSync(path.join(p.root, '.cache/index', n), 'utf8')).items; return { exit: r.status, files: f('files.json').map((x) => [x.filePath, x.sha256]), symbols: f('symbols.json').map((x) => [x.filePath, x.name, x.line]) }; };
  o.index = { native: await index({}), js: await index({ UKIT_NATIVE: '0' }), broken: await index({ UKIT_NATIVE_BIN: bad }), absent: await index({ UKIT_NATIVE_BIN: path.join(p.home, 'absent') }) };
  const why = (env) => mod('lib/native.mjs', `const r = await m.nativeHashFiles(process.cwd(), ['src/leaf.js'], { maxBytes: 1e6 }); return { used: Boolean(r), status: m.getLastNativeStatus(), resolved: m.resolveNativeBackend() }`, p.root, { ...p.env, ...env });
  o.why = { off: await why({ UKIT_NATIVE: '0' }), broken: await why({ UKIT_NATIVE_BIN: bad }), absent: await why({ UKIT_NATIVE_BIN: path.join(p.home, 'absent') }) };
  fs.renameSync(path.join(p.root, '.cache/index'), path.join(p.root, '.cache/away')); o.pick.noIndex = await pick('src/leaf.js');
  return o;
}
