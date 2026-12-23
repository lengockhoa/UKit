// Lane 2: the kept dependency graph. A plan made from the parts a change reaches has to be the plan made from the whole lists,
// after any sequence of changes, and whatever happened to the stored parts in between.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getNativeCapabilities } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { KEPT_RULE, buildGraph, commitImpactCheckpoint, evaluateGate, loadIndex, planWithUve, recordEnvironment } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { keepGraph } from '../../../template_project/.claude/ukit/index/uve-graph-store.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const REFRESH = fileURLToPath(new URL('../../../template_project/.claude/ukit/index/refresh-index.mjs', import.meta.url));
const BIN = resolveHostBinary(); const able = (await getNativeCapabilities({ env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' } })).includes('select');
const NAMES = ['HOME', 'USERPROFILE', 'UKIT_NATIVE', 'UKIT_NATIVE_BIN']; const had = Object.fromEntries(NAMES.map((k) => [k, process.env[k]])); const rule = { ...KEPT_RULE }; let base;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-kept-')); Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' }); fs.mkdirSync(path.join(base, 'home')); });
afterAll(() => { Object.assign(KEPT_RULE, rule); for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(base, { recursive: true, force: true }); });

const RUNNER = { name: 'vitest', version: '3.0.0' }; const random = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const PARTS = (p) => path.join(p.root, '.ukit', 'storage', 'uve', 'graph'); const headOf = (p) => JSON.parse(fs.readFileSync(path.join(PARTS(p), 'head.json'), 'utf8'));
/** A project of modules that import each other in every way the resolver knows, and one test for most of them. */
async function project(name, seed, modules = 24) {
  const root = path.join(base, name); const rnd = random(seed); const p = { root, rnd, n: modules };
  p.write = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  p.files = () => fs.readdirSync(root, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => /^(src|tests)\/.*\.\w+$/.test(f)).sort();
  p.sources = () => p.files().filter((f) => f.startsWith('src/')); p.tests = () => p.files().filter((f) => f.endsWith('.test.js')); p.any = (list) => list[Math.floor(rnd() * list.length)];
  p.spec = (from, to) => { let s = path.posix.relative(path.posix.dirname(from), to); if (!s.startsWith('.')) s = `./${s}`; const way = rnd(); return way < 0.5 ? s : way < 0.7 && /\/index\.\w+$/.test(s) ? s.replace(/\/index\.\w+$/, rnd() < 0.5 ? '' : '/') : s.replace(/\.(js|mjs|ts)$/, ''); };
  p.module = (f, targets) => p.write(f, `${targets.map((t, i) => (p.rnd() < 0.05 ? `const m${i} = await import('${p.spec(f, t)}');` : `import * as m${i} from '${p.spec(f, t)}';`)).join('\n')}\nexport const v${Math.floor(rnd() * 1e6)} = 1;\n`);
  p.test = (f, targets) => p.write(f, `import { it } from 'vitest';\n${targets.map((t, i) => `import * as m${i} from '${p.spec(f, t)}';`).join('\n')}\nit('holds', () => {});\n`);
  p.refresh = () => { const r = spawnSync(process.execPath, [REFRESH, '--root', root], { encoding: 'utf8', timeout: 60_000 }); if (r.status) throw new Error(r.stderr); };
  p.write('package.json', '{"type":"module"}\n'); p.write('yarn.lock', 'a@1\n'); p.write('vitest.config.js', 'export default {};\n'); p.write('.gitignore', '.ukit\n.cache\n');
  for (let i = 0; i < modules; i += 1) { const list = p.sources(); p.module(`src/z${i % 4}/m${i}${i % 6 === 5 ? '/index' : ''}.${['js', 'mjs', 'ts'][i % 3]}`, i ? [p.any(list), p.any(list)].slice(0, i % 3) : []); }
  p.sources().forEach((f, i) => { if (i % 4) p.test(`tests/t${i}.test.js`, [f]); });
  const git = (...a) => spawnSync('git', a, { cwd: root, timeout: 60_000 }); git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
  p.refresh(); writeShadow(root, goodResults()); await evaluateGate(root, { nativeProbe: async () => true }); return p;
}
const ask = (p, changed, kept) => { KEPT_RULE.minImports = kept ? 0 : Infinity; return planWithUve({ root: p.root, universe: p.tests(), changed, runner: RUNNER }); };
const seen = (plan) => ({ forcedAll: plan.forcedAll ?? null, counts: plan.counts, files: Object.fromEntries(Object.entries(plan.files).map(([f, r]) => [f, { status: r.status, reasons: r.reasons, key: r.status === 'unaffected' ? null : r.key }])) });
/** Both forms of the question; the kept one has to have been used and to agree. */
async function agree(p, changed, note) {
  const kept = await ask(p, changed, true); const whole = await ask(p, changed, false);
  if (!kept.asked) expect(whole.asked, note).toBe(undefined); // the change is one that runs everything: nothing is asked
  else expect(typeof kept.asked.shardsRead, `${note}: the kept graph was used`).toBe('number');
  expect(whole.asked?.shardsRead ?? null, note).toBe(null);
  expect(seen(kept), note).toEqual(seen(whole)); return kept;
}
/** Everything passed: files left without what they import get other text first, as somebody who removed a file does. */
async function settle(p) {
  for (let broken; (broken = [...buildGraph(p.root, loadIndex(p.root)).unresolved.keys()]).length; p.refresh()) for (const f of broken) (f.startsWith('tests/') ? p.test : p.module)(f, [p.any(p.sources().filter((s) => !broken.includes(s)))]);
  const plan = await ask(p, [], true); if (!recordEnvironment(p.root, p.tests(), { runner: RUNNER })) throw new Error('no environment record'); const c = await commitImpactCheckpoint(plan); if (!c.committed) throw new Error(JSON.stringify(c));
}

