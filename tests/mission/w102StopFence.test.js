// @test-size medium
// Wave 10 (N=2) V5-09: the STOP fence on every adapter path (Claude gate, omp bridge, Codex CLI), its fallbacks and truthful limits.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { cleanRoots, A, plan, say, cli, workMission } from './w102GuardHarness.js';
import { runHook as gate, OWNER_STOP_REASON } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { ownerStopBlocksStart } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { startJob, intendMutation, setCandidate, nextStep, renderPlan, recordDecision, endJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, jobStart, jobEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const ROOT = path.resolve(import.meta.dirname, '../..');
const pre = (c, extra = {}) => gate({ projectRoot: c.projectRoot, deadlineMs: 4000, env: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: c.sessionKey, ...extra } });
const omp = (id) => ({ sessionManager: { getSessionId: () => id, getHeader: () => ({}) } });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);

describe('one STOP, three adapter paths', () => {
  // V5-09 #403
  // V5-09 #408
  // V5-09 #431
  it('after STOP the Claude gate, the omp bridge and the Codex CLI all refuse every start kind, and a resume lifts all of them', async () => {
    const c = await workMission();
    expect((await pre(c)).code).toBe(0);
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, omp('s1'))).toBe(false);
    expect((await cli(c, 'guard', 'git', 'push')).code).toBe(0);
    await say(c, 'stop');
    const g = await pre(c);
    expect(JSON.parse(g.stdout).hookSpecificOutput).toMatchObject({ permissionDecision: 'deny', permissionDecisionReason: OWNER_STOP_REASON });
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, omp('s1'))).toBe(true);
    const guard = await cli(c, 'guard', 'git', 'push');
    expect(guard.code).toBe(1);
    expect(guard.out).toMatch(/REFUSED - owner STOP/);
    expect((await startJob({ ...A(c), jobId: 'j', kind: 'verify' })).reason).toBe('owner-stop');
    expect((await intendMutation({ ...A(c), id: 'm', action: 'git push' })).reason).toBe('owner-stop');
    expect((await dispatchStart({ ...A(c, { sessionKey: c.sessionKey }), toolUseId: 'd1', description: 'late worker' })).ownerStop).toBe(true);
    expect((await cli(c, 'plan', 'job', 'start', 'j2', 'verify')).code).toBe(1);
    await say(c, 'tiếp tục');
    expect((await pre(c)).stdout).toBe('');
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, omp('s1'))).toBe(false);
    expect((await cli(c, 'guard', 'git', 'push')).code).toBe(0);
    expect((await startJob({ ...A(c), jobId: 'j', kind: 'verify' })).ok).toBe(true);
  });

  // V5-09 #409
  it('refused starts leave no job, intent or running dispatch behind: observed operation count stays at the pre-STOP count', async () => {
    const c = await workMission();
    await startJob({ ...A(c), jobId: 'before', kind: 'verify' });
    await say(c, 'stop');
    for (let i = 0; i < 3; i += 1) await startJob({ ...A(c), jobId: `x${i}`, kind: 'verify', key: `k${i}` });
    for (let i = 0; i < 2; i += 1) await intendMutation({ ...A(c), id: `m${i}`, action: 'git commit' });
    await dispatchStart({ ...A(c, { sessionKey: c.sessionKey }), toolUseId: 'dd', description: 'late' });
    await cli(c, 'plan', 'job', 'start', 'cj', 'verify');
    expect(kinds(c, 'job.start').map((e) => e.data.jobId)).toEqual(['before']);
    expect(kinds(c, 'mutation.intent')).toHaveLength(0);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running')).toHaveLength(0);
  });

  // V5-09 #268
  it('a candidate change after the STOP fence does not re-open dispatch or job launching', async () => {
    const c = await workMission();
    await say(c, 'stop');
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.1' });
    const d = await dispatchStart({ ...A(c, { sessionKey: c.sessionKey }), toolUseId: 'after-change', description: 'worker' });
    expect(d).toMatchObject({ ownerStop: true, jobStarted: false, jobReason: 'owner-stop' });
    expect((await startJob({ ...A(c), jobId: 'n', kind: 'verify', candidate: 'c2' })).reason).toBe('owner-stop');
    const row = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'after-change');
    expect(row).toMatchObject({ status: 'killed', endReason: 'owner-stop' });
  });
});

