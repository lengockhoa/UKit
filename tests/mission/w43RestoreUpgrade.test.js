// V5-08 wave-4: restore, relocation and upgrade with unfinished work - distinct identities, owning task of active work,
// textual summaries, recovery packets, relocated projects, old caches and interrupted store migration, grant scope.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { writeCheckpoint, latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { recordMemoryItem } from '../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, missionDir, maintainMissionLocked, ensureMission, readActive, missionRoot } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, intendMutation, grantRelease, readPlan, nextStep, publishDecision, guardCommand, explainMissing, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (root, f, t) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
const eventsFile = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'events.jsonl');
const kinds = (c) => readEvents(c.projectRoot, c.missionId).map((e) => e.kind);
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return ok; }
async function reqs(c, texts) {
  const g = await loadGraph(c);
  const out = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: `impl export ${i}`, paths: [`src/f${i}.js`] });
    out.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id, promptId: r.prompt.promptId });
  }
  await persistGraph(g, c);
  return out;
}
async function unfinished(sid = 'A') {
  const c = await setup(sid);
  await setPlan({ ...lib(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'release' }] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  const [a] = await reqs(c, ['Add the export button to the report page.']);
  const d = await dispatchStart({ ...c, toolUseId: 'w1', description: 'export worker', background: true, taskId: a.task, taskRevision: 1 });
  await startJob({ ...lib(c), jobId: 'v1', kind: 'verify', hostId: 'host-9', blocks: 'M1' });
  await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1.0.0', head: 'h1' });
  return { c, a, goalId: d.goalId };
}
const cliIn = (root) => async (...argv) => {
  const lines = []; const prev = process.exitCode; process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
  const code = process.exitCode; process.exitCode = prev;
  return { out: lines.join('\n'), code: code || 0 };
};

describe('identities and the owning task of active work', () => {
  // V5-08 #43
  it('project, worktree, main task, prompt revision and candidate identities stay distinct when one of them changes', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    expect(await record(c, a.ac, { kind: 'test', ref: 'vt-1', taskId: a.task, worktree: '/wt/export', taskRevision: 1, candidate: { head: 'h1', dirtySha: null } })).toBe(true);
    const g = await loadGraph(c);
    g.apply('task.revise', { id: a.task, key: 'steer-1', promptId: a.promptId });
    await persistGraph(g, c);
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    const ev = (await loadGraph(c)).state.acs[a.ac].evidence[0];
    expect(ev).toMatchObject({ taskId: a.task, worktree: '/wt/export', taskRevision: 1, missionId: c.missionId, candidate: { head: 'h1' } });
    expect((await loadGraph(c)).state.tasks[a.task].revision).toBe(2); // prompt revision moved, task id did not
    expect(plan(c).candidate.id).toBe('cand-2');
    expect(plan(c).candidates.map((x) => x.id)).toEqual(['cand-1']);
    expect(readActive(c.projectRoot).activeMissionId).toBe(c.missionId); // project-level mission identity unchanged
    expect(new Set([c.missionId, a.task, ev.worktree, plan(c).candidate.id, a.promptId]).size).toBe(5);
    expect((await check(c)).stale).toEqual([{ id: a.rq, files: [], reason: 'revision-changed' }]);
  });

  // V5-08 #245
  it('restore in a new session names the actual owning task, revision and goal of each active child', async () => {
    const { c, a, goalId } = await unfinished('A');
    const out = (await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B' })).text;
    expect(out).toContain(`goal ${goalId}`);
    expect(out).toContain('[from a previous session]');
    expect(out).toMatch(new RegExp(`- w1 \\[running, background\\] ${a.task} r1: export worker -> await its result \\(do not relaunch\\)`));
    expect(out).toMatch(new RegExp(`ACTIVE TASK ${a.task} \\[\\w+\\]: impl export 0`));
  });

  // V5-08 #246
  it('an old textual summary claiming success is labelled unverified and cannot close the requirement', async () => {
    const c = await setup();
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    await recordMemoryItem({ ...lib(c), bucket: 'hypothesis', text: 'Summary from last session: export done, all tests passed', acId: a.ac });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'summary: approved earlier' });
    const out = (await renderRestore({ ...lib(c), sessionKey: c.sessionKey })).text;
    expect(out).toMatch(/HYPOTHESIS \(unverified\) \S+: Summary from last session: export done, all tests passed/);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.items).toEqual([`${a.rq}: no verified AC evidence`]);
  });

  // V5-08 #187
  it('the recovery packet redacts secrets and carries no unrelated handoff or other project records', async () => {
    const c = await setup();
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    await reqs(c, [`Add the export button; deploy token=${secret} must not leak.`]);
    write(c.projectRoot, 'docs/AI_HANDOFF/RUN.md', 'Phase: execute\nUNRELATED-HANDOFF-MARKER\n');
    const other = await setup();
    await reqs(other, ['OTHER-PROJECT-RECORD rename the billing table.']);
    const out = (await renderRestore({ ...lib(c), sessionKey: c.sessionKey })).text;
    expect(out).toContain('Add the export button');
    expect(out).not.toContain(secret);
    expect(out).toMatch(/\[REDACTED:/);
    expect(out).not.toContain('UNRELATED-HANDOFF-MARKER');
    expect(out).not.toContain('OTHER-PROJECT-RECORD');
  });

  // V5-08 #50
  it('a checkpoint taken before an input change is not replayed: restore reads the live candidate and next step', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await startJob({ ...lib(c), jobId: 'rv', kind: 'review', blocks: 'M1' });
    await writeCheckpoint({ ...lib(c), trigger: 'pre-compact', git: { head: 'h1', branch: 'main' } });
    expect(latestCheckpoint(c.projectRoot, c.missionId).plan).toMatchObject({ candidate: 'cand-1', runningJobs: ['rv'], next: 'await-job' });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
    const out = (await renderRestore({ ...lib(c), sessionKey: c.sessionKey, git: { head: 'h2', branch: 'main' } })).text;
    expect(out).toMatch(/RECONCILE BEFORE MUTATING: HEAD moved since checkpoint \(h1 -> h2\)/);
    expect(out).toContain('- candidate cand-2 (1.0.0)');
    expect(out).toContain('- next (milestone): Start M1: build'); // the stale review no longer gates
    expect(out).not.toContain('next (await-job)');
  });
});

