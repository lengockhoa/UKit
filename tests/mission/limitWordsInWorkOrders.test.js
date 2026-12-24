// A limit ("no agents", "không sửa file nào") counts only as the order itself. The same words inside a work order describe a
// symptom or a text on screen, and that work must still be proven before the task closes.
// Plan: 4 cases, unit plus one in-process CLI journey, no shared state.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { extractRequirements, isRestrictionReq, isTurnLimit } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const kinds = (text) => extractRequirements(text).requirements.map((r) => r.kind);
const pure = (text) => extractRequirements(text).requirements.every((r) => isRestrictionReq(r.kind, r.text));
const WORK = {
  'Add a banner that says no agents are online.': 'feature',
  'Fix the crash when no agent is selected.': 'defect',
  'Handle the case where no subagents are configured.': 'feature',
  'Make the cleanup job delete no files that are newer than a day.': 'feature',
  'No agents are online: show a banner.': 'feature',
  'No agents here.': 'feature',
  'No agents for this repo appear in the list.': 'feature',
  'No agents for now show up in the panel.': 'feature',
  'No subagents at all get spawned.': 'feature',
  'Không tạo file nào nếu bấm lưu.': 'feature',
  'No agent shows up after login.': 'feature',
  'No agents respond after a restart.': 'feature',
  'No subagent starts when I run the plan.': 'feature',
  'With no agents the dashboard crashes.': 'defect',
  'Không tạo file nào khi bấm lưu.': 'feature',
  'Sửa lỗi đồng bộ không xóa file cũ nào.': 'defect',
  'Sửa lỗi bộ lọc không tạo ra kết quả gì.': 'defect',
  'Where the config is missing, could you create it?': 'feature',
};

afterEach(() => cleanRoots());

describe('limit words inside a work order', () => {
  it('a symptom or a screen text keeps the request as work', () => {
    for (const [text, kind] of Object.entries(WORK)) { expect(kinds(text), text).toEqual([kind]); expect(pure(text), text).toBe(false); }
  });

  it('work that ends in an answer stays work; a hint on how to answer a question does not become work', () => {
    expect(kinds('Why is login slow? Profile the endpoint and answer with numbers.')).toEqual(['question', 'feature']);
    expect(kinds('Is the build green? Run the migration on staging and answer me.')[1]).toBe('feature');
    expect(kinds('Why do users complain? Run the backfill to answer their tickets.')[1]).toBe('feature');
    expect(kinds('Is it broken? Dừng server rồi trả lời.')[1]).not.toBe('question');
    expect(kinds('Is it broken? dung server roi tra loi.')[1]).toBe('prohibition'); // without accents "stop" and "use" look alike: keep it
    expect(kinds('What does total() return? Use `cat src/total.js` to answer.')).toEqual(['question', 'question']);
  });

  it('the limit said as the order itself stays a restriction', () => {
    for (const text of ['No agents, please.', 'Use no subagents.', 'Change nothing.', 'Answer only.', 'Không sửa file nào.', 'Hãy không tạo file nào.', 'Please, no subagents.', 'Just change nothing.', 'I want no subagents.', 'No agents for this one.', 'No subagents for the rest of the session.', 'Tuyệt đối không sửa file nào.', 'Lần này không sửa file nào.', 'Xem thôi không sửa gì.']) {
      expect(kinds(text), text).toEqual(['prohibition']); expect(pure(text), text).toBe(true);
    }
    expect(isTurnLimit('Please, no subagents.')).toBe(true);
    expect(pure('Refactor auth, no subagents.')).toBe(false);
  });

  it('the task does not close while such a work order has no proof', async () => {
    for (const [i, prompt] of ['Add a banner that says no agents are online.', 'Sửa lỗi đồng bộ không xóa file cũ nào.', 'Where the config is missing, could you create it?'].entries()) {
      const c = await setup(`s${i}`);
      await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
      const missionId = readActive(c.projectRoot).sessions[c.sessionKey].missionId;
      const r = await closureCheck({ projectRoot: c.projectRoot, missionId, sessionKey: c.sessionKey });
      expect(r.verdict, prompt).toBe('not-closable'); expect(r.requirements, prompt).toMatchObject({ total: 1, satisfied: 0 });
    }
  });
});
