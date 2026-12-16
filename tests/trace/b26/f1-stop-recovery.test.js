// @test-size medium
// b26 F1 product fixes, part 2 (real mission runtime, capture hook, the PreToolUse owner-stop gate, the native Stop
// coordinator and the installed (generated) copy of the runtime in temp projects). Proves: a Stop-hook reentry replays the
// stored continuation decision only while the mission plan/graph it was decided from is unchanged, and re-evaluates it
// once a milestone changes (V5-09:158); an owner STOP stored by an earlier journal without the `origin` field still
// stands across restore, closure, native hooks, task runtime, stored settings and the generated copy, and only an
// explicit owner work order releases it (V5-08:178, V5-09:056); an unreadable graph.json is named as an exact recovery
// condition with its fallback in restore and dispatch context, and clears on the next graph write (V5-01:148). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { send, dispatch, restore, check, MASTER } from '../../mission/w84MissionJourneyHarness.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt, listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, updateMilestone, intendMutation, startJob, standingOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const TPL = path.resolve('template_project/.claude');
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
// The generated copy an install writes into the project: runtime + index + the PreToolUse owner-stop gate hook.
function install(root) {
  for (const d of ['ukit/runtime', 'ukit/index']) fs.cpSync(path.join(TPL, d), path.join(root, '.claude', d), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  fs.copyFileSync(path.join(TPL, 'hooks', 'owner-stop-gate.mjs'), path.join(root, '.claude', 'hooks', 'owner-stop-gate.mjs'));
}
const gen = (root, rel) => import(pathToFileURL(path.join(root, '.claude', rel)).href);
const say = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey } });

