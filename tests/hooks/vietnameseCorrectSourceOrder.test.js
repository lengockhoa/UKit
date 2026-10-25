import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const hook = fs.readFileSync(new URL('../../template_project/.claude/hooks/skill-router.sh', import.meta.url), 'utf8');
const start = hook.indexOf('const NOT_A_SERVICE');
const end = hook.indexOf('\n}\n', hook.indexOf('function applyTaskSemantics')) + 3;
const mod = { exports: {} };
new Function('module', 'exports', 'require', `${hook.slice(start, end)}\nmodule.exports={classifyTaskSemantics};`)(mod, mod.exports, createRequire(import.meta.url));

// Original owner instruction at transcript line33155: đúng (correctly) is not đừng (do not).
const instruction = '- Sửa đúng nguồn gây lỗi nếu xác định được; kiểm tra payload cuối cùng không có isolation ở root hoặc tasks[].';
describe.each([['src', classifySrc], ['installed', classifyInstalled], ['hook', mod.exports.classifyTaskSemantics]])('%s Vietnamese repair order', (_name, classify) => {
  it('retains the original conditional repair obligation', () => {
    expect(classify({ promptText: instruction }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it.each(['Sửa đúng code gây lỗi; kiểm tra kết quả.', 'Fix the source correctly; inspect the output.'])('retains a genuine order: %s', promptText => {
    expect(classify({ promptText }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it.each(['Chỉ điều tra. Đừng sửa code.', 'Audit only. Dung sua code.', 'Kiểm tra log. Không sửa code.', 'Chỉ điều tra. Vui lòng đừng sửa code.', 'Chỉ điều tra. Xin đừng sửa code.'])('preserves a prohibition: %s', promptText => {
    expect(classify({ promptText }).taskKind).toBe('READ_ONLY');
  });
});

const state = {
  taskInstanceId: 'task-current', requestKey: 'req-current',
  routingContext: { lastExplicitUserPromptText: instruction },
  routeSummary: { executionMode: 'find-cause', playbookId: 'bug-fix', executionContract: {
    taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'],
  } },
};
describe('repair debt versus blocked stop', () => {
  it('an authenticated current-request blocker releases blocked, never complete', () => {
    const result = evaluateCompletion({ state, ledger: { taskInstanceId: state.taskInstanceId, blocker: { kind: 'permission-denied', detail: 'dispatch forbidden', visible: true } } });
    expect(result.continue).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.outcome).toBe('blocked');
  });
  it('a genuine repair task with green tests still owes the repro pair and root cause', () => {
    const result = evaluateCompletion({ state, ledger: { writeSucceeded: true, verificationSucceeded: true, targetedVerificationSucceeded: true } });
    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).toEqual(expect.arrayContaining(['repro-before', 'repro-after', 'root-cause']));
  });
});
