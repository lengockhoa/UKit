// @test-size large
// b48 lane 5: scripts/bench/native-rust-trace.mjs run for real on an isolated copy of the shipped index code (real cargo, real binary).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { decideNewNative, decideOp } from '../../../scripts/bench/native-trace-decision.mjs';
import { REPO, readJson, sha256, write } from './l5-installed.js';

const key = prebuildKeyFor();
const prebuilt = key && fs.existsSync(path.join(REPO, 'prebuilds', key));
const cargo = spawnSync('cargo', ['--version'], { encoding: 'utf8' }).status === 0;
let base; let copy; let one; let two;

const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: copy, encoding: 'utf8' });
function trace(name, ...args) {
  const out = path.join(base, name);
  const r = spawnSync(process.execPath, [path.join(copy, 'scripts/bench/native-rust-trace.mjs'), '--runs', '3', '--out', out, ...args], { cwd: copy, encoding: 'utf8', timeout: 280_000, env: { ...process.env, UKIT_NATIVE_BIN: '' } });
  if (r.status !== 0) throw new Error(`trace failed: ${r.stderr.slice(-600)}`);
  return readJson(out);
}

describe('b48 l5: native decision rules (pure)', () => {
  const t = (medianMs, minMs) => ({ medianMs, minMs });
  it('an op gain counts only beyond the spread of its own two sides', () => {
    expect(decideOp({ js: t(110, 100), native: t(100, 98), mismatches: 0 })).toMatchObject({ decision: 'marginal-keep-either', noiseFloor: 1.1 });
    expect(decideOp({ js: t(110, 109), native: t(100, 98), mismatches: 0 }).decision).toBe('keep-native'); // same medians, less noise
    expect(decideOp({ js: t(100, 99), native: t(130, 128), mismatches: 0 }).decision).toBe('native-slower-keep-js-default-review');
    expect(decideOp({ js: t(900, 890), native: t(100, 99), mismatches: 1 }).decision).toBe('fix-parity-before-use');
    expect(decideOp({ js: t(900, 890), native: t(100, 99), mismatches: null }).decision).toBe('UNKNOWN'); // unmeasured parity is not parity
    expect(decideOp({ js: t(0, 0), native: t(100, 99), mismatches: 0 }).decision).toBe('UNKNOWN');
  });

  it('a new native op is ruled out, left open, rejected or selected by measurement', () => {
    const d = (selfMs, port) => decideNewNative({ residual: { frame: 'parse x.mjs:1', selfMs }, totalSampledMs: 1000, buildTimings: t(110, 100), port });
    expect(d(50)).toMatchObject({ newNativeReplacement: 'none', candidate: { status: 'ruled-out', bestCaseSpeedup: 1.053 } });
    expect(d(500)).toMatchObject({ newNativeReplacement: 'none', candidate: { status: 'port-not-measured', bestCaseSpeedup: 2 } });
    expect(d(500, { js: t(500, 490), native: t(490, 480), mismatches: 0 })).toMatchObject({ newNativeReplacement: 'none', candidate: { status: 'port-rejected' } });
    expect(d(500, { js: t(500, 490), native: t(100, 95), mismatches: 0 })).toMatchObject({ newNativeReplacement: 'parse x.mjs:1', candidate: { status: 'selected' } });
    expect(decideNewNative({ residual: null, totalSampledMs: 1000, buildTimings: t(110, 100) }).newNativeReplacement).toBe('UNKNOWN');
  });
});

