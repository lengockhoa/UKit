// Relations between files that no import shows: declared ones, generated files and what writes them, database and flag
// files, registries. The shipped CLI over fixture projects.
import { afterEach, describe, expect, it } from 'vitest';
import { buildGraph, createHasher, evidenceFingerprint, loadIndex, madeCode, sharedInputs } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { A, O, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const passed = (files, relations) => start(files, (p) => relations && p.config({ relations }), open);
const link = (from, to, source, confidence) => ({ from, to, source, confidence });
const uses = (f) => t(`import { x } from '../${f}';`, 'x');
const X = 'export const x = 1;\n'; const X2 = 'export const x = 2;\n';

describe('generated files', () => {
  it('UVE:573 UVE:129 a changed generator, or a module it uses, reaches the tests of what it generates', async () => {
    const p = await passed({ 'tools/lib.js': X, 'tools/gen.js': "import { x } from './lib.js';\nexport const gen = () => x;\n", 'src/types.js': X, [A]: uses('src/types.js') }, [{ kind: 'generator', from: ['tools/gen.js'], to: ['src/types.js'] }]);
    const r = await p.status({ 'tools/lib.js': X2 }); expect([r.a, r.o]).toEqual(['required', 'unaffected']);
    expect(r.plan.files[A].links).toEqual([link(A, 'src/types.js', 'import', 'verified'), link('src/types.js', 'tools/gen.js', 'declared generator', 'declared'), link('tools/gen.js', 'tools/lib.js', 'import', 'verified')]);
    expect(r.why).toMatch(/^depends on tools\/.*tools\/lib\.js.*not cacheable: declared generator: tools\/gen\.js -> src\/types\.js/);
    expect(r.plan.index.relations['declared generator']).toEqual({ confidence: 'declared', count: 1 });
  }, 240_000);

  it('UVE:573 the definition a generator reads is an input of the generated file, as a module and as a data file', async () => {
    const files = { 'schema/user.js': X, 'schema/user.json': '{}\n', 'src/types.js': X, [A]: uses('src/types.js') }; const relations = [{ kind: 'generator', from: ['schema/'], to: ['src/types.js'] }];
    const p = await passed(files, relations); const r = await p.status({ 'schema/user.js': X2 });
    expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.plan.files[A].links.at(-1)).toEqual(link('src/types.js', 'schema/user.js', 'declared generator', 'declared'));
    const data = await p.status({ 'schema/user.json': '{"a":1}\n' }); expect([data.a, data.o]).toEqual(['required', 'required']); // nothing says who else reads a data file
  }, 240_000);

  it('UVE:572 UVE:129 UVE:584 generated files are told apart by their header, their place or their declaration, and one without a known generator says so', async () => {
    const p = await passed({
      'src/head.js': `// Code written by a tool. DO NOT EDIT.\n${X}`, 'src/generated/place.js': X, 'src/declared.js': X, 'src/hand.js': `// Generated ids are fine here.\n${X}`,
      'tools/write.js': "export const target = 'src/head.js';\n", 'tools/gen.js': X, [A]: uses('src/head.js'), 'tests/place.test.js': uses('src/generated/place.js'),
    }, [{ kind: 'generator', from: ['tools/gen.js'], to: ['src/declared.js'] }]);
    const { plan } = await p.status({ 'tools/write.js': "export const target = './src/head.js';\n" });
    expect(plan.index.generated).toEqual([{ file: 'src/declared.js', generator: 'declared' }, { file: 'src/generated/place.js', generator: 'unknown' }, { file: 'src/head.js', generator: 'named in code' }]);
    expect(plan.files[A].links).toEqual([link(A, 'src/head.js', 'import', 'verified'), link('src/head.js', 'tools/write.js', 'names a generated file', 'heuristic')]);
    expect([plan.files['tests/place.test.js'].status, plan.files[O].status]).toEqual(['unaffected', 'unaffected']);
  }, 240_000);
});

