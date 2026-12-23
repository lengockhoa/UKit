// Part 2 section 2: behaviour the import graph cannot express must stay conservatively covered. Each case edits one
// production file of a real project, asks the shipped selector for its plan, then runs the FULL suite and requires that
// every test that really failed was in the selection. Nothing here knows how the selector decides.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { failingFiles, makeRepo, PRODUCT, required } from './l2-project.mjs';

const T = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', async () => { ${body} });\n`;
const FILES = {
  ...PRODUCT,
  'vitest.config.js': "import path from 'node:path';\nexport default { resolve: { alias: { '@pay': path.resolve('src/pay') } }, test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  'src/plugins/tax.js': 'export default { name: "tax", rate: 0.1 };\n',
  'src/core/registry.js': "import fs from 'node:fs';\nexport async function loadPlugins(dir) { const out = {}; for (const f of fs.readdirSync(dir)) { const m = await import(new URL(f, 'file://' + dir + '/').href); out[m.default.name] = m.default; } return out; }\n",
  'tests/plugins.test.js': T("import path from 'node:path';\nimport { loadPlugins } from '../src/core/registry.js';", 'plugins', "const p = await loadPlugins(path.resolve('src', 'plugins')); expect(p.tax.rate).toBe(0.1);"),
  'src/di/container.js': 'const reg = new Map();\nexport const provide = (k, v) => reg.set(k, v);\nexport const inject = (k) => reg.get(k);\n',
  'src/di/clock.js': "import { provide } from './container.js';\nprovide('clock', () => 5);\n",
  'src/di/service.js': "import { inject } from './container.js';\nexport const now = () => inject('clock')();\n",
  'tests/di.test.js': T("import '../src/di/clock.js';\nimport { now } from '../src/di/service.js';", 'di', 'expect(now()).toBe(5);'),
  'src/reflect/ops.js': 'export const add = (a, b) => a + b;\n',
  'src/reflect/call.js': "import * as ops from './ops.js';\nexport const call = (name, ...a) => Reflect.get(ops, name)(...a);\n",
  'tests/reflect.test.js': T("import { call } from '../src/reflect/call.js';", 'reflect', "expect(call('a' + 'dd', 1, 2)).toBe(3);"),
  'src/state/global.js': "globalThis.__mode = 'strict';\n",
  'src/state/reader.js': 'export const mode = () => globalThis.__mode;\n',
  'tests/global.test.js': T("import '../src/state/global.js';\nimport { mode } from '../src/state/reader.js';", 'global', "expect(mode()).toBe('strict');"),
  'config/flags.json': '{"newPayroll":false}\n',
  'src/flags.js': "import fs from 'node:fs';\nexport const on = (k) => JSON.parse(fs.readFileSync('config/flags.json', 'utf8'))[k];\n",
  'tests/flags.test.js': T("import { on } from '../src/flags.js';", 'flags', "expect(on('newPayroll')).toBe(false);"),
  // links the import graph cannot see
  'src/pay/a.js': 'export const a = 2;\n',
  'tests/alias.test.js': T("import { a } from '@pay/a.js';", 'alias', 'expect(a).toBe(2);'),
  'packages/rates/package.json': '{"name":"@acme/rates","type":"module","main":"index.js"}\n',
  'packages/rates/index.js': 'export const rate = 2;\n',
  'tests/pkg.test.js': T("import { rate } from '@acme/rates';", 'pkg', 'expect(rate).toBe(2);'),
  'src/glob/one.js': 'export default 1;\n',
  'src/globber.js': "export const mods = import.meta.glob('./glob/*.js', { eager: true });\n",
  'tests/glob.test.js': T("import { mods } from '../src/globber.js';", 'glob', 'expect(Object.values(mods).map((m) => m.default)).toEqual([1]);'),
  'bin/cli.js': "import { a } from '../src/pay/a.js';\nconsole.log(a);\n",
  'src/spawnit.js': "import { execFileSync } from 'node:child_process';\nexport const out = () => execFileSync(process.execPath, [['bin', 'c' + 'li.js'].join('/')], { encoding: 'utf8' }).trim();\n",
  'tests/spawnit.test.js': T("import { out } from '../src/spawnit.js';", 'spawnit', "expect(out()).toBe('2');"),
};
const EDITS = {
  plugin: ['src/plugins/tax.js', '0.1', '0.2'],
  di: ['src/di/clock.js', '=> 5', '=> 6'],
  reflect: ['src/reflect/ops.js', 'a + b', 'a - b'],
  global: ['src/state/global.js', 'strict', 'loose'],
  api: ['src/api/contract.js', "'mandays'", "'days'"],
  flag: ['config/flags.json', 'false', 'true'],
  pkg: ['packages/rates/index.js', '= 2', '= 3'],
  alias: ['src/pay/a.js', '= 2', '= 3'],
  glob: ['src/glob/one.js', 'default 1', 'default 2'],
  isolated: ['src/ui/title.js', 'toUpperCase', 'toLowerCase'],
};

