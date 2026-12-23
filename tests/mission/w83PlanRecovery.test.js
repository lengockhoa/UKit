// Wave 8 (N=3) V5-08: durable task identity, host job recovery and foreign/stale receipts through the real plan
// schema, the module entry points and the `ukit mission plan` CLI (the Codex path).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, explainMissing,
  setPlanBlocker, renderPlan, grantRelease, updateMilestone, reconcile, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController, releaseController, guardController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const evs = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const MS = [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'verify' }];
async function planned(extra = {}) {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'ship export', milestones: MS, ...extra });
  await setCandidate({ ...lib(c), id: 'c1', version: '1.0.0' });
  return c;
}
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e.x', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

describe('durable task identity: exact recovery conditions', () => {
  // V5-08 #57
  it('a job whose deadline passed without an end is reconciled by host id, refuses a same identity restart, then retries', async () => {
    const c = await planned();
    const t0 = Date.now() - 3600_000;
    await startJob({ ...lib(c), jobId: 'j1', kind: 'test', key: 'unit', hostId: 'host-77', deadlineMs: 1000, now: t0 });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st)).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'test', key: 'unit', status: 'timeout', hostId: 'host-77' } });
    expect(await startJob({ ...lib(c), jobId: 'j2', kind: 'test', key: 'unit' })).toMatchObject({ ok: false, reason: 'unreconciled-timeout' });
    await endJob({ ...lib(c), jobId: 'j1', outcome: 'failure', ref: 'host-77 exit 1' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: 'j1', status: 'failure' } });
    expect(await startJob({ ...lib(c), jobId: 'j2', kind: 'test', key: 'unit' })).toMatchObject({ ok: true, attempt: 2 });
  });

  // V5-08 #250
  it('a missing authentic observation stays visible as a blocker with its exact prerequisite and never completes the plan', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'M1', status: 'done' });
    await setPlanBlocker({ ...lib(c), id: 'host-obs', cause: 'no real host job observed', prerequisite: 'run one native job on Claude Code' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'blocked', blockers: [{ id: 'host-obs', prerequisite: 'run one native job on Claude Code' }] });
    expect(st.complete).toBe(false);
    const txt = renderPlan(st);
    expect(txt).toContain('blocked: host-obs needs run one native job on Claude Code');
    expect(txt).toContain('(parent active)');
    expect(txt).not.toContain('(complete)');
  });

  // V5-08 #55
  it('the ready condition while a job runs comes from observable state: an independent milestone is ready only when the job gates a milestone', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'jv', kind: 'test', blocks: 'M2' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toEqual({ milestone: 'M1', action: 'Start M1: impl' });
    const d = await planned();
    await startJob({ ...lib(d), jobId: 'jx', kind: 'test', blocks: 'yarn test' });
    const m = nextStep(readPlan(d.projectRoot, d.missionId));
    expect(m.kind).toBe('await-job');
    expect(m.ready).toBeUndefined();
  });

  // V5-08 #256
  it('the identity survives losing the fold cache and an incompatible cache: both rebuild the same jobs, candidate and milestones', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'j1', kind: 'test', hostId: 'h1', blocks: 'M2' });
    await updateMilestone({ ...lib(c), id: 'M1', status: 'done' });
    const warm = readPlan(c.projectRoot, c.missionId);
    const pick = (s) => ({ jobs: s.jobs.map((j) => [j.jobId, j.status, j.hostId, j.candidate]), cand: s.candidate.id, ms: s.milestones.map((m) => [m.id, m.status]) });
    const file = _planFoldFile(c.projectRoot, c.missionId);
    const { v: version } = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(version).toBeGreaterThan(1);
    fs.rmSync(file);
    expect(pick(readPlan(c.projectRoot, c.missionId))).toEqual(pick(warm));
    fs.writeFileSync(file, JSON.stringify({ v: 1, seq: 1, anchorId: 'x', state: { milestones: [], jobs: [] } }));
    expect(pick(readPlan(c.projectRoot, c.missionId))).toEqual(pick(warm));
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).v).toBe(version);
  });

  // V5-08 #53
  it('evidence keeps its producer: session and controller generation of the writer', async () => {
    const c = await planned();
    const lease = await acquireController({ ...lib(c), sessionKey: 's1' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'r-1', sessionKey: 's1', controllerGeneration: lease.generation });
    expect(evs(c, 'evidence.add').at(-1).data.by).toEqual({ session: 's1', generation: lease.generation });
    expect(readPlan(c.projectRoot, c.missionId).evidence.at(-1).by).toEqual({ session: 's1', generation: 1 });
  });
});

