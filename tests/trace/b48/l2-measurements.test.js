// @test-size small
// Part 2 measurements. The raw records come from scripts/bench/uve-scale-shipped.mjs, scripts/bench/uve-real-repo.mjs,
// scripts/e2e/v5-uve-node10k-installed.mjs and vitest's own reports; every claim below is recomputed from the raw rows,
// never read from a stored conclusion. Each record names the commit it measured.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (n) => JSON.parse(fs.readFileSync(new URL(`../../../docs/release/evidence/v5-b48-l2-${n}.json`, import.meta.url), 'utf8'));
const scale = read('scale'); const now = scale.current; const before = scale.beforeListingFix;
const suites = read('suites'); const real = read('real-repo'); const ten = read('node10k'); const table = read('measurement-table').rows;
const at = (rec, n) => rec.sizes.find((s) => s.cases >= n && s.cases < n * 1.5);
const small = at(now, 1000); const big = at(now, 100_000);
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
const row = (id) => { const r = table.filter((x) => x.item === `UVE-P2:${id}`); expect(r, id).toHaveLength(1); return r[0]; };
// The last large run is the one after the last engine change; the small ones behind it repeat single files.
const recent = suites.runs.slice(suites.runs.findLastIndex((r) => r.files > 50)).map((r) => r.commit);
const lastRun = (list) => { for (const f of list) expect(recent, f).toContain(suites.files[f]?.commit); return list; };
const passed = (list) => list.map((f) => { const r = suites.files[f]; expect(r, f).toMatchObject({ status: 'passed', failed: 0 }); expect(r.passed, f).toBeGreaterThan(0); return r; });