describe('relocation', () => {
  // V5-08 #382 #384 #184
  it('a relocated copy reopens the same task with its plan and evidence; an unrelated project recovers nothing', async () => {
    const c = await setup('codex');
    write(c.projectRoot, 'src/f0.js', 'v1');
    await setPlan({ ...lib(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'build' }] });
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    await record(c, a.ac, { kind: 'test', ref: 'vt-1', taskId: a.task, files: ['src/f0.js'] });
    const moved = path.join(mkRoot(), 'moved-project');
    fs.cpSync(c.projectRoot, moved, { recursive: true });
    const m = { projectRoot: moved, missionId: c.missionId, sessionKey: 'codex' };
    const r = await closureCheck(m);
    expect(r).toMatchObject({ verdict: 'closable', missionId: c.missionId });
    const restored = await cliIn(moved)('restore');
    expect(restored.out).toContain(`[mission ${c.missionId}]`);
    expect(restored.out).toContain(`${a.rq} (`);
    expect(restored.out).toMatch(/next \(milestone\): Start M1: build/);
    write(moved, 'src/f0.js', 'v2'); // source references still resolve against the moved tree
    expect((await closureCheck(m)).stale).toEqual([{ id: a.rq, files: ['src/f0.js'] }]);
    expect((await check(c)).verdict).toBe('closable'); // the original is untouched
    const stranger = mkRoot();
    expect((await cliIn(stranger)('restore')).out).toMatch(/mission: none active/);
    expect(fs.existsSync(missionRoot(stranger))).toBe(false);
  });
});

