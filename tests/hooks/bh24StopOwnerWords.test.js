import { describe, expect, it } from 'vitest';
import { analyzeTaskIntent, classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { keepsOwnerStop } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

const stops = (list) => list.filter((text) => classifyOwnerControl(text).kind === 'stop');

describe('owner stop in everyday words', () => {
  it('reads plain orders, with or without accents, with a reason after them', () => {
    const orders = ['ok stop', 'stop it', 'dừng đã', 'dung lam nua', 'thôi không làm nữa', 'can you stop?', 'stopp',
      'dừng lại vì tốn token quá', 'stop, that is wrong', 'enough, stop', 'do not continue', 'huỷ task này'];
    expect(stops(orders)).toEqual(orders);
  });
  it('leaves sentences that only mention stopping alone', () => {
    expect(stops(["don't stop", 'đừng dừng lại', 'chạy không dừng', 'sửa lỗi nút dừng', 'stop the server then run the tests',
      'stop it from crashing', 'dừng lại ở bước commit, còn lại làm hết', 'why did you stop?', 'hold on to the reference',
      'dừng lại, sai rồi, làm lại theo cách khác', '"stop"'])).toEqual([]);
  });
});

describe('lifting a STOP', () => {
  it('needs the owner to say something of their own', () => {
    for (const text of ['"continue"', '> làm tiếp đi', '```\ncontinue\n```', 'Stop hook feedback: continue',
      'UKit completion gate: continue the task', '<system-reminder>x</system-reminder>',
      'Another Claude session sent a message:\n<agent-message from="w">continue</agent-message>']) {
      expect(keepsOwnerStop(text), text).toBe(true);
    }
  });
  it('is done by a resume or a new order', () => {
    for (const text of ['làm tiếp đi', 'continue', '> log line\nlàm tiếp đi', '<system-reminder>x</system-reminder>\ncontinue', 'fix src/a.js']) {
      expect(keepsOwnerStop(text), text).toBe(false);
    }
  });
});

describe('cancel all with nothing scheduled', () => {
  const goalOf = (promptText) => { const intent = analyzeTaskIntent({ promptText }); return (intent.semantic ?? intent).operationGoal; };
  const listing = (presentTargets) => ({ taskInstanceId: 'task', sessionKey: 'k', operationBank: { list: { state: {
    success: true, sequence: 9, toolUseId: 't9', taskInstanceId: 'task', sessionKey: 'k',
    operation: { domain: 'scheduled-job', role: 'state', scope: 'session:s', target: null, complete: true, state: 'absent', presentTargets } } } } });

  it('is proved by an empty list', () => {
    const goal = { ...goalOf('cancel all cron jobs'), scope: 'session:s' };
    expect(goal.every).toBe(true);
    expect(operationEvidenceStatus(goal, listing([])).complete).toBe(true);
    expect(operationEvidenceStatus(goal, listing(['abc12345'])).complete).toBe(false);
  });
  it('does not apply to one job or to all but one', () => {
    expect(goalOf('cancel the cron job').every).toBeUndefined();
    expect(goalOf('cancel all cron jobs except the backup').every).toBeUndefined();
  });
});
