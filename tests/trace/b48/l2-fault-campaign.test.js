// UVE part 2, sections 5-6: blind selection vs the full suite, on seeded faults, through the shipped CLI and native binary.
// For every fault: seed on a clean equivalent snapshot, plan (blind), run the full suite, run only the selected files, compare.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, required, failingFiles, NATIVE, PRODUCT } from './l2-project.mjs';

const sub = (a, b) => (s) => { if (!s.includes(a)) throw new Error(`seed text missing: ${a}`); return s.replace(a, b); };
const FAULTS = {
  arithmetic: ['src/domain/manday.js', sub('hours / HOURS', 'hours * HOURS'), ['manday', 'payroll', 'invoice', 'capacity']],
  conditional: ['src/domain/overtime.js', sub('hours > 8', 'hours <= 8'), ['overtime']],
  nullCheck: ['src/domain/person.js', sub("(p == null ? 'unknown' : p.name)", 'p.name'), ['person']],
  permission: ['src/auth/permission.js', sub("u.role === 'manager'", 'Boolean(u.role)'), ['permission']],
  serialization: ['src/api/serialize.js', sub('JSON.stringify(Object.fromEntries(RESPONSE_KEYS.map((k) => [k, r[k]])))', 'JSON.stringify(r)'), ['serialize']],
  dbMapping: ['src/db/mapper.js', sub('row.worked_hours', 'row.hours'), ['mapper']],
  validation: ['src/api/validate.js', sub(' || n < 0', ''), ['validate']],
  apiContract: ['src/api/contract.js', sub("'mandays'", "'days'"), ['serialize']],
  configDefault: ['src/config/defaults.js', sub('HOURS_PER_DAY = 8', 'HOURS_PER_DAY = 7'), ['manday', 'payroll', 'invoice', 'capacity']],
  race: ['src/async/counter.js', sub('(chain = chain.then(async () => { const v = s.n; await null; s.n = v + 1; }))', '(async () => { const v = s.n; await null; s.n = v + 1; })()'), ['counter']],
  leak: ['src/io/handles.js', sub('try { return fn(h); } finally { open.delete(h); }', 'const r = fn(h); open.delete(h); return r;'), ['handles']],
  fixture: ['tests/fixtures/employee.json', sub('"worked_hours":16', '"worked_hours":0'), ['mapper']],
  generated: ['src/generated/routes.js', () => null, ['routes']],
  dependency: ['package.json', sub('1.2.3', '2.0.0'), ['deps']],
  sharedUtility: ['src/shared/round.js', sub('Math.round', 'Math.ceil'), ['round']],
  security: ['src/auth/sanitize.js', sub("replace(/[<>]/g, '')", 'trim()'), ['sanitize']],
};
const T = (n) => `tests/${n}.test.js`;
let p; let baseline; let after; const R = {};

