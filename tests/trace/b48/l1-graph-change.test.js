// What the plan makes of files that came, went, moved or changed their imports since the last verified state.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CLI, sh } from '../b27/_uve-fixture.js';
import { A, O, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const passed = (files, prepare, from) => start(files, prepare, open, from);
const one = (name, n = 1) => `export const ${name} = ${n};\n`;
const uses = (name, from = name) => t(`import { ${name} } from '../src/${from}.js';`, name);
const count = (out, what) => Number(new RegExp(`^${what}: (\\d+)`, 'm').exec(out)?.[1] ?? NaN);

describe('files that changed', () => {
  it('UVE:567 UVE:563 new, modified, deleted, renamed and moved files are told apart by content, not by time', async () => {
    const p = await passed({ [A]: uses('subject'), 'src/gone.js': one('gone', 11), 'src/before.js': one('before', 12), 'src/here.js': one('here', 13) });
    for (const f of ['src/v.js', 'src/subject.js']) fs.utimesSync(path.join(p.root, f), new Date(), new Date(Date.now() + 60_000));
    const none = { new: [], modified: [], deleted: [], renamed: [], moved: [] };
    let r = await p.status({}); expect([r.plan.native.changes, r.a]).toEqual([none, 'unaffected']);
    const at = fs.statSync(path.join(p.root, 'src/v.js')); p.write('src/v.js', one('v', 2)); fs.utimesSync(path.join(p.root, 'src/v.js'), at.atime, at.mtime); // same size, same time, other content
    r = await p.status({}); expect(r.plan.native.changes).toEqual({ ...none, modified: ['src/v.js'] });
    fs.rmSync(path.join(p.root, 'src/gone.js')); fs.renameSync(path.join(p.root, 'src/before.js'), path.join(p.root, 'src/after.js')); fs.mkdirSync(path.join(p.root, 'src/there')); fs.renameSync(path.join(p.root, 'src/here.js'), path.join(p.root, 'src/there/here.js'));
    const all = { new: ['src/fresh.js'], modified: ['src/v.js'], deleted: ['src/gone.js'], renamed: [{ from: 'src/before.js', to: 'src/after.js' }], moved: [{ from: 'src/here.js', to: 'src/there/here.js' }] };
    r = await p.status({ 'src/fresh.js': "import './v.js';\nexport const fresh = 3;\n" }); expect(r.plan.native.changes).toEqual(all);
    p.git('add', '-A'); p.git('commit', '-qm', 'all'); expect((await p.plan()).native.changes).toEqual(all); // a commit verifies nothing
  }, 240_000);

  it('UVE:548 UVE:549 UVE:550 UVE:551 the dependencies of a test follow its imports of today, through cycles, and end with a removed import', async () => {
    const p = await passed({ 'src/x.js': "import { y } from './y.js';\nexport const x = 1;\nexport const viaY = () => y;\n", 'src/y.js': "import { x } from './x.js';\nexport const y = 1;\nexport const viaX = () => x;\n", 'src/w.js': one('w'), [A]: uses('v') });
    const settle = async (files) => { await p.edit(files); expect((await p.plan()).files[A].status).toBe('required'); await p.pass(); p.git('add', '-A'); p.git('commit', '-qm', 's'); };
    let r = await p.status({ 'src/v.js': one('v', 2) }); expect([r.a, r.o]).toEqual(['required', 'unaffected']);
    r = await p.status({ 'src/v.js': one('v') }); expect(r.a).toBe('unaffected'); // back to the verified content: nothing to redo
    await settle({ [A]: uses('w') }); // v is no longer imported, w is
    r = await p.status({ 'src/v.js': one('v', 3) }); expect([r.a, r.o]).toEqual(['unaffected', 'unaffected']);
    r = await p.status({ 'src/v.js': one('v'), 'src/w.js': one('w', 2) }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain('src/w.js');
    await settle({ 'src/w.js': "import { x } from './x.js';\nexport const w = x;\n" }); // the same test, now in front of a cycle
    r = await p.status({ 'src/y.js': "import { x } from './x.js';\nexport const y = 2;\nexport const viaX = () => x;\n" }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain('src/w.js -> src/x.js');
  }, 300_000);

  it('UVE:568 UVE:569 UVE:571 one file reached under another name is one file; two files are never taken for one', async () => {
    const p = await passed({ 'src/real/deep.js': one('deep'), 'src/w.js': one('w'), 'src/user.js': "import { deep } from './link/deep.js';\nexport const user = deep;\n", [A]: uses('user') }, (x) => {
      fs.symlinkSync('real', path.join(x.root, 'src/link')); fs.linkSync(path.join(x.root, 'src/w.js'), path.join(x.root, 'src/twin.js')); x.git('add', '-A'); x.git('commit', '-qm', 'links');
    });
    let r = await p.status({ 'src/real/deep.js': one('deep', 2) }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); // through the directory link
    await p.edit({ 'src/real/deep.js': one('deep') });
    fs.writeFileSync(path.join(p.root, 'src/twin.js'), one('w', 2)); r = await p.status({}); expect(r.plan.native.changes.modified).toEqual(['src/twin.js', 'src/w.js']); // a hard link is written through both names
    fs.writeFileSync(path.join(p.root, 'src/twin.js'), one('w'));
    fs.writeFileSync(path.join(p.home, 'foreign.js'), one('foreign')); fs.symlinkSync(path.join(p.home, 'foreign.js'), path.join(p.root, 'src/foreign.js')); // leaves the project
    r = await p.status({ [A]: uses('foreign') }); expect(r.a).toBe('required'); await p.pass(); p.git('add', '-A'); p.git('commit', '-qm', 'foreign');
    r = await p.status({ 'src/v.js': one('v', 2) }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain(`unresolved import in ${A}`); // never followed, so never proven
    const index = fs.readFileSync(path.join(p.root, '.cache/index/files.json'), 'utf8'); expect(index).not.toContain('foreign.js'); expect(index).not.toContain(p.home);
  }, 300_000);

  it('UVE:568 UVE:569 UVE:570 letter case: the volume decides whether two spellings are one file', async () => {
    // On a volume that tells letter case apart the import has no file: such a test is asked for in every plan.
    const insensitive = fs.existsSync(path.join(os.tmpdir().replace(/[^/\\]+$/, (s) => (s === s.toUpperCase() ? s.toLowerCase() : s.toUpperCase()))));
    const p = await passed({ [A]: "import { it, expect } from 'vitest';\nit('holds', async () => { const m = await import('../src/V.js').catch(() => ({})); expect(m).toBeTruthy(); });\n" }, undefined, insensitive ? undefined : 'required,unaffected');
    expect(fs.existsSync(path.join(p.root, 'SRC/v.js'))).toBe(insensitive);
    let r = await p.status({ 'src/v.js': one('v', 2) }); expect([r.a, r.o]).toEqual(['required', 'unaffected']);
    expect(r.why).toContain(insensitive ? `${A} -> src/v.js` : `unresolved import in ${A}`);
    if (insensitive) return;
    await p.edit({ 'src/v.js': one('v'), 'src/V.js': one('v', 5) }); await p.pass(); p.git('add', '-A'); p.git('commit', '-qm', 'two');
    r = await p.status({ 'src/v.js': one('v', 3) }); expect([r.a, r.plan.native.changes.modified]).toEqual(['unaffected', ['src/v.js']]);
    r = await p.status({ 'src/v.js': one('v'), 'src/V.js': one('v', 6) }); expect([r.a, r.plan.native.changes.modified]).toEqual(['required', ['src/V.js']]);
  }, 300_000);
});

describe('incremental state', () => {
  it('UVE:560 whatever part of the stored state is lost or damaged, the plan falls back to running the tests and then recovers', async () => {
    const p = await passed({ [A]: uses('subject') });
    const cache = path.join(p.root, '.ukit/storage/uve/impact/cache'); const index = path.join(p.root, '.cache/index');
    const files = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile() && /checkpoint-.*\.json$|segments/.test(f));
    const damage = {
      'checkpoint deleted': () => fs.rmSync(cache, { recursive: true }),
      'checkpoint torn': () => files(cache).forEach((f) => fs.truncateSync(f, Math.floor(fs.statSync(f).size / 2))),
      'checkpoint replaced': () => files(cache).forEach((f) => fs.writeFileSync(f, '{"schema":"other"}')),
      'all state deleted': () => { fs.rmSync(path.join(p.root, '.ukit'), { recursive: true }); fs.rmSync(path.join(p.root, '.cache'), { recursive: true }); },
      'index deleted': () => fs.rmSync(index, { recursive: true }),
      'index emptied, still valid JSON': () => { const f = path.join(index, 'imports.json'); const doc = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...doc, items: [] })); },
      'index torn': () => fs.truncateSync(path.join(index, 'imports.json'), 40),
    };
    for (const [name, hurt] of Object.entries(damage)) {
      const ok = await p.plan(); expect([name, ok.files[A].status, ok.files[O].status]).toEqual([name, 'unaffected', 'unaffected']);
      hurt(); const plan = await p.plan(); expect([name, plan.files[A].status, plan.files[O].status]).toEqual([name, 'required', 'required']);
      await p.refresh(); await p.pass();
    }
  }, 400_000);

  it('UVE:536 UVE:558 UVE:577 UVE:578 UVE:579 one edit among many files parses one file, and other parser rules parse them all', async () => {
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/many/m${i}.js`, `${i ? `import { m${i - 1} } from './m${i - 1}.js';\n` : ''}export const m${i} = ${i};\n`]));
    const p = await passed({ ...many, [A]: t("import { m9 } from '../src/many/m9.js';", 'm9') });
    const parsed = async (files) => { const r = await p.edit(files); expect(r.status).toBe(0); return [count(r.stdout, 'parsed'), count(r.stdout, 'reused')]; };
    fs.rmSync(path.join(p.root, '.cache'), { recursive: true }); const [all] = await parsed({}); expect(all).toBeGreaterThan(60);
    expect(await parsed({ 'src/many/m3.js': many['src/many/m3.js'].replace('= 3', '= 33') })).toEqual([1, all - 1]);
    const plan = await p.plan(); expect(plan.native.metrics).toMatchObject({ recomputed: 1 }); expect(plan.native.metrics.cacheHits).toBeGreaterThan(60);
    expect(plan.native.metrics.ms).toBeGreaterThanOrEqual(0); expect([plan.files[A].status, plan.files[O].status]).toEqual(['required', 'unaffected']);
    const near = plan.native.metrics.fanOut; await parsed({ 'src/many/m3.js': many['src/many/m3.js'], 'src/many/m58.js': many['src/many/m58.js'].replace('= 58', '= 580') });
    expect((await p.plan()).native.metrics.fanOut).toBeLessThan(near); // m3 has 56 modules behind it, m58 one
    const dir = path.join(p.root, '.cache/index'); const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); // the same results, consistently signed off by another parser version
    const restamp = (version) => { for (const name of Object.keys(meta.artifactDigests)) { const text = JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), schemaVersion: version }); fs.writeFileSync(path.join(dir, name), text); meta.artifactDigests[name] = crypto.createHash('sha256').update(text).digest('hex'); } fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ ...meta, schemaVersion: version })); };
    restamp(meta.schemaVersion); expect(await parsed({ 'src/v.js': one('v', 7) })).toEqual([1, all - 1]); Object.assign(meta, JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')));
    restamp(meta.schemaVersion - 1); expect(await parsed({ 'src/v.js': one('v') })).toEqual([all, 0]);
    expect(await parsed({ 'src/v.js': one('v', 8) })).toEqual([1, all - 1]);
  }, 300_000);

  it('UVE:546 a verified state copied into an identical project under the same HOME proves nothing there', async () => {
    const files = { [A]: uses('subject') }; const p = await passed(files);
    const twin = path.join(p.home, 'twin'); fs.cpSync(p.root, twin, { recursive: true, verbatimSymlinks: true });
    const { stdout } = await sh([CLI, 'plan', '--changed', '--json', '--root', twin], twin, p.env);
    const own = await p.plan(); expect(own.files[A].status).toBe('unaffected');
    const other = JSON.parse(stdout).plan; expect(other.changed).toEqual([]); expect([other.files[A].status, other.files[O].status, other.native.reasons]).toEqual(['required', 'required', ['cold-state']]);
  }, 240_000);

  it('UVE:589 UVE:140 after renames, generated files, configuration and dependency changes the graph equals a clean rebuild', async () => {
    const gen = (n) => `// Generated by tools/gen.js. Do not edit.\nexport const made = ${n};\n`;
    const p = await passed({ 'tools/gen.js': "import fs from 'node:fs';\nfs.writeFileSync('src/made.js', fs.readFileSync('schema.txt', 'utf8'));\n", 'schema.txt': '1\n', 'src/made.js': gen(1), 'src/lib.js': one('lib'), 'src/use.js': "import { lib } from './lib.js';\nimport { made } from './made.js';\nexport const use = lib + made;\n", [A]: uses('use') });
    const dir = path.join(p.root, '.cache/index'); const items = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')).items.map((x) => JSON.stringify({ ...x, mtimeMs: 0 })).sort();
    const graph = () => ['imports.json', 'files.json', 'tests-map.json', 'symbols.json'].map(items); const view = (plan) => Object.fromEntries(Object.entries(plan.files).map(([f, v]) => [f, [v.status, v.reasons]]));
    const mv = (a, b) => { fs.mkdirSync(path.dirname(path.join(p.root, b)), { recursive: true }); fs.renameSync(path.join(p.root, a), path.join(p.root, b)); };
    const steps = [ // [what, how, status of both tests]; a path that came or went may have been anybody's, so it brings back all
      ['regenerate', () => p.write('src/made.js', gen(2)), ['required', 'unaffected']],
      ['rename a module', () => { mv('src/lib.js', 'src/core/lib2.js'); p.write('src/use.js', "import { lib } from './core/lib2.js';\nimport { made } from './made.js';\nexport const use = lib + made;\n"); }, ['required', 'required']],
      ['rename it back over another', () => { mv('src/core/lib2.js', 'src/lib.js'); p.write('src/core/lib2.js', one('lib', 9)); }, ['required', 'unaffected']],
      ['drop the generated import', () => p.write('src/use.js', "import { lib } from './core/lib2.js';\nexport const use = lib;\n"), ['required', 'unaffected']],
      ['regenerate unused', () => p.write('src/made.js', gen(3)), ['unaffected', 'unaffected']],
      ['runner configuration', () => p.write('vitest.config.js', 'export default { test: { retry: 0 } };\n'), ['required', 'required']],
      ['dependency', () => p.write('package.json', '{"name":"uve-fx","type":"module","dependencies":{"left":"1.0.0"}}\n'), ['required', 'required']],
      ['aside too', () => { mv('src/aside.js', 'src/core/aside.js'); p.write(O, t("import { aside } from '../src/core/aside.js';", 'aside')); }, ['required', 'required']],
      ['edit after all that', () => p.write('src/core/lib2.js', one('lib', 10)), ['required', 'unaffected']],
    ];
    for (const [name, act, want] of steps) {
      act(); await p.refresh(); const plan = await p.plan(); expect([name, plan.files[A].status, plan.files[O].status]).toEqual([name, ...want]);
      const grown = graph(); fs.rmSync(dir, { recursive: true }); await p.refresh(); expect(graph()).toEqual(grown); expect([name, view(await p.plan())]).toEqual([name, view(plan)]);
      await p.pass(); p.git('add', '-A'); p.git('commit', '-qm', name);
    }
  }, 600_000);
});
