// @test-size small
// A prompt that only says "go on" orders nothing new: it adds no requirement, so it cannot keep the mission open.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { extractRequirements, isBareGoOn } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const reqs = async (c) => Object.values((await loadGraph(c)).state.reqs).map((r) => `${r.promptId}:${r.text}:${r.status}`);
const GO_ON = ['continue', 'Continue.', 'ok', 'OK, go ahead!', 'yes please continue', 'tiếp tục', 'Chạy tiếp đi', 'ok làm tiếp nhé', 'rồi, tiếp tục luôn cho tôi'];
const WORK = ['tiếp tục sửa lỗi đăng nhập', 'continue with the CSV importer', 'ok, add a tooltip to the search field', 'chạy tiếp batch kế tiếp cho tôi', 'stop', 'dừng lại', '', 'okay?'];

describe('a bare "go on" prompt', () => {
  it('is told apart from a prompt that names work, asks or stops', () => {
    expect(GO_ON.filter((t) => !isBareGoOn(t))).toEqual([]);
    expect(WORK.filter(isBareGoOn)).toEqual([]);
    expect(GO_ON.flatMap((t) => extractRequirements(t).requirements)).toEqual([]);
  });

  it('answers a long repetitive prompt at once', () => {
    expect(isBareGoOn(`ok ${'please '.repeat(5000)}now`)).toBe(false);
    expect(isBareGoOn(`ok${' please'.repeat(11)}`)).toBe(true);
  });

  it('adds no requirement, stays in the journal, and the next named work still counts', async () => {
    const c = await setup();
    await say(c, 'Add the export button to the report page.');
    const before = await reqs(c);
    expect(before).toHaveLength(1);
    await say(c, 'tiếp tục'); await say(c, 'ok');
    expect(await reqs(c)).toEqual(before);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.text).slice(-2)).toEqual(['tiếp tục', 'ok']);
    await say(c, 'tiếp tục sửa lỗi đăng nhập');
    expect(await reqs(c)).toHaveLength(2);
  });
});
