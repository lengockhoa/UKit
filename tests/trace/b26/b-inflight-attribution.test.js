// @test-size small
// Lane B family 8: in-flight / accepted work keeps the controller (session lease generation or owning session) and the
// operation id that started it, across a controller change, a foreign completion and a concurrent requester. 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup } from './_laneB-helpers.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, dispatchEnd, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { requestNormalized, releaseNormalizedIntent } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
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

  it('[V5-01:090] an in-flight requirement normalization stays reserved to its producer; others wait, cannot release it, and reuse its record', async () => {
    const c = setup('s1');
    const sha = 'a'.repeat(64);
    let finish;
    const gate = new Promise((r) => { finish = r; });
    const first = requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha, owner: 's1:op-norm-1', source: 'Thêm xuất CSV', produce: async () => { await gate; return 'Add CSV export'; }, model: 'm-1' });
    await new Promise((r) => setImmediate(r));
    // a second requester sees the reservation attributed to the original controller and operation
    const waiting = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha, owner: 's2:op-norm-2', produce: async () => { throw new Error('must not run'); } });
    expect(waiting).toMatchObject({ status: 'pending', owner: 's1:op-norm-1' });
    expect(releaseNormalizedIntent({ projectRoot: c.projectRoot, missionId: c.missionId, sha, ownerPrefix: 's2:' })).toEqual({ released: false, owner: 's1:op-norm-1' });
    finish();
    const done = await first;
    expect(done).toMatchObject({ status: 'accepted', produced: true, record: { english: 'Add CSV export', producer: 's1:op-norm-1', model: 'm-1', missionId: c.missionId } });
    const reused = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha, owner: 's2:op-norm-3', produce: async () => { throw new Error('must not run'); } });
    expect(reused).toMatchObject({ status: 'accepted', reused: true, record: { producer: 's1:op-norm-1' } });
  });
});
