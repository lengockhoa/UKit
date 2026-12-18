// V5-04 / V5-12 / V5-13 wave 8: distinct provenance per evidence record, explicit requirement and scope references kept
// across a change, dependencies that gate the intended effect, a cold continuation by another authorized session, and
// the canonical producer (job) that diagnostic observations stay linked to.
// Shared helpers for the w81Provenance*.test.js parts.
import fs from 'node:fs';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { expect } from 'vitest';

export { fs, cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, _planFoldFile, acquireController, dispatchStart, goalStatus, recordPrompt };

export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export async function planned(sessionKey = 's1') {
  const c = await setup(sessionKey);
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }], releaseGates: ['test'] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
export async function graphWithTask(c, text, paths = ['src/a']) {
  const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text, scope: 'src' });
  const t = g.addTask({ reqIds: [rq.id], title: text, paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  return { g, rq, t, ac };
}

// Two results for the same acceptance criterion produced by different jobs, worktrees and hosts stay two records, each
// with its own origin; the dispatch that produced work keeps its host and worktree.
export async function provenance(area) {
  const c = await setup();
  const { g, t, ac } = await graphWithTask(c, `verify ${area}`);
  expect(g.recordEvidence(ac.id, { kind: 'test', ref: `${area}-wt-a.json`, taskId: t.id, jobId: 'job-a', worktree: '/wt/a' })).toBe(true);
  expect(g.recordEvidence(ac.id, { kind: 'test', ref: `${area}-wt-b.json`, taskId: t.id, jobId: 'job-b', worktree: '/wt/b' })).toBe(true);
  await persistGraph(g, c);
  const ev = (await loadGraph(c)).state.acs[ac.id].evidence;
  expect(ev.map((e) => [e.ref, e.jobId, e.worktree])).toEqual([[`${area}-wt-a.json`, 'job-a', '/wt/a'], [`${area}-wt-b.json`, 'job-b', '/wt/b']]);
  await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId: `${area}-1`, description: area, worktree: '/wt/a' });
  await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'omp', toolUseId: `${area}-2`, description: area, worktree: '/wt/b' });
  const ds = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches;
  expect(ds.map((d) => [d.toolUseId, d.host, d.worktree])).toEqual([[`${area}-1`, 'codex', '/wt/a'], [`${area}-2`, 'omp', '/wt/b']]);
}
// Changing a task (new revision from a steering prompt, more touched paths) keeps its requirement ids and records the
// requirement the revision brought; a job keeps its requested scope next to the executed one.
export async function scopeRefs(area) {
  const c = await planned();
  const { g, rq, t } = await graphWithTask(c, `change ${area}`);
  const rq2 = g.addRequirement({ promptId: 'P-2', text: `refine ${area}` });
  g.apply('task.revise', { id: t.id, key: 'steer-1', promptId: 'P-2', reqIds: [rq2.id] });
  g.setTaskStatus(t.id, 'in_progress', { paths: ['src/b'] });
  await persistGraph(g, c);
  const t2 = (await loadGraph(c)).state.tasks[t.id];
  expect(t2.reqIds).toEqual([rq.id]);
  expect(t2.paths).toEqual(['src/a', 'src/b']);
  expect(t2.revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-2', reqIds: [rq2.id] }]);
  expect((await loadGraph(c)).state.reqs[rq.id].scope).toBe('src');
  await startJob({ ...lib(c), jobId: `${area}-j`, kind: 'test-suite', scope: `${area} files` });
  await endJob({ ...lib(c), jobId: `${area}-j`, outcome: 'success', ref: 'ok', scope: `${area} files` });
  expect(plan(c).jobs[0]).toMatchObject({ scope: `${area} files`, executedScope: `${area} files`, status: 'success' });
}
// A task whose dependency is not verified is not ready; the unresolved dependency is a recorded DEPENDS_ON edge, and
// the task becomes ready only once the dependency is verified. A side effect with an unreceipted intent is resolved first.
export async function dependencies(area) {
  const c = await planned();
  const { g, rq, t, ac } = await graphWithTask(c, `prepare ${area}`);
  const eff = g.addTask({ reqIds: [rq.id], title: `${area} effect`, paths: ['src/effect'] });
  g.addEdge({ from: eff.id, to: t.id, type: 'DEPENDS_ON' });
  expect(g.edges().filter((e) => e.from === eff.id && e.type === 'DEPENDS_ON').map((e) => e.to)).toEqual([t.id]);
  expect(g.readySet().map((x) => x.id)).toEqual([t.id]);
  g.recordEvidence(ac.id, { kind: 'test', ref: `${area}-prep.json` });
  expect(g.readySet().map((x) => x.id)).toEqual([eff.id]);
  const { intendMutation } = await import('../../template_project/.claude/ukit/runtime/mission/plan.mjs');
  await intendMutation({ ...lib(c), id: `${area}-m`, action: `apply ${area}`, target: 'refs/heads/main' });
  expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: `${area}-m` }] });
}
// Another authorized session continues from persisted events alone: with the cached fold removed it sees the same
// candidate, producer-attributed evidence, running job with its host id and next step, and after the lease expires it
// takes over and finishes the job.
export async function continuation(area) {
  const c = await planned('sA');
  // deterministic lease clock: sA's lease cannot lapse under load while it works; sB takes over at an injected later time
  await acquireController({ ...lib(c), sessionKey: 'sA', ttlMs: 60_000 });
  await addEvidence({ ...lib(c), sessionKey: 'sA', kind: 'test', ref: `${area}-1.json` });
  await startJob({ ...lib(c), sessionKey: 'sA', jobId: `${area}-run`, kind: 'test-suite', hostId: 'bg-77', blocks: 'B' });
  const warm = plan(c);
  fs.rmSync(_planFoldFile(c.projectRoot, c.missionId));
  const cold = plan(c);
  expect(nextStep(cold)).toEqual(nextStep(warm));
  expect(nextStep(cold)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: `${area}-run`, hostId: 'bg-77', blocks: 'B' }] });
  expect(cold.candidate.id).toBe('cand-1');
  expect(cold.evidence[0]).toMatchObject({ ref: `${area}-1.json`, by: { session: 'sA', generation: 1 } });
  const lease = controllerStatus(c.projectRoot, c.missionId);
  expect(lease).toMatchObject({ held: true, active: true, owner: 'sA', generation: 1 });
  expect(await acquireController({ ...lib(c), sessionKey: 'sB', now: lease.heartbeat + 30_000 })).toMatchObject({ ok: false, reason: 'controller-held' });
  expect(await acquireController({ ...lib(c), sessionKey: 'sB', now: lease.heartbeat + lease.ttlMs + 1 })).toMatchObject({ ok: true, generation: 2 });
  expect(await endJob({ ...lib(c), sessionKey: 'sB', jobId: `${area}-run`, outcome: 'success', ref: 'exit 0' })).toMatchObject({ ok: true });
  expect(plan(c).jobs[0]).toMatchObject({ status: 'success', ref: 'exit 0' });
}
// The job is the canonical producer: its result ref, a conflicting replayed delivery (diagnostic) and the evidence it
// produced all stay linked to that job id.
export async function producer(area) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: `${area}-p`, kind: 'test-suite', hostId: 'host-1' });
  await endJob({ ...lib(c), jobId: `${area}-p`, outcome: 'success', ref: 'exit 0' });
  expect(await endJob({ ...lib(c), jobId: `${area}-p`, outcome: 'failure', ref: 'late exit 1' })).toMatchObject({ duplicate: true, conflict: { recorded: 'success', received: 'failure' } });
  const job = plan(c).jobs.find((j) => j.jobId === `${area}-p`);
  expect(job).toMatchObject({ status: 'success', ref: 'exit 0', hostId: 'host-1' });
  expect(job.conflicts).toEqual([expect.objectContaining({ recorded: 'success', received: 'failure', ref: 'late exit 1' })]);
  const { g, t, ac } = await graphWithTask(c, `produce ${area}`);
  g.recordEvidence(ac.id, { kind: 'receipt', ref: `${area}-receipt`, taskId: t.id, jobId: `${area}-p` });
  expect(g.state.acs[ac.id].evidence[0]).toMatchObject({ jobId: `${area}-p`, ref: `${area}-receipt` });
}
