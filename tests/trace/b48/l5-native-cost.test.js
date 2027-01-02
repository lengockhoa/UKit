// @test-size large
// b48 lane 5: what the native tests cost, what they cover of the logic that moved to Rust, and which product work was expensive enough to move.
// Recorded numbers: docs/release/evidence/v5-b48-l5-native-cost.json. Live cases need cargo (and, for UKit's own crates, their cached
// dependencies: CARGO_HOME, since the test HOME is empty); the recorded ones need nothing.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NATIVE_OPS } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { REPO, commitAll, mkBase, packPrefix, project, readJson } from './l5-installed.js';
import { cargo, FILES } from './l5-cargo.js';
import { LARGE, available, base, index, setup, teardown } from './l5-installed-native.js';
import { runBatches, tryDefect } from './l5-op-defects.mjs';

const E = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-native-cost.json'));
const CORE = path.join(REPO, 'native/crates/ukit-core/src');
const depsCached = cargo && spawnSync('cargo', ['metadata', '--offline', '--locked', '--format-version', '1'], { cwd: path.join(REPO, 'native'), encoding: 'utf8', maxBuffer: 1e9 }).status === 0;
const STEPS = ['setup', 'compileCold', 'compileWarm', 'tests', 'batchRunner'];
/** Every step ran, and each cost is a measurement: time, memory, and the compiler processes that belong to that step. */
function checkCost(run, passed) {
  expect(Object.keys(run.steps)).toEqual(STEPS);
  for (const s of STEPS) { expect(run.steps[s].exitCode, s).toBe(0); expect(run.steps[s].wallMs, s).toBeGreaterThan(0); expect(run.steps[s].peakMb, s).toBeGreaterThan(5); }
  expect(run.steps.compileCold.rustc).toBeGreaterThan(0); expect([run.steps.compileWarm.rustc, run.steps.tests.rustc]).toEqual([0, 0]);
  expect(run.steps.tests.passed).toBe(passed); const { summary } = run.steps.batchRunner;
  expect(summary.verdict).toBe('PASS'); expect(summary.durationMs).toBeGreaterThan(0); expect(summary.durationMs).toBeLessThanOrEqual(run.steps.batchRunner.wallMs); expect(summary.maxBatchRssMb).toBeGreaterThan(5);
  expect(run.fullColdMs).toBe(run.steps.setup.wallMs + run.steps.compileCold.wallMs + run.steps.tests.wallMs);
}