describe('foreign and stale receipts', () => {
  // V5-08 #399
  it('a success whose executed scope differs from the requested scope is finalized as a failure with both scopes', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'js', kind: 'test', scope: 'tests/mission' });
    const r = await endJob({ ...lib(c), jobId: 'js', outcome: 'success', scope: 'tests/other', ref: 'out.log' });
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests/other' } });
    const j = readPlan(c.projectRoot, c.missionId).jobs.find((x) => x.jobId === 'js');
    expect(j.status).toBe('failure');
    expect(j.executedScope).toBeUndefined();
    expect(evs(c, 'job.end').at(-1).data).toMatchObject({ outcome: 'failure', ref: 'out.log', scopeMismatch: { requested: 'tests/mission', executed: 'tests/other' } });
  });

  // V5-08 #309
  it('result scope and candidate are inspected: an unscoped success is marked unknown, a foreign candidate success is a failure, both are rendered', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'ju', kind: 'test', key: 'a', scope: 'tests/mission' });
    await endJob({ ...lib(c), jobId: 'ju', outcome: 'success' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((x) => x.jobId === 'ju')).toMatchObject({ status: 'success', executedScope: 'unknown' });
    await startJob({ ...lib(c), jobId: 'jc', kind: 'test', key: 'b' });
    const r = await endJob({ ...lib(c), jobId: 'jc', outcome: 'success', candidate: 'c9' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'c1', executed: 'c9' } });
    await startJob({ ...lib(c), jobId: 'jd', kind: 'test', key: 'c', scope: 'tests/a' });
    await endJob({ ...lib(c), jobId: 'jd', outcome: 'success', scope: 'tests/b' });
    expect(renderPlan(readPlan(c.projectRoot, c.missionId), 4000)).toContain('job jd test failure (executed scope tests/b != requested tests/a)');
  });

  // V5-08 #308
  it('a conflicting late delivery keeps the recorded result with its reference and is kept as provenance, not applied', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'jr', kind: 'test' });
    await endJob({ ...lib(c), jobId: 'jr', outcome: 'success', ref: 'run-1 exit 0' });
    const late = await endJob({ ...lib(c), jobId: 'jr', outcome: 'failure', ref: 'run-0 exit 1' });
    expect(late).toEqual({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure', ref: 'run-0 exit 1' } });
    const j = readPlan(c.projectRoot, c.missionId).jobs.find((x) => x.jobId === 'jr');
    expect(j).toMatchObject({ status: 'success', ref: 'run-1 exit 0' });
    expect(j.conflicts).toEqual([expect.objectContaining({ recorded: 'success', received: 'failure', ref: 'run-0 exit 1' })]);
    expect(evs(c, 'job.end')).toHaveLength(1);
  });

  // V5-08 #319
  it('stale proof is not counted: the missing gate names the superseded candidate as its prerequisite', async () => {
    const c = await planned();
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv-1' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'rev-1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...lib(c), id: 'c2', version: '1.0.0' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-verify: bound to superseded candidate c1, current is c2', 'review: bound to superseded candidate c1, current is c2']);
  });
});