describe.skipIf(!NATIVE)('UVE part 2: intelligent selection against the full suite', () => {
  beforeAll(async () => {
    p = await makeRepo();
    baseline = (await p.cli(['run', '--changed'])).json; // commits the native checkpoint
    for (const [name, [file, mutate]] of Object.entries(FAULTS)) {
      const clean = { head: p.git('rev-parse', 'HEAD^{tree}').stdout.trim(), dirty: p.git('status', '--porcelain').stdout.trim() };
      await p.edit(file, mutate(p.read(file)));
      const plan = (await p.cli(['plan', '--changed'])).json.plan;
      const selected = required(plan);
      let t = Date.now(); const full = (await p.cli(['run'])).json; const fullMs = Date.now() - t;
      t = Date.now(); const sel = (await p.cli(['run', '--', ...selected])).json; const selMs = Date.now() - t;
      R[name] = { file, clean, plan, selected, full, sel, fullMs, selMs, failing: failingFiles(full), selFailing: failingFiles(sel), universe: Object.keys(plan.files).length };
      await p.restore(file);
    }
    after = (await p.cli(['run'])).json;
  }, 900_000);
  afterAll(() => p?.cleanup());

  const all = () => Object.values(R);
  const caught = (name) => {
    const r = R[name]; const want = FAULTS[name][2].map(T).sort();
    expect(r.failing).toEqual(want); // the full suite really detects this seeded defect, in exactly these files
    expect(r.selected).toEqual(expect.arrayContaining(want)); // the blind plan had selected them
    expect(r.selFailing).toEqual(want); // running the selection alone shows the same red
    expect(r.plan.changed).toContain(r.file);
  };

  it('UVE-P2:L021 L036 the plan never hides a failing test: every file is accounted for and none that failed was called unaffected or cached', () => {
    for (const r of all()) {
      const c = r.plan.counts;
      expect(c.executed + c.cached + c.unaffected + c.required).toBe(r.universe);
      expect(r.failing.filter((f) => r.plan.files[f].status !== 'required')).toEqual([]);
      expect(r.sel.verdict).toBe('FAIL');
    }
  });
  it('UVE-P2:L124 the selected set is computed before any result exists', () => {
    for (const r of all()) { expect(r.selected.length).toBeGreaterThan(0); expect(r.plan.counts.executed).toBe(0); for (const f of r.selected) expect(r.plan.files[f].reasons.length).toBeGreaterThan(0); }
  });
  it('UVE-P2:L125 the selected tests are executed, all of them and nothing else', () => {
    for (const r of all()) expect(Object.keys(r.sel.fileResults).sort()).toEqual(r.selected);
  });
  it('UVE-P2:L126 the full available suite is executed for every comparison', () => {
    for (const r of all()) expect(Object.keys(r.full.fileResults)).toHaveLength(r.universe);
    expect(baseline.verdict).toBe('PASS');
  });
  it('UVE-P2:L127 UVE-P2:L128 full and selected results are compared and no failure lies outside the selection', () => {
    for (const r of all()) { expect(r.selFailing).toEqual(r.failing); expect(r.failing.filter((f) => !r.selected.includes(f))).toEqual([]); }
  });
  it('UVE-P2:L144 every comparison starts from the same clean tree and the suite is green before and after the campaign', () => {
    expect(new Set(all().map((r) => r.clean.head)).size).toBe(1);
    expect(all().map((r) => r.clean.dirty)).toEqual(all().map(() => ''));
    expect([baseline.verdict, after.verdict]).toEqual(['PASS', 'PASS']);
  });
  it('UVE-P2:L133 selection recall over all failing files is 1', () => {
    const fail = all().flatMap((r) => r.failing.map((f) => r.selected.includes(f)));
    expect(fail.length).toBeGreaterThanOrEqual(16);
    expect(fail.filter(Boolean).length / fail.length).toBe(1);
  });
  it('UVE-P2:L134 fault detection recall is 1: every seeded fault turns the selection red', () => {
    expect(all().filter((r) => r.failing.length > 0)).toHaveLength(16);
    expect(all().filter((r) => r.sel.verdict === 'FAIL')).toHaveLength(16);
  });
  it('UVE-P2:L135 the false-negative count is 0 for every fault', () => {
    expect(Object.fromEntries(Object.entries(R).map(([k, r]) => [k, r.failing.filter((f) => !r.selected.includes(f)).length]))).toEqual(Object.fromEntries(Object.keys(FAULTS).map((k) => [k, 0])));
  });
  it('UVE-P2:L136 false positives (selected but green) are counted and bounded where the change is isolated', () => {
    const fp = Object.fromEntries(Object.entries(R).map(([k, r]) => [k, r.selected.filter((f) => !r.failing.includes(f)).length]));
    expect(fp.conditional).toBe(0); // nothing but the one test that imports it: every other import closure is unchanged
    expect(fp.permission).toBe(0);
    expect(fp.dependency).toBe(17); // a manifest change deliberately runs everything
  });
  it('UVE-P2:L137 the selection ratio is small for isolated changes and 1 for a manifest change', () => {
    const ratio = (n) => R[n].selected.length / R[n].universe;
    expect(ratio('conditional')).toBeLessThan(0.15); expect(ratio('arithmetic')).toBeLessThan(0.35); expect(ratio('dependency')).toBe(1);
  });
  it('UVE-P2:L138 the execution cost reduction is measured against the full run', () => {
    const narrow = all().filter((r) => r.selected.length < r.universe);
    expect(narrow.length).toBeGreaterThanOrEqual(12);
    const cost = (s) => Object.values(s.fileResults).length;
    expect(narrow.reduce((s, r) => s + cost(r.sel), 0) / narrow.reduce((s, r) => s + cost(r.full), 0)).toBeLessThan(0.3);
    expect(narrow.reduce((s, r) => s + r.selMs, 0)).toBeLessThan(narrow.reduce((s, r) => s + r.fullMs, 0)); // measured wall time
  });

  it('UVE-P2:L147 all sixteen kinds of fault were planted: sixteen different real edits, each of which makes the full suite fail', () => {
    expect(Object.keys(R)).toHaveLength(16); expect(Object.keys(R)).toEqual(Object.keys(FAULTS));
    const edits = Object.values(FAULTS).map(([file, mutate]) => { const was = PRODUCT[file]; const now = mutate(was); expect(now, file).not.toBe(was); return `${file}\n${now}`; });
    expect(new Set(edits).size).toBe(16);
    for (const [k, r] of Object.entries(R)) { expect([k, r.full.verdict]).toEqual([k, 'FAIL']); expect(r.failing.length, k).toBeGreaterThan(0); }
  });
  it('UVE-P2:L148 a wrong arithmetic result is caught, with the workflows built on it', () => caught('arithmetic'));
  it('UVE-P2:L149 an inverted conditional is caught', () => caught('conditional'));
  it('UVE-P2:L150 a missing null check is caught', () => caught('nullCheck'));
  it('UVE-P2:L151 an incorrect permission check is caught', () => caught('permission'));
  it('UVE-P2:L152 an incorrect serialization is caught', () => caught('serialization'));
  it('UVE-P2:L153 a wrong database field mapping is caught', () => caught('dbMapping'));
  it('UVE-P2:L154 a missing validation is caught', () => caught('validation'));
  it('UVE-P2:L155 an incompatible API contract is caught in its consumer', () => caught('apiContract'));
  it('UVE-P2:L156 an incorrect configuration default is caught in every consumer', () => caught('configDefault'));
  it('UVE-P2:L157 a race condition is caught', () => caught('race'));
  it('UVE-P2:L158 a resource leak is caught', () => caught('leak'));
  it('UVE-P2:L159 a broken fixture dependency is caught', () => caught('fixture'));
  it('UVE-P2:L160 a missing generated file is caught', () => caught('generated'));
  it('UVE-P2:L161 an altered package dependency is caught', () => caught('dependency'));
  it('UVE-P2:L162 a shared utility regression is caught and its transitive consumers are selected', () => {
    caught('sharedUtility');
    expect(R.sharedUtility.selected).toEqual(expect.arrayContaining(['manday', 'payroll', 'invoice', 'capacity'].map(T)));
  });
  it('UVE-P2:L163 a security-sensitive behaviour change is caught', () => caught('security'));
  it('UVE-P2:L146 UVE-P2:L165 UVE-P2:L167 the known failing tests come from the full run and each relevant one was selected', () => {
    expect(Object.keys(R)).toEqual(Object.keys(FAULTS));
    for (const [k, r] of Object.entries(R)) { expect(r.failing).toEqual(FAULTS[k][2].map(T).sort()); for (const f of r.failing) expect(r.plan.files[f].status).toBe('required'); }
    expect(Object.keys(PRODUCT).filter((f) => f.endsWith('.test.js'))).toHaveLength(18);
  });
});
