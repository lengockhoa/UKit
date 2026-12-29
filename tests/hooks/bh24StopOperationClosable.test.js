import { describe, expect, it } from 'vitest';
import { cronOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

const goal = { domain: 'scheduled-job', desiredState: 'absent', target: null, scope: 'session:s1', completionSemantics: 'ensure-state' };
const run = (calls) => {
  const ledger = { taskInstanceId: 't1', sessionKey: 'k1', operationBank: {} };
  calls.forEach(([tool, input, response], i) => {
    const receipt = cronOperationReceipt(tool, input, response, true, { sessionId: 's1' });
    ledger.operationBank = foldOperationEvidence(ledger.operationBank, { ...receipt, taskInstanceId: 't1', sessionKey: 'k1', toolUseId: `u${i}`, sequence: i + 1 }, ledger);
  });
  return operationEvidenceStatus(goal, ledger).complete;
};
const empty = ['CronList', {}, { jobs: [] }];
const create = ['CronCreate', { cron: '*/5 * * * *', prompt: 'x' }, { id: 'abc12345' }];

describe('a job created after the empty list', () => {
  it('makes "cancel all" unproven until the list is read again', () => {
    expect(run([empty])).toBe(true);
    expect(run([empty, create])).toBe(false);
    expect(run([empty, create, empty])).toBe(true);
  });
});
