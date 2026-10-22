import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { recordExecutionReceipt, recordLedgerEvent, readExecutionLedger, evaluateCompletion, verdictCurrent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { runHook as recordHook } from '../../template_project/.claude/hooks/record-execution.mjs';
import { foldOperationEvidence } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';
import { applyLoopBreak } from '../../template_project/.claude/ukit/runtime/loop-state.mjs';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { runHook as securityHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let root;
const state = {
  sessionId: 'operational-regression', taskInstanceId: 'task-operation', requestKey: 'cron-request',
  routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Cancel scheduled cron abcd1234. Do not modify source code or Git.' },
  routeSummary: { executionMode: 'local-fix', executionContract: { taskKind: 'OPERATIONAL', operationGoal: { domain: 'scheduled-job', target: 'abcd1234', desiredState: 'absent', completionSemantics: 'execute-and-verify' }, completionEvidence: ['operation-verification'] } },
};
const payload = { session_id: state.sessionId };
const record = (tool_name, tool_input, tool_response, extra = {}) => recordExecutionReceipt({ projectRoot: root, payload: { ...payload, tool_name, tool_input, tool_response, tool_use_id: `call-${Math.random()}`, ...extra }, harness: 'claude-code' });
const gate = async (s = state) => evaluateCompletion({ state: s, ledger: (await readExecutionLedger(root, payload)) || {}, cwd: root });
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-operation-reg-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('native operational completion receipts', () => {
  it('REG-001/004/006/019: cancelled target plus empty state passes without source writes or tests', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, 'No scheduled jobs');
    expect(await gate()).toMatchObject({ complete: true, continue: false, missingEvidence: [] });
    expect((await readExecutionLedger(root, payload)).writeAttempted).toBe(false);
  });
  it('REG-002: failed delete cannot pass using an empty list', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Error: deletion failed', { is_error: true });
    await record('CronList', {}, 'No scheduled jobs');
    expect((await gate()).complete).not.toBe(true);
  });
  it('REG-003: target already absent is a satisfied cancellation goal', async () => {
    await record('CronList', {}, 'No scheduled jobs');
    expect((await gate()).complete).not.toBe(true);
  });
  it('does not treat a nonempty list or an agent assertion as absence evidence', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, 'abcd1234 scheduled');
    expect((await gate()).complete).not.toBe(true);
  });
  it('REG-007/008: native receipts never discharge a source modification contract', async () => {
    await record('CronList', {}, 'No scheduled jobs');
    const codeState = { ...state, routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Fix the cron scheduler source code' } };
    expect((await gate(codeState)).continue).toBe(true);
  });
  it('requires a state check after the last operation', async () => {
    await record('CronList', {}, 'No scheduled jobs');
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    expect((await gate()).complete).not.toBe(true);
  });
  it('does not exempt a mixed cancellation and code request', async () => {
    const mixed = { ...state, routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Cancel scheduled cron abcd1234. Also update scheduler.js.' } };
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(mixed));
    await record('CronList', {}, 'No scheduled jobs');
    expect((await gate(mixed)).complete).not.toBe(true);
  });
  it('bounds unsuccessful operational recovery using the existing cap', async () => {
    await record('CronList', {}, 'abcd1234 scheduled');
    const ledger = await readExecutionLedger(root, payload);
    expect(evaluateCompletion({ state, ledger: { ...ledger, continuationCount: 100, notified: true }, cwd: root }).continue).toBe(false);
  });
  it('target absent with other jobs remaining completes after the right delete', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, { jobs: [{ id: 'aaaaaaaa', cron: '7 * * * *', prompt: 'other' }] });
    expect(await gate()).toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
  });
  it.each([
    'Hủy cron abcd1234 nếu còn tồn tại, rồi xác minh đã không còn.',
    'Cancel cron abcd1234 if it exists, then verify it is absent.',
  ])('conditional cancellation ensures absence without inventing execution: %s', async (promptText) => {
    const semantic = classifyTaskSemantics({ promptText });
    expect(semantic.operationGoal.completionSemantics).toBe('ensure-state');
    const ensured = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: promptText },
      routeSummary: { ...state.routeSummary, executionContract: { ...state.routeSummary.executionContract, ...semantic } } };
    await record('CronDelete', { id: 'abcd1234' }, 'Error: job already absent', { is_error: true });
    await record('CronList', {}, 'No scheduled jobs.');
    expect(await gate(ensured)).toMatchObject({ complete: true, operationProof: 'desired-state-only' });
  });
  it('an in-flight conditional cancellation contract survives a runtime upgrade', async () => {
    // Old router persisted execute-and-verify before conditional cancellation was supported.
    const carried = { ...state, routingContext: { ...state.routingContext,
      lastExplicitUserPromptText: 'Hủy cron abcd1234 nếu còn tồn tại, rồi xác minh đã không còn.' } };
    await record('CronDelete', { id: 'abcd1234' }, 'Error: already absent', { is_error: true });
    await record('CronList', {}, 'No scheduled jobs.');
    expect(await gate(carried)).toMatchObject({ complete: true, operationProof: 'desired-state-only' });
  });
  it('in-flight reconciliation never substitutes another target or removes code verification', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Error: absent', { is_error: true });
    await record('CronList', {}, 'No scheduled jobs.');
    const other = { ...state, routingContext: { ...state.routingContext,
      lastExplicitUserPromptText: 'Cancel cron aaaaaaaa if it exists' } };
    expect((await gate(other)).complete).not.toBe(true);
    const mixed = { ...state, routingContext: { ...state.routingContext,
      lastExplicitUserPromptText: 'Cancel cron abcd1234 if it exists. Fix scheduler.js.' },
      routeSummary: { ...state.routeSummary, executionContract: { ...state.routeSummary.executionContract,
        taskKind: 'MIXED', completionEvidence: ['write-evidence', 'verification-evidence', 'operation-verification'] } } };
    const result = await gate(mixed);
    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).toContain('write-evidence');
    expect(result.missingEvidence).toContain('verification-evidence');
  });
  it('conditional cancellation cannot use a stale or failed state check', async () => {
    const promptText = 'Cancel cron abcd1234 if it exists';
    const ensured = { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: promptText },
      routeSummary: { ...state.routeSummary, executionContract: { ...state.routeSummary.executionContract,
        ...classifyTaskSemantics({ promptText }) } } };
    await record('CronList', {}, 'No scheduled jobs.');
    await record('CronDelete', { id: 'abcd1234' }, 'Error: failed', { is_error: true });
    expect((await gate(ensured)).complete).not.toBe(true);
    await record('CronList', {}, 'No scheduled jobs.', { is_error: true });
    expect((await gate(ensured)).complete).not.toBe(true);
  });
  it('empty native list proves desired state but never invents execution', async () => {
    await record('CronList', {}, 'No scheduled jobs.');
    const ensured = { ...state, routeSummary: { ...state.routeSummary, executionContract: { ...state.routeSummary.executionContract, operationGoal: { ...state.routeSummary.executionContract.operationGoal, completionSemantics: 'ensure-state' } } } };
    expect(await gate(ensured)).toMatchObject({ complete: true, operationProof: 'desired-state-only' });
  });
  it('a successful target retry supersedes the failed target attempt', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'failed', { is_error: true });
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, 'No scheduled jobs.');
    expect((await gate()).complete).toBe(true);
  });
  it('target still present overrides successful deletion', async () => {
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, { jobs: [{ id: 'abcd1234' }] });
    expect((await gate()).complete).not.toBe(true);
  });
  it('wrong ID deletion does not prove the requested execution', async () => {
    await record('CronDelete', { id: 'aaaaaaaa' }, 'Cancelled aaaaaaaa');
    await record('CronList', {}, 'No scheduled jobs.');
    expect((await gate()).complete).not.toBe(true);
  });
  it('unrelated failed operations do not poison a verified target retry', async () => {
    await record('CronDelete', { id: 'aaaaaaaa' }, 'failed', { is_error: true });
    await record('CronDelete', { id: 'abcd1234' }, 'Cancelled abcd1234');
    await record('CronList', {}, 'No scheduled jobs.');
    expect((await gate()).complete).toBe(true);
  });
  it.each([undefined, {}, { jobs: [null] }, { jobs: [{ id: 'bad' }] }, 'Error: list unavailable'])('malformed list fails closed: %j', async (response) => {
    await record('CronList', {}, response);
    expect((await gate()).complete).not.toBe(true);
  });
  it('receipts from another session cannot satisfy this request', async () => {
    await record('CronList', {}, 'No scheduled jobs.', { session_id: 'other-session' });
    expect((await gate()).complete).not.toBe(true);
  });
  it('a failed list cannot prove absence despite empty output', async () => {
    await record('CronList', {}, 'No scheduled jobs.', { is_error: true });
    expect((await gate()).complete).not.toBe(true);
  });
  it('malformed successful delete never earns execution proof', async () => {
    await record('CronDelete', { id: 'abcd1234' }, undefined);
    await record('CronList', {}, 'No scheduled jobs.');
    expect((await gate()).complete).not.toBe(true);
  });
  it('REG-005: existing read-only valve does not demand mutation', () => {
    expect(evaluateCompletion({ state: { ...state, routeSummary: { ...state.routeSummary, executionContract: { taskKind: 'READ_ONLY', completionEvidence: ['impact-evidence'] } }, routingContext: { mutationOrder: false } }, ledger: { sourceSucceeded: true, taskInstanceId: state.taskInstanceId, sessionId: state.sessionId } }).complete).toBe(true);
  });
});

