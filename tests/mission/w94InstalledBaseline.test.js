// @test-size medium
// Wave 9 (N=4) V5-12: a reproducible baseline of ONE ordinary delegated task run through the installed entry points
// (shipped hooks via hook-chain-runner, `bin/ukit mission verify`). Timings come only from the recorded journal; the
// candidate is the sha256 fingerprint of the installed runtime tree, the comparator is the released package version.
import crypto from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { installBase, removeTmp, project, fs, path, REPO } from './w81InstalledPathHarness.js';
import { spansFromMissionEvents, delegationTiming, delayBreakdown } from '../../scripts/bench/delegation-trace.mjs';
import { baselineRecord, compareRuns, reproduce, variability } from '../../scripts/bench/speed-compare.mjs';
import { baselineIdentity, runRecord, bindClaim, claimStatus } from '../../scripts/bench/speed-evidence.mjs';

beforeAll(installBase);
afterAll(removeTmp);

const RELEASED = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
const WORKLOAD = { command: 'ukit mission verify AC-1 test', testScope: 'report.test.js', inputFixture: 'Add a CSV export to src/report.js', outputObligations: ['AC-1 verified by test evidence'] };

// sha256 over the installed runtime tree (relative path + content), so the candidate identity is the code that ran.
function fingerprint(link) {
  const dir = fs.realpathSync(link);
  const h = crypto.createHash('sha256');
  const walk = (d) => {
    for (const n of fs.readdirSync(d).sort()) {
      const f = path.join(d, n); const st = fs.statSync(f);
      if (st.isDirectory()) walk(f); else { h.update(path.relative(dir, f)); h.update(fs.readFileSync(f)); }
    }
  };
  walk(dir);
  return h.digest('hex');
}

// The ordinary task: user command -> Agent dispatch -> completion -> CLI verification. Returns journal-derived timing.
function runOnce() {
  const p = project();
  // fingerprint the installed runtime before it runs (the runtime may write caches under its own tree later)
  const candidate = fingerprint(path.join(p.root, '.claude/ukit'));
  p.prompt(WORKLOAD.inputFixture);
  const a = p.agent('d1', 'Edit src/report.js');
  p.done('d1');
  const v = p.cli('verify', 'AC-1', 'test', 'true # yarn test report.test.js passed', '--run');
  const spans = spansFromMissionEvents(p.events());
  return { p, a, v, spans, timing: delegationTiming(spans), candidate };
}

function record(run, operationRef) {
  return baselineRecord({
    workload: WORKLOAD, selectedChecks: ['AC-1'], acceptedEvidence: [{ check: 'AC-1', ref: 'true # yarn test report.test.js passed' }],
    provenance: { commit: RELEASED, candidate: run.candidate }, cacheState: 'warm', host: { platform: process.platform, node: process.version },
    config: {}, samplesMs: [run.timing.totalMs], operationRef,
  });
}

let runs;
beforeAll(() => { runs = [runOnce(), runOnce()]; });

describe('V5-12 installed baseline of one delegated task', { timeout: 60000 }, () => {
  // V5-12 #242 #28
  it('the normal installed entry takes the recognizable command and produces the required verified output', () => {
    for (const r of runs) {
      expect(r.a.verdict?.permissionDecision ?? null).not.toBe('deny');
      expect(r.v.code).toBe(0);
      expect(r.v.out).toMatch(/verified AC-1 by test/);
      expect(r.p.events().find((e) => e.kind === 'req.add').data.req.text).toBe(WORKLOAD.inputFixture);
    }
  });

  // V5-12 #47 #64
  it('timing starts at the delegated command and ends at the verified deliverable; first useful output is recorded separately', () => {
    const { p, timing } = runs[0];
    const prompt = p.events().find((e) => e.kind === 'prompt' && e.data.origin === 'user');
    const end = p.events().find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'd1');
    const ac = p.events().find((e) => e.kind === 'ac.update');
    expect(timing).toMatchObject({ status: 'verified', startMs: prompt.ts, verifiedAtMs: ac.ts, totalMs: ac.ts - prompt.ts });
    expect(timing.firstUsefulOutputMs).toBe(end.ts - prompt.ts);
    expect(timing.firstUsefulOutputMs).toBeLessThanOrEqual(timing.totalMs);
  });

  // V5-12 #65
  it('separates queue, execution and integration delay from the journal and leaves unobserved provider and review at zero', () => {
    const { p, spans } = runs[0];
    const b = delayBreakdown(spans);
    const ev = p.events();
    const prompt = ev.find((e) => e.kind === 'prompt' && e.data.origin === 'user');
    const disp = ev.find((e) => e.kind === 'dispatch'); const end = ev.find((e) => e.kind === 'dispatch.end'); const ac = ev.find((e) => e.kind === 'ac.update');
    const start = disp.data.startedAt ?? disp.ts;
    expect(b).toEqual({ queue: start - prompt.ts, provider: 0, review: 0, integration: ac.ts - end.ts, execution: end.ts - start });
  });

  // V5-12 #41 #248
  it('binds released comparator, installed caller and exact workload to the run with the installed candidate fingerprint', () => {
    const id = baselineIdentity({ comparator: { version: RELEASED, commit: RELEASED }, caller: { entry: '.claude/hooks/mission-capture.mjs via hook-chain-runner' }, workload: WORKLOAD });
    expect(id.workload).toEqual(WORKLOAD);
    const rr = runRecord({ command: WORKLOAD.command, candidate: runs[0].candidate, fixtureScope: 'disposable installed project', timing: runs[0].timing });
    expect(rr.candidate).toBe(fingerprint(path.join(REPO, 'template_project/.claude/ukit')));
    // both runs ran the same installed runtime, so they share one candidate identity
    expect(runs[0].candidate).toBe(runs[1].candidate);
    expect(() => runRecord({ command: WORKLOAD.command, candidate: 'v5', fixtureScope: 'x' })).toThrow(/sha256/);
  });

  // V5-12 #441 #442
  it('the repeated installed runs reproduce a comparable baseline and every claim is bound to task, requirement and candidate', () => {
    const a = record(runs[0], 'run-1'); const b = record(runs[1], 'run-2');
    const cmp = compareRuns(a, b);
    expect(['faster', 'slower', 'equal']).toContain(cmp.verdict);
    expect(cmp).toMatchObject({ baselineMs: runs[0].timing.totalMs, candidateMs: runs[1].timing.totalMs, baselineRef: 'run-1', candidateRef: 'run-2' });
    expect(variability([runs[0].timing.totalMs, runs[1].timing.totalMs]).n).toBe(2);
    const rep = reproduce(a, b, { tolerancePct: 10000 });
    expect(rep.reproduced).toBe(true);
    // an unaccepted candidate gets no time verdict
    const unaccepted = { ...b, acceptedEvidence: [{ check: 'AC-1', ref: 'x', ok: false }] };
    expect(compareRuns(a, unaccepted).verdict).toBe('not-accepted');
    const claim = bindClaim({ verdict: cmp.verdict }, { task: 'T-1', requirement: 'AC-1', candidate: runs[1].candidate });
    expect(claimStatus(claim, { task: 'T-1', requirement: 'AC-1', candidate: runs[1].candidate }).valid).toBe(true);
    expect(claimStatus(claim, { task: 'T-1', requirement: 'AC-1', candidate: 'f'.repeat(64) }).stale).toEqual(['candidate']);
  });
});