describe('upgrade with unfinished work', () => {
  // V5-08 #205 #212
  it('an old-format plan cache is rebuilt from the untouched log and in-flight work keeps its owner and operation', async () => {
    const { c, a, goalId } = await unfinished();
    const before = fs.readFileSync(eventsFile(c), 'utf8');
    plan(c); // the product writes its own format first
    const { v: version } = JSON.parse(fs.readFileSync(_planFoldFile(c.projectRoot, c.missionId), 'utf8'));
    expect(version).toBeGreaterThan(1);
    fs.writeFileSync(_planFoldFile(c.projectRoot, c.missionId), JSON.stringify({ v: 1, seq: 999, anchorId: 'x', state: { milestones: [], jobs: [] } }));
    fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), JSON.stringify({ v: 0, seq: 5, sessions: {} }));
    const st = plan(c);
    expect(st.jobs.map((j) => [j.jobId, j.owner ?? null, j.hostId ?? null, j.status])).toEqual([['dispatch-w1', goalId, 'w1', 'running'], ['v1', '', 'host-9', 'running']]);
    expect(st.mutations).toEqual([expect.objectContaining({ id: 'tag-1', action: 'git tag v1.0.0', head: 'h1', status: 'unknown' })]);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toMatchObject({ goalId, dispatches: [{ toolUseId: 'w1', taskId: a.task, status: 'running' }] });
    expect(fs.readFileSync(eventsFile(c), 'utf8')).toBe(before); // old state preserved byte for byte
    expect(JSON.parse(fs.readFileSync(_planFoldFile(c.projectRoot, c.missionId), 'utf8')).v).toBe(version);
  });

  // V5-08 #204
  it('an interrupted store migration is resolved by its journal: orphan chunks dropped, originals and the plan unchanged', async () => {
    const { c } = await unfinished();
    const dir = missionDir(c.projectRoot, c.missionId);
    const before = kinds(c);
    fs.writeFileSync(path.join(dir, 'events.rechunk-0.tmp'), '{"half":');
    maintainMissionLocked(c.projectRoot, c.missionId);
    expect(fs.readdirSync(dir).filter((n) => n.includes('rechunk'))).toEqual([]);
    expect(kinds(c)).toEqual(before);
    expect(nextStep(plan(c)).kind).toBe('reconcile-mutation');
  });

  // V5-08 #209
  it('recovery for a torn write or a lost graph snapshot is exact: the bad line is skipped and state rebuilt from events', async () => {
    const { c, a } = await unfinished();
    fs.appendFileSync(eventsFile(c), '{"kind":"job.start","data":{"jobId":"half');
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'graph.json'), { force: true });
    for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true });
    expect(plan(c).jobs.map((j) => j.jobId)).toEqual(['dispatch-w1', 'v1']);
    const g = await loadGraph(c);
    expect(g.state.tasks[a.task]).toMatchObject({ id: a.task, title: 'impl export 0' });
    expect(g.state.acs[a.ac].taskId).toBe(a.task);
    expect(ensureMission({ projectRoot: c.projectRoot, sessionKey: 'fresh' }).missionId).toBe(c.missionId);
  });

  // V5-08 #210 #409
  it('after the rebuild the same calls keep their refusals and intended operation counts equal the observed ones', async () => {
    const { c } = await unfinished();
    const count = (k) => kinds(c).filter((x) => x === k).length;
    const intended = { 'job.start': 2, 'mutation.intent': 1, dispatch: 1 };
    for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true });
    expect(await startJob({ ...lib(c), jobId: 'v1', kind: 'verify' })).toMatchObject({ ok: false, reason: 'duplicate-job-id' });
    expect(await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1.0.0' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect(await startJob({ ...lib(c), kind: 'verify' })).toEqual({ ok: false, reason: 'invalid' });
    await dispatchStart({ ...c, toolUseId: 'w1', description: 'export worker', background: true });
    expect({ 'job.start': count('job.start'), 'mutation.intent': count('mutation.intent'), dispatch: count('dispatch') }).toEqual(intended);
  });
});

describe('authority scope', () => {
  // V5-08 #469
  it('a release grant is reused only for the same action: a grant for another action never authorizes publish', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'S', title: 'ship' }], releaseGates: ['release-verify', 'review', 'release-grant'] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    await grantRelease({ ...lib(c), action: 'deploy', version: '1.0.0', by: 'owner' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(plan(c), { version: '1.0.0' })).toEqual(['release-grant: granted for deploy@1.0.0, not publish@1.0.0']);
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
    await grantRelease({ ...lib(c), action: 'publish', version: '1.0.0', by: 'owner' });
    expect(guardCommand('npm publish', { st: plan(c) }).allowed).toBe(true);
    expect(guardCommand('npm publish', { st: plan(c) }).allowed).toBe(true); // reused while action and version match
  });
});
