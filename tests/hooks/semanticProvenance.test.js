import { it, expect } from 'vitest';
import * as engine from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

it('retains exact original spans, polarity and task ownership without treating examples as orders', () => {
  const promptText = 'Review examples:\n* Publish the package.\n\nDo not run git push. Then implement the parser in src/parser.js.';
  const result = engine.analyzeTaskIntent({ promptText, taskInstanceId: 'owned', sessionId: 's1' });
  expect(result.identity).toMatchObject({ taskInstanceId: 'owned', sessionId: 's1' });
  expect(result.engineVersion).toBeTruthy();
  for (const span of result.spans) expect(promptText.slice(span.start, span.end)).toBe(span.raw);
  expect(result.spans.some(span => span.context === 'description' && /Publish/.test(span.raw))).toBe(true);
  expect(result.spans.some(span => span.polarity === 'prohibited' && /git push/.test(span.raw))).toBe(true);
  expect(result.semantic.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(result.actions.some(action => action.category === 'source' && action.active)).toBe(true);
  expect(result.actions.some(action => action.category === 'publication' && action.active)).toBe(false);
});

it.each([
  ['Historical example: "Restart api."\nNow implement read-only mode in src/cli.js.', 'CODE_IMPLEMENTATION'],
  ['Read-only review.\n```sh\nnpm publish\n```\nNow run git push origin main.', 'OPERATIONAL'],
  ['Đừng publish package. Sau đó sửa source src/parser.js.', 'CODE_IMPLEMENTATION'],
])('keeps a later command independently authoritative: %s', (promptText, kind) => {
  const result = engine.analyzeTaskIntent({ promptText });
  expect(result.semantic.taskKind).toBe(kind);
  expect(result.actions.some(action => action.active)).toBe(true);
});

it('does not interpret a statement about release evidence as an order to commit', () => {
  const result = engine.analyzeTaskIntent({ promptText: 'Sửa source code. Git commit/GitHub Release KHÔNG được tính là hoàn thành.' });
  expect(result.semantic.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(result.semantic.operationGoal).toBeUndefined();
  expect(engine.applyTaskSemantics({}, result.semantic).completionEvidence).not.toContain('operation-verification');
  const ordered = engine.analyzeTaskIntent({ promptText: 'Sửa source code. Git commit/GitHub Release KHÔNG được tính là hoàn thành. Sau đó chạy git push origin main.' });
  expect(ordered.semantic.operationGoal?.requiredTargets).toContain('push');
});

it('binds independent clauses and targets without a prohibition veto', () => {
  const result = engine.analyzeTaskIntent({ promptText: 'Do not publish the package, but implement the parser in src/parser.js.' });
  const source = result.actions.find(action => action.category === 'source');
  expect(source?.active).toBe(true);
  expect(source?.target).toBe('src/parser.js');
  expect(result.actions.find(action => action.category === 'publication')?.active).toBe(false);
  for (const action of result.actions) {
    const span = result.spans[action.spanIndex];
    expect(result.original.slice(span.start, span.end)).toBe(span.raw);
  }
});

it.each(['If approved, publish the package.', 'If the owner approves, restart api.'])('does not activate an unresolved sensitive predicate: %s', promptText => {
  const result = engine.analyzeTaskIntent({ promptText });
  expect(result.actions.some(action => action.active)).toBe(false);
  expect(result.semantic.publication).not.toBe(true);
  expect(result.semantic.operationGoal).toBeUndefined();
  expect(result.semantic.taskKind).toBe('READ_ONLY');
});

it('preserves every obligation category in a compound owner instruction', () => {
  const result = engine.analyzeTaskIntent({ promptText: 'Implement src/parser.js, run git push origin main and publish the package, then verify consistency.' });
  expect(new Set(result.actions.map(action => action.category))).toEqual(new Set(['source', 'git', 'publication', 'verification']));
  for (const action of result.actions) {
    const span = result.spans[action.spanIndex];
    expect(result.original.slice(span.start, span.end)).toBe(span.raw);
  }
});

it('retains all deferred obligations without representing them as authorization', () => {
  const result = engine.analyzeTaskIntent({ promptText: 'If the full verifier passes, run git push origin main and publish the package, then verify consistency.' });
  expect(new Set(result.actions.map(action => action.category))).toEqual(new Set(['git', 'publication', 'verification']));
  expect(result.actions.every(action => action.active === false)).toBe(true);
  expect(result.actions.every(action => action.condition === 'if the full verifier passes')).toBe(true);
  expect(result.actions.every(action => action.authorization === 'not-evaluated')).toBe(true);
});

it('separates pending publication from the unconditional verification contract', () => {
  const promptText = 'Verify the release pipeline end to end. If the full verifier passes, publish to npm.';
  const result = engine.analyzeTaskIntent({ promptText });
  expect(result.semantic).toMatchObject({ taskKind: 'READ_ONLY', verificationOnly: true });
  expect(result.semantic.publication).not.toBe(true);
  expect(result.semantic.conditionalObligations).toEqual([expect.objectContaining({
    condition: 'if the full verifier passes', category: 'publication', activation: 'pending', authorization: 'not-evaluated',
  })]);
});

it('does not certify completion while a deferred publication predicate is unresolved', () => {
  const promptText = 'Verify the release pipeline end to end. If the full verifier passes, publish to npm.';
  const semantic = engine.classifyTaskSemantics({ promptText });
  const executionContract = engine.applyTaskSemantics({}, semantic);
  const state = { taskInstanceId: 'conditional', routingContext: { lastExplicitUserPromptText: promptText },
    routeSummary: { executionMode: 'review-release', executionContract } };
  const result = evaluateCompletion({ state, ledger: { taskInstanceId: 'conditional', verificationSucceeded: true } });
  expect(result.complete).not.toBe(true);
  expect(result.missingEvidence).toContain('conditional-predicate');
  expect(result.missingEvidence).not.toContain('release-publication');
  expect(result.reason).not.toContain('Accepted evidence: a Bash result');
});

it('retains both sides of the exact review/repair alternative as pending actions', () => {
  const promptText = 'Continue the Wave-5 freeze-class release: handle the pending diff-review result, fix any verified issue with tests if necessary; otherwise commit/tag/publish/push the standing-authorized 2.3.9 release, self-install, verify consistency, update status, and report exact results.';
  const result = engine.analyzeTaskIntent({ promptText });
  expect(result.actions.some(action => action.category === 'source' && action.condition === 'if necessary')).toBe(true);
  const alternative = result.actions.filter(action => action.condition === 'otherwise:if necessary');
  expect(new Set(alternative.map(action => action.category))).toEqual(new Set(['git', 'publication', 'verification']));
  expect(alternative.every(action => action.active === false && action.authorization === 'not-evaluated')).toBe(true);
  expect(engine.applyTaskSemantics({ completionEvidence: ['verification-evidence'] }, result.semantic).completionEvidence)
    .toEqual(['verification-evidence']);
  expect(new Set(result.semantic.conditionalObligations.map(action => action.category)))
    .toEqual(new Set(['source', 'git', 'publication']));
});

it('records conditional activation without asserting an unobserved predicate', () => {
  const result = engine.analyzeTaskIntent({ promptText: 'Goal: verify behavior.\nIf you find a bug, fix it and publish the package.' });
  expect(result.spans.some(span => span.condition && span.activation === 'pending')).toBe(true);
  expect(result.semantic.publication).not.toBe(true);
});

// Owner follow-up inside a long implementation session: an additive order ("Thêm/Add/Create/Bổ sung ...")
// next to a verification clause ("Kiểm tra PASS/FAIL") is still an implementation order, never READ_ONLY.
it.each([
  'Thêm native E2E test cho resolver. Kiểm tra PASS/FAIL.',
  'Bổ sung hai acceptance checks cho resolver. Kiểm tra PASS/FAIL, masked exit.',
  'Add native E2E tests for the resolver. Review the output.',
  'Create a regression test. Inspect the failures.',
  'Tạo file mới src/a.js. Kiểm tra lại.',
])('an additive order beside a review clause stays an implementation task: %s', promptText => {
  const kind = engine.classifyTaskSemantics({ promptText }).taskKind;
  expect(kind).toBe('CODE_IMPLEMENTATION');
});

it.each([
  'Review the diff and explain what was added.',
  'Audit how to add tests, do not change anything.',
  'Kiểm tra xem đã thêm test chưa.',
  'Explain how to create a release plan.',
  'Read-only audit. Do not add or change anything.',
])('a descriptive or prohibited additive mention stays read-only: %s', promptText => {
  expect(engine.classifyTaskSemantics({ promptText }).taskKind).toBe('READ_ONLY');
});

it('the exact owner acceptance-criteria follow-up is an implementation task with write and verification debt', () => {
  const promptText = 'Bổ sung hai acceptance checks cho conditional resolver đang triển khai:\n\n1. Bảo toàn authoritative owner prompt bất biến.\n2. Bắt buộc thêm native E2E với actual shell result. Kiểm tra PASS/FAIL, masked exit.\n\nTiếp tục full defect closure hiện tại, không mở review vòng mới. Không tự cấp quyền npm publication.';
  const semantic = engine.classifyTaskSemantics({ promptText });
  expect(semantic.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(semantic.publication).not.toBe(true);
  expect(engine.applyTaskSemantics({}, semantic).completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
});