describe('b48 l5: recorded native cost and coverage', () => {
  it('V5-16:205 UKit\'s own Rust workspace: subprocesses, setup, compilation, memory and full test time of three cold runs', () => {
    expect(E.cost.runs).toHaveLength(3); for (const run of E.cost.runs) checkCost(run, 41);
    expect(E.cost.runs.every((r) => r.steps.compileCold.wallMs > r.steps.tests.wallMs * 5)).toBe(true); // compiling, not testing, is the cost
  });

  it('V5-16:203 every operation that moved to Rust has native tests that notice a defect in it, and the installed runner reports which', () => {
    expect(E.coverage.defects.map((d) => d.op).sort()).toEqual([...NATIVE_OPS].filter((op) => op !== 'codemode').sort()); // the QuickJS codemode op lives in its own crate (ukit-codemode, tests/codemode/native-engine.test.js); the defect record below predates it
    expect([E.coverage.before, E.coverage.after]).toEqual([0, 0].map(() => ({ exitCode: 0, verdict: 'PASS', passed: 76, failed: [] })));
    for (const d of E.coverage.defects) {
      expect(d, d.op).toMatchObject({ exitCode: 1, verdict: 'FAIL' }); expect(d.failed.some((id) => id.includes(`::${d.op}::tests::`)), d.op).toBe(true);
      const own = d.failed.map((id) => id.split('::').slice(1)); const text = Object.fromEntries(own.map(([m]) => [m, fs.readFileSync(path.join(CORE, `${m}.rs`), 'utf8')]));
      for (const id of own) expect(text[id[0]], id.join('::')).toMatch(new RegExp(`#\\[test\\]\\s+fn ${id.at(-1)}\\(`)); // the test named there still exists
    }
  });

  it('V5-16:202 the profile of a real index build names comment stripping as the largest single piece of product work', () => {
    const { self, busyMs } = E.profile; const ms = (re) => self.filter((s) => re.test(s.frame)).reduce((n, s) => n + s.ms, 0);
    const strip = ms(/^RegExp: \(\?:\[=\(:,!|^stripCommentsStringAware /); expect(strip / busyMs).toBeGreaterThan(0.2);
    for (const s of self.filter((x) => !/^RegExp: \(\?:\[=|^stripCommentsStringAware |^\(garbage/.test(x.frame))) expect(s.ms, s.frame).toBeLessThan(strip / 3);
  });
});

describe.skipIf(!available)('b48 l5: the expensive work in the installed index build', () => {
  beforeAll(setup, 240_000);
  afterAll(teardown);
  const calls = (env, name) => {
    const cov = fs.mkdtempSync(path.join(base, 'cov-')); const r = index('build-index.mjs', { env: { ...env, NODE_V8_COVERAGE: cov } }); expect(r.code).toBe(0); let n = 0;
    for (const f of fs.readdirSync(cov)) for (const s of readJson(path.join(cov, f)).result) if (/lib\/index-core\.mjs$/.test(s.url)) for (const fn of s.functions) if (fn.functionName === name) n += fn.ranges[0].count;
    return { n, content: r.content };
  };
  it('V5-16:202 that work is deterministic, is done once per source file in JavaScript, and is what the native path takes over', () => {
    const js = [1, 2].map(() => calls({ UKIT_NATIVE: '0' }, 'stripCommentsStringAware')); const native = calls({}, 'stripCommentsStringAware');
    expect(js[0].n).toBeGreaterThanOrEqual(LARGE); expect(js[1]).toEqual(js[0]); // same input: same calls and the same index
    expect(native.n).toBe(js[0].n - LARGE); expect(native.content).toEqual(js[0].content);
  }, 60_000);
});

describe.skipIf(!cargo || process.platform === 'win32')('b48 l5: live cost and coverage', () => {
  let b; let prefix; beforeAll(() => { b = mkBase('native-cost'); prefix = packPrefix(b); }, 240_000);
  afterAll(() => { if (b) fs.rmSync(b, { recursive: true, force: true }); });

  it('V5-16:205 the same measurement on a small workspace separates cold from warm, and a failing test fails it', () => {
    const root = project(b, 'small', FILES, prefix); spawnSync('cargo', ['generate-lockfile', '--offline'], { cwd: root }); commitAll(root);
    const run = (dir) => { const r = spawnSync(process.execPath, [path.join(REPO, 'tests/trace/b48/l5-cargo-cost.mjs'), root, path.join(b, dir)], { encoding: 'utf8', timeout: 170_000 }); return { code: r.status, ...JSON.parse(r.stdout) }; };
    const ok = run('t1'); expect(ok.code).toBe(0); checkCost(ok, 4);
    const f = path.join(root, 'crates/other/src/lib.rs'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('{ 7 }', '{ 8 }'));
    const bad = run('t2'); expect(bad.code).toBe(1); expect(bad.steps.batchRunner).toMatchObject({ exitCode: 1, summary: { verdict: 'FAIL' } });
  }, 240_000);

  it.skipIf(!depsCached)('V5-16:203 live: the installed runner over the native tests passes, and fails on a defect in the hash operation', () => {
    const files = {}; const walk = (d) => { for (const e of fs.readdirSync(path.join(REPO, 'native', d), { withFileTypes: true })) { const p = path.posix.join(d, e.name); if (e.name === 'target') continue; if (e.isDirectory()) walk(p); else files[p] = fs.readFileSync(path.join(REPO, 'native', p), 'utf8'); } };
    walk('crates'); for (const f of ['Cargo.toml', 'Cargo.lock']) files[f] = fs.readFileSync(path.join(REPO, 'native', f), 'utf8');
    const root = project(b, 'own', files, prefix); const before = runBatches(root); expect(before).toMatchObject({ exitCode: 0, verdict: 'PASS', failed: [] });
    const bad = tryDefect(root, 'hash'); expect(bad).toMatchObject({ exitCode: 1, verdict: 'FAIL' }); expect(bad.failed.join(' ')).toContain('::hash::tests::');
    expect(bad.passed + bad.failed.length).toBe(before.passed); // the rest still ran
  }, 300_000);
});