describe('invalidation after material changes', () => {
  // V5-08 #76
  it('a candidate change makes the job result and its evidence stale, so the job no longer drives recovery', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'j1', kind: 'test' });
    await endJob({ ...lib(c), jobId: 'j1', outcome: 'failure' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('recover-job');
    await setCandidate({ ...lib(c), id: 'c2', version: '1.0.1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ candidate: 'c1', stale: true });
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    expect(st.candidates.map((x) => x.id)).toEqual(['c1']);
  });

  // V5-08 #268
  it('a job result is re-evaluated for the new candidate: the same identity can run again as attempt 1 on c2', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'j1', kind: 'test', key: 'k' });
    await endJob({ ...lib(c), jobId: 'j1', outcome: 'success' });
    expect(await startJob({ ...lib(c), jobId: 'j1b', kind: 'test', key: 'k' })).toMatchObject({ ok: true, attempt: 1 });
    await endJob({ ...lib(c), jobId: 'j1b', outcome: 'failure' });
    await setCandidate({ ...lib(c), id: 'c2' });
    const r = await startJob({ ...lib(c), jobId: 'j2', kind: 'test', key: 'k' });
    expect(r).toMatchObject({ ok: true, attempt: 1 });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'j2').candidate).toBe('c2');
  });

  // V5-08 #471
  it('authority is re-evaluated when the package version or source candidate changes', async () => {
    const c = await planned({ releaseGates: ['release-verify', 'review', 'release-grant'] });
    for (const k of ['release-verify', 'review']) await addEvidence({ ...lib(c), kind: k, ref: `${k}-1` });
    await grantRelease({ ...lib(c), version: '1.0.0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' }).decision).toBe('eligible');
    expect(explainMissing(readPlan(c.projectRoot, c.missionId), { version: '1.0.1' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
    await setCandidate({ ...lib(c), id: 'c2', version: '1.0.0' });
    expect(explainMissing(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toContain('release-grant: bound to superseded candidate c1, current is c2');
  });

  // V5-08 #464
  it('the CLI binds a side-effect intent to the git HEAD and reconcile reports a moved HEAD as probably happened', async () => {
    const c = await planned();
    git(c.projectRoot, 'init', '-q');
    git(c.projectRoot, 'commit', '-q', '--allow-empty', '-m', 'a');
    const h1 = git(c.projectRoot, 'rev-parse', 'HEAD');
    expect((await cli(c, 'plan', 'intent', 'tag-1', 'git tag v1.0.0', 'v1.0.0')).code).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).mutations[0]).toMatchObject({ id: 'tag-1', head: h1, status: 'unknown' });
    git(c.projectRoot, 'commit', '-q', '--allow-empty', '-m', 'b');
    const h2 = git(c.projectRoot, 'rev-parse', 'HEAD');
    const out = (await cli(c, 'plan', 'reconcile')).out;
    expect(out).toContain(`HEAD moved since the intent (${h1.slice(0, 8)} -> ${h2.slice(0, 8)}): it probably happened`);
    expect(out).toContain('never replay blindly');
  });
});

describe('session takeover and fencing', () => {
  // V5-08 #328
  it('fencing is inapplicable without a lease and says so: enforced false and any session may write', async () => {
    const c = await planned();
    expect(await guardController({ ...lib(c), sessionKey: 's2' })).toEqual({ ok: true, enforced: false });
    expect(await updateMilestone({ ...lib(c), id: 'M1', status: 'in_progress', sessionKey: 's2' })).toMatchObject({ ok: true });
    await acquireController({ ...lib(c), sessionKey: 's1' });
    expect(await updateMilestone({ ...lib(c), id: 'M1', status: 'done', sessionKey: 's2' })).toEqual({ ok: false, reason: 'controller-held', controllerHeld: true, holder: expect.objectContaining({ owner: 's1', generation: expect.any(Number) }) });
  });

  // V5-08 #332
  it('each takeover case yields its own result: held, stale generation, and takeover after release', async () => {
    const c = await planned();
    const a = await acquireController({ ...lib(c), sessionKey: 's1' });
    expect((await startJob({ ...lib(c), jobId: 'x', kind: 'k', sessionKey: 's2' })).reason).toBe('controller-held');
    expect((await startJob({ ...lib(c), jobId: 'x', kind: 'k', sessionKey: 's1', controllerGeneration: a.generation + 5 })).reason).toBe('stale-generation');
    await releaseController({ ...lib(c), sessionKey: 's1' });
    const b = await acquireController({ ...lib(c), sessionKey: 's2' });
    expect(b).toMatchObject({ ok: true, generation: a.generation + 1, tookOver: true });
    expect((await startJob({ ...lib(c), jobId: 'x', kind: 'k', sessionKey: 's1', controllerGeneration: a.generation })).reason).toBe('controller-held');
    expect(evs(c, 'job.start')).toHaveLength(0);
  });

  // V5-08 #140
  it('the CLI entry refuses a plan write from a non-controller session with the controller message', async () => {
    const c = await planned();
    await acquireController({ ...lib(c), sessionKey: 'other' });
    const r = await cli(c, 'plan', 'milestone', 'M1', 'done');
    expect(r.code).toBe(1);
    expect(r.out).toContain('refused (controller-held): another session holds the controller lease');
    expect(readPlan(c.projectRoot, c.missionId).milestones[0].status).toBe('pending');
  });
});

