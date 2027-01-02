// @test-size medium
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { NATIVE_OPS, runNativeOp, resetNativeBackendCache, getLastNativeStatus } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';
import { prebuildKeyFor } from '../../src/native/prebuilds.js';
import { makeFixtureRepo, runBench, REPO } from './w141BenchHarness.js';
import path from 'node:path';

const hostBin = resolveHostBinary();
// A committed prebuild for this host must exist: a vanished artifact fails instead of skipping the profiling claims.
it.skipIf(process.platform === 'win32' || !prebuildKeyFor())('the shipped prebuild for this host resolves', () => { expect(hostBin).toBeTruthy(); });
const tmps = [];
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const use = (n, b) => { for (const [k, v] of [['UKIT_NATIVE', n], ['UKIT_NATIVE_BIN', b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } resetNativeBackendCache(); };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { use(saved.n, saved.b); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

describe.skipIf(!hostBin || process.platform === 'win32')('V5-16 hotspot profiling bench scripts on a real workload', () => {
  // V5-16 #104 #40
  it('every migrated batch op except impact has a bench that measures a speedup against the JS reference with zero mismatches', () => {
    const root = makeFixtureRepo(tmps);
    // Batches over file contents. The decisions of a run are timed by their own drivers; execute waits for the tests it runs; it, closure and codemode (the QuickJS program runner of Code Mode) have no JavaScript twin to be compared with here.
    const decisions = { impact: ['scripts/native/bench-impact.mjs', "'impact'"], schedule: ['tests/trace/b48/l1-kernel-ops.mjs', 'scheduleNative'], select: ['tests/trace/b48/l1-kernel-ops.mjs', 'planNative'], judge: ['tests/trace/b48/l1-kernel-ops.mjs', 'judgeNative'] };
    const benched = NATIVE_OPS.filter((op) => !(op in decisions) && !['execute', 'closure', 'codemode'].includes(op));
    expect(benched).toEqual(['discover', 'hash', 'grep', 'strip', 'mentions']);
    // `mentions` counts source names in test files; the fixture has none.
    for (let i = 0; i < 40; i += 1) fs.writeFileSync(path.join(root, `greet${i}.test.js`), 'typed greet malformed-syntax\n'.repeat(200)); spawnSync('git', ['add', '-A'], { cwd: root });
    for (const op of benched) {
      const r = runBench(op, [root, '--runs', '1'], { UKIT_NATIVE_BIN: hostBin });
      expect([op, r.status]).toEqual([op, 0]);
      const out = JSON.parse(r.stdout);
      // The reported speedup must be the measured JS/native median ratio, not a constant.
      expect(Number.isFinite(out.js.medianMs) && out.js.medianMs > 0).toBe(true);
      expect(Number.isFinite(out.native.medianMs) && out.native.medianMs > 0).toBe(true);
      expect(out.speedup).toBeCloseTo(out.js.medianMs / out.native.medianMs, 1);
      if (op !== 'discover') expect([op, out.mismatches]).toEqual([op, 0]);
    }
    for (const [op, [driver, measured]] of Object.entries(decisions)) expect([op, NATIVE_OPS.includes(op), fs.readFileSync(path.join(REPO, driver), 'utf8').includes(measured)]).toEqual([op, true, true]);
  });

  // V5-16 #40 #260
  it('discovery bench compares the js and native backends on the same root and the same file set', () => {
    const root = makeFixtureRepo(tmps);
    const out = JSON.parse(runBench('discover', [root, '--runs', '1'], { UKIT_NATIVE_BIN: hostBin }).stdout);
    expect(out.root).toBe(root);
    expect([out.js.backend, out.native.backend]).toEqual(['js', 'native']);
    expect(out.js.files).toBeGreaterThan(0);
    expect(out.native.files).toBe(out.js.files);
  });

  // V5-16 #102
  it('end-to-end bench profiles build-index and the three normal query kinds with both backends and finds no mismatch', () => {
    const root = makeFixtureRepo(tmps);
    const r = runBench('e2e', [root, '--runs', '1'], { UKIT_NATIVE_BIN: hostBin });
    expect(r.status).toBe(0);
    for (const phase of ['build-index', 'query:error-string', 'query:symbol-name', 'query:path']) {
      expect(r.stdout).toMatch(new RegExp(`^${phase}\\s+\\d+\\s+\\d+$`, 'm'));
    }
    expect(r.stdout).toMatch(/^mismatches: 0$/m);
  });
});

describe.skipIf(process.platform === 'win32')('V5-16 bench and loader with a missing native binary', () => {
  // V5-16 #118
  it('a missing native binary fails the bench with the exact path, exit 1, and the loader reports the same condition while the JS path still answers', async () => {
    const missing = path.join(REPO, 'no-such-dir', 'ukit-native');
    const r = runBench('hash', [], { UKIT_NATIVE_BIN: missing });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`no native binary at ${missing}`);

    use('', missing);
    const op = await runNativeOp('hash', { root: REPO, files: ['package.json'] });
    expect(op).toMatchObject({ ok: false, reason: 'not-installed', detail: missing });
    const root = makeFixtureRepo(tmps);
    const files = await discoverProjectFiles(root);
    expect(getLastNativeStatus()).toMatchObject({ op: 'discover', backend: 'js', reason: 'not-installed' });
    expect(files.length).toBeGreaterThan(0);
    expect(files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256 ?? ''))).toBe(true);
  });
});