const STEPS = {
  edit: (p) => { const f = p.any(p.sources()); p.module(f, [p.any(p.sources()), p.any(p.sources())].filter((t) => t !== f)); return [f]; },
  text: (p) => { const f = p.any(p.sources()); fs.appendFileSync(path.join(p.root, f), '// note\n'); return [f]; },
  add: (p) => { const f = `src/z${Math.floor(p.rnd() * 4)}/m${p.n += 1}.js`; p.module(f, [p.any(p.sources())]); const t = `tests/n${p.n}.test.js`; p.test(t, [f]); return [f, t]; },
  // A file that takes over the place of another one: `./x` meant x/index.ts and means x.js from now on.
  shadow: (p) => { const f = p.any(p.sources().filter((s) => /\/index\.\w+$/.test(s))); const n = f.replace(/\/index\.\w+$/, '.js'); p.module(n, []); return [n]; },
  remove: (p) => { const f = p.any(p.sources()); fs.rmSync(path.join(p.root, f)); return [f]; },
  rename: (p) => { const f = p.any(p.sources()); const to = `src/moved/r${p.n += 1}.js`; p.write(to, fs.readFileSync(path.join(p.root, f), 'utf8')); fs.rmSync(path.join(p.root, f)); return [f, to]; },
  config: (p) => { p.write('vitest.config.js', `export default { a: ${p.n += 1} };\n`); return ['vitest.config.js']; },
};

