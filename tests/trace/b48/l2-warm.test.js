// @test-size medium
// What a verified tree lets the next plan leave out, and what it must not: a test is proven unaffected
// although it is not named after a source file, unless it can read files no import names, and a change that was committed without a test run still counts as unverified.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, required } from './l2-project.mjs';

const T = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', () => { ${body} });\n`;
const N = 'tests/';
describe('UVE part 2: warm plans', () => {
  let p; const R = {};
  const plan = async () => (await p.cli(['plan', '--changed'])).json.plan;
  beforeAll(async () => {
    p = await makeRepo({
      'package.json': '{"name":"warm","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
      'vitest.config.js': "import path from 'node:path';\nexport default { resolve: { alias: { '@pay': path.resolve('src/pay') } }, test: { include: ['tests/**/*.test.js'], cache: false } };\n",
      'src/pay/a.js': 'export const a = 2;\n', 'src/hours.js': 'export const hours = (d) => d * 8;\n', 'src/label.js': "export const label = 'x';\n",
      // none of these is named after the source it checks, so the tests map does not list them
      [`${N}first-scenario.test.js`]: T("import { hours } from '../src/hours.js';", 'hours', 'expect(hours(2)).toBe(16);'),
      [`${N}second-scenario.test.js`]: T("import { label } from '../src/label.js';", 'label', "expect(label).toBe('x');"),
      [`${N}third-scenario.test.js`]: T("import { a } from '@pay/a.js';", 'alias', 'expect(a).toBe(2);'),
      // these depend on files that no import names: a directory listing in the test itself and one in a helper
      'tools/list.js': "import fs from 'node:fs';\nimport path from 'node:path';\nexport const list = (d) => fs.readdirSync(path.join(process.cwd(), d)).map((f) => path.join(d, f));\n",
      [`${N}scan-direct.test.js`]: T("import fs from 'node:fs';", 'scan', "for (const f of fs.readdirSync('src').filter((x) => x.endsWith('.js'))) expect(fs.readFileSync('src/' + f, 'utf8')).toContain('export');"),
      [`${N}scan-helper.test.js`]: T("import { list } from '../tools/list.js';", 'scan', "expect(list('sr' + 'c').length).toBe(3);"),
    });
    R.base = (await p.cli(['run', '--changed'])).json;
    R.unchanged = await plan();
    await p.edit('src/hours.js', 'export const hours = (d) => d * 7;\n');
    R.local = await plan();
    await p.restore('src/hours.js');
    await p.edit('src/label.js', "const label = 'x';\n");
    R.scanned = await plan();
    R.scannedRun = (await p.cli(['run', '--changed'])).json;
    await p.restore('src/label.js');
    // committed without running a test: git reports no change any more
    await p.edit('src/pay/a.js', 'export const a = 3;\n'); p.git('commit', '-qam', 'unverified');
    R.committed = await plan();
    R.run = (await p.cli(['run', '--changed'])).json;
  }, 300_000);
  afterAll(() => p?.cleanup());

  it('an unchanged verified tree requires nothing', () => {
    expect(R.base.verdict).toBe('PASS');
    expect(R.unchanged).toMatchObject({ authority: 'native-impact', unverified: [], counts: { required: 0, unaffected: 5 } });
  });
  it('a test that is not named after its source is proven unaffected by an unrelated change', () => {
    expect(R.local.files[`${N}second-scenario.test.js`]).toMatchObject({ status: 'unaffected' });
    expect(required(R.local)).toContain(`${N}first-scenario.test.js`);
  });
  it('a test that can read files no import names is not called unaffected while something changed', () => {
    expect(required(R.scanned)).toEqual(expect.arrayContaining([`${N}scan-direct.test.js`, `${N}scan-helper.test.js`]));
    expect(R.scanned.files[`${N}scan-helper.test.js`].reasons[0]).toContain('tools/list.js uses "node:fs"');
    expect(R.scanned.files[`${N}first-scenario.test.js`].status).toBe('unaffected');
    expect(R.scannedRun.failedIds.join()).toContain('scan-direct');
  });
  it('a change committed without a test run stays unverified for the links only the plan rules can see', () => {
    expect(R.committed.unverified).toEqual(['src/pay/a.js']);
    expect(required(R.committed).filter((f) => !f.includes('scan-'))).toEqual([`${N}third-scenario.test.js`]);
    expect(R.run.failedIds.join()).toContain('third-scenario');
    expect(R.run.report.snapshot.status).toBe('VERIFIED'); // the stability check knows those files are not in git's list
  });
});