describe.skipIf(!cargo || !prebuilt)('b48 l5: native trace producer, real run', () => {
  beforeAll(() => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l5-trace-')));
    copy = path.join(base, 'repo');
    for (const p of ['src', 'package.json', 'scripts/native', 'scripts/bench/native-rust-trace.mjs', 'scripts/bench/native-trace-decision.mjs', 'template_project/.claude/ukit', `prebuilds/${key}`]) {
      fs.cpSync(path.join(REPO, p), path.join(copy, p), { recursive: true, filter: (s) => !s.includes('node_modules') });
    }
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(copy, 'node_modules'));
    write(copy, '.gitignore', 'node_modules\n.cache/\n');
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'one');
    one = trace('one.json');
    // a material change of the measured input: many more symbols to extract, no comments to strip
    for (let i = 0; i < 150; i += 1) write(copy, `src/gen/m${i}.js`, Array.from({ length: 150 }, (_, k) => `export function g${i}_${k}(a) { return a + ${k}; }`).join('\n'));
    git('add', '-A'); git('commit', '-qm', 'two');
    two = trace('two.json', '--skip-bench');
  }, 580_000);
  afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

  const observations = (e) => [...Object.values(e.fixtures), ...Object.values(e.bench.roots), e.coldBuildWallMs, ...Object.values(e.profile), e.decision, ...e.findings];

  for (const id of ['V5-13:175', 'V5-16:114']) {
    it(`${id} the evidence names its producer and every diagnostic observation points back to that run`, () => {
      expect(one.producer).toMatchObject({ script: 'scripts/bench/native-rust-trace.mjs', scriptSha256: sha256(path.join(copy, 'scripts/bench/native-rust-trace.mjs')) });
      expect(one.producer.commit).toBe(git('rev-parse', 'HEAD~1').stdout.trim());
      expect(observations(one).length).toBeGreaterThanOrEqual(3 + 3 + 1 + 4 + 1);
      for (const o of observations(one)) expect(o.producedBy).toBe(one.producer.runId);
      // a second run is its own producer: nothing of it can be mistaken for the first
      expect(two.producer.runId).not.toBe(one.producer.runId);
      for (const o of observations(two)) expect(o.producedBy).toBe(two.producer.runId);
    });
  }

  it('V5-16:104 each native candidate is one named op with a measured parity and a benefit bound it can fail', () => {
    const { ops } = one.decision;
    expect(Object.keys(ops).sort()).toEqual(['discover', 'grep', 'hash', 'strip']);
    for (const [op, d] of Object.entries(ops)) {
      expect(d.mismatches, op).toBe(0);
      expect(one.bench.roots.repo.ops[op].files, op).toBeGreaterThan(0); // and it was measured on files, not on an empty list
      const m = one.bench.roots.repo.ops[op];
      const floor = Math.max(m.jsMedianMs / m.jsMinMs, m.nativeMedianMs / m.nativeMinMs);
      expect(d.noiseFloor, op).toBeCloseTo(floor, 2);
      expect(d.decision === 'keep-native', op).toBe(m.jsMedianMs / m.nativeMedianMs > floor);
    }
  });

  it('V5-16:308 the bottleneck is taken from a full index build and names the function observed in it', () => {
    const p = one.profile.jsReferenceCold;
    const hot = one.decision.jsReferenceHotSpot;
    expect(p.nativeOpInclusiveMs[hot.nativeOp]).toBe(Math.max(...Object.values(p.nativeOpInclusiveMs)));
    expect(hot.shareOfSampled).toBeCloseTo(hot.inclusiveMs / p.totalSampledMs, 2);
    expect(hot.shareOfSampled).toBeLessThan(1); // part of a whole workflow, not a loop around one op
    // the residual frame points at a real function in the shipped index code
    const [fn, where] = one.decision.residualHotSpotWithNative.frame.split(' ');
    const [file, line] = where.split(/:(?=\d+$)/);
    if (file.startsWith('template_project/')) expect(fs.readFileSync(path.join(copy, file), 'utf8').split('\n')[Number(line) - 1]).toContain(fn === '(anonymous)' ? '=>' : fn);
    expect(one.coldBuildWallMs.jsMedianMs).toBeGreaterThan(0);
  });

  it('V5-16:309 the selected cases and the scope of the result are stated, and what was not covered stays UNKNOWN', () => {
    expect(Object.keys(one.bench.roots).sort()).toEqual(['mixedFixture', 'repo', 'workspaceFixture']);
    const tracked = git('ls-tree', '-r', '--name-only', 'HEAD~1').stdout.trim().split('\n').length;
    expect(one.bench.roots.repo.ops.hash.files).toBe(tracked); // the whole tree, not a sample
    for (const f of Object.values(one.fixtures)) {
      expect(f.cargo).toMatchObject({ cargoBuildExit: 0, cargoTestExit: 0 });
      expect(f.cargo.cargoTestsPassed).toBeGreaterThan(0);
      expect(f.indexBuild).toMatchObject({ exitJs: 0, exitNative: 0 });
    }
    expect(Object.keys(one.bench.roots.repo.e2e.phases)).toContain('build-index');
    expect(one.platform).toMatchObject({ os: process.platform, arch: process.arch, other_targets: 'UNKNOWN' });
    expect(one.bench.warmup).toContain('UNKNOWN');
    // --skip-bench narrows the result: no op verdict is carried over from an earlier run
    expect(two.decision.ops).toEqual({});
  });

  it('V5-16:314 a material input change is measured again and gets its own verdict', () => {
    expect(two.producer.commit).toBe(git('rev-parse', 'HEAD').stdout.trim());
    expect(two.producer.commit).not.toBe(one.producer.commit);
    const share = (e) => e.decision.residualHotSpotWithNative.shareOfSampled;
    expect(two.profile.nativeEnabledCold.totalSampledMs).not.toBe(one.profile.nativeEnabledCold.totalSampledMs);
    for (const e of [one, two]) {
      // the verdict is recomputed from that run's own numbers
      const again = decideNewNative({ residual: e.profile.nativeEnabledCold.topBusyFrame, totalSampledMs: e.profile.nativeEnabledCold.totalSampledMs, buildTimings: { medianMs: e.coldBuildWallMs.nativeMedianMs, minMs: e.coldBuildWallMs.nativeMinMs } });
      expect({ newNativeReplacement: e.decision.newNativeReplacement, candidate: e.decision.newNativeCandidate }).toEqual(again);
      expect(again.candidate.shareOfSampled).toBeCloseTo(share(e), 2);
    }
    expect(Date.parse(two.decision.profiledAt)).toBeGreaterThan(Date.parse(one.decision.decidedAt));
  });
});