describe('code that no source shows', () => {
  it('UVE:584 a test behind code made at run time or a build-time macro runs on every change, says why, and never reuses a result', async () => {
    const of = (name) => `import { x } from '../src/${name}.js';\nimport { it, expect } from 'vitest';\nit('holds', () => { expect(x).toBeTruthy(); });\n`;
    const p = await passed({ 'src/made.js': "export const x = new Function('return 1')();\n", 'tests/made.test.js': of('made'), 'src/plain.js': "export const x = /a/.exec('a');\n", 'tests/plain.test.js': of('plain'), 'src/mac.js': "// built with: import one from './one.macro';\nexport const x = 1;\n", 'tests/mac.test.js': of('mac'), 'src/v.js': X, [A]: uses('src/v.js') });
    const { plan } = await p.status({ 'src/v.js': X2 }); const f = plan.files;
    expect([f['tests/made.test.js'], f['tests/mac.test.js'], f['tests/plain.test.js'], f[O]].map((e) => e.status)).toEqual(['required', 'required', 'unaffected', 'unaffected']);
    expect(f['tests/made.test.js'].reasons[0]).toContain('runs code made at run time in src/made.js'); expect(f['tests/mac.test.js'].reasons[0]).toContain('a macro runs while the file is compiled in src/mac.js');
    expect(f['tests/made.test.js'].links.at(-1)).toEqual(link('src/made.js', null, 'made code', 'heuristic')); expect(f['tests/made.test.js'].evidence).toMatch(/^not reusable: runs code made at run time/);
    const h = createHasher(p.root); const reason = (file) => evidenceFingerprint(file, buildGraph(p.root, loadIndex(p.root)), h, sharedInputs(p.root, h)).reason; expect([reason('tests/made.test.js'), reason('tests/plain.test.js')]).toEqual(['runs code made at run time in src/made.js', null]); // no such pass is stored for reuse either
  }, 240_000);

  it('UVE:584 reflection and macros are told from ordinary calls with similar names', () => {
    const made = (f, ...texts) => texts.map((s) => madeCode(f, s) !== null);
    expect(made('a.js', 'eval(s)', 'new Function(s)', 'vm.runInNewContext(s)', 'new vm.Script(s)', "import t from 'twin.macro'", "import b from 'babel/macro.js'", "import { r } from './r.ts' with { type: 'macro' }")).toEqual(Array(7).fill(true));
    expect(made('a.js', '/x/.exec(s)', 'execFileSync(s)', 'page.eval(s)', 'evaluate(s)', 'function Script() {}', "import m from './macroscope.js'", "import d from './d.json' with { type: 'json' }")).toEqual(Array(7).fill(false));
    expect(made('a.py', 'exec(src)', 'eval(src)', "getattr(sys.modules['m'], n)", "globals()[n]()", 'entry_points(group=g)', 'cursor.exec(q)', 'model.eval()')).toEqual([true, true, true, true, true, false, false]);
    expect(made('a.rs', 'include!(concat!(env!("OUT_DIR"), "/b.rs"))', 'include_str!("b.txt")')).toEqual([true, false]);
  });
});

describe('contracts between parts that do not import each other', () => {
  it('UVE:135 a change in a Python service reaches the JavaScript tests on the other side of a declared contract', async () => {
    const files = { 'service/api.py': 'def price():\n    return 1\n', 'web/client.js': X, [A]: uses('web/client.js') };
    const p = await passed(files, [{ kind: 'contract', from: ['service/api.py'], to: ['web/client.js'] }]); const r = await p.status({ 'service/api.py': 'def price():\n    return 2\n' });
    expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.plan.files[A].links.at(-1)).toEqual(link('web/client.js', 'service/api.py', 'declared contract', 'declared'));
    const q = await passed(files); expect((await q.status({ 'service/api.py': 'def price():\n    return 2\n' })).a).toBe('unaffected'); // what the declaration is for
  }, 240_000);

  it('UVE:582 a data contract between two packages is followed on to the consumers of the second one and never answered from stored evidence', async () => {
    const p = await passed({ 'packages/orders/event.js': X, 'packages/billing/read.js': X, 'packages/billing/index.js': "export { x } from './read.js';\n", [A]: uses('packages/billing/index.js') }, [{ kind: 'contract', from: ['packages/orders/'], to: ['packages/billing/read.js'] }]);
    const r = await p.status({ 'packages/orders/event.js': X2 }); expect([r.a, r.o]).toEqual(['required', 'unaffected']);
    expect((await p.json(['run', '--changed'])).body.verdict).toBe('PASS'); const again = await p.status({ 'packages/orders/event.js': X });
    expect(again.a).toBe('required'); expect(again.plan.files[A].evidence).toBe('not reusable: declared contract: packages/orders/event.js -> packages/billing/read.js');
  }, 240_000);

  it('UVE:582 UVE:135 a declaration that cannot be followed makes every test required instead of being ignored', async () => {
    const good = { kind: 'contract', from: ['src/v.js'], to: ['src/aside.js'] }; const p = await passed({ [A]: t("import { subject } from '../src/subject.js';", 'subject') }); await p.edit({ 'src/v.js': 'export const v = 2;\n' });
    for (const [relations, why] of [[{}, '"relations" is not a list'], [[{ ...good, kind: 'magic' }], /relation 1: kind is not one of/], [[good, { ...good, to: [] }], 'relation 2: "to" is not a list of paths'], [[{ ...good, to: ['src/gone.js'] }], '"src/gone.js" is no path inside this project'], [[{ ...good, from: ['../out.js'] }], '"../out.js" is no path inside this project']]) {
      p.config({ relations }); const plan = await p.plan(); expect(plan.forcedAll?.[0]).toMatch(why); expect(plan.files[O].status).toBe('required');
    }
    p.config({ relations: [good] }); const plan = await p.plan(); expect([plan.forcedAll, plan.files[O].status, plan.files[A].status]).toEqual([null, 'required', 'unaffected']);
  }, 240_000);
});

