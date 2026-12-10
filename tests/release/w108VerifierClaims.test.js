// @test-size medium
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, passing, tool, verify, guardRun, cleanup } from './w108VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { runDag, heavyCapLimits, adaptiveHeavyCap } from '../../scripts/release/release-dag.mjs';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';

afterAll(cleanup);
let cached;
function pass() {
  if (cached) return cached;
  const { root, bin } = fixture({ commit: true });
  passing(bin);
  const out = verify(root, bin);
  expect(out.r.status, out.r.stderr).toBe(0);
  cached = { ...out, root };
  return cached;
}

describe('the verifier record is the observed-versus-expected evidence of a run', () => {
  // V5-05 #446
  it('records invocation, expected phase count, observed phases and the terminal status', () => {
    const { run } = pass();
    expect(run.invocation).toMatchObject({ node: process.version, platform: process.platform, argv: [] });
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases).toHaveLength(run.expectedPhases);
    expect(run).toMatchObject({ result: 'passed', exitCode: 0 });
    expect(run.gate.decision).toBe('pass');
  });

  // V5-05 #33 #447
  it('binds the run to the exact candidate bytes and the git commit it was made from', () => {
    const { run, root } = pass();
    expect(run.candidate).toBe(candidateFingerprint(root));
    expect(run.invocation.gitHead).toMatch(/^[0-9a-f]{40}$/);
    expect(run.phases.every((p) => p.candidate === run.candidate)).toBe(true);
  });

  // V5-05 #470
  it('verification completes while the missing review approval is still pending; the guard then names it', () => {
    const { evidence, root } = pass();
    const g = guardRun(root, path.join(evidence, 'result.json'));
    expect(g.status).toBe(1);
    expect(g.out).toContain('review receipt not found');
    expect(g.out).not.toMatch(/phase evidence|candidate drift|not 'passed'/);
  });

  // V5-05 #497
  it('a remaining condition is named by its blocker and the way to resume', () => {
    const { evidence, root } = pass();
    const g = guardRun(root, path.join(evidence, 'result.json'));
    expect(g.out).toContain('review receipt not found');
    expect(g.out).toContain('UKIT_RELEASE_REVIEW_RECEIPT');
  });

  // V5-05 #226
  it('a failed phase is a recorded failure with its exit code and never a pass', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', `${fakeCoreLaneShell()}\ncase "$*" in *consistency/docContracts*) exit 7;; esac\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(7);
    expect(run.result).toBe('failed');
    expect(run.gate.decision).toBe('refuse');
    expect(run.phases.find((p) => p.label === 'Doc contracts')).toMatchObject({ nativeExitCode: 7, terminationReason: 'native-exit' });
  });
});

describe('scheduling: overlap only where allowed and lower concurrency when the machine is loaded', () => {
  const heavy = (n) => ({ label: `Core test suite ${n}` });

  // V5-05 #14
  it('independent assignments overlap while a dependent one waits for its dependency', async () => {
    const steps = [{ label: 'Doc contracts' }, heavy(1), heavy(2)];
    const edges = [[], [0], [0]];
    const log = [];
    let live = 0; let peak = 0;
    const execute = async (i) => { log.push(`start${i}`); live += 1; peak = Math.max(peak, live); await new Promise((r) => setImmediate(r)); live -= 1; log.push(`end${i}`); return true; };
    await runDag({ steps, edges, cap: 3, heavyCap: 2, execute, pollMs: 1 });
    expect(log.indexOf('end0')).toBeLessThan(log.indexOf('start1'));
    expect(log.indexOf('end0')).toBeLessThan(log.indexOf('start2'));
    expect(peak).toBe(2);
  });

  // V5-05 #454
  it('an unrelated phase keeps running and finishes while another phase is still pending', async () => {
    const steps = [{ label: 'Doc contracts' }, { label: 'Skill audit' }];
    let release; const gate = new Promise((r) => { release = r; });
    const done = [];
    const execute = async (i) => { if (i === 0) await gate; done.push(i); if (i === 1) release(); return true; };
    const res = await runDag({ steps, edges: [[], []], cap: 2, execute, pollMs: 1 });
    expect(done).toEqual([1, 0]);
    expect(res.failed).toBeNull();
  });

  // V5-12 #286
  it('lower concurrency is chosen on external load or low free memory and never exceeds the requested cap', () => {
    const base = { cap: 4, cpus: 10, env: {} };
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 20000, loadavg1: 0 })).toBe(3);
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 20000, loadavg1: 10 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, freeMemMb: 1000, loadavg1: 0 })).toBe(1);
    expect(heavyCapLimits({ cpus: 10, freeMemMb: 1000, externalLoad: 0 })).toEqual({ cpu: 3, ram: 1 });
    expect(adaptiveHeavyCap({ ...base, cap: 1, freeMemMb: 20000, loadavg1: 0 })).toBe(1);
  });

  // V5-12 #107
  it('an explicit verifier concurrency override beats the machine heuristics', () => {
    expect(adaptiveHeavyCap({ env: { UKIT_VERIFY_CONCURRENCY: '1' }, cap: 4, cpus: 16, freeMemMb: 64000, loadavg1: 0 })).toBe(1);
    expect(adaptiveHeavyCap({ env: { UKIT_VERIFY_CONCURRENCY: '3' }, cap: 4, cpus: 2, freeMemMb: 500, loadavg1: 9 })).toBe(3);
  });
});