describe('UVE part 2: measurements', () => {
  for (const [id, n] of [['L174', 1000], ['L175', 5000], ['L176', 10_000], ['L177', 25_000], ['L178', 50_000], ['L179', 100_000]]) {
    it(`UVE-P2:${id} the shipped engine was measured on a project of ${n} test cases, every scenario ended well`, () => {
      const s = at(now, n); expect(s.gateOpen).toBe(true);
      for (const k of ['coldPlan', 'coldRun', 'warmUnchanged', 'isolatedPlan', 'isolatedRun', 'localizedPlan', 'sharedPlan', 'configPlan', 'dependencyPlan', 'discoveryPlan']) {
        const x = s.scenarios[k]; expect(x, k).toMatchObject({ exitCode: 0, verdict: /Run$|Unchanged$/.test(k) ? 'PASS' : 'PLANNED' }); expect(Math.min(x.wallMs, x.cpuS, x.peakRssMb), k).toBeGreaterThan(0);
      }
    });
  }
  it('UVE-P2:L180 a project of 200,000 cases was indexed and planned too; it had no recorded full run, so every file stayed required', () => {
    const s = at(scale.withRunnerSupport, 200_000); expect(s.testFiles).toBeGreaterThan(5000); expect(s.indexFull).toMatchObject({ exitCode: 0 }); expect(s.scenarios.coldRun).toBeUndefined();
    for (const k of ['coldPlan', 'isolatedPlan', 'sharedPlan', 'configPlan']) { const x = s.scenarios[k]; expect(x, k).toMatchObject({ exitCode: 0, verdict: 'PLANNED', required: s.testFiles }); expect(Math.min(x.wallMs, x.cpuS, x.peakRssMb), k).toBeGreaterThan(0); }
  });
  it('UVE-P2:L215 no size hides required work: every file is required, cached or unaffected, unknown edits require all, and the slow figures that led to a fix are kept', () => {
    for (const s of [...now.sizes, ...before.sizes]) for (const [k, x] of Object.entries(s.scenarios)) expect(x.required + x.cached + x.unaffected, `${s.cases} ${k}`).toBe(s.testFiles + (k === 'discoveryPlan' ? 1 : 0)); // that one adds a test file
    for (const s of now.sizes) for (const k of ['coldRun', 'configPlan', 'dependencyPlan']) expect(s.scenarios[k].required, `${s.cases} ${k}`).toBe(s.testFiles);
    for (const s of before.sizes) { const a = s.scenarios.isolatedRun; const b = now.sizes.find((x) => x.cases === s.cases).scenarios.isolatedRun; expect(b.required).toBe(a.required); expect(b.cpuS).toBeLessThan(a.cpuS); }
  });
  it('UVE-P2:L196 at least five scenarios are measured at every size, and at the sizes up to 10,000 all six kinds of change were really run', () => {
    for (const s of now.sizes) { const run = Object.entries(s.scenarios).filter(([, x]) => x.wallMs > 0 && x.cpuS > 0); expect(run.length, String(s.cases)).toBeGreaterThanOrEqual(5); }
    const RUNS = ['coldRun', 'warmUnchanged', 'isolatedRun', 'localizedRun', 'moduleRun', 'sharedRun'];
    const all = now.sizes.filter((s) => RUNS.every((k) => s.scenarios[k]?.verdict === 'PASS')); expect(all.map((s) => s.cases)).toEqual(now.sizes.slice(0, 3).map((s) => s.cases)); expect(all.at(-1).cases).toBeGreaterThan(10_000);
    for (const s of now.sizes.slice(3)) for (const k of ['coldRun', 'warmUnchanged', 'isolatedRun', 'localizedPlan', 'sharedPlan', 'configPlan', 'dependencyPlan', 'discoveryPlan']) expect(s.scenarios[k]?.exitCode, `${s.cases} ${k}`).toBe(0);
  });
  it('UVE-P2:L217 the cost of a small change does not grow in line with the project: over every step it grows less than the number of cases, and a hundred times the cases cost under five times as much', () => {
    const cost = (s) => s.scenarios.isolatedRun.cpuS + s.scenarios.isolatedPlan.indexUpdate.cpuS; const { sizes } = now;
    expect(new Set(sizes.map((s) => s.scenarios.isolatedRun.required)).size).toBe(1); // the same change with the same impact
    for (const [i, s] of sizes.entries()) if (i) expect(cost(s) / cost(sizes[i - 1]), String(s.cases)).toBeLessThan(0.85 * (s.cases / sizes[i - 1].cases));
    expect(big.cases / small.cases).toBeGreaterThan(95); expect(cost(big) / cost(small)).toBeLessThan(5);
    expect(big.scenarios.coldRun.cpuS / small.scenarios.coldRun.cpuS).toBeGreaterThan(90); // running everything does grow with it
  });
  it('UVE-P2:L219 UVE-P2:L536 UVE-P2:L643 UVE-P2:L645 from 1,000 and 10,000 to 100,000 cases a small change costs far less extra CPU than the full run', () => {
    for (const from of [small, at(now, 10_000)]) {
      const full = big.scenarios.coldRun.cpuS - from.scenarios.coldRun.cpuS; const tiny = big.scenarios.isolatedRun.cpuS - from.scenarios.isolatedRun.cpuS;
      expect(big.scenarios.isolatedRun.required).toBe(from.scenarios.isolatedRun.required);
      expect(full).toBeGreaterThan(100); expect(tiny).toBeLessThan(full / 20);
    }
  });
  it('UVE-P2:L222 at 100,000 cases the whole decision, index update included, takes under a minute', () => {
    const x = big.scenarios.isolatedPlan; expect(x.required).toBeLessThan(10); expect(x.wallMs + x.indexUpdate.wallMs).toBeLessThan(60_000);
  });
  it('UVE-P2:L207 a small change gets its test result within 60 seconds at every size', () => {
    for (const s of now.sizes) { const x = s.scenarios.isolatedRun; expect(x.verdict).toBe('PASS'); expect(x.wallMs + x.indexUpdate.wallMs, String(s.cases)).toBeLessThanOrEqual(60_000); }
  });
  it('UVE-P2:L619 UVE-P2:L621 with 50,000 cases one changed function requires a few files and reuses evidence for others', () => {
    const s = at(now, 50_000); const x = s.scenarios.localizedPlan;
    expect(x.required).toBeGreaterThan(0); expect(x.required).toBeLessThan(s.testFiles / 50); expect(x.cached).toBeGreaterThan(0); expect(x.required + x.cached + x.unaffected).toBe(s.testFiles);
  });

  it('UVE-P2:L181 UVE-P2:L221 discovery was timed on this repository and its real tests as well as on generated projects', () => {
    expect(real.checkouts).toHaveLength(3); expect(new Set(real.checkouts.map((c) => c.commit)).size).toBe(3);
    for (const c of real.checkouts) {
      expect(c.dirty).toBe(''); expect(c.discovery).toHaveLength(5);
      for (const d of c.discovery) { expect(d).toMatchObject({ exit: 0 }); expect(d.files).toBeGreaterThan(1000); expect(d.wallMs).toBeGreaterThan(0); }
      expect(c.caseListing[0].wallMs).toBeGreaterThan(median(c.discovery.map((d) => d.wallMs))); // importing every file is the slow way
    }
    for (const s of now.sizes) expect(s.scenarios.warmUnchanged.wallMs).toBeGreaterThan(0);
  });
  it('UVE-P2:L543 UVE-P2:L544 UVE-P2:L545 UVE-P2:L546 test counts and discovery times of the first and the last commit match the raw samples', () => {
    [['L543', 'L545'], ['L544', 'L546']].forEach(([count, time], i) => {
      const c = [real.checkouts[0], real.checkouts.at(-1)][i];
      expect(row(count)).toMatchObject({ status: 'measured', value: { commit: c.commit, files: c.discovery[0].files, cases: c.caseListing[0].cases } });
      expect(c.caseListing[0].cases).toBeGreaterThan(c.discovery[0].files);
      expect(row(time)).toMatchObject({ status: 'measured', value: { commit: c.commit, medianWallMs: median(c.discovery.map((d) => d.wallMs)) } });
    });
  });
  it('UVE-P2:L549 UVE-P2:L550 UVE-P2:L551 UVE-P2:L552 UVE-P2:L553 UVE-P2:L554 cost figures match the raw rows', () => {
    const cost = (s, k) => ({ cases: s.cases, wallMs: s.scenarios[k].wallMs, cpuS: s.scenarios[k].cpuS, peakRssMb: s.scenarios[k].peakRssMb });
    expect(row('L549').value).toEqual(cost(big, 'coldRun')); expect(row('L550').value).toEqual(cost(big, 'warmUnchanged')); expect(row('L551').value).toEqual(cost(big, 'isolatedRun'));
    expect(row('L552').value).toMatchObject(cost(at(now, 10_000), 'sharedRun'));
    expect(row('L553').value).toEqual({ largestProcessMb: Math.max(...now.sizes.flatMap((s) => Object.values(s.scenarios).map((x) => x.peakRssMb))) });
    expect(row('L554').value).toEqual({ cases: big.cases, cold: big.scenarios.coldRun.cpuS, smallChange: big.scenarios.isolatedRun.cpuS });
  });
  it('UVE-P2:L555 UVE-P2:L556 UVE-P2:L557 UVE-P2:L558 ratios, misses and detected faults match the raw rows', () => {
    const s = at(now, 10_000); expect(row('L555').value.ratio).toBeCloseTo(s.scenarios.localizedRun.cached / s.testFiles, 4);
    for (const x of now.sizes) { const v = row('L556').value[x.cases]; expect(v.isolated).toBeCloseTo(x.scenarios.isolatedPlan.required / x.testFiles, 4); expect(v.shared).toBeCloseTo(x.scenarios.sharedPlan.required / x.testFiles, 4); }
    const c = now.calibration.stats; expect(c.errored).toBe(0); expect(c.detected).toBeGreaterThan(5);
    expect(row('L557').value).toMatchObject({ comparisons: c.comparisons, misses: c.misses }); expect(row('L558').value).toEqual({ planted: c.comparisons, failedATest: c.detected, ofThoseMissedBySelection: c.misses });
  });
  it('UVE-P2:L559 UVE-P2:L560 UVE-P2:L561 isolation, environment and platform figures match the reports, a platform is verified only by its own record', () => {
    const sum = (l) => ({ files: l.length, passed: l.reduce((n, r) => n + r.passed, 0), failed: 0 });
    expect(row('L559').value).toEqual(sum(passed(['tests/index/worktreeSnapshot.test.js', 'tests/trace/b48/l2-concurrent.test.js'])));
    expect(row('L560').value).toEqual(sum(passed(['tests/index/uvePreflight.test.js', 'tests/trace/b22/uvePreflightEnvironmentClasses.test.js', 'tests/trace/b48/l2-preflight.test.js'])));
    const p = row('L561').value; const known = JSON.parse(fs.readFileSync('docs/release/evidence/uve-platforms.json', 'utf8')).platforms; expect(Object.keys(p).sort()).toEqual(Object.keys(known).sort());
    for (const [k, v] of Object.entries(p)) { expect(v.startsWith('verified ('), k).toBe(known[k].status === 'verified'); if (known[k].status === 'verified') { expect(v).toContain(known[k].source.split('/').at(-1)); expect(fs.existsSync(known[k].source), k).toBe(true); } }
  });
  it('UVE-P2:L542 UVE-P2:L548 the final figures are those of the released commit: its verification and the whole corpus on it', () => {
    const f = read('final-verification'); const ev = (n) => JSON.parse(fs.readFileSync(`docs/release/evidence/${n}`, 'utf8')); const check = ev('v5287-final-check.json'); const corpus = ev('v5-b48-l7-corpus-warm.json');
    const ms = (a, b) => Date.parse(b) - Date.parse(a); expect([check.result, check.commit, corpus.release.commit]).toEqual(['passed', f.commit, f.commit]);
    expect(row('L548').value).toEqual({ commit: f.commit, releaseVerifyMs: ms(check.startedAt, check.finishedAt), wholeCorpusMs: corpus.runs[0].wallMs, unchangedMs: corpus.runs[1].wallMs });
    for (const id of ['L544', 'L546']) expect(row(id).value.commit).toBe(f.commit);
  });
  it('UVE-P2:L562 the way to npm is timed on the released commit, from the start of its verification', () => {
    const f = read('final-verification'); const ev = (n) => JSON.parse(fs.readFileSync(`docs/release/evidence/${n}`, 'utf8')); const check = ev('v5287-final-check.json'); const prov = ev('v5287-provenance.json');
    expect(prov.source.commit).toBe(check.commit); expect(row('L562').value).toEqual({ commit: check.commit, wallMs: Date.parse(prov.registry.publishedAt) - Date.parse(check.startedAt) }); expect(f.release.wallMs).toBe(row('L562').value.wallMs);
  });
  it('UVE-P2:L563 every requested figure has one entry: a measured value with its raw record, or "unavailable" with the reason', () => {
    for (let n = 543; n <= 562; n += 1) {
      const r = row(`L${n}`); expect(['measured', 'unavailable']).toContain(r.status);
      if (r.status === 'measured') { expect(r.value).not.toBeNull(); expect(() => read(r.source)).not.toThrow(); } else { expect(r.value).toBeNull(); expect(r.why.length).toBeGreaterThan(20); }
    }
    expect(table).toHaveLength(20);
  });

  it('UVE-P2:L517 the existing suites around the engine, the index, the native part and the release gate were run and every file ended green, including those that first failed', () => {
    const all = Object.keys(suites.files); expect(all.length).toBeGreaterThan(300); passed(all);
    for (const dir of ['tests/index/', 'tests/index/uve/', 'tests/native/', 'tests/trace/']) expect(all.some((f) => f.startsWith(dir)), dir).toBe(true);
    expect(suites.failedInFirstRun.length).toBeGreaterThan(0); expect(suites.runs.map((r) => r.dirty)).toEqual(['', '', '', '', '']);
    for (const f of suites.failedInFirstRun) expect(suites.files[f.file].commit, f.file).not.toBe(f.commit);
  });
  it('UVE-P2:L573 the selection and cache suites all passed in the recorded run', () => {
    const files = Object.keys(suites.files).filter((f) => /(uve|testImpact|impact|evidence|cache|l2-(shadow|conservative|semantic|ranking|lean))/i.test(f)); expect(files.length).toBeGreaterThan(20); passed(lastRun(files));
  });
  it('UVE-P2:L581 the concurrency, cancellation, corruption and migration suites all passed in the recorded run', () => {
    passed(lastRun(['tests/trace/b48/l2-concurrent.test.js', 'tests/index/uve/uveConcurrentRuns.test.js', 'tests/index/w78TestRunConcurrency.test.js', // two sessions at once
      'tests/trace/b48/l2-cleanup.test.js', // cancelled, crashed and failed runs
      'tests/native/impactRecovery.test.js', 'tests/native/impactLockOwner.test.js', 'tests/index/uve/uveTrust.test.js', // damaged stores and locks
      'tests/trace/b48/l2-rollback.test.js', 'tests/trace/b22/uveUpdatePreservesState.test.js'])); // updates and state kept over them
  });
  it('UVE-P2:L611 UVE-P2:L613 the installed package served a Node project of 10,000 cases with no Rust compiler and no network', () => {
    expect(ten.platform).toMatch(/^darwin-/); expect(ten.project.cases).toBeGreaterThanOrEqual(10_000); expect(ten.ukitInstall.exit).toBe(0); expect(ten.candidate.installed).toContain('npm pack');
    expect(ten.absent).toEqual({ cargo: true, rustc: true, rustup: true }); expect(ten.network).toBe('EPERM');
    expect(ten.first.verdict).toBe('PASS');
    const f = ten.afterFault; expect(f.planned.authority).toBe('native-impact'); expect(f.planned.selection.required).toBeGreaterThan(0); expect(f.planned.selection.required).toBeLessThan(ten.project.testFiles / 10);
    expect(f.run.verdict).toBe('FAIL'); expect(f.run.failedFiles.length).toBeGreaterThan(0); expect(f.run.failedFiles.every((x) => /zone/.test(x))).toBe(true);
  });
});