describe.skipIf(!able)('the kept dependency graph', () => {
  it.each([11, 12, 13])('UVE:586 UVE:587 random changes (seed %i): the plan from the kept graph is the plan from the whole lists, and the parts are those built from nothing', async (seed) => {
    const p = await project(`r${seed}`, seed); await settle(p); const seenStatus = new Set(); let asked = 0; let changed = []; const names = Object.keys(STEPS);
    for (let i = 0; i < 14; i += 1) {
      const step = i < names.length ? names[i] : p.any(names); if (step === 'shadow' && !p.sources().some((s) => /\/index\.\w+$/.test(s))) continue;
      changed = [...new Set([...changed, ...STEPS[step](p)])]; p.refresh();
      const plan = await agree(p, changed, `${step} ${changed}`); asked += plan.asked ? 1 : 0; for (const r of Object.values(plan.files)) seenStatus.add(r.status);
      const { shards, dynamic, spawn } = keepGraph(PARTS(p), loadIndex(p.root)); const fresh = keepGraph(path.join(base, `fresh-${seed}-${i}`), loadIndex(p.root)); expect({ shards, dynamic, spawn }, step).toEqual({ shards: fresh.shards, dynamic: fresh.dynamic, spawn: fresh.spawn });
      if (i % 2) { await settle(p); changed = []; }
    }
    expect(asked).toBeGreaterThanOrEqual(6); expect([...seenStatus].sort()).toEqual(expect.arrayContaining(['required', 'unaffected']));
  }, 170_000);

  it('UVE:586 one changed file rewrites only the parts that name it, and an unchanged index rewrites none', async () => {
    const p = await project('partial', 5, 60); await settle(p); const before = headOf(p); const index = () => loadIndex(p.root);
    expect(keepGraph(PARTS(p), index())).toMatchObject({ wrote: 0, files: 0 });
    const f = p.sources()[7]; fs.appendFileSync(path.join(p.root, f), "import './added-nowhere.js';\n"); p.refresh(); const now = keepGraph(PARTS(p), index());
    expect(now.files).toBe(1); expect(now.wrote).toBeGreaterThan(0); expect(now.wrote).toBeLessThanOrEqual(2); expect(now.shards.filter((s, i) => s !== before.shards[i])).toHaveLength(now.wrote);
  }, 60_000);

  it('UVE:586 a torn part, a torn head, an older version, a missing part and the graph of another project are built again; none of them changes the plan', async () => {
    const p = await project('torn', 7); await settle(p); const other = await project('other', 8); await settle(other); const f = p.sources()[2]; fs.appendFileSync(path.join(p.root, f), '// e\n'); p.refresh(); const good = seen(await agree(p, [f], 'start')); const want = headOf(p).shards;
    const parts = () => fs.readdirSync(PARTS(p)).filter((n) => n !== 'head.json').map((n) => path.join(PARTS(p), n)); const head = path.join(PARTS(p), 'head.json');
    const harm = {
      'a part cut in half': () => { for (const n of parts()) fs.truncateSync(n, Math.floor(fs.statSync(n).size / 2)); },
      'a part gone': () => { for (const n of parts()) fs.rmSync(n); },
      'the head cut in half': () => fs.truncateSync(head, 100),
      'an older version': () => fs.writeFileSync(head, JSON.stringify({ ...headOf(p), schema: 0, shards: Array(256).fill('') })),
      'the graph of another project': () => { fs.rmSync(PARTS(p), { recursive: true }); fs.cpSync(PARTS(other), PARTS(p), { recursive: true }); },
      'the head of another project without its parts': () => fs.cpSync(path.join(PARTS(other), 'head.json'), head),
    };
    for (const [what, fn] of Object.entries(harm)) {
      fn(); expect(seen(await ask(p, [f], true)), what).toEqual(good); // whatever is damaged, the answer stands
      const after = await ask(p, [f], true); expect(seen(after), what).toEqual(good); expect(typeof after.asked.shardsRead, `${what}: repaired`).toBe('number'); expect(headOf(p).shards, what).toEqual(want);
    }
  }, 120_000);

  it('UVE:586 a part with other content than its name says is never the base of an update', async () => {
    const p = await project('changed-part', 6); await settle(p); const parts = fs.readdirSync(PARTS(p)).filter((n) => n !== 'head.json'); let emptied = 0;
    for (const n of parts) { const at = path.join(PARTS(p), n); const rows = JSON.parse(fs.readFileSync(at, 'utf8')); for (const [k, r] of Object.entries(rows)) if (!k.startsWith('f:') && r.o) { r.o = ['src/nobody.js']; emptied += 1; } fs.writeFileSync(at, JSON.stringify(rows)); }
    expect(emptied).toBeGreaterThan(5); for (const f of p.tests()) p.test(f, [p.sources()[0], p.any(p.sources())]); p.refresh();
    expect(keepGraph(PARTS(p), loadIndex(p.root)).shards).toEqual(keepGraph(path.join(base, 'fresh-part'), loadIndex(p.root)).shards);
  }, 60_000);

  it.each(['./pkg', './pkg/', './pkg/index', './pkg/index.js', '../lib/pkg'])('UVE:586 UVE:587 an importer that writes %s is found when the file changes', async (spec) => {
    const p = await project(`way-${spec.replace(/\W/g, '_')}`, 3, 4); p.write('lib/pkg/index.js', 'export const a = 1;\n'); p.write('lib/use.js', `import { a } from '${spec}';\nexport const b = a;\n`); p.write('tests/use.test.js', "import { it } from 'vitest';\nimport { b } from '../lib/use.js';\nit('holds', () => { b; });\n");
    p.refresh(); await settle(p); fs.appendFileSync(path.join(p.root, 'lib/pkg/index.js'), '// e\n'); p.refresh();
    const plan = await agree(p, ['lib/pkg/index.js'], spec); expect(plan.files['tests/use.test.js'].status).toBe('required'); expect(plan.counts.unaffected).toBeGreaterThan(0);
  }, 60_000);

  it('UVE:586 the shipped size rule: a project with fewer imports than the rule keeps nothing and sends the whole list, one with more keeps its graph', async () => {
    const p = await project('rule', 10, 8); const f = p.sources()[3]; await settle(p); fs.rmSync(PARTS(p), { recursive: true }); fs.appendFileSync(path.join(p.root, f), '// e\n'); p.refresh();
    const plan = () => { Object.assign(KEPT_RULE, rule); return planWithUve({ root: p.root, universe: p.tests(), changed: [f], runner: RUNNER }); };
    const small = await plan(); expect(rule.minImports).toBe(1500); expect(loadIndex(p.root).imports.length).toBeLessThan(1500); expect(small.counts.unaffected).toBeGreaterThan(0); expect(small.asked?.shardsRead ?? null).toBe(null); expect(fs.existsSync(PARTS(p))).toBe(false);
    for (let i = 0; i < 400; i += 1) p.module(`src/wide/w${i}.js`, [0, 1, 2, 3].map((n) => p.sources()[n])); p.refresh(); expect(loadIndex(p.root).imports.length).toBeGreaterThanOrEqual(1500); await settle(p); fs.appendFileSync(path.join(p.root, f), '// f\n'); p.refresh();
    const large = await plan(); expect(typeof large.asked?.shardsRead).toBe('number'); expect(fs.existsSync(PARTS(p))).toBe(true);
  }, 60_000);

  it('UVE:587 the question about one leaf names a few tests and reads a few parts, however many tests there are', async () => {
    const p = await project('part', 9, 8); for (let i = 0; i < 300; i += 1) { p.write(`src/far/f${i}.js`, `export const f = ${i};\n`); p.test(`tests/far${i}.test.js`, [`src/far/f${i}.js`]); }
    p.refresh(); await settle(p); const f = 'src/far/f17.js'; fs.appendFileSync(path.join(p.root, f), '// e\n'); p.refresh(); const plan = await agree(p, [f], 'leaf');
    expect(plan.files['tests/far17.test.js'].status).toBe('required'); expect(plan.counts.unaffected).toBeGreaterThan(290); expect(plan.asked.tests).toBeLessThan(10); expect(plan.asked.shardsRead).toBeLessThan(20);
  }, 60_000);
});
