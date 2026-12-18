// @test-size medium
// b26 F1 round 2: the Stop loop breaker's no-progress guarantee survives the mission-progress input (installed runtime
// copy in temp projects, real runStopCoordinator + loop-state). Proves: (1) a fresh task-watchdog block and its
// duplicate-window replay feed the breaker the same progress fingerprint, so an alternating fresh/replayed chain still
// trips it (both applyLoopBreak call sites share one progress input); (2) a no-op TodoWrite that only rewrites
// graph.json between mission-gate blocks is not counted as progress, so the reentrant block still trips the breaker.
// Inputs staged, not outcomes: case 1 stubs the completion evaluator child with a recorded-blocker verdict
// ({outcome:'blocked', complete:false}) and binds a handoff run with a hard-tripped TASK so the real watchdog blocks;
// the loop-break verdict itself comes only from the real coordinator and loop-state. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot } from '../../mission/_wp3-helpers.js';
import { missionDir, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { todoMirrorStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { MASTER, send } from '../../mission/w84MissionJourneyHarness.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const TPL = path.resolve('template_project/.claude');
function install(root) {
  for (const d of ['ukit/runtime', 'ukit/index']) fs.cpSync(path.join(TPL, d), path.join(root, '.claude', d), { recursive: true });
}
const gen = (root, rel) => import(pathToFileURL(path.join(root, '.claude', rel)).href);
const loopRecord = (root, sid, cause) => JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'loop-state.json'), 'utf8')).sessions[sid][`Stop|${cause}`];

