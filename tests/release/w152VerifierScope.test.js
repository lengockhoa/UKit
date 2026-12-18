// @test-size medium
import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanup, fixture, forge, guard, passing, tool, verify } from './w152VerifierHarness.js';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

afterAll(cleanup);

describe('complete run on the exact candidate', () => {
  // V5-10 #361
  it('a passing run exits 0, prints the pass line and keeps real non-empty output for every official phase', () => {
    const { root, bin } = fixture(); passing(bin);
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('All release checks passed');
    expect(run.phases).toHaveLength(releaseSteps.length);
    for (const p of run.phases) expect(fs.readFileSync(p.logFile, 'utf8')).toContain(`ran ${p.command} ${p.args.join(' ')}`);
    expect(run).toMatchObject({ result: 'passed', exitCode: 0 });
  });
  // V5-10 #447
  it('every phase ran against the fingerprint of the exact candidate bytes before and after it ran', () => {
    const { root, bin } = fixture(); passing(bin);
    const { run } = verify(root, bin);
    const exact = candidateFingerprint(root);
    expect(run.candidate).toBe(exact);
    for (const p of run.phases) expect([p.candidate, p.candidateBefore, p.candidateAfter]).toEqual([exact, exact, exact]);
  });
});

describe('case selection and result scope are inspected before a run counts as verified', () => {
  let shared = null; // one real verifier run; each case forges a different copy of its result.json
  const guardOn = (mutate) => {
    if (!shared) { const { root, bin } = fixture(); passing(bin); shared = { root, evidence: verify(root, bin).evidence }; }
    return guard(shared.root, forge(shared.evidence, mutate));
  };
  // V5-10 #378
  it('a result that dropped an official phase is refused as incomplete scope', () => {
    const g = guardOn((run) => { run.phases.pop(); });
    expect(g.status).toBe(1);
    expect(g.out).toMatch(new RegExp(`phase evidence incomplete: ${releaseSteps.length - 1} recorded, ${releaseSteps.length} official`));
  });
  // V5-10 #378
  it('a result whose phases are reordered or renamed is refused as not bound to the real step list', () => {
    const g = guardOn((run) => { run.phases[0].label = 'Own private step'; });
    expect(g.out).toContain(`phase 0 is 'Own private step' but the official verifier phase is '${releaseSteps[0].label}'`);
  });
  // V5-10 #378
  it('a phase that ended by signal or deadline instead of a native exit is refused', () => {
    const g = guardOn((run) => { run.phases[2].terminationReason = 'deadline'; });
    expect(g.out).toContain(`phase '${releaseSteps[2].label}' did not end in native exit 0`);
  });
  // V5-10 #177
  it('the ready condition needs result passed AND exit 0: a running or non-zero record is refused', () => {
    const running = guardOn((run) => { run.result = 'running'; });
    expect(running.out).toContain("verify-release result is 'running', not 'passed'");
    const nonzero = guardOn((run) => { run.exitCode = 1; });
    expect(nonzero.out).toContain('verify-release exitCode 1 !== 0');
  });
  // V5-10 #177
  it('the ready condition needs the recorded candidate to equal the current bytes', () => {
    const g = guardOn((run) => { run.candidate = 'deadbeef'; });
    expect(g.out).toMatch(/candidate drift: verified fingerprint deadbeef !== current candidate/);
  });
});

describe('package and test conditions of the final verification', () => {
  // V5-10 #485
  it('the official steps cover the core test lanes and a package dry-run, and review is demanded by the guard', () => {
    const labels = releaseSteps.map((s) => s.label);
    expect(labels.filter((l) => l.startsWith('Core test suite'))).toHaveLength(5);
    const pack = releaseSteps.find((s) => s.label === 'Local package dry-run');
    expect(pack.command).toBe('npm');
    expect(pack.args).toContain('pack');
    const { root, bin } = fixture(); passing(bin);
    const { evidence } = verify(root, bin);
    expect(guard(root, `${evidence}/result.json`).out).toContain('review receipt not found');
  });
});

describe('installed-consumer evidence needs the real artifact version', () => {
  const npmStub = (view, tags, pack) => `case "$*" in\n"view @ngockhoale/ukit version") echo ${view};;\n*dist-tags*) echo '${tags}';;\n*pack*) echo '${pack}';;\nesac\nexit 0`;
  const post = (stub) => {
    const { root, bin } = fixture('3.4.72');
    tool(bin, 'npm', stub);
    return verify(root, bin, {}, ['--post-publish']).r;
  };
  // V5-10 #371
  it('post-publish passes only when registry version, latest tag and tarball integrity all equal the candidate', () => {
    const r = post(npmStub('3.4.72', '{"dist-tags":{"latest":"3.4.72"},"dist.integrity":"sha512-A"}', '[{"integrity":"sha512-A"}]'));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('integrity      = match');
  });
  // V5-10 #371
  it('a registry that serves another version is refused', () => {
    const r = post(npmStub('3.4.71', '{}', '[]'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('registry version 3.4.71 !== package.json 3.4.72');
  });
  // V5-10 #371
  it('a published tarball whose integrity differs from the local pack is refused', () => {
    const r = post(npmStub('3.4.72', '{"dist-tags":{"latest":"3.4.72"},"dist.integrity":"sha512-A"}', '[{"integrity":"sha512-B"}]'));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('registry sha512-A != local pack sha512-B');
  });
});
