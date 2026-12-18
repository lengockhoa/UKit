// @test-size small
// b30 lane cfg — exhaustive-negation for the plan/hostproc tail rows (V5-04:059, V5-04:150, V5-04:211,
// V5-05:059, V5-08:059, V5-19:059). Each master sentence reads "Keep legitimate custom settings and
// ownership protections effective along <named path>": a setting can only be dropped along a path that
// consumes it. The test enumerates EVERY .ukit/storage/config.json read site transitively reachable
// from the real named modules (mission/plan.mjs + mission/hostproc.mjs) — the enumerated set is EMPTY —
// and then drives the real entry points of each named path with the builtin fs instrumented, proving
// zero config.json bytes are consumed by any of them (vacuous satisfaction: no setting exists on this
// path, so none can be dropped; ownership protections are driven for real below). Cases: 6
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, enumerateConfigSites, mkTmp, REPO } from './_cfg-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFileSync: wrap(mod.readFileSync), readFile: wrap(mod.readFile) };
  const def = { ...(mod.default ?? {}), ...named };
  if (mod.promises) def.promises = { ...mod.promises, readFile: wrap(mod.promises.readFile) };
  return { ...mod, ...named, default: def };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFile: wrap(mod.readFile) };
  return { ...mod, ...named, default: { ...(mod.default ?? mod), ...named } };
});

import { appendEvent, ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  addEvidence,
  confirmMutation,
  decisionValidity,
  endJob,
  intendMutation,
  isBareAcknowledgement,
  jobRecovery,
  missionOwnerStopFor,
  nextStep,
  readPlan,
  setCandidate,
  setNext,
  setPlan,
  startJob,
  suspend,
  updateMilestone,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { processIdentity, processLiveness } from '../../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES = [
  'template_project/.claude/ukit/runtime/mission/plan.mjs',
  'template_project/.claude/ukit/runtime/mission/hostproc.mjs',
];

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const proj = () => {
  const root = mkTmp('ukit-b30cfg-plan-');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's-cfg' });
  return { root, mid: missionId };
};
const expectNoCfgConsumed = () => {
  const reads = cfgJsonReads();
  expect(reads).toEqual([]);
};