describe('databases, flags and registries', () => {
  it('UVE:127 schema files and migrations require every test, and a declared database relation leads from a schema module to the interface generated from it', async () => {
    const p = await passed({ 'db/schema.sql': 'create table a (id int);\n', 'db/migrations/0001_init.js': 'export const up = 1;\n', 'db/tables.js': X, 'src/rows.js': `// @generated\n${X}`, [A]: uses('src/rows.js') }, [{ kind: 'database', from: ['db/tables.js'], to: ['src/rows.js'] }]);
    const r = await p.status({ 'db/tables.js': X2 }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.plan.files[A].links.at(-1)).toEqual(link('src/rows.js', 'db/tables.js', 'declared database', 'declared'));
    expect(r.plan.index.generated.map((g) => g.file)).toEqual(['src/rows.js']); p.write('db/tables.js', X);
    for (const [file, text, back, why] of [['db/migrations/0001_init.js', 'export const up = 2;\n', 'export const up = 1;\n', 'database-migration-changed: db/migrations/0001_init.js (no import says who depends on the schema)'], ['db/schema.sql', 'create table a (id text);\n', 'create table a (id int);\n', 'changed-not-in-import-graph: db/schema.sql']]) {
      const s = await p.status({ [file]: text }); expect([s.a, s.o, s.plan.forcedAll]).toEqual(['required', 'required', [why]]); p.write(file, back);
    }
  }, 240_000);

  it('UVE:128 a flag module reaches its importers and the declared readers of its flags; configuration in data files requires every test', async () => {
    const p = await passed({ 'config/flags.js': X, 'config/app.yaml': 'retries: 1\n', 'src/shown.js': "export { x } from '../config/flags.js';\n", 'src/remote.js': X, [A]: uses('src/remote.js'), 'tests/shown.test.js': uses('src/shown.js') }, [{ kind: 'flag', from: ['config/flags.js'], to: ['src/remote.js'] }]);
    const r = await p.status({ 'config/flags.js': X2 }); expect([r.a, r.plan.files['tests/shown.test.js'].status, r.o]).toEqual(['required', 'required', 'unaffected']);
    expect(r.plan.files[A].links.at(-1)).toEqual(link('src/remote.js', 'config/flags.js', 'declared flag', 'declared')); p.write('config/flags.js', X);
    const c = await p.status({ 'config/app.yaml': 'retries: 2\n' }); expect(c.plan.forcedAll).toEqual(['changed-not-in-import-graph: config/app.yaml']);
  }, 240_000);

  it('UVE:134 a plugin that is only named, computed or declared still reaches the tests of the container that loads it', async () => {
    const box = (body) => `const made = new Map();\nexport const register = (n, v) => made.set(n, v);\nexport const x = async (n) => { ${body} };\n`;
    const files = { 'src/mail.js': X, 'src/computed.js': box('return made.get(n) ?? import(`./${n}.js`);'), 'src/named.js': box("return made.get(n) ?? ['mail.js'];"), 'src/declared.js': box("return made.get(n) ?? 'mail';"), 'src/plain.js': box('return made.get(n);') };
    const names = ['computed', 'named', 'declared', 'plain']; const p = await passed({ ...files, [A]: t('', '1'), ...Object.fromEntries(names.map((n) => [`tests/${n}.test.js`, uses(`src/${n}.js`)])) }, [{ kind: 'registry', from: ['src/mail.js'], to: ['src/declared.js'] }]);
    const { plan } = await p.status({ 'src/mail.js': X2 });
    expect(names.map((n) => plan.files[`tests/${n}.test.js`].links?.at(-1).source ?? plan.files[`tests/${n}.test.js`].status)).toEqual(['computed load', 'text reference', 'declared registry', 'unaffected']);
  }, 240_000);
});
