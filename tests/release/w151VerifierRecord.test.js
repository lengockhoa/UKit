// @test-size medium
import { afterAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { fixture, passing, tool, verify, guardRun, cleanup } from './w108VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';

afterAll(cleanup);

describe('V5-14 the release verifier is the final check on the integrated candidate', () => {
  // V5-14 #446
  it('the run record names environment, invocation, expected phase count, observed phases and terminal status', () => {
    const { root, bin } = fixture({ commit: true });
    passing(bin);
    const { r, run } = verify(root, bin);
    expect(r.status, r.stderr).toBe(0);
    expect(run.invocation).toMatchObject({ node: process.version, platform: process.platform, arch: process.arch, argv: [] });
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    expect(run).toMatchObject({ result: 'passed', exitCode: 0 });
    expect(run.finishedAt).toEqual(expect.any(String));
  });

  // V5-14 #447
  it('the verifier and the publish guard agree on the exact candidate: verified bytes equal the checkout fingerprint', () => {
    const { root, bin } = fixture({ commit: true });
    passing(bin);
    const { run, evidence } = verify(root, bin);
    expect(run.candidate).toBe(candidateFingerprint(root));
    expect(run.phases.every((p) => p.candidateBefore === run.candidate && p.candidateAfter === run.candidate)).toBe(true);
    const g = guardRun(root, path.join(evidence, 'result.json'));
    expect(g.out).not.toMatch(/candidate drift|phase evidence/);
  });

  // V5-14 #226
  it('a failed final check is recorded with its exit code and phase, and the gate refuses', () => {
    const { root, bin } = fixture({ commit: true });
    tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) exit 5;; esac\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(5);
    expect(run).toMatchObject({ result: 'failed', exitCode: 5 });
    expect(run.gate).toEqual({ decision: 'refuse', reason: 'phase failed: Doc contracts' });
    expect(run.failedPhases).toContain('Doc contracts');
  });
});
