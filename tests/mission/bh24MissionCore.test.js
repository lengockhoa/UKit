import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { bashJobStep, captureStep, dispatchStep, ompJobNoticeStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { loadGraph, mutateGraph, persistGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { hostProbe, processIdentity } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { readPlan, reconcile, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { appendEvent, appendEvents, drainSpool, missionDir, readEvents, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

afterEach(cleanRoots);

const config = { orchestration: { maxConcurrentSubagents: 2, criticalFreeMb: 0 } };
const step = (c, id, event = 'PreToolUse') => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: event, tool_name: 'Agent', session_id: c.sessionKey, tool_use_id: id, tool_input: { description: `job ${id}`, prompt: `look at the module ${id}`, subagent_type: 'general-purpose' }, ...(event === 'PostToolUse' ? { tool_response: 'done' } : {}) } });
const whileLocked = async (c, fn) => (await withMissionLock(c.projectRoot, c.missionId, fn, { deadlineMs: 2000 })).value;
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();

describe('a launch that misses the mission lock still runs, so it is still counted', () => {
  it('holds a slot for the next launch and frees it when it ends', async () => {
    const c = await setup();
    await step(c, 'a');
    const b = await whileLocked(c, () => step(c, 'b'));
    expect(b.ok).toBe(false);
    expect(b.verdict?.permissionDecision).toBeUndefined(); // no decision on a launch the lock missed; an inheriting one still gets its lane tier bound
    expect((await step(c, 'c')).overCap).toBe(true);
    expect(running(c)).toEqual(['a', 'b']);
    await step(c, 'b', 'PostToolUse');
    await step(c, 'a', 'PostToolUse');
    expect(running(c)).toEqual([]);
  });

  it('counts the first launches of a session, before any goal is visible', async () => {
    const c = await setup();
    await whileLocked(c, () => step(c, 'd'));
    await whileLocked(c, () => step(c, 'e'));
    expect((await step(c, 'f')).overCap).toBe(true);
    expect(running(c)).toEqual(['d', 'e']);
  });
});

describe('spool', () => {
  it('keeps every event spooled by concurrent writers', async () => {
    const c = await setup();
    await whileLocked(c, () => Promise.all(Array.from({ length: 12 }, (_, i) => appendEvent(c.projectRoot, c.missionId, { kind: 'goal.work', dedupeKey: `w${i}`, data: {} }, { deadlineMs: 0 }))));
    await drainSpool(c.projectRoot, c.missionId);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.work')).toHaveLength(12);
  });

  // 40 events that each waited 500 ms for the held spool lock would take 20 s; the test limit is the assertion.
  it('waits for a held spool lock once, not once per event', async () => {
    const c = await setup();
    const spoolFile = path.join(missionDir(c.projectRoot, c.missionId), 'pending.jsonl');
    const events = Array.from({ length: 40 }, (_, i) => ({ kind: 'goal.work', dedupeKey: `h${i}`, data: {} }));
    const r = await whileLocked(c, async () => (await withAsyncLock(spoolFile, { deadlineMs: 2000 }, () => appendEvents(c.projectRoot, c.missionId, events, { deadlineMs: 0 }))).value);
    expect(r.spooled).toBe(40);
    await drainSpool(c.projectRoot, c.missionId);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.work')).toHaveLength(40);
  }, 10000);

  it('never rewrites the shared spool file while its lock is held', async () => {
    const c = await setup();
    const spoolFile = path.join(missionDir(c.projectRoot, c.missionId), 'pending.jsonl');
    await whileLocked(c, () => withAsyncLock(spoolFile, { deadlineMs: 2000 }, () => appendEvent(c.projectRoot, c.missionId, { kind: 'goal.work', dedupeKey: 'alone', data: {} }, { deadlineMs: 0 })));
    expect(fs.existsSync(spoolFile)).toBe(false);
    expect(await drainSpool(c.projectRoot, c.missionId)).toBe(1);
  });

  it('applies spooled entries oldest first, whichever file holds them', async () => {
    const c = await setup();
    const dir = missionDir(c.projectRoot, c.missionId);
    const entry = (key, spooledAt) => `${JSON.stringify({ kind: 'goal.work', dedupeKey: key, data: { key }, spooledAt })}\n`;
    fs.writeFileSync(path.join(dir, 'pending.draining-1-1-000001.jsonl'), entry('newer', 2000));
    fs.writeFileSync(path.join(dir, 'pending.jsonl'), entry('older', 1000));
    await drainSpool(c.projectRoot, c.missionId);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.work').map((e) => e.data.key)).toEqual(['older', 'newer']);
  });
});

describe('a launch that misses the mission lock after the owner said stop', () => {
  it('is refused', async () => {
    const c = await setup();
    await step(c, 'a');
    await captureStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, cwd: c.projectRoot, prompt: 'stop' } });
    const b = await whileLocked(c, () => step(c, 'b'));
    expect(b.verdict?.permissionDecision).toBe('deny');
    expect(running(c)).toEqual(['a']);
  });
});

describe('reconcile of an unreceipted publish', () => {
  it('asks the registry, not git, about `npm publish --tag next`', () => {
    const asked = [];
    const answer = (what) => { asked.push(what); return { consulted: true, exists: true, detail: what }; };
    const st = { candidate: null, releases: [], jobs: [], milestones: [], blockers: {}, evidence: [], mutations: [{ id: 'm1', status: 'unknown', action: 'npm publish --tag next', target: 'pkg@1.2.3' }] };
    const r = reconcile(st, { destination: { packageName: 'pkg', git: (t) => answer(`git ${t}`), gitRemote: (t) => answer(`remote ${t}`), registry: (s) => answer(`registry ${s}`) } });
    expect(asked).toEqual(['registry pkg@1.2.3']);
    expect(r.actions.join(' ')).toContain('run ukit mission plan receipt m1 success');
  });
});