describe.each(['service-control', 'remote-resource'])('generic operation policy: %s', (domain) => {
  const operationState = (taskKind = 'operational') => ({ ...state, routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Perform the requested operation' }, routeSummary: { ...state.routeSummary, executionContract: { ...state.routeSummary.executionContract, completionEvidence: taskKind === 'operational' ? ['operation-verification'] : ['write-evidence', 'verification-evidence'], taskKind, operationGoal: { domain, target: 'target', desiredState: 'absent', scope: 'session:operational-regression', completionSemantics: 'execute-and-verify' } } } });
  const receipt = (role, success = true, target = 'target') => ({ kind: 'operation', success, toolUseId: `call-${Math.random()}`, operation: { domain, role, target, scope: 'session:operational-regression', ...(role === 'state' ? { state: 'absent', complete: true } : {}) } });
  const evaluate = (receipts, taskKind = 'operational', extra = {}) => {
    const ledger = { sessionKey: state.sessionId, sessionId: state.sessionId, taskInstanceId: state.taskInstanceId, requestKey: state.requestKey, operationBank: {}, receipts, ...extra };
    receipts.forEach((r, i) => { ledger.operationBank = foldOperationEvidence(ledger.operationBank, { ...r, taskInstanceId: ledger.taskInstanceId, sessionKey: ledger.sessionKey, sequence: i + 1 }, ledger); });
    return evaluateCompletion({ state: operationState(taskKind), ledger, cwd: root });
  };
  it('normalized adapter receipts survive the shared ledger without write credit', async () => {
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(operationState()));
    for (const role of ['mutation', 'state']) {
      await recordLedgerEvent({ type: 'receipt', receipt: { ...receipt(role), ts: Date.now(), toolName: `Synthetic-${domain}-${role}` } }, { projectRoot: root, payload, harness: 'synthetic-adapter' });
    }
    const ledger = await readExecutionLedger(root, payload);
    expect(ledger.receipts.at(-1).operation).toMatchObject({ domain, role: 'state' });
    expect(ledger.writeAttempted).toBe(false);
    expect(evaluateCompletion({ state: operationState(), ledger, cwd: root })).toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
  });
  it('successful mutation plus state verification replaces source-write debt', () => {
    expect(evaluate([receipt('mutation'), receipt('state')])).toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
  });
  it('state-only proof does not invent mutation execution', () => {
    expect(evaluate([receipt('state')]).complete).not.toBe(true);
  });
  it('failed mutation cannot pass with desired state', () => {
    expect(evaluate([receipt('mutation', false), receipt('state')]).complete).not.toBe(true);
  });
  it('failed state verification cannot complete', () => {
    expect(evaluate([receipt('mutation'), receipt('state', false)]).complete).not.toBe(true);
  });
  it('wrong target and out-of-order state cannot prove execution', () => {
    expect(evaluate([receipt('mutation', true, 'other'), receipt('state')]).complete).not.toBe(true);
    expect(evaluate([receipt('state'), receipt('mutation')]).complete).not.toBe(true);
  });
  it.each(['source', 'configuration', 'mixed'])('%s task cannot bypass source verification', (kind) => {
    expect(evaluate([receipt('mutation'), receipt('state')], kind).complete).not.toBe(true);
  });
  it('operation policy preserves additional mandatory evidence', () => {
    const s = operationState();
    s.routeSummary.executionContract.completionEvidence = [...s.routeSummary.executionContract.completionEvidence, 'impact-evidence'];
    expect(evaluateCompletion({ state: s, ledger: { requestKey: state.requestKey, receipts: [receipt('mutation'), receipt('state')] }, cwd: root }).complete).not.toBe(true);
  });
  it('an actual write attempt retains implementation requirements', () => {
    expect(evaluate([receipt('mutation'), receipt('state')], 'mixed', { writeAttempted: true }).complete).not.toBe(true);
  });
});

describe('hook pipeline and honest reporting', () => {
  it('native Claude PostToolUse records an operation through the shipped hook', async () => {
    const settings = JSON.parse(fs.readFileSync(new URL('../../template_project/.claude/settings.json', import.meta.url), 'utf8'));
    expect(settings.hooks.PostToolUse.some((entry) => new RegExp(`^(?:${entry.matcher})$`).test('CronList'))).toBe(true);
    await recordHook({ projectRoot: root, env: {}, payload: { ...payload, hook_event_name: 'PostToolUse', tool_name: 'CronList', tool_input: {}, tool_response: 'No scheduled jobs', tool_use_id: 'list-hook' } });
    expect((await gate()).complete).not.toBe(true);
  });
  it('REG-011/018: unresolved policy is not reported as no verification', async () => {
    let merged = { decision: 'block', policyOwner: 'completion-gate', reason: 'missing operation-verification' };
    for (let i = 0; i < 5 && !merged.loopBreak; i++) merged = await applyLoopBreak({ merged, projectRoot: root, runRoot: root, payload, sessionKey: state.sessionId, now: Date.now(), lockBudgetMs: 600 });
    expect(merged.loopBreak).toBe(true);
    expect(merged.systemMessage).not.toContain('nothing was verified');
    expect(merged.systemMessage).toContain('does not mean no verification ran');
    expect(merged.systemMessage).toContain('NOT approval');
  });
  it.each([
    ['REG-013: real secret path', 'cat .env', 2],
    ['REG-014: example literal in documentation', "cat > NOTES.md <<'DOC'\nUse .env.example as a template.\nDOC", 0],
  ])('%s', async (_, command, expected) => {
    const result = await securityHook({ projectRoot: root, env: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } } });
    expect(result.code).toBe(expected);
  });
});