describe('UVE part 2: dynamic behaviour stays conservatively covered', () => {
  let p; const R = {};
  beforeAll(async () => {
    p = await makeRepo(FILES);
    // the link a workspace install makes; nothing in the runner configuration names the package
    fs.mkdirSync(p.abs('node_modules/@acme'), { recursive: true }); fs.symlinkSync(p.abs('packages/rates'), p.abs('node_modules/@acme/rates'), process.platform === 'win32' ? 'junction' : undefined);
    const base = await p.cli(['run', '--changed']); // commits the native checkpoint
    if (base.json?.verdict !== 'PASS') throw new Error(`base suite: ${base.stdout.slice(-800)}${base.stderr.slice(-800)}`);
    for (const [k, [file, from, to]] of Object.entries(EDITS)) {
      await p.edit(file, p.read(file).replace(from, to));
      const plan = (await p.cli(['plan', '--changed'])).json.plan;
      R[k] = { plan, req: required(plan), failed: failingFiles((await p.cli(['run'])).json) };
      await p.restore(file);
    }
  }, 600_000);
  afterAll(() => p?.cleanup());

  const caught = (k, file) => {
    expect(R[k].failed).toContain(file); // the defect is real: the full suite fails on it
    expect(R[k].failed.filter((f) => !R[k].req.includes(f))).toEqual([]);
  };

  it('UVE-P2:L056 a plugin found by scanning a directory is covered when only the plugin changes', () => caught('plugin', 'tests/plugins.test.js'));
  it('UVE-P2:L057 a function reached only through Reflect.get with a computed name is covered', () => caught('reflect', 'tests/reflect.test.js'));
  it('UVE-P2:L059 a provider resolved through a DI container is covered', () => caught('di', 'tests/di.test.js'));
  it('UVE-P2:L062 a module that only writes global state is covered for the reader of that state', () => caught('global', 'tests/global.test.js'));
  it('UVE-P2:L063 a workspace package consumed by its package name is covered although no import edge leads to it', () => {
    caught('pkg', 'tests/pkg.test.js');
    expect(R.pkg.plan.files['tests/pkg.test.js'].links.map((l) => l.source)).toContain('workspace package');
  });
  it('UVE-P2:L065 renaming a response field is covered by the serialization test', () => caught('api', 'tests/serialize.test.js'));
  it('UVE-P2:L067 flipping a feature flag in a data file is covered', () => caught('flag', 'tests/flags.test.js'));
  it('a bundler alias, a glob import and a script started by a computed path are covered', () => {
    caught('alias', 'tests/alias.test.js'); caught('alias', 'tests/spawnit.test.js'); caught('glob', 'tests/glob.test.js');
  });
  it('the hidden-link rule stays narrow: an isolated change still proves unrelated tests unaffected', () => {
    expect(R.isolated.plan.authority).toBe('native-impact');
    for (const f of ['tests/manday.test.js', 'tests/permission.test.js', 'tests/mapper.test.js']) expect(R.isolated.plan.files[f].status).toBe('unaffected');
    expect(R.isolated.plan.counts.unaffected).toBeGreaterThan(R.isolated.plan.counts.required);
  });
});
