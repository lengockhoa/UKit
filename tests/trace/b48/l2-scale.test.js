// @test-size medium
// The scale benchmark (scripts/bench/uve-scale-shipped.mjs) is run here on two small sizes, so what it builds and measures is
// checked on every run; the committed records of the large sizes are then recomputed from their raw rows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeProject, measureSize, timed } from '../../../scripts/bench/uve-scale-shipped.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CLI = path.join(ROOT, 'template_project/.claude/ukit/index/test-batches.mjs');

describe('the benchmark itself', () => {
  let tmp; let home; const r = {};
  const read = (d, f) => fs.readFileSync(path.join(tmp, d, f), 'utf8');
  const tree = (d) => fs.readdirSync(path.join(tmp, d), { recursive: true }).map(String).filter((f) => /\.(js|json)$/.test(f) && !/node_modules/.test(f)).sort().map((f) => [f, read(d, f)]);
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-scale-'))); home = path.join(tmp, 'home'); fs.mkdirSync(home);
    makeProject(path.join(tmp, 'a'), 100); makeProject(path.join(tmp, 'b'), 100);
    r.small = measureSize({ dir: path.join(tmp, 's'), cases: 100, home });
    r.large = measureSize({ dir: path.join(tmp, 'l'), cases: 500, home });
    // the same project with one wrong calculation, run as the benchmark runs it
    const f = path.join(tmp, 's/src/zone/rate.js'); fs.writeFileSync(f, 'export const rate = (n) => n * 3;\n');
    r.fault = timed(path.join(tmp, 's'), home, [CLI, 'run', '--changed', '--framework', 'vitest', '--root', path.join(tmp, 's'), '--json']);
  }, 600_000);
  afterAll(() => tmp && fs.rmSync(tmp, { recursive: true, force: true }));

  it('UVE-P2:L186 UVE-P2:L185 UVE-P2:L187 UVE-P2:L189 every generated test file opens and fills a real database, prepares it in a hook, imports modules and reads a file', () => {
    const tests = fs.readdirSync(path.join(tmp, 'a/tests')); expect(tests.length).toBe(10);
    for (const t of tests) {
      const s = read('a', `tests/${t}`);
      expect(s).toMatch(/beforeAll\(\(\) => \{ db = new DatabaseSync\(':memory:'\); db\.exec\('create table/); expect(s).toContain('afterAll(() => db.close())');
      expect(s).toMatch(/import \{ \w+ as m0 \} from '\.\.\/src\//);
      if (!t.startsWith('zone')) expect(s).toMatch(/readFileSync\([^)]*fixtures/);
    }
  });
  it('UVE-P2:L184 UVE-P2:L188 UVE-P2:L190 UVE-P2:L191 a measured run is the shipped command starting the real framework and collecting its results', () => {
    const { coldRun } = r.small.scenarios;
    expect(coldRun).toMatchObject({ exitCode: 0, verdict: 'PASS', required: 10, selectionRatio: 1 });
    expect(coldRun.wallMs).toBeGreaterThan(r.small.scenarios.coldPlan.wallMs); // the same command without starting the framework
    expect(r.fault.status).not.toBe(0);
    expect(r.fault.json.verdict).toBe('FAIL');
  });
  it('UVE-P2:L195 the generated tests are not no-ops: one wrong calculation fails exactly the tests that use it', () => {
    expect([...new Set(r.fault.json.failedIds.map((x) => x.split(' > ')[0]))].sort()).toEqual([0, 1, 2, 3, 4].map((i) => `tests/zone${i}.test.js`));
  });
  it('UVE-P2:L183 UVE-P2:L192 UVE-P2:L194 finding the tests, reading what earlier runs left and following dependencies are inside the measured commands', () => {
    const s = r.small.scenarios;
    expect(s.discoveryPlan).toMatchObject({ verdict: 'PLANNED', file: 'tests/added.test.js' });
    expect(s.discoveryPlan.required + s.discoveryPlan.cached + s.discoveryPlan.unaffected).toBe(r.small.testFiles + 1); // the new file was found
    expect(s.isolatedPlan).toMatchObject({ required: 5, unaffected: 5 }); // only the import graph can tell these apart
    expect(s.isolatedPlan.indexUpdate.exitCode).toBe(0); expect(s.isolatedPlan.indexUpdate.wallMs).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(tmp, 's/.ukit/storage/uve/evidence'))).toBe(true);
  });
  it('UVE-P2:L197 UVE-P2:L198 UVE-P2:L199 UVE-P2:L200 UVE-P2:L201 cold, unchanged, small, module and shared-core changes are each run and timed', () => {
    const s = r.small.scenarios;
    for (const k of ['coldRun', 'warmUnchanged', 'isolatedRun', 'localizedRun', 'moduleRun', 'sharedRun']) { expect([k, s[k].verdict]).toEqual([k, 'PASS']); expect(s[k].wallMs).toBeGreaterThan(0); }
    const l = r.large.scenarios; // the shared core is the widest change
    expect(l.sharedPlan.required).toBeGreaterThan(l.isolatedPlan.required); expect(l.sharedPlan.required).toBeGreaterThan(l.localizedPlan.required);
  });
  it('UVE-P2:L202 a new test file, a dependency update and a configuration change are measured too, and the last two select every test', () => {
    for (const x of [r.small, r.large]) for (const k of ['configPlan', 'dependencyPlan']) { expect(x.scenarios[k].required).toBe(x.testFiles); expect(x.scenarios[k].wallMs).toBeGreaterThan(0); }
    expect(r.small.scenarios.discoveryPlan.wallMs).toBeGreaterThan(0);
  });
  it('UVE-P2:L203 the same size gives the same project, byte for byte, and results that a program can read', () => {
    expect(tree('a')).toEqual(tree('b')); expect(tree('a').length).toBeGreaterThan(50);
    expect(JSON.parse(JSON.stringify(r.small))).toEqual(r.small);
  });
  it('UVE-P2:L173 the benchmark scales by one number: the same generator builds every size, each a larger project of the same shape', () => {
    const kinds = (d) => [...new Set(tree(d).map(([f]) => f.split(path.sep).join('/').replace(/\d+/g, 'N')))].sort();
    expect(kinds('b')).toEqual(kinds('a')); expect(tree('l').length).toBeGreaterThan(tree('s').length); expect(r.large.testFiles).toBeGreaterThanOrEqual(3 * r.small.testFiles);
    const shape = (d) => kinds(d).filter((f) => /^(src|tests)\//.test(f)); expect(shape('l')).toEqual(expect.arrayContaining(shape('a').filter((f) => f.startsWith('src/'))));
    expect(Object.keys(r.large.scenarios)).toEqual(Object.keys(r.small.scenarios));
    const { sizes, command } = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-scale.json'), 'utf8')).current;
    expect(command).toContain('uve-scale-shipped.mjs'); expect(sizes).toHaveLength(6); expect(sizes.at(-1).cases).toBeGreaterThan(90 * sizes[0].cases);
    for (const [i, s] of sizes.entries()) if (i) for (const k of ['cases', 'testFiles', 'modules', 'importEdges']) expect(s[k], `${s.cases} ${k}`).toBeGreaterThan(sizes[i - 1][k]);
  });
  it('UVE-P2:L182 the synthetic tests carry real overhead at every size: no file is an empty assertion, and running them costs far more than planning them', () => {
    for (const d of ['s', 'l']) {
      const files = fs.readdirSync(path.join(tmp, d, 'tests')).filter((f) => f.endsWith('.test.js')); expect(files.length).toBeGreaterThanOrEqual(10);
      for (const t of files) { const s = read(d, `tests/${t}`); expect(s, t).toMatch(/from '\.\.\/src\//); expect(s, t).toContain('new DatabaseSync('); expect(s, t).toContain('beforeAll('); expect(s, t).toContain('expect('); }
      expect(files.filter((t) => read(d, `tests/${t}`).includes('readFileSync(')).length, d).toBeGreaterThanOrEqual(files.length - 5); // all but the five of the small region
    }
    for (const x of [r.small, r.large]) { expect(x.scenarios.coldRun.cpuS).toBeGreaterThan(x.scenarios.coldPlan.cpuS); expect(x.scenarios.coldRun.verdict).toBe('PASS'); }
    const { sizes } = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-scale.json'), 'utf8')).current;
    for (const s of sizes) expect(s.scenarios.coldRun.cpuS / s.testFiles, String(s.cases)).toBeGreaterThan(0.2); // starting a framework per file, importing, preparing a database
  });
  it('UVE-P2:L218 a small change in a fixed region selects the same tests whatever the size of the project', () => {
    expect(r.large.testFiles).toBeGreaterThanOrEqual(3 * r.small.testFiles);
    expect(r.small.scenarios.isolatedPlan.required).toBe(5); expect(r.large.scenarios.isolatedPlan.required).toBe(5);
  });
});
