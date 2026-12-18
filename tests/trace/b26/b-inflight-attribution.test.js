// @test-size small
// Lane B family 8: in-flight / accepted work (incl. the real `ukit mission normalize --reserve` path) keeps the controller (session lease generation or owning session) and the
// operation id that started it, across a controller change, a foreign completion and a concurrent requester. 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, mkRoot, setup } from './_laneB-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { listPrompts, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, dispatchEnd, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { getNormalized, reservationOf } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { planAdaptiveDecomposition, emitResumableRun } from '../../../template_project/.claude/ukit/index/route-task.mjs';
import { dispatchSubtask, completeSubtask } from '../../../template_project/.claude/ukit/runtime/plan-dispatch.mjs';
import { readResumableRun } from '../../../template_project/.claude/ukit/runtime/resumable-run.mjs';

let savedHome;
beforeEach(() => { savedHome = process.env.HOME; process.env.HOME = mkRoot('ukit-b26-home-'); });
afterEach(() => { process.env.HOME = savedHome; cleanRoots(); });

const dispatchEvents = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');

describe('lane B in-flight attribution', () => {
  it('[V5-15:060] a dispatch bound to the project master stays attributed to generation 1 and its operation after a takeover', async () => {
    const c = setup('s1');
    const t0 = Date.now();
    const master = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'Master: add CSV export to the report page' });
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', ttlMs: 1000, now: t0 });
    expect(lease).toMatchObject({ ok: true, generation: 1 });
    const started = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'op-1', description: 'export', background: true, controllerGeneration: 1, now: t0 + 10 });
    expect(started).toMatchObject({ ok: true, promptId: master.prompt.promptId });
    // controller changes: s1's lease lapses and s2 takes over (generation 2)
    const take = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's2', ttlMs: 60000, now: t0 + 5000 });
    expect(take).toMatchObject({ ok: true, generation: 2, tookOver: true });
    expect(controllerStatus(c.projectRoot, c.missionId, { now: t0 + 5000 })).toMatchObject({ owner: 's2', generation: 2 });
    // the in-flight work still names the project mission, its master prompt, generation 1, its session and operation id
    const [ev] = dispatchEvents(c);
    expect(ev.sessionKey).toBe('s1');
    expect(ev.data).toMatchObject({ toolUseId: 'op-1', goalId: started.goalId, controllerGeneration: 1, host: 'claude' });
    const g = goalStatus(c.projectRoot, c.missionId, 's1');
    expect(g).toMatchObject({ goalId: started.goalId, promptId: master.prompt.promptId });
    expect(g.openJobs.map((j) => j.toolUseId)).toEqual(['op-1']);
    // the new controller cannot end s1's operation as its own, and the stale generation cannot start new work
    expect(await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'op-1', sessionKey: 's2', force: true })).toEqual({ ok: false, reason: 'foreign-dispatch', ownerSession: 's1' });
    expect(await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', toolUseId: 'op-2', controllerGeneration: 1, now: t0 + 6000 })).toMatchObject({ ok: false, controllerHeld: true });
    expect(dispatchEvents(c).map((e) => [e.sessionKey, e.data.toolUseId, e.data.controllerGeneration])).toEqual([['s1', 'op-1', 1]]);
  });

  it('[V5-15:151] two sessions reusing one operation id keep separate scoped records; ending one never ends the other', async () => {
    const c = setup('s1');
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, engine: 'codex', toolUseId: 'call-7', background: false };
    const a = await dispatchStart({ ...base, sessionKey: 's1', description: 'lint a' });
    const b = await dispatchStart({ ...base, sessionKey: 's2', description: 'lint b' });
    expect(a.ok && b.ok).toBe(true);
    expect(a.goalId).not.toBe(b.goalId);
    // replaying the same start is deterministic: no second record for the same session + operation
    await dispatchStart({ ...base, sessionKey: 's1', description: 'lint a' });
    expect(dispatchEvents(c).map((e) => [e.sessionKey, e.data.toolUseId, e.data.goalId])).toEqual([['s1', 'call-7', a.goalId], ['s2', 'call-7', b.goalId]]);
    expect(await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'call-7', sessionKey: 's2', status: 'failed' })).toEqual({ ok: true, duplicate: false });
    const ends = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');
    expect(ends.map((e) => [e.sessionKey, e.data.goalId, e.data.status])).toEqual([['s2', b.goalId, 'failed']]);
    expect(goalStatus(c.projectRoot, c.missionId, 's1').dispatches.map((d) => [d.toolUseId, d.status])).toEqual([['call-7', 'running']]);
    expect(goalStatus(c.projectRoot, c.missionId, 's2').dispatches.map((d) => [d.toolUseId, d.status])).toEqual([['call-7', 'failed']]);
  });

  it('[V5-15:090] a narrow decomposition subtask in flight stays owned by its session and tool call; the reused plan refuses other completions', async () => {
    const root = mkRoot();
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    const config = { continuity: { resumableRun: { stage: 'shadow' } } };
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
    for (const d of ['a', 'b']) { fs.mkdirSync(path.join(root, 'src', d), { recursive: true }); fs.writeFileSync(path.join(root, 'src', d, 'm.js'), 'x'.repeat(40_000)); }
    const tp = path.join(root, 'transcript.jsonl');
    const line = `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'x'.repeat(900) } })}\n`;
    fs.writeFileSync(tp, line.repeat(520) + `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', usage: { input_tokens: 5, cache_read_input_tokens: 160_000, cache_creation_input_tokens: 1000 } } })}\n`);
    const args = {
      rootDir: root, config, transcriptPath: tp, sessionId: 'sess-A',
      routeSummary: { executionContract: { completionEvidence: ['src/a/m.js fixed', 'src/b/m.js fixed'] } },
      routingContext: { lastExplicitUserPromptText: 'Fix across modules', promptText: 'Fix across modules' },
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(true);
    const pointer = await emitResumableRun({ ...args, decomposition: plan });
    const [t1] = plan.tasks;
    const stored = async () => (await readResumableRun(root, { taskId: pointer.taskId, taskBoundary: pointer.taskBoundary })).record.decisions.find((d) => d.type === 'decomposition');
    expect(await dispatchSubtask(root, t1.id, { subagent_type: 'feature-implementer' }, { toolUseId: 'tu-1', sessionId: 'sess-A' })).toMatchObject({ ok: true, tracked: true });
    expect((await stored()).attempts[t1.id]).toEqual({ toolUseId: 'tu-1', sessionId: 'sess-A' });
    // reuse: routing the same task again reuses the stored plan, the in-flight attempt is untouched
    expect(await planAdaptiveDecomposition(args)).toMatchObject({ decompose: false, reason: 'unchanged-decomposition' });
    expect((await stored()).attempts[t1.id]).toEqual({ toolUseId: 'tu-1', sessionId: 'sess-A' });
    // a completion from another session or another tool call is not attributed to this attempt
    expect(await completeSubtask(root, t1.id, { success: true, toolUseId: 'tu-1', sessionId: 'sess-B' })).toEqual({ ok: false, reason: 'attempt-mismatch' });
    expect(await completeSubtask(root, t1.id, { success: true, toolUseId: 'tu-9', sessionId: 'sess-A' })).toEqual({ ok: false, reason: 'attempt-mismatch' });
    expect((await stored()).done ?? []).toEqual([]);
    expect((await stored()).attempts[t1.id]).toEqual({ toolUseId: 'tu-1', sessionId: 'sess-A' });
    // the original session + operation completes it
    expect(await completeSubtask(root, t1.id, { success: true, toolUseId: 'tu-1', sessionId: 'sess-A' })).toEqual({ ok: true });
    expect((await stored()).done).toEqual([t1.id]);
    expect((await stored()).attempts[t1.id]).toBeUndefined();
  });

  it('[V5-01:090] ukit mission normalize --reserve keeps the in-flight translation attributed to its session, prompt and controller generation', async () => {
    const c = setup('s1');
    const prompt = (text) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt: text, session_id: 's1' } });
    const ukit = (sk, ...a) => cli(c.projectRoot, sk, ...a);
    await prompt('Thêm chức năng xuất CSV cho trang báo cáo của khách hàng');
    const [p1] = listPrompts(c.projectRoot, c.missionId, { origin: 'user' });
    expect(p1).toMatchObject({ promptId: 'P-1', lang: 'vi', sessionKey: 's1' });
    // s1 takes control (generation 1) and reserves the translation of P-1 through the real CLI
    expect(await ukit('s1', 'controller', 'acquire', '--ttl-min', '1')).toMatchObject({ exitCode: 0 });
    const r1 = await ukit('s1', 'normalize', '--prompt', 'P-1', '--reserve');
    expect(r1).toMatchObject({ exitCode: 0 });
    expect(r1.out).toMatch(/reserved normalization of P-1/);
    const held = reservationOf(c.projectRoot, c.missionId, p1.textSha256);
    expect(held.owner).toMatch(/^s1-\d+$/);
    expect(held.binding).toEqual({ promptId: 'P-1', sessionKey: 's1', controllerGeneration: 1 });
    // the controller changes while the translation is in flight: s2 takes over as generation 2
    expect(await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's2', now: Date.now() + 120_000 })).toMatchObject({ ok: true, generation: 2, tookOver: true });
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 's2', generation: 2 });
    // the new controller sees the reservation attributed to the original session and generation, may not translate again, and cannot release it
    const r2 = await ukit('s2', 'normalize', '--prompt', 'P-1', '--reserve');
    expect(r2.exitCode).toBe(0);
    expect(r2.out).toContain(`(do not translate again). Reserved by ${held.owner}, controller generation 1.`);
    const rel = await ukit('s2', 'normalize', '--prompt', 'P-1', '--release');
    expect(rel).toMatchObject({ exitCode: 1 });
    expect(rel.out).toContain(`reservation of P-1 is held by ${held.owner}`);
    expect(reservationOf(c.projectRoot, c.missionId, p1.textSha256).owner).toBe(held.owner);
    // the original session delivers: the accepted record keeps its session, prompt, producer and generation 1 (not the current generation 2)
    fs.writeFileSync(path.join(c.projectRoot, 'english.md'), 'Add a CSV export feature to the customer report page\n');
    const done = await ukit('s1', 'normalize', '--prompt', 'P-1', '--file', 'english.md');
    expect(done).toMatchObject({ exitCode: 0 });
    expect(done.out).toMatch(/English representation stored for P-1/);
    const stored = getNormalized(c.projectRoot, c.missionId, p1.textSha256);
    expect(stored).toMatchObject({ promptId: 'P-1', ownerSession: 's1', controllerGeneration: 1, missionId: c.missionId });
    expect(stored.producer).toBe(held.owner);
    expect(reservationOf(c.projectRoot, c.missionId, p1.textSha256)).toBeNull();
    // any later requester reuses the accepted work; it stays attributed to the original controller
    const r3 = await ukit('s2', 'normalize', '--prompt', 'P-1', '--reserve');
    expect(r3.out).toMatch(/already stored; reuse it/);
    expect(getNormalized(c.projectRoot, c.missionId, p1.textSha256)).toMatchObject({ ownerSession: 's1', controllerGeneration: 1 });
  });
});
