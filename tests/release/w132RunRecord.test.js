// @test-size medium
import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { fixture, passing, verify, cleanup } from './w108VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

afterAll(cleanup);
let cached;
function pass() {
  if (cached) return cached;
  const { root, bin } = fixture({ commit: true });
  passing(bin);
  const out = verify(root, bin, { UKIT_VERIFY_PROBE: 'w132' });
  expect(out.r.status, out.r.stderr).toBe(0);
  cached = { ...out, root };
  return cached;
}

describe('w132 verifier run record keeps the facts that affect proof', () => {
  // V5-13 #33
  it('records the source commit equal to the real checked-out head and the candidate input fingerprint', () => {
    const { run, root } = pass();
    const head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    expect(run.invocation.gitHead).toBe(head);
    expect(run.candidate).toBe(candidateFingerprint(root));
  });
  // V5-13 #33
  it('records tool and host versions of the executing runtime', () => {
    const { run } = pass();
    expect(run.invocation).toMatchObject({ node: process.version, platform: process.platform, arch: process.arch, osRelease: os.release() });
  });
  // V5-13 #33
  it('records the actual executed scope: every shared step observed, expected count and the input knobs', () => {
    const { run } = pass();
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    expect(run.invocation.config).toMatchObject({ UKIT_VERIFY_PROBE: 'w132' });
    expect(typeof run.invocation.collectAll).toBe('boolean');
  });
});
