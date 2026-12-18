// @test-size medium
// V5-18 #33 / V5-19 #33: record source commits, candidate inputs, tool and host versions and actual executed scope where they affect proof.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixture, passing, verify, cleanup } from './w108VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

afterAll(cleanup);
let cached;
function pass() {
  if (cached) return cached;
  const { root, bin } = fixture({ commit: true });
  passing(bin);
  const out = verify(root, bin, { UKIT_VERIFY_PROBE: 'w122', UKIT_SECRET_TOKEN: 'must-not-be-recorded' });
  expect(out.r.status, out.r.stderr).toBe(0);
  cached = { ...out, root };
  return cached;
}

describe('the verifier run record carries the facts that affect proof', () => {
  // V5-18 #33
  it('records the exact source commit of the checkout it ran in', () => {
    const { run, root } = pass();
    const head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    expect(run.invocation.gitHead).toBe(head);
  });

  // V5-18 #33
  it('records the candidate inputs as the fingerprint of the checkout and binds every phase to it', () => {
    const { run, root } = pass();
    expect(run.candidate).toBe(candidateFingerprint(root));
    expect(run.phases.length).toBeGreaterThan(0);
    for (const p of run.phases) expect([p.candidateBefore, p.candidateAfter]).toEqual([run.candidate, run.candidate]);
  });

  // V5-18 #33
  it('the candidate input fingerprint changes when a tracked file changes', () => {
    const { root } = pass();
    const before = candidateFingerprint(root);
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.73' })}\n`);
    expect(candidateFingerprint(root)).not.toBe(before);
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
    expect(candidateFingerprint(root)).toBe(before);
  });

  // V5-18 #33
  it('records tool and host versions: node, platform, architecture, OS release and CPU count', () => {
    const { run } = pass();
    expect(run.invocation).toMatchObject({
      node: process.version, platform: process.platform, arch: process.arch, osRelease: os.release(), cpus: os.cpus().length,
    });
    expect(run.invocation.totalMemMb).toBeGreaterThan(0);
  });

  // V5-18 #33
  it('records only UKIT_VERIFY_ configuration as input and never other environment values', () => {
    const { run } = pass();
    expect(run.invocation.config.UKIT_VERIFY_PROBE).toBe('w122');
    expect(Object.keys(run.invocation.config).every((k) => k.startsWith('UKIT_VERIFY_'))).toBe(true);
    expect(JSON.stringify(run)).not.toContain('must-not-be-recorded');
  });

  // V5-18 #33
  it('records the actual executed scope: the expected phase count, the labels that ran and each native exit', () => {
    const { run } = pass();
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    expect(run.phases.every((p) => p.nativeExitCode === 0)).toBe(true);
  });
});
