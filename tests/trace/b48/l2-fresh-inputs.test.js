// @test-size medium
// Inputs a plan must see without being told: data files a test reads by a literal path, and source files changed by a
// shell, git or a host without an edit hook, so that nobody refreshed the code index.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { literalReads } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeRepo, required } from './l2-project.mjs';

const T = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', () => { ${body} });\n`;
const FS = "import fs from 'node:fs';";
const at = (f) => `JSON.parse(fs.readFileSync(new URL('../data/${f}', import.meta.url), 'utf8'))`;

describe('UVE part 2: inputs nobody announced', () => {
  let p; const R = {};
  const plan = async () => (await p.cli(['plan', '--changed'])).json.plan;
  const status = (pl, name) => pl.files[`tests/${name}.test.js`].status;
  beforeAll(async () => {
    p = await makeRepo({
      'package.json': '{"name":"inputs","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
      'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
      'data/rates.json': '{"r":5,"cap":10}\n', 'data/shared.json': '{"n":1}\n',
      'src/total.js': 'export const total = (r) => r * 2;\n', 'src/label.js': "export const label = 'x';\n",
      'src/table.js': "import t from '../data/shared.json';\nexport const n = t.n;\n",
      'tests/limit-scenario.test.js': T(`import { total } from '../src/total.js';\n${FS}`, 'stays under the cap', `const d = ${at('rates.json')}; expect(total(d.r)).toBeLessThanOrEqual(d.cap);`),
      'tests/label-scenario.test.js': T("import { label } from '../src/label.js';", 'label', "expect(label).toBe('x');"),
      'tests/table-scenario.test.js': T("import { n } from '../src/table.js';", 'table', 'expect(n).toBeGreaterThan(0);'),
      'tests/shared-scenario.test.js': T(FS, 'shared', `expect(${at('shared.json')}.n).toBeGreaterThan(0);`),
      'tests/opaque-scenario.test.js': T(`import { total } from '../src/total.js';\n${FS}`, 'computed cap', "const f = ['data', 'rates.json'].join('/'); const d = JSON.parse(fs.readFileSync(f, 'utf8')); expect(total(d.r)).toBeLessThanOrEqual(d.cap);"),
      'tests/computed-scenario.test.js': T(FS, 'computed', "const f = ['data', 'shared.json'].join('/'); expect(fs.readFileSync(f, 'utf8')).toContain('n');"),
    });
    R.first = (await p.cli(['run', '--changed'])).json;
    await p.edit('src/label.js', "export const label = 'x'; // same\n");
    R.unrelated = await plan();
    await p.restore('src/label.js');
    await p.edit('data/shared.json', '{"n":2}\n');
    R.data = await plan();
    await p.restore('data/shared.json');
    // the data and the source move on together and pass; then only the source goes back
    p.write('data/rates.json', '{"r":5,"cap":9}\n'); await p.edit('src/total.js', 'export const total = (r) => r + 1;\n');
    p.git('commit', '-qam', 'new cap');
    R.second = (await p.cli(['run', '--changed'])).json;
    await p.edit('src/total.js', 'export const total = (r) => r * 2;\n');
    R.backPlan = await plan();
    R.back = (await p.cli(['run', '--changed'])).json;
    await p.restore('src/total.js');
    await p.cli(['run', '--changed']);
    // from here on nothing refreshes the index: these are plain writes
    p.write('src/label.js', "export const label = 'x'; // by a shell\n");
    R.shell = await plan();
    p.git('checkout', '--', 'src/label.js');
    p.write('src/table.js', "import t from '../data/shared.json';\nimport { label } from './label.js';\nexport const n = t.n + label.length;\n"); p.git('commit', '-qam', 'pulled');
    R.verified = (await p.cli(['run', '--changed'])).json; // verified, and still not indexed
    p.write('src/label.js', "export const label = 'x'; // after the pull\n");
    R.pulled = await plan();
  }, 400_000);
  afterAll(() => p?.cleanup());

  it('a test that reads one named data file is unaffected by an unrelated change, one that computes its path is not', () => {
    expect(R.first.verdict).toBe('PASS');
    expect(R.unrelated.forcedAll).toBeNull();
    expect(['limit-scenario', 'shared-scenario'].map((x) => status(R.unrelated, x))).toEqual(['unaffected', 'unaffected']);
    expect(required(R.unrelated).sort()).toEqual(['tests/computed-scenario.test.js', 'tests/label-scenario.test.js', 'tests/opaque-scenario.test.js']);
  });
  it('a change to the data file a test reads selects that test, with the reason', () => {
    expect(R.data.forcedAll).toBeNull();
    expect(status(R.data, 'table-scenario')).toBe('required');
    expect(R.data.files['tests/shared-scenario.test.js']).toMatchObject({ status: 'required' });
    expect(R.data.files['tests/shared-scenario.test.js'].reasons[0]).toContain('(data/shared.json) in tests/shared-scenario.test.js');
    expect(status(R.data, 'limit-scenario')).toBe('unaffected');
  });
  it('a pass recorded with older data is not reused when only the source returns to its older state', () => {
    expect(R.second.verdict).toBe('PASS');
    expect(status(R.backPlan, 'limit-scenario')).toBe('required');
    expect(R.backPlan.files['tests/opaque-scenario.test.js'].evidence).toMatch(/not reusable: depends on filesystem \(imports .*fs.* in tests\/opaque-scenario\.test\.js\)/);
    expect(R.back.failedIds.join()).toContain('limit-scenario');
    expect(R.back.failedIds.join()).toContain('opaque-scenario');
  });
  it('a file changed without any index refresh selects its dependents only', () => {
    expect(R.shell.forcedAll).toBeNull();
    expect(required(R.shell).sort()).toEqual(['tests/computed-scenario.test.js', 'tests/label-scenario.test.js', 'tests/opaque-scenario.test.js']);
  });
  it('an import that arrived in a commit nobody indexed still leads to its test', () => {
    expect(R.verified.verdict).toBe('PASS');
    expect(required(R.pulled)).toEqual(expect.arrayContaining(['tests/label-scenario.test.js', 'tests/table-scenario.test.js']));
    expect(R.pulled.files['tests/table-scenario.test.js'].reasons.join()).toMatch(/label\.js|table\.js/);
  });
  it('only a read whose whole path is in the text counts as named', () => {
    const reads = (body, imp = "import fs from 'fs';") => literalReads(`${imp}\n${body}`, 'tests/a.test.js');
    expect(reads("fs.readFileSync(new URL('../data/a.json', import.meta.url), 'utf8')")).toEqual(['data/a.json']);
    expect(reads("readFileSync(path.join(__dirname, '..', \"x.json\"))", "import { readFileSync } from 'fs';")).toEqual(['x.json']);
    for (const b of ['fs.readFileSync(p)', "fs.readdirSync(new URL('a', import.meta.url))", 'const g = fs; g.readFileSync(p)', "fs.readFileSync(new URL('../../x', import.meta.url))",
      "fs.readFileSync(new URL('/x', import.meta.url))", "fs.readFileSync(new URL('a.json' + v, import.meta.url))", "fs.readFileSync(new URL('a%2e', import.meta.url))", "const q = require('fs')"]) expect([b, reads(b)]).toEqual([b, null]);
    expect(reads('r(p)', "import { readFileSync as r } from 'fs';")).toBeNull();
  });
});