describe('b30 lane cfg: mission/plan.mjs + mission/hostproc.mjs consume zero config.json along every named tail path', () => {
  it('[V5-04:059] canonical worker launcher and supported host limits read no config.json: the real host probe + real job launch/end consume zero config reads', async () => {
    // exhaustive enumeration: no config.json read site is transitively reachable from the named modules
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    // supported host limits: the REAL host identity/liveness probe of this very worker process
    const ident = processIdentity(process.pid);
    expect(ident.status).toBe('verified');
    expect(processLiveness(ident)).toBe('alive');
    // canonical worker launcher: the real job record (launch + end) over the real mission store
    const j = await startJob({ projectRoot: root, missionId: mid, jobId: 'job-059', kind: 'dispatch', key: 'k-059', hostId: 'host-059', deadlineMs: 60_000, blocks: 'ms-1' });
    expect(j.ok).toBe(true);
    const e = await endJob({ projectRoot: root, missionId: mid, jobId: 'job-059', outcome: 'success', ref: 'test:ref' });
    expect(e.ok).toBe(true);
    expectNoCfgConsumed();
  });

  it('[V5-04:150] coordinated write ownership and dependencies read no config.json: intent/refusal/receipt plus the dependency-gated ready branch consume zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    await setPlan({ projectRoot: root, missionId: mid, objective: 'cfg lane write ownership', milestones: [{ id: 'm2', title: 'independent' }, { id: 'm1', title: 'gated' }] });
    // coordinated write ownership: intent before the side effect, a duplicate intent is refused (no replay), receipt after
    const intent = await intendMutation({ projectRoot: root, missionId: mid, id: 'mut-150', action: 'commit', target: 'b30/cfg' });
    expect(intent.ok).toBe(true);
    const replay = await intendMutation({ projectRoot: root, missionId: mid, id: 'mut-150', action: 'commit', target: 'b30/cfg' });
    expect(replay).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    const receipt = await confirmMutation({ projectRoot: root, missionId: mid, id: 'mut-150', outcome: 'success', ref: 'sha-150' });
    expect(receipt.ok).toBe(true);
    // dependencies: the running job gates m1; the independent earlier milestone m2 keeps its ready branch
    await startJob({ projectRoot: root, missionId: mid, jobId: 'job-150', kind: 'dispatch', key: 'k-150', blocks: 'm1' });
    const ns = nextStep(readPlan(root, mid));
    expect(ns.kind).toBe('await-job');
    expect(ns.ready?.milestone).toBe('m2');
    await endJob({ projectRoot: root, missionId: mid, jobId: 'job-150', outcome: 'success' });
    expectNoCfgConsumed();
  });

  it('[V5-04:211] worker cancel, owner fence, and active state restore read no config.json: real cancel, real fence detection, real fold restore consume zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    // worker cancel: the job is applied once as cancelled
    await setPlan({ projectRoot: root, missionId: mid, objective: 'cfg lane cancel fence restore', milestones: [{ id: 'c1', title: 'gate' }] });
    await startJob({ projectRoot: root, missionId: mid, jobId: 'job-211', kind: 'dispatch', key: 'k-211', hostId: 'host-211' });
    const cancel = await endJob({ projectRoot: root, missionId: mid, jobId: 'job-211', outcome: 'cancelled' });
    expect(cancel.ok).toBe(true);
    const late = await endJob({ projectRoot: root, missionId: mid, jobId: 'job-211', outcome: 'cancelled' });
    expect(late).toMatchObject({ ok: true, duplicate: true }); // a replayed end never applies twice
    // owner fence: the real journal fence over this session's prompts (fail-open: no STOP stands), and the real bare-ack guard
    await recordPrompt({ projectRoot: root, missionId: mid, text: 'ok', origin: 'user', sessionKey: 's-cfg' });
    expect(missionOwnerStopFor(root, ['s-cfg'])).toBe(false);
    expect(isBareAcknowledgement('ok')).toBe(true);
    // active state restore: the real fold rebuilds the cancelled state from the stored events
    const st = readPlan(root, mid);
    expect(st.jobs.map((x) => x.status)).toContain('cancelled');
    expectNoCfgConsumed();
  });

  it('[V5-05:059] canonical Director resolver and start path read no config.json: real setPlan start, milestone update and next-step consume zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    // the canonical start: plan.set is the one event that creates a plan; the role flow is resolved from the call's own signals
    const s = await setPlan({ projectRoot: root, missionId: mid, objective: 'director start path', milestones: [{ id: 'd1', title: 'direct' }] });
    expect(s.ok).toBe(true);
    const u = await updateMilestone({ projectRoot: root, missionId: mid, id: 'd1', status: 'in_progress' });
    expect(u.ok).toBe(true);
    const st = readPlan(root, mid);
    expect(st.objective).toBe('director start path');
    expect(nextStep(st).kind).toBe('milestone');
    expectNoCfgConsumed();
  });

  it('[V5-08:059] canonical handoff, checkpoint, and job state read no config.json: real suspend, verified next, and deadline recovery consume zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    await setPlan({ projectRoot: root, missionId: mid, objective: 'handoff checkpoint job state', milestones: [{ id: 'h1', title: 'gate' }] });
    // honest suspended state when the host stops with work left
    const susp = await suspend({ projectRoot: root, missionId: mid, reason: 'host stopped mid-cycle' });
    expect(susp.ok).toBe(true);
    // the last verified action + next eligible action (checkpoint trace)
    const nx = await setNext({ projectRoot: root, missionId: mid, action: 'verify lane cfg tests', verified: true });
    expect(nx.ok).toBe(true);
    // job state: a job whose deadline passed is reported timed out, never still running; recovery demands reconciliation
    await startJob({ projectRoot: root, missionId: mid, jobId: 'job-089', kind: 'dispatch', key: 'k-089', deadlineMs: 1000, now: Date.now() - 2000 });
    const st = readPlan(root, mid);
    const timedOut = st.jobs.find((x) => x.jobId === 'job-089');
    expect(timedOut).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(jobRecovery(st, timedOut)).toBe('retry');
    expect(nextStep(st).kind).toBe('reconcile-job');
    expectNoCfgConsumed();
  });

  it('[V5-19:059] existing events, support path, and task state read no config.json: real event append, evidence, decision validity consume zero config reads', async () => {
    const { sites } = enumerateConfigSites(REPO, ENTRIES);
    expect(sites).toEqual([]);
    const { root, mid } = proj();
    resetCfgReads();
    // existing events: a raw typed event lands in the same canonical store the plan folds
    const ev = await appendEvent(root, mid, { kind: 'task.state', dedupeKey: 'task:cfg-059', sessionKey: 's-cfg', data: { state: 'open' } });
    expect(ev.ok).toBe(true);
    // support path + task state: evidence and candidate-bound decisions fold with the events
    await setPlan({ projectRoot: root, missionId: mid, objective: 'events support task state', milestones: [{ id: 'e1', title: 'ev' }] });
    const cand = await setCandidate({ projectRoot: root, missionId: mid, id: 'cand-059', version: '5.2.74' });
    expect(cand.ok).toBe(true);
    const evd = await addEvidence({ projectRoot: root, missionId: mid, kind: 'test', ref: 'test:tests/trace/b30/cfg-plan-hostproc.test.js', summary: 'lane cfg' });
    expect(evd.ok).toBe(true);
    const dv = await decisionValidity({ projectRoot: root, missionId: mid });
    expect(Array.isArray(dv)).toBe(true);
    expectNoCfgConsumed();
  });
});