describe('local integration native Git verification', () => {
  it('records commit, HEAD and clean-tree verification without inventing source writes', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    git('add', 'source.js');
    const promptText = 'Run git commit for the integration, then verify git diff --check and the clean working tree.';
    const integration = { ...state, routingContext: { mutationOrder: true, lastExplicitUserPromptText: promptText },
      routeSummary: { executionContract: { ...classifyTaskSemantics({ promptText }), completionEvidence: ['operation-verification'] } } };
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(integration));
    const native = async (...args) => record('Bash', { command: `git ${args.join(' ')}` }, { stdout: git(...args), exit_code: 0 });
    await native('commit', '-m', 'integration');
    const head = git('rev-parse', 'HEAD');
    await native('rev-parse', 'HEAD');
    expect(head).toMatch(/^[a-f0-9]{40}$/);
    expect((await gate(integration)).missingEvidence).toContain('operation-verification');
    await native('diff', '--check');
    expect(await gate(integration)).toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
    // With a whole-tree status contract, the separate clean status also proves the state.
    fs.writeFileSync(path.join(root, '.gitignore'), '.claude/\n.ukit/\n');
    git('add', '.gitignore');
    await native('commit', '-m', 'ignore-runtime');
    const statusContract = { ...integration, routeSummary: { executionContract: { ...integration.routeSummary.executionContract,
      operationGoal: { ...integration.routeSummary.executionContract.operationGoal, check: null } } } };
    statusContract.routingContext = { mutationOrder: true, lastExplicitUserPromptText: 'Run git commit for the integration, then verify the clean working tree.' };
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(statusContract));
    await native('status', '--porcelain');
    expect(await gate(statusContract)).toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
    const ledger = await readExecutionLedger(root, payload);
    expect(ledger.writeAttempted).toBe(false);
    expect(evaluateCompletion({ state: { ...statusContract, taskInstanceId: 'another-task' }, ledger, cwd: root }).complete).not.toBe(true);
  });
});