describe('plan set', () => {
  it('refuses more than 40 milestones instead of keeping the first 40', async () => {
    const c = await setup();
    const r = await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'o', milestones: Array.from({ length: 45 }, (_, i) => ({ id: `M${i + 1}` })) });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('too-many-milestones');
    expect(readPlan(c.projectRoot, c.missionId)).toBeNull();
  });
});

describe('a save without a sequence check keeps what another session wrote meanwhile', () => {
  it('does not move the snapshot past events the saving graph never read', async () => {
    const at = await setup();
    const where = { projectRoot: at.projectRoot, missionId: at.missionId };
    await mutateGraph(where, (g) => g.addRequirement({ promptId: 'P-1', text: 'csv export' }));
    const stale = await loadGraph(where);
    await mutateGraph(where, (g) => g.addRequirement({ promptId: 'P-2', text: 'dark mode' }));
    stale.setReqStatus('R-1', 'conflict');
    expect((await persistGraph(stale, where)).ok).toBe(true);
    const reqs = (await loadGraph(where)).state.reqs;
    expect(Object.values(reqs).map((r) => `${r.text}:${r.status}`)).toEqual(['csv export:conflict', 'dark mode:active']);
  });
});

describe('omp job ids are counters of one host process', () => {
  const omp = (c, sessionKey) => ({ session_id: sessionKey, ukit_harness: 'omp' });
  const launch = (c, sessionKey, command, call) => bashJobStep({ projectRoot: c.projectRoot, config, payload: { ...omp(c, sessionKey), hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: call, tool_input: { command, async: true }, tool_response: { details: { async: { state: 'running', jobId: 'bg_1' } } } } });
  const done = (c, sessionKey) => ompJobNoticeStep({ projectRoot: c.projectRoot, config, payload: { ...omp(c, sessionKey), ukit_omp_jobs: [{ jobId: 'bg_1', type: 'bash', status: 'completed' }] } });
  const open = (c, sessionKey) => goalStatus(c.projectRoot, c.missionId, sessionKey).openJobs.filter((j) => j.kind === 'bash').map((j) => j.command);
  const withPlan = (c) => setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'o', milestones: [{ id: 'M1' }] });
  const agentIn = (c, sessionKey) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', session_id: sessionKey, tool_use_id: `goal-${sessionKey}`, tool_input: { description: 'x', subagent_type: 'general-purpose' } } });

  it('keeps each session its own bg_1 and ends only that one', async () => {
    const c = await setup();
    await agentIn(c, c.sessionKey);
    await agentIn(c, 'other');
    await launch(c, c.sessionKey, 'yarn build', 'call-1');
    expect((await launch(c, 'other', 'yarn e2e', 'call-2')).jobStarted).toBe(true);
    await done(c, 'other');
    expect(open(c, c.sessionKey)).toEqual(['yarn build']);
    expect(open(c, 'other')).toEqual([]);
  });

  it('tracks bg_1 again after a host restart, and a sibling session without a job ends nobody else\'s', async () => {
    const c = await setup();
    await agentIn(c, c.sessionKey);
    await launch(c, c.sessionKey, 'yarn build', 'call-1');
    await captureStep({ projectRoot: c.projectRoot, config, payload: { ...omp(c, 'other'), hook_event_name: 'UserPromptSubmit', prompt: 'Add dark mode to the settings page.' } });
    await done(c, 'other');
    expect(open(c, c.sessionKey)).toEqual(['yarn build']);
    await done(c, c.sessionKey);
    expect((await launch(c, c.sessionKey, 'yarn migrate', 'call-9')).jobStarted).toBe(true);
    expect(open(c, c.sessionKey)).toEqual(['yarn migrate']);
  });

  it('lets a resumed session end the job of the session its host process replaced, but not a live neighbour\'s', async () => {
    const c = await setup();
    const host = processIdentity(process.pid, { probe: hostProbe }); // a host that is really alive: a dead one ends its jobs by itself
    await withPlan(c);
    await agentIn(c, c.sessionKey);
    await bashJobStep({ projectRoot: c.projectRoot, config, hostProc: host, payload: { ...omp(c, c.sessionKey), hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'call-1', tool_input: { command: 'yarn build', async: true }, tool_response: { details: { async: { state: 'running', jobId: 'bg_1' } } } } });
    await captureStep({ projectRoot: c.projectRoot, config, payload: { ...omp(c, 'resumed'), hook_event_name: 'UserPromptSubmit', prompt: 'continue' } });
    const notice = { ...omp(c, 'resumed'), ukit_omp_jobs: [{ jobId: 'bg_1', type: 'bash', status: 'completed' }] };
    await ompJobNoticeStep({ projectRoot: c.projectRoot, config, hostProc: null, payload: notice });
    expect(open(c, c.sessionKey)).toEqual(['yarn build']);
    await ompJobNoticeStep({ projectRoot: c.projectRoot, config, hostProc: host, payload: notice });
    expect(open(c, c.sessionKey)).toEqual([]);
    expect(readPlan(c.projectRoot, c.missionId).jobs.map((j) => j.status)).toEqual(['success']);
  });

  it('does not leave the older job running when the same id is launched again', async () => {
    const c = await setup();
    await withPlan(c);
    await agentIn(c, c.sessionKey);
    await launch(c, c.sessionKey, 'yarn build', 'call-1');
    await launch(c, c.sessionKey, 'yarn migrate', 'call-2');
    expect(open(c, c.sessionKey)).toEqual(['yarn migrate']);
    expect(readPlan(c.projectRoot, c.missionId).jobs.map((j) => j.status)).toEqual(['failure', 'running']);
  });
});
