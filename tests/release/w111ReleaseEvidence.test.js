// @test-size medium
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, passing, tool, verify, guardRun, cleanup } from './w108VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import * as dh from './w108DeliveryHarness.js';

afterAll(cleanup);
let cached;
function pass() {
  if (cached) return cached;
  const { root, bin } = fixture({ commit: true });
  passing(bin);
  const out = verify(root, bin, { UKIT_VERIFY_PROBE: 'w111' });
  expect(out.r.status, out.r.stderr).toBe(0);
  cached = { ...out, root };
  return cached;
}

describe('V5-11 exact release candidate: verifier, review and package provenance', () => {
  // V5-11 #142
  it('the verifier executes exactly the repository release steps and the guard names the review requirement', () => {
    const { run, evidence, root } = pass();
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    const g = guardRun(root, path.join(evidence, 'result.json'));
    expect(g.status).toBe(1);
    expect(g.out).toContain('independent review evidence is mandatory');
  });

  // V5-11 #143
  it('final verification runs on the integrated candidate and every phase is bound to its bytes', () => {
    const { run, root } = pass();
    expect(run.candidate).toBe(candidateFingerprint(root));
    expect(run.phases.every((p) => p.candidateBefore === run.candidate && p.candidateAfter === run.candidate)).toBe(true);
    expect(run.result).toBe('passed');
  });

  // V5-11 #33
  // V5-11 #152
  it('records trigger argv, allowlisted input configuration, node, git head, exit code and per-phase native exit of the run', () => {
    const { run } = pass();
    expect(run.invocation.argv).toEqual([]);
    expect(run.invocation.config.UKIT_VERIFY_PROBE).toBe('w111');
    expect(run.invocation.config.UKIT_VERIFY_CONCURRENCY).toBe('4');
    expect(run.invocation.node).toBe(process.version);
    expect(run.invocation.gitHead).toMatch(/^[0-9a-f]{40}$/);
    expect(run).toMatchObject({ exitCode: 0, result: 'passed' });
    expect(run.phases.every((p) => p.nativeExitCode === 0 && p.terminationReason === 'native-exit')).toBe(true);
  });

  // V5-11 #152
  it('the input representation never leaks unrelated environment into the record', () => {
    const { run } = pass();
    expect(Object.keys(run.invocation.config).every((k) => k.startsWith('UKIT_VERIFY_'))).toBe(true);
  });

  // V5-11 #141
  it('a native non-zero exit is recorded as a failure and the guard refuses a failed run', () => {
    const { root, bin } = fixture({ commit: true });
    tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) exit 9;; esac\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const out = verify(root, bin);
    expect(out.r.status).toBe(9);
    expect(out.run.phases.find((p) => p.label === 'Doc contracts').nativeExitCode).toBe(9);
    const g = guardRun(root, path.join(out.evidence, 'result.json'));
    expect(g.status).toBe(1);
    expect(g.out).toMatch(/not 'passed'|exitCode/);
  });

  // V5-11 #141
  it('review and package provenance reach the decision record: candidate, reviewer model and git head', () => {
    const root = dh.fixture({ commit: true, tag: `v${dh.VERSION}` });
    const built = dh.evidence(root);
    expect(dh.guard(root, built.args).status).toBe(0);
    const d = dh.decisionOf(built);
    expect(d.candidate).toBe(built.fp);
    expect(d.source.gitHead).toBe(dh.git(root, 'rev-parse', 'HEAD'));
    expect(JSON.stringify(d)).toContain('unic-opus-review');
  });

  // V5-11 #447
  it('the existing final check, review and acceptance entry points agree on the exact integrated candidate', () => {
    const root = dh.fixture({ commit: true });
    const built = dh.evidence(root);
    expect(dh.guard(root, built.args).status).toBe(0);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'edited after acceptance\n');
    const again = dh.guard(root, built.args);
    expect(again.status).toBe(1);
    expect(again.out).toMatch(/drift/);
  });

  // V5-11 #492
  it('exactly one verified artifact is selected for publication: the decision candidate is the verified fingerprint', () => {
    const root = dh.fixture({ commit: true });
    const built = dh.evidence(root);
    expect(dh.guard(root, built.args).status).toBe(0);
    expect(dh.decisionOf(built).candidate).toBe(built.fp);
    expect(fs.readdirSync(built.dir).filter((f) => /^publish-.*\.json$/.test(f))).toEqual([`publish-${dh.VERSION}.json`]);
  });

  // V5-11 #446
  it('records environment, invocation, expected versus observed phases and the terminal status', () => {
    const { run } = pass();
    expect(run.invocation).toMatchObject({ platform: process.platform, arch: process.arch });
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases.length).toBe(run.expectedPhases);
    expect(run.gate.decision).toBe('pass');
  });
});