describe('verification workspace currency', () => {
  it('REG-009/010: fresh HEAD receipt passes, uncommitted source change invalidates it', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    git('add', 'source.js'); git('commit', '-m', 'baseline');
    await record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    const ledger = await readExecutionLedger(root, payload);
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(true);
    expect(verdictCurrent({ ...ledger.verdict, dirtyFp: null }, { cwd: root }).current).toBe(false);
    fs.writeFileSync(path.join(root, 'new-source.js'), 'export const added = true;\n');
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(false);
    fs.unlinkSync(path.join(root, 'new-source.js'));
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 2;\n');
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(false);
    git('add', 'source.js'); git('commit', '-m', 'changed source');
    await record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    expect(verdictCurrent((await readExecutionLedger(root, payload)).verdict, { cwd: root }).current).toBe(true);
  });
  it('REG-GATE-1: bookkeeping docs edited after verification do not stale it; source edits still do, with the real cause', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    fs.writeFileSync(path.join(root, 'docs', 'WORKLOG.md'), '# log\n');
    fs.writeFileSync(path.join(root, 'docs', 'GUIDE.md'), '# guide\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    await record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    const { verdict } = await readExecutionLedger(root, payload);
    expect(verdictCurrent(verdict, { cwd: root }).current).toBe(true);
    // Living-status bookkeeping (required by project rules after work) is not a test input.
    fs.appendFileSync(path.join(root, 'docs', 'WORKLOG.md'), '- done\n');
    expect(verdictCurrent(verdict, { cwd: root }).current).toBe(true);
    // Any other doc stays fingerprinted (conservative), and names the real cause.
    fs.appendFileSync(path.join(root, 'docs', 'GUIDE.md'), 'more\n');
    const other = verdictCurrent(verdict, { cwd: root });
    expect(other).toMatchObject({ current: false, reason: 'workspace-changed' });
    fs.writeFileSync(path.join(root, 'docs', 'GUIDE.md'), '# guide\n');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 2;\n');
    expect(verdictCurrent(verdict, { cwd: root })).toMatchObject({ current: false, reason: 'workspace-changed' });
  });
  it('REG-GATE-2: verdict stores the full HEAD sha and unchanged HEAD is never reported as head-moved', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    await record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    const { verdict } = await readExecutionLedger(root, payload);
    expect(verdict.headSha).toMatch(/^[0-9a-f]{40}$/);
    for (let i = 0; i < 3; i += 1) {
      expect(verdictCurrent(verdict, { cwd: root })).toMatchObject({ status: 'current', current: true });
    }
  });
  it('REG-GATE-3: concurrent sessions keep separate verdicts; one session cannot overwrite or satisfy the other', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    await Promise.all([
      record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' }),
      record('Bash', { command: 'yarn test' }, { exitCode: 1, output: 'failed' }, { session_id: 'other-session' }),
    ]);
    const mine = await readExecutionLedger(root, payload);
    const theirs = await readExecutionLedger(root, { session_id: 'other-session' });
    expect(mine.verdict.kind).not.toBe('failed');
    expect(theirs.verdict.kind).toBe('failed');
    expect(verdictCurrent(mine.verdict, { cwd: root }).current).toBe(true);
  });
  it('REG-GATE-4: read-only continuation on an unchanged snapshot keeps the verdict current without any write', async () => {
    git('init'); git('config', 'user.name', 'Regression'); git('config', 'user.email', 'test@example.invalid');
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 1;\n');
    git('add', '.'); git('commit', '-m', 'baseline');
    await record('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    await record('Read', { file_path: path.join(root, 'source.js') }, 'export const value = 1;');
    await record('Grep', { pattern: 'value' }, 'source.js');
    const ledger = await readExecutionLedger(root, payload);
    expect(ledger.writeAttempted).toBe(false);
    expect(verdictCurrent(ledger.verdict, { cwd: root })).toMatchObject({ current: true });
    // a real source change after the read-only turn still invalidates (no bypass)
    fs.writeFileSync(path.join(root, 'source.js'), 'export const value = 2;\n');
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(false);
  });
  it('REG-015/016: masked pipeline and actual test failures never mint a passing verdict', async () => {
    await record('Bash', { command: 'yarn test | grep PASS' }, { exitCode: 0 });
    // A masked run is UNPROVEN — never a satisfying (passing) kind, never 'failed'.
    expect((await readExecutionLedger(root, payload)).verdict.kind).toBe('unproven');
    await record('Bash', { command: 'yarn test' }, { exitCode: 1 });
    expect((await readExecutionLedger(root, payload)).verdict.kind).toBe('failed');
  });
});