describe('one schema across module and CLI entry points', () => {
  // V5-08 #49
  it('a job started through the CLI is the same job.start event the module fold reads', async () => {
    const c = await planned();
    const r = await cli(c, 'plan', 'job', 'start', 'cj', 'test', '--key', 'k1', '--host-id', 'bash-9', '--blocks', 'M2', '--deadline-min', '5');
    expect(r.out).toContain('job cj started (attempt 1)');
    expect(evs(c, 'job.start')).toHaveLength(1);
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ jobId: 'cj', kind: 'test', key: 'k1', hostId: 'bash-9', blocks: 'M2', candidate: 'c1', status: 'running' });
    expect(await startJob({ ...lib(c), jobId: 'cj', kind: 'test' })).toMatchObject({ ok: false, reason: 'duplicate-job-id' });
  });

  // V5-08 #80
  it('a module-started host job is ended through the CLI and the job json shows the real outcome', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'mj', kind: 'bash', hostId: 'bq-1' });
    expect((await cli(c, 'plan', 'job', 'end', 'mj', 'failure', 'exit', '2')).out).toContain('job mj failure');
    const j = JSON.parse((await cli(c, 'plan', 'json')).out);
    expect(j.jobs[0]).toMatchObject({ jobId: 'mj', status: 'failure', ref: 'exit 2' });
    expect(j.nextStep).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
  });

  // V5-08 #110
  it('a foreign scope receipt through the CLI is recorded with the same scopeMismatch schema the module produces', async () => {
    const c = await planned();
    await cli(c, 'plan', 'job', 'start', 'sj', 'test', '--scope', 'tests/a');
    const r = await cli(c, 'plan', 'job', 'end', 'sj', 'success', '--scope', 'tests/b');
    expect(r.out).toContain('executed scope "tests/b" is not the requested "tests/a"');
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/a', executed: 'tests/b' } });
  });

  // V5-08 #171
  it('an owner STOP in the journal refuses the CLI job start, the CLI guard and the module alike', async () => {
    const c = await planned();
    await feed(c, 'STOP', { ownerStop: true });
    const r = await cli(c, 'plan', 'job', 'start', 'sj', 'test');
    expect(r.code).toBe(1);
    expect(r.out).toContain('refused: owner STOP is in effect');
    expect((await cli(c, 'guard', 'git', 'commit', '-m', 'x')).out).toContain('REFUSED');
    expect(await startJob({ ...lib(c), jobId: 'sj', kind: 'test' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect(evs(c, 'job.start')).toHaveLength(0);
  });

  // V5-08 #232
  it('completion via CLI milestones is what the module nextStep and checkpointed render report', async () => {
    const c = await planned();
    await cli(c, 'plan', 'milestone', 'M1', 'done');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'M2' });
    await cli(c, 'plan', 'milestone', 'M2', 'done');
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.complete).toBe(true);
    expect(nextStep(st)).toEqual({ kind: 'complete' });
    expect((await cli(c, 'plan', 'show')).out).toContain('milestones 2/2 done (complete)');
  });

  // V5-08 #218
  it('validation happens before the downstream effect: reconcile reports the gap and guard refuses publish while gates are unmet', async () => {
    const c = await planned();
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { version: '1.0.0', registryVersion: '1.0.0' }).mismatches).toEqual(['registry already serves 1.0.0 but the plan has no release record']);
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toContain('release gate unmet');
    expect(g.out).toContain('release-verify');
  });
});