// Earlier data: a journal written before prompt records carried `origin` (a work order, then the owner's STOP).
async function legacyStop(c) {
  await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'Add a CSV export to the reports page.' });
  await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'stop', ownerStop: true });
  const jf = path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl');
  const rows = fs.readFileSync(jf, 'utf8').split('\n').filter(Boolean).map((l) => { const { origin, ...rest } = JSON.parse(l); return JSON.stringify(rest); });
  fs.writeFileSync(jf, `${rows.join('\n')}\n`);
  const prompts = listPrompts(c.projectRoot, c.missionId);
  expect(prompts.map((p) => [p.promptId, 'origin' in p, p.ownerStop])).toEqual([['P-1', false, false], ['P-2', false, true]]);
}
const gateDenies = async (runHook, c, command = 'git push origin main') => {
  const r = await runHook({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Bash', tool_input: { command } } });
  return String(r?.stdout || '').includes('"permissionDecision":"deny"');
};

describe('b26 F1: Stop reentry currency, legacy owner STOP and graph recovery', () => {
  it('[V5-09:158] Stop-hook reentry reuses the continuation owner decision while the mission evidence is unchanged and re-evaluates it after a milestone changes', async () => {
    const c = await setup('s1');
    install(c.projectRoot);
    const { runStopCoordinator } = await gen(c.projectRoot, 'ukit/runtime/stop-coordinator.mjs');
    await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
    const gateFile = path.join(missionDir(c.projectRoot, c.missionId), 'gate.json');
    const evaluations = () => (fs.existsSync(gateFile) ? JSON.parse(fs.readFileSync(gateFile, 'utf8')).blocks : 0);
    const payload = { hook_event_name: 'Stop', session_id: c.sessionKey, cwd: c.projectRoot };

    const first = (await runStopCoordinator({ projectRoot: c.projectRoot, payload })).merged;
    expect(first).toMatchObject({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    expect(first.reason).toContain('- M1:pending M2:pending\n- next (milestone): Start M1: impl');
    expect(evaluations()).toBe(1);
    // Reentry (stop_hook_active) with unchanged plan and graph: the stored decision of the same owner is replayed, not re-evaluated.
    const reentry = (await runStopCoordinator({ projectRoot: c.projectRoot, payload: { ...payload, stop_hook_active: true } })).merged;
    expect(reentry).toEqual(first);
    expect(evaluations()).toBe(1);

    // Changed evidence: M1 is recorded done. The next reentry re-evaluates and names the new next step, never the stale one.
    expect((await updateMilestone({ ...lib(c), id: 'M1', status: 'done' })).ok).toBe(true);
    const after = (await runStopCoordinator({ projectRoot: c.projectRoot, payload: { ...payload, stop_hook_active: true } })).merged;
    expect(after).toMatchObject({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    expect(after.reason).toContain('- M1:done M2:pending\n- next (milestone): Start M2: docs');
    expect(after.reason).not.toContain('Start M1');
    // Recorded progress is not misreported by the loop breaker as "no change in the work state".
    expect(after.loopBreak).toBeUndefined();
    expect(after.systemMessage || '').not.toContain('ukit-loop-breaker');
    expect(evaluations()).toBe(2);
  });

  it('[V5-08:178] earlier data, stored settings and generated copies: an origin-less owner STOP stands in restore and closure until an explicit owner resume', async () => {
    const c = await setup('s1');
    install(c.projectRoot);
    await legacyStop(c);
    // Stored settings that favour autonomy never lift a STOP; they are read, not rewritten.
    const cfg = path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
    fs.writeFileSync(cfg, JSON.stringify({ autonomy: { level: 'vibecode' }, orchestration: { permissionMode: 'unattended' } }));
    const cfgBytes = fs.readFileSync(cfg, 'utf8');

    expect(standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toEqual({ promptId: 'P-2' });
    // The generated copy of the runtime decides the same way on the same earlier data.
    expect((await gen(c.projectRoot, 'ukit/runtime/mission/plan.mjs')).standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toEqual({ promptId: 'P-2' });
    expect((await restore(c)).text).toContain('OWNER STOP / BLOCKERS (context refresh does not re-authorize):\n- owner STOP in P-2: wait for a new owner prompt');
    const stopped = await check(c);
    expect(stopped).toMatchObject({ verdict: 'not-closable', status: 'stopped', ownerStop: { promptId: 'P-2' } });
    expect(stopped.items).toContain('standing owner STOP (P-2)');

    // A bare acknowledgement is not a resume.
    await say(c, 'ok');
    expect(standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toEqual({ promptId: 'P-2' });
    expect((await check(c)).ownerStop).toEqual({ promptId: 'P-2' });
    // The explicit owner resume (a work order) releases it everywhere.
    await say(c, 'Resume and continue implementing the CSV export on the reports page.');
    expect(standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toBeNull();
    expect((await gen(c.projectRoot, 'ukit/runtime/mission/plan.mjs')).standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toBeNull();
    expect((await restore(c)).text).not.toContain('owner STOP in P-2');
    const resumed = await check(c);
    expect(resumed.ownerStop).toBeNull();
    expect(resumed.items).not.toContain('standing owner STOP (P-2)');
    expect(fs.readFileSync(cfg, 'utf8')).toBe(cfgBytes);
  });

  it('[V5-09:056] earlier data, stored settings and generated copies: an origin-less owner STOP governs the native hooks and the task runtime until an owner work order', async () => {
    const c = await setup('s1');
    install(c.projectRoot);
    await legacyStop(c);
    const cfg = path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
    fs.writeFileSync(cfg, JSON.stringify({ autonomy: { level: 'free-run' } }));
    const { runHook } = await gen(c.projectRoot, 'hooks/owner-stop-gate.mjs');
    const { runStopCoordinator } = await gen(c.projectRoot, 'ukit/runtime/stop-coordinator.mjs');
    const stop = async () => (await runStopCoordinator({ projectRoot: c.projectRoot, payload: { hook_event_name: 'Stop', session_id: c.sessionKey, cwd: c.projectRoot } })).merged;

    // Native hooks (generated copy): PreToolUse denies a new side effect; Stop is released to the owner, never continued.
    expect(await gateDenies(runHook, c)).toBe(true);
    expect(await stop()).toMatchObject({ terminalOutcome: 'WAIT_FOR_APPROVAL', policyOwner: 'owner-stop' });
    // Task runtime: new jobs and side-effect intents are refused with the reason.
    expect(await startJob({ ...lib(c), jobId: 'j1', kind: 'test' })).toEqual({ ok: false, reason: 'owner-stop' });
    expect(await intendMutation({ ...lib(c), id: 'push-1', action: 'push', target: 'origin/main' })).toEqual({ ok: false, reason: 'owner-stop' });

    // Owner control path: the owner's work order (through the capture hook) releases the STOP for hooks and runtime alike.
    await say(c, 'Continue implementing the CSV export on the reports page.');
    expect(await gateDenies(runHook, c)).toBe(false);
    expect((await stop())?.policyOwner).not.toBe('owner-stop');
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'test' })).ok).toBe(true);
    expect((await intendMutation({ ...lib(c), id: 'push-1', action: 'push', target: 'origin/main' })).ok).toBe(true);
  });

  it('[V5-01:148] dispatch and compact context name the exact recovery condition of an unreadable graph snapshot and its fallback', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    const gfile = path.join(missionDir(c.projectRoot, c.missionId), 'graph.json');
    expect(JSON.parse(fs.readFileSync(gfile, 'utf8')).tasks['T-1']).toBeTruthy();
    fs.writeFileSync(gfile, '{"v":1,"rev":'); // torn write

    // Fallback: the task graph is rebuilt from the journal, and the condition is kept on the graph.
    const g = await loadGraph(c);
    expect(Object.keys(g.state.tasks)).toEqual(['T-1', 'T-2']);
    expect(g.recovery).toMatchObject({ condition: 'graph-snapshot-unreadable', file: 'graph.json', fallback: 'rebuilt-from-events' });
    expect(g.recovery.events).toBeGreaterThan(0);
    const n = g.recovery.events;
    // Compact context (restore) and the dispatch brief both name it.
    expect((await restore(c)).text).toContain(`RECOVERY graph-snapshot-unreadable: graph.json unreadable; task graph rebuilt-from-events (${n} journal event(s) replayed); the next graph write rewrites it`);
    const d = await dispatch(c, 'w1', { task_id: 'T-1' });
    expect(d.verdict.additionalContext).toContain(`[mission] RECOVERY graph-snapshot-unreadable: graph.json unreadable; task binding uses the graph rebuilt-from-events (${n} journal event(s) replayed)`);

    // The next graph write rewrites the snapshot: the condition is gone from both.
    await send(c, 'Add a PDF export to the invoices page.');
    expect(() => JSON.parse(fs.readFileSync(gfile, 'utf8'))).not.toThrow();
    expect((await loadGraph(c)).recovery).toBeUndefined();
    expect((await restore(c)).text).not.toContain('RECOVERY');
    expect((await dispatch(c, 'w2', { task_id: 'T-1' })).verdict?.additionalContext || '').not.toContain('RECOVERY');
  });
});