describe('task classification: mentions are not operations (REG-CLS)', () => {
  it.each([
    'Implement the dispatcher; ensure the cron wakeup scheduler stays working',
    'Fix the code that cancels a scheduled job in scheduler.js',
    'Completion Gate phân loại coding task thành operational. Agent đã chạy CronList, nhận No scheduled jobs. Sửa root cause, không tạo fake writes.',
  ])('code task stays CODE_IMPLEMENTATION: %s', (promptText) => {
    expect(classifyTaskSemantics({ promptText }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('conditional cron cancellation alongside a gate fix retains code verification', () => {
    expect(classifyTaskSemantics({ promptText: 'Hủy cron abcd1234 nếu còn tồn tại. Sửa Completion Gate, thêm regression và commit. Không release/npm publish.' }).taskKind).toBe('MIXED');
  });
  it('a concrete cron mutation stays operational, and mixed with a source edit stays fail-closed MIXED', () => {
    expect(classifyTaskSemantics({ promptText: 'Cancel scheduled cron abcd1234. Do not modify source code or Git.' }).taskKind).toBe('OPERATIONAL');
    expect(classifyTaskSemantics({ promptText: 'Cancel scheduled cron abcd1234. Also update scheduler.js.' }).taskKind).toBe('MIXED');
  });

  it('REG-CLS: a config-lifecycle TEST mention inside a coding task is not a CONFIGURATION/operation task', async () => {
    const { classifyTaskSemantics } = await import('../../template_project/.claude/ukit/index/route-resolver.mjs');
    const prompt = 'Implement the dispatcher executor.\n\nFinal tests: targeted tests, OMP config lifecycle tests, role-based enforcement tests.\nNo commit.';
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('CODE_IMPLEMENTATION');
    expect(classifyTaskSemantics({ promptText: 'Audit the module, read the logs, then implement the fix and update the dispatcher' }).taskKind).toBe('CODE_IMPLEMENTATION');
    expect(classifyTaskSemantics({ promptText: 'Set runtime configuration toggle to false' })).toMatchObject({ taskKind: 'CONFIGURATION' });
  });
});
