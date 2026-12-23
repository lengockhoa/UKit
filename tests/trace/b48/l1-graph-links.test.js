// Relations between files that no relative import shows. After one passing run the native op may prove tests unaffected; a test
// that depends on the changed file in one of these ways must still run, and an unrelated one must not.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { A, O, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const passed = (files, prepare, from) => start(files, prepare, open, from);

describe('dependencies without a relative import', () => {
  it('UVE:125 UVE:575 a test that imports a workspace package by name follows changes in that package, also through another package', async () => {
    const pkg = (name, main) => `{"name":"${name}","type":"module","main":"${main}"}\n`;
    const p = await passed({ 'package.json': '{"name":"r","type":"module","private":true,"workspaces":["packages/*"]}\n', 'packages/one/package.json': pkg('@x/one', 'src/index.js'), 'packages/one/src/index.js': 'export const one = 1;\n', 'packages/two/package.json': pkg('@x/two', 'src/index.js'), 'packages/two/src/index.js': "import { one } from '@x/one';\nexport const two = one + 1;\n", [A]: t("import { two } from '@x/two';", 'two') }, (x) => {
      x.linkDir = path.join(x.root, 'packages', 'node_modules', '@x'); fs.mkdirSync(x.linkDir, { recursive: true }); for (const n of ['one', 'two']) fs.symlinkSync(path.join(x.root, 'packages', n), path.join(x.linkDir, n));
      x.write('vitest.config.js', `export default { resolve: { alias: { '@x/two': ${JSON.stringify(path.join(x.root, 'packages/two/src/index.js'))} } } };\n`); x.git('commit', '-qam', 'alias');
    });
    const r = await p.status({ 'packages/one/src/index.js': 'export const one = 2;\n' });
    expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain('packages/two/src/index.js -> packages/one/src/index.js');
    for (const [file, text] of [['package.json', '{"name":"r","type":"module","private":true,"workspaces":["packages/*","tools/*"]}\n'], ['pnpm-workspace.yaml', 'packages:\n  - tools/*\n']]) { // other packages may now be found
      const own = fs.existsSync(path.join(p.root, file)) ? fs.readFileSync(path.join(p.root, file), 'utf8') : null; const w = await p.status({ [file]: text }); expect([w.a, w.o], file).toEqual(['required', 'required']); expect(w.plan.forcedAll[0]).toContain(file);
      if (own === null) fs.rmSync(path.join(p.root, file)); else p.write(file, own);
    }
  }, 240_000);

  it('UVE:584 UVE:585 a name that is no file, builtin or package is reported as unknown and never read as independence', async () => {
    const p = await passed({ 'package.json': '{"name":"r","type":"module","imports":{"#v":"./src/v.js"}}\n', [A]: t("import { v } from '#v';", 'v') });
    const r = await p.status({ 'src/v.js': 'export const v = 2;\n' }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain(`import "#v" in ${A} is no known file or package`);
    p.git('add', '-A'); p.git('commit', '-qm', 'committed'); const c = await p.plan(); expect([c.changed, c.unverified]).toEqual([['src/v.js'], ['src/v.js']]); expect([c.files[A].status, c.files[O].status]).toEqual(['required', 'unaffected']); // committing the edit does not hide it
  }, 240_000);

  it('UVE:574 a new file reaches every test that depends on a directory listing, directly, through a module or through a bundler glob', async () => {
    const list = "import fs from 'node:fs';\nexport const names = () => fs.readdirSync('src/plugins');\n";
    for (const files of [{ [A]: t("import fs from 'node:fs';", "fs.readdirSync('src/plugins').length") }, { 'src/list.js': list, [A]: t("import { names } from '../src/list.js';", 'names().length') }, { [A]: t("const m = import.meta.glob('../src/plugins/*.js', { eager: true });", 'Object.keys(m).length') }]) {
      const p = await passed({ 'src/plugins/first.js': 'export const first = 1;\n', ...files });
      const r = await p.status({ 'src/plugins/second.js': "import { first } from './first.js';\nexport const second = first;\n" }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain('lists a directory in');
    }
    const p = await passed({ 'src/plugins/first.js': 'export const first = 1;\n', 'src/all.js': "export const all = () => import.meta.glob('./plugins/*.js', { eager: true });\n", [A]: t("import { all } from '../src/all.js';", 'Object.keys(all()).length') });
    const r = await p.status({ 'src/plugins/first.js': 'export const first = 2;\n' }); expect([r.a, r.o]).toEqual(['required', 'unaffected']); expect(r.why).toContain('src/all.js'); // a bundler glob also loads what it finds, so an edit counts
  }, 300_000);

  it('UVE:133 UVE:139 computed loads, computed member access and unresolved imports all widen the plan', async () => {
    const cases = { computed: [{ 'src/load.js': "const n = ['v'];\nexport const load = () => import(`./${n[0]}.js`);\n", [A]: t("import { load } from '../src/load.js';", '(await load()).v') }, 'non-literal dynamic load in src/load.js'],
      member: [{ [A]: t("import * as all from '../src/v';\nconst key = ['v'].join('');", 'all[key]') }, `imports (transitively) src/v.js`],
      unresolved: [{ [A]: "import { it, expect } from 'vitest';\nit('holds', async () => { const m = await import('../src/later.js').catch(() => null); expect(m).toBe(null); });\n" }, `unresolved import in ${A}`] };
    for (const [name, [files, why]] of Object.entries(cases)) { const p = await passed(files, undefined, name === 'unresolved' ? 'required,unaffected' : undefined); // what an unknown import reads is unknown too, so no pass of it is ever reused
      const r = await p.status({ 'src/v.js': 'export const v = 2;\n' }); expect([name, r.a, r.o]).toEqual([name, 'required', 'unaffected']); expect(r.why).toContain(why); }
  }, 300_000);

  it('UVE:131 UVE:145 UVE:156 what the runner loads for every test, and what that file imports, brings back every test', async () => {
    const files = { 'vitest.config.js': "import { plug } from './tools/plug.js';\nexport default { plugins: [plug], test: { setupFiles: ['./boot/first.js'] } };\n", 'tools/plug.js': "import { label } from './label.js';\nexport const plug = { name: label };\n", 'tools/label.js': "export const label = 'p';\n", 'boot/first.js': "import './second.js';\n", 'boot/second.js': 'globalThis.booted = true;\n', [A]: t('', 'globalThis.booted') };
    const p = await passed(files);
    for (const [file, text] of [['tools/label.js', "export const label = 'q';\n"], ['boot/second.js', 'globalThis.booted = 1;\n'], ['boot/first.js', "import './second.js';\nglobalThis.more = 1;\n"], ['package.json', '{"name":"uve-fx","type":"module","scripts":{"build":"node b.js"}}\n'], ['.npmrc', 'save-exact=true\n']]) {
      const own = files[file] ?? (file === 'package.json' ? '{"name":"uve-fx","type":"module"}\n' : null);
      const r = await p.status({ [file]: text }); expect([file, r.a, r.o]).toEqual([file, 'required', 'required']); expect(r.plan.forcedAll[0]).toContain(file);
      if (own === null) fs.rmSync(path.join(p.root, file)); else p.write(file, own);
    }
    const r = await p.status({ 'src/subject.js': 'export const subject = 2;\n' }); expect([r.plan.forcedAll, r.o]).toEqual([null, 'unaffected']);
  }, 240_000);
});