describe('b26 F1: loop breaker progress input', () => {
  it('[V5-09:158] alternating fresh and duplicate-window replayed task-watchdog blocks share one progress fingerprint and still trip the loop breaker', async () => {
    const root = mkRoot();
    install(root);
    const sid = 'wd-session';
    // The session owns a handoff run (terminal cursor keeps the handoff lane quiet) whose TASK is past its hard budget.
    fs.mkdirSync(path.join(root, 'docs', 'AI_HANDOFF', 'tasks'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'), 'Command: handoff-fullstack\nGoal: g\nBase: main\nPhase: done\nCursor: x\nNext: none\nRunId: wd-run\n');
    fs.writeFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-901.md'), '# TASK-901 fixture\n\n- Status: `in_progress`\n- Size: `M`\n');
    const cache = path.join(root, '.ukit', 'storage', 'cache');
    fs.mkdirSync(path.join(cache, 'task-watchdog'), { recursive: true });
    fs.mkdirSync(path.join(cache, 'route-state'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ handoff: { taskBudgets: { S: { softMin: 8, hardMin: 15 }, M: { softMin: 15, hardMin: 30 }, L: { softMin: 25, hardMin: 45 }, hardPolicy: 'split' } } }));
    fs.writeFileSync(path.join(cache, 'task-watchdog', 'state.json'), JSON.stringify({ firstSeen: { 'TASK-901': Date.now() - 31 * 60 * 1000 }, hardBlocks: {} }));
    fs.writeFileSync(path.join(cache, 'route-state', `${sid}.json`), JSON.stringify({ sessionId: sid, taskInstanceId: 'wd-task', routeGeneration: 'wd-gen', handoffRunId: 'wd-run' }));
    await (await gen(root, 'ukit/runtime/handoff-provenance.mjs')).bindHandoffRun({ projectRoot: root, sessionId: sid, taskInstanceId: 'wd-task', routeGeneration: 'wd-gen', runId: 'wd-run' });
    // Completion evaluator input: a recorded blocker ended the run (complete:false, outcome:'blocked').
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'),
      'process.stdout.write(JSON.stringify({ systemMessage: "UKit stopped automatic recovery: a recorded blocker ended this run.", outcome: "blocked", complete: false }) + "\\n");\n');
    const { runStopCoordinator } = await gen(root, 'ukit/runtime/stop-coordinator.mjs');
    const payload = { hook_event_name: 'Stop', session_id: sid, cwd: root };
    const t0 = Date.now();

    // Fresh evaluation: the watchdog owns the block over a blocked completion; the breaker records attempt 1.
    const fresh = (await runStopCoordinator({ projectRoot: root, payload, now: t0 })).merged;
    expect(fresh).toMatchObject({ decision: 'block', policyOwner: 'task-watchdog', terminalCompletionBlocked: true, terminalOutcome: 'CONTINUE_REQUIRED' });
    expect(fresh.reason).toContain('TASK-901');
    const first = loopRecord(root, sid, 'task-watchdog');
    expect(first).toMatchObject({ attemptCount: 1, progressChanged: false });

    // Reentrant duplicate inside the dedupe window: the stored block is replayed through the breaker with the SAME
    // progress fingerprint (nothing changed), so it is a stale repeat and the breaker trips.
    const replay = (await runStopCoordinator({ projectRoot: root, payload: { ...payload, stop_hook_active: true }, now: t0 + 500 })).merged;
    const second = loopRecord(root, sid, 'task-watchdog');
    expect(second.progressFingerprint).toBe(first.progressFingerprint);
    expect(second).toMatchObject({ attemptCount: 2, progressChanged: false, terminal: true });
    expect(replay).toMatchObject({ decision: null, loopBreak: true, policyOwner: 'loop-breaker', terminalOutcome: 'BLOCKED_AND_STOP' });
    expect(replay.systemMessage).toContain('[ukit-loop-breaker] BLOCKED/ESCALATED: task-watchdog refused this stop 1 consecutive time with no change in the work state');

    // The next fresh evaluation (outside the window) keeps the same fingerprint: the terminal record stands, still released.
    const again = (await runStopCoordinator({ projectRoot: root, payload: { ...payload, stop_hook_active: true }, now: t0 + 5000 })).merged;
    expect(loopRecord(root, sid, 'task-watchdog')).toMatchObject({ progressFingerprint: first.progressFingerprint, terminal: true, progressChanged: false });
    expect(again).toMatchObject({ loopBreak: true, policyOwner: 'loop-breaker', terminalOutcome: 'BLOCKED_AND_STOP' });
  });

  it('[V5-09:158] a no-op TodoWrite that only rewrites graph.json between mission-gate blocks is not progress: the reentrant block still trips the loop breaker', async () => {
    const c = await setup('s1');
    install(c.projectRoot);
    const { runStopCoordinator } = await gen(c.projectRoot, 'ukit/runtime/stop-coordinator.mjs');
    await send(c, MASTER);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
    const todo = { session_id: 's1', tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'Write the CSV exporter', status: 'in_progress', activeForm: 'Writing the CSV exporter' }] } };
    await todoMirrorStep({ projectRoot: c.projectRoot, payload: todo });
    const gfile = path.join(missionDir(c.projectRoot, c.missionId), 'graph.json');
    const payload = { hook_event_name: 'Stop', session_id: 's1', cwd: c.projectRoot };
    const t0 = Date.now();

    const first = (await runStopCoordinator({ projectRoot: c.projectRoot, payload, now: t0 })).merged;
    expect(first).toMatchObject({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    const rec1 = loopRecord(c.projectRoot, 's1', 'mission-gate');
    expect(rec1).toMatchObject({ attemptCount: 1 });

    // The identical TodoWrite again: graph.json is rewritten (new mtime) but no graph event is recorded.
    const n0 = readEvents(c.projectRoot, c.missionId).length;
    const m0 = fs.statSync(gfile, { bigint: true }).mtimeNs;
    const g0 = JSON.parse(fs.readFileSync(gfile, 'utf8'));
    await new Promise((r) => setTimeout(r, 20));
    await todoMirrorStep({ projectRoot: c.projectRoot, payload: todo });
    const g1 = JSON.parse(fs.readFileSync(gfile, 'utf8'));
    expect(fs.statSync(gfile, { bigint: true }).mtimeNs).not.toBe(m0);
    expect(readEvents(c.projectRoot, c.missionId)).toHaveLength(n0);
    expect([g1.lastSeq, g1.lastId]).toEqual([g0.lastSeq, g0.lastId]);

    // Reentrant Stop outside the dedupe window: same work state, so a stale repeat; the breaker trips.
    const after = (await runStopCoordinator({ projectRoot: c.projectRoot, payload: { ...payload, stop_hook_active: true }, now: t0 + 5000 })).merged;
    const rec2 = loopRecord(c.projectRoot, 's1', 'mission-gate');
    expect(rec2).toMatchObject({ attemptCount: 2, progressChanged: false, terminal: true, progressFingerprint: rec1.progressFingerprint });
    expect(after).toMatchObject({ decision: null, loopBreak: true, policyOwner: 'loop-breaker', terminalOutcome: 'BLOCKED_AND_STOP' });
    expect(after.systemMessage).toContain('[ukit-loop-breaker] BLOCKED/ESCALATED: mission-gate refused this stop 1 consecutive time with no change in the work state');
  });
});
