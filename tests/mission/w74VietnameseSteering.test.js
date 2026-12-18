// V5-20 wave 7: Vietnamese steering during active work, replay stability and English-fast-path invalidation.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { getNormalized, languageState, putNormalized, requestNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const VI = 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.';
const EN = 'Add a CSV export button to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER_VI = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';
const STEER_EN = 'Update the CSV export button on the reports page to use semicolons.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
const lang = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const revises = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'task.revise');

async function activeMission() {
  const c = await setup();
  await send(c, VI);
  const p1 = listPrompts(c.projectRoot, c.missionId)[0];
  expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p1.textSha256, english: EN, source: VI }).ok).toBe(true);
  await dispatch(c, 'd1', { task_id: 'T-1' });
  await dispatch(c, 'd2', { task_id: 'T-2' });
  return { ...c, p1 };
}

describe('new Vietnamese steering during active work', () => {
  // V5-20 #342 #344
  it('a Vietnamese steering revises exactly the one affected task and its English view maps with no lost literal or force', async () => {
    const c = await activeMission();
    await send(c, STEER_VI);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(g.state.tasks['T-1'].revisionLog).toEqual([{ revision: 2, predecessor: 1, promptId: 'P-2', reqIds: ['R-3'] }]);
    expect(g.state.reqs['R-3']).toMatchObject({ promptId: 'P-2', parent: 'R-1', text: STEER_VI.replace(/\.$/, '') });
    const steer = listPrompts(c.projectRoot, c.missionId)[1];
    expect(steer.lang).toBe('vi');
    const stored = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, english: STEER_EN, source: STEER_VI });
    expect(stored.record.coverage).toMatchObject({ sourceBlocks: 1, mapped: 1, unmapped: 0, missingLiterals: 0, forceLost: 0 });
  });

  // V5-20 #345
  it('unaffected tasks keep their revision, their running worker and their English representation', async () => {
    const c = await activeMission();
    const before = getNormalized(c.projectRoot, c.missionId, c.p1.textSha256);
    await send(c, STEER_VI);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-2'].revision ?? 1).toBe(1);
    expect(g.state.tasks['T-2'].revisionLog ?? []).toEqual([]);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.map((d) => [d.toolUseId, d.status, d.taskRevision])).toEqual([['d1', 'running', 1], ['d2', 'running', 1]]);
    expect(getNormalized(c.projectRoot, c.missionId, c.p1.textSha256)).toEqual(before);
  });

  // V5-20 #346
  it('replaying the same Vietnamese steering keeps revisions, revise events and the normalization call count unchanged', async () => {
    const c = await activeMission();
    await send(c, STEER_VI);
    const steer = listPrompts(c.projectRoot, c.missionId)[1];
    const produce = async () => { produce.calls += 1; return STEER_EN; }; produce.calls = 0;
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: steer.textSha256, produce, source: STEER_VI });
    const snap = async () => ({ rev: (await loadGraph(c)).state.tasks['T-1'].revision, revises: revises(c).length, reqs: Object.keys((await loadGraph(c)).state.reqs).length, calls: lang(c).calls });
    const first = await snap();
    expect(first).toEqual({ rev: 2, revises: 1, reqs: 3, calls: 2 });
    await send(c, STEER_VI);
    const replay = listPrompts(c.projectRoot, c.missionId)[2];
    expect(replay.textSha256).toBe(steer.textSha256);
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: replay.textSha256, produce, source: STEER_VI });
    expect(produce.calls).toBe(1);
    expect(await snap()).toEqual(first);
  });
});

describe('what invalidates the English fast path', () => {
  // V5-20 #76 #268
  it('a Vietnamese steering after an English master is the only thing that adds a required normalization, the English prompt stays direct', async () => {
    const c = await setup();
    await send(c, EN);
    expect(lang(c)).toMatchObject({ calls: 0, pending: [], prompts: [{ promptId: 'P-1', lang: 'en', path: 'direct', calls: 0 }] });
    await send(c, STEER_EN);
    expect(lang(c)).toMatchObject({ calls: 0, pending: [] });
    await send(c, STEER_VI);
    const st = lang(c);
    expect(st.prompts.map((r) => [r.promptId, r.lang, r.path])).toEqual([['P-1', 'en', 'direct'], ['P-2', 'en', 'direct'], ['P-3', 'vi', 'short']]);
    expect(st.calls).toBe(0);
  });

  // V5-20 #76
  it('a changed language configuration does not turn an already admitted English prompt into a normalization', async () => {
    const c = await setup();
    await send(c, EN);
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId), config: { language: { operating: 'vi', delivery: 'en' } } });
    expect(st.prompts[0]).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    expect(st.calls).toBe(0);
  });
});