describe('fallback, input semantics and truthful limits of the adapter guard', () => {
  // V5-09 #209
  it('when the gate stop probe fails, an existing stop route-state file still denies and a missing one allows', async () => {
    const c = await workMission();
    const boom = async () => { throw new Error('probe down'); };
    const ctx = { projectRoot: c.projectRoot, deadlineMs: 4000, env: {}, stopProbe: boom, payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: 'rs1' } };
    expect((await gate(ctx)).stdout).toBe('');
    const dir = path.join(c.projectRoot, '.ukit', 'storage', 'cache', 'route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'rs1.json'), JSON.stringify({ ownerControl: { kind: 'stop' } }));
    expect(JSON.parse((await gate(ctx)).stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    fs.writeFileSync(path.join(dir, 'rs1.json'), '{not json');
    expect(JSON.parse((await gate(ctx)).stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  // V5-09 #210
  it('input semantics are unchanged by the gate: non-PreToolUse events and empty payloads are never refused, even under STOP', async () => {
    const c = await workMission();
    await say(c, 'stop');
    for (const ev of ['PostToolUse', 'Stop', 'UserPromptSubmit', 'SessionStart']) {
      expect(await pre(c, { hook_event_name: ev })).toEqual({ code: 0, stdout: '', stderr: '' });
    }
    expect(await gate({ projectRoot: c.projectRoot, payload: null })).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await ownerStopBlocksStart(c.projectRoot, undefined, undefined)).toBe(false);
    expect((await pre(c, { tool_name: 'Edit' })).code).toBe(0);
    expect(JSON.parse((await pre(c, { tool_name: 'mcp__any__thing' })).stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  // V5-09 #212
  it('a late completion delivered by another session is attributed to the launching session of that job', async () => {
    const c = await workMission();
    const S = { projectRoot: c.projectRoot, missionId: c.missionId };
    await dispatchStart({ ...S, sessionKey: 's1', toolUseId: 'toolu_a', description: 'worker' });
    expect((await jobStart({ ...S, sessionKey: 's1', taskId: 'bg1', command: 'yarn test' })).ok).toBe(true);
    expect((await jobEnd({ ...S, sessionKey: 's2', taskId: 'bg1', status: 'completed' })).ok).toBe(true);
    const ev = kinds(c, 'goal.job.end').find((e) => e.data.taskId === 'bg1');
    expect(ev.sessionKey).toBe('s1');
    expect(ev.data.endedBy).toBe('s2');
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].status).toBe('completed');
  });

  // V5-09 #215
  it('a decision is bound to its task, requirement and candidate and is flagged stale once the candidate changes', async () => {
    const c = await workMission();
    await recordDecision({ ...A(c), id: 'd1', decision: 'ship the narrow scope', taskId: 'T-3', reqId: 'R-2' });
    let d = plan(c).decisions.find((x) => x.id === 'd1');
    expect(d).toMatchObject({ taskId: 'T-3', reqId: 'R-2', candidate: 'c1', stale: false });
    await setCandidate({ ...A(c), id: 'c2' });
    d = plan(c).decisions.find((x) => x.id === 'd1');
    expect(d.stale).toBe(true);
    expect(renderPlan(plan(c), 4000)).toMatch(/decision d1 \(made on superseded candidate c1; reassess\)/);
  });

  // V5-09 #217
  // V5-09 #406
  it('the host capability manifest states what Codex and omp cannot observe as unknown rather than tested', () => {
    const m = YAML.parse(fs.readFileSync(path.join(ROOT, 'manifests', 'hostCapabilities.yaml'), 'utf8'));
    expect(m.hosts.codex['stop-gate']).toEqual({ state: 'unknown' });
    expect(m.hosts.codex.hooks.state).toBe('unknown');
    expect(m.hosts.omp['owner-file-injection'].state).toBe('unknown');
    expect(m.hosts['claude-code']['stop-gate'].state).toBe('tested');
    // the gate itself tells Codex has no hook path and which path to use instead
    const src = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'hooks', 'owner-stop-gate.mjs'), 'utf8');
    expect(src).toMatch(/Codex exposes no hook surface/);
  });
});

describe('what a stopped fence reports', () => {
  // V5-09 #488
  it('the standing STOP is reported as concise evidence by closure, the plan next step and the restore line', async () => {
    const c = await workMission();
    await say(c, 'stop');
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1' });
    expect(r.ownerStop).toMatchObject({ promptId: expect.stringMatching(/^P-\d+$/) });
    expect(r.items.join('\n')).toMatch(/standing owner STOP \(P-\d+\)/);
    expect(r.verdict).toBe('not-closable');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'stopped' });
    expect(renderPlan(plan(c), 4000)).toMatch(/next \(stopped\): owner STOP in P-\d+/);
  });

  // V5-09 #276
  it('a late result keeps the candidate, host id, inputs and terminal outcome of the job it belongs to', async () => {
    const c = await workMission();
    await startJob({ ...A(c), jobId: 'jr', kind: 'verify', hostId: 'host-77', scope: 'tests/a', blocks: 'M1' });
    await say(c, 'stop');
    await endJob({ ...A(c), jobId: 'jr', outcome: 'cancelled', reported: 'success', ref: 'late result', scope: 'tests/a' });
    const j = plan(c).jobs.find((x) => x.jobId === 'jr');
    expect(j).toMatchObject({ candidate: 'c1', hostId: 'host-77', scope: 'tests/a', status: 'cancelled', reported: 'success', ref: 'late result' });
  });
});
