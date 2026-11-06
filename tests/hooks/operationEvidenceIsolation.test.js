import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordLedgerEvent, readExecutionLedger, evaluateCompletion, hasUnfinishedCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
const payload = { session_id: 'operation-isolation' };
const goal = { domain: 'scheduled-job', target: 'abcd1234', desiredState: 'absent', scope: 'session:operation-isolation', completionSemantics: 'execute-and-verify' };
const state = (taskInstanceId = 'task-a') => ({ sessionId: payload.session_id, taskInstanceId, requestKey: taskInstanceId, routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Delete scheduled cron abcd1234' }, routeSummary: { executionMode: 'shared-edit', executionContract: { taskKind: 'OPERATIONAL', operationGoal: goal, completionEvidence: ['operation-verification'] } } });
const receipt = (role, success = true, extra = {}) => ({ kind: 'operation', success, toolUseId: `call-${Math.random()}`, ts: Date.now(), operation: { domain: goal.domain, role, target: role === 'mutation' ? goal.target : null, scope: goal.scope, ...(role === 'state' ? { state: 'absent', presentTargets: [], complete: true } : {}), ...extra } });
const record = async (r, s = state()) => recordLedgerEvent({ type: 'receipt', receipt: r }, { projectRoot: root, payload, routeState: s });
const gate = async (s = state()) => evaluateCompletion({ state: s, ledger: await readExecutionLedger(root, payload), cwd: root });
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-operation-isolation-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('task-scoped operational proof', () => {
  it('external configuration uses scoped execution and observed state, not source writes', async () => {
    const configuration = { ...state(), routeSummary: { ...state().routeSummary,
      executionContract: { ...state().routeSummary.executionContract, taskKind: 'CONFIGURATION', configurationScope: 'external',
        operationGoal: { domain: 'runtime-configuration', scope: goal.scope, target: 'feature-toggle', desiredState: 'disabled', completionSemantics: 'execute-and-verify' } } } };
    for (const role of ['mutation', 'state']) {
      await record({ ...receipt(role), operation: { domain: 'runtime-configuration', scope: goal.scope,
        role, target: 'feature-toggle', state: 'disabled', complete: true } }, configuration);
    }
    expect((await gate(configuration)).complete).toBe(true);
  });
  it('a rejected native observation permits a later verified retry', async () => {
    await record(receipt('mutation'));
    await record(receipt('state', false, { presentTargets: null, complete: false }));
    expect((await gate()).complete).not.toBe(true);
    await record(receipt('state'));
    expect((await gate()).complete).toBe(true);
  });
  it('missing goal target cannot become ensure-state success', async () => {
    const malformed = state();
    malformed.routeSummary.executionContract.operationGoal = { ...goal, target: undefined, completionSemantics: 'ensure-state' };
    await record(receipt('state'), malformed);
    expect((await gate(malformed)).complete).not.toBe(true);
  });
  it('operation window storage whitelists nested proof fields', async () => {
    await record(receipt('state', true, { arbitraryPayload: 'x'.repeat(100000) }));
    const ledger = await readExecutionLedger(root, payload);
    expect(ledger.receipts.at(-1).operation.arbitraryPayload).toBeUndefined();
    expect(JSON.stringify(ledger).length).toBeLessThan(10000);
  });
  it('accepts execution followed by complete scoped observation', async () => {
    await record(receipt('mutation')); await record(receipt('state'));
    expect(await gate()).toMatchObject({ complete: true, continue: false });
  });
  it('retains failed attempt after ordinary receipt eviction', async () => {
    await record(receipt('mutation', false));
    for (let i = 0; i < 30; i++) await record({ kind: 'source', success: true, file: `source-${i}.js`, ts: Date.now() });
    await record(receipt('state'));
    expect((await gate()).complete).not.toBe(true);
  });
  it('a failed latest observation invalidates earlier passing state after eviction', async () => {
    await record(receipt('mutation')); await record(receipt('state'));
    await record(receipt('state', false));
    for (let i = 0; i < 30; i++) await record({ kind: 'source', success: true, file: `source-${i}.js`, ts: Date.now() });
    expect((await gate()).complete).not.toBe(true);
  });
  it('replaying the same observation identity cannot verify a later mutation', async () => {
    const observation = receipt('state');
    await record(receipt('mutation')); await record(observation);
    await record(receipt('mutation')); await record(observation);
    expect((await gate()).complete).not.toBe(true);
  });
  it('an overwritten observation identity cannot be replayed as fresh proof', async () => {
    const oldObservation = receipt('state');
    await record(receipt('mutation')); await record(oldObservation);
    await record(receipt('state'));
    await record(receipt('mutation')); await record(oldObservation);
    expect((await gate()).complete).not.toBe(true);
  });
  it('native identity history saturation fails closed without evicting old identities', async () => {
    const { foldOperationEvidence } = await import('../../template_project/.claude/ukit/runtime/operation-evidence.mjs');
    const ledger = { taskInstanceId: 'task-a', sessionKey: payload.session_id };
    let bank = {};
    for (let i = 0; i < 257; i++) bank = foldOperationEvidence(bank, {
      ...receipt('state'), taskInstanceId: ledger.taskInstanceId, sessionKey: ledger.sessionKey,
      toolUseId: `native-${i}`, sequence: i + 1,
    }, ledger);
    expect(bank.overflow).toBe(true);
    expect(bank.seenToolUseIds).toHaveLength(256);
    expect(bank.seenToolUseIds[0].split('|')[0]).toBe('native-0'); // dedup key is (toolUseId, domain)
  });
  it('an observation made before execution is not a postcondition', async () => {
    await record(receipt('state')); await record(receipt('mutation'));
    expect((await gate()).complete).not.toBe(true);
  });
  it('missing native invocation identity cannot complete', async () => {
    await record({ ...receipt('mutation'), toolUseId: null }); await record(receipt('state'));
    expect((await gate()).complete).not.toBe(true);
  });
  it('proof-bank overflow fails closed rather than evicting failure', async () => {
    await record(receipt('mutation', false));
    for (let i = 0; i < 17; i++) await record(receipt('mutation', true, { target: `target-${i}` }));
    await record(receipt('mutation')); await record(receipt('state'));
    expect((await gate()).complete).not.toBe(true);
    expect((await readExecutionLedger(root, payload)).operationBank.overflow).toBe(true);
  });
  it('accepts only a successful retry followed by fresh postcondition', async () => {
    await record(receipt('mutation', false)); await record(receipt('mutation')); await record(receipt('state'));
    expect((await gate()).complete).toBe(true);
  });
  it.each([{ scope: 'session:other' }, { complete: false }, { presentTargets: ['abcd1234'] }])('rejects invalid observation %j', async (extra) => {
    await record(receipt('mutation')); await record(receipt('state', true, extra));
    expect((await gate()).complete).not.toBe(true);
  });
  it('does not reuse a repeated identical prompt as a new task', async () => {
    await record(receipt('mutation')); await record(receipt('state'));
    expect((await gate(state('task-b'))).complete).not.toBe(true);
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-b'));
    expect((await gate(state('task-b'))).complete).not.toBe(true);
  });
  it('stop and resume agree after verified completion', async () => {
    await record(receipt('mutation')); await record(receipt('state'));
    const ledger = await readExecutionLedger(root, payload);
    expect(evaluateCompletion({ state: state(), ledger, cwd: root }).complete).toBe(true);
    expect(hasUnfinishedCompletion(state(), ledger)).toBe(false);
  });
  it('rejects an old callback without replacing the active task ledger', async () => {
    const directory = path.join(root, '.claude/ukit');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'skill-router-state.json'), JSON.stringify(state('task-b')));
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-b'));
    expect(await record(receipt('mutation'), state('task-a'))).toMatchObject({ rejected: true, reason: 'active-task-changed' });
    expect((await readExecutionLedger(root, payload)).taskInstanceId).toBe('task-b');
  });
  it('reconciles contended operational evidence with its task stamp intact', async () => {
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() });
    const lock = path.join(root, '.ukit/storage/cache/exec-ledger/operation-isolation.json.lock');
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: 1, token: 'fixture', ts: Date.now() }));
    const pending = await recordLedgerEvent({ type: 'receipt', receipt: receipt('mutation') },
      { projectRoot: root, payload, routeState: state(), deadlineMs: 50 });
    expect(pending.journaled).toBe(true);
    fs.rmSync(lock, { recursive: true });
    await record(receipt('state'));
    expect((await gate()).complete).toBe(true);
  });
  it('does not overlay a previous task continuation sidecar on the active task', async () => {
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-b'));
    const sidecar = path.join(root, '.ukit/storage/cache/exec-ledger/operation-isolation.json.continuations.json');
    fs.writeFileSync(sidecar, JSON.stringify({ taskInstanceId: 'task-a', continuationCount: 99, notified: true, lastContinuationAt: Date.now() + 1000 }));
    const ledger = await readExecutionLedger(root, payload);
    expect(ledger.continuationCount).not.toBe(99);
    expect(ledger.notified).not.toBe(true);
  });
  it('contended continuation starts a fresh budget for a new task', async () => {
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-a'));
    const target = path.join(root, '.ukit/storage/cache/exec-ledger/operation-isolation.json');
    const oldLedger = JSON.parse(fs.readFileSync(target, 'utf8'));
    fs.writeFileSync(target, JSON.stringify({ ...oldLedger, continuationCount: 99, notified: true }));
    fs.mkdirSync(`${target}.lock`);
    fs.writeFileSync(`${target}.lock/owner`, JSON.stringify({ pid: 1, token: 'fixture', ts: Date.now() }));
    fs.mkdirSync(`${target}.journal`);
    await recordLedgerEvent({ type: 'continuation' }, { projectRoot: root, payload, routeState: state('task-b'), deadlineMs: 50 });
    const sidecar = JSON.parse(fs.readFileSync(`${target}.continuations.json`, 'utf8'));
    expect(sidecar.taskInstanceId).toBe('task-b');
    expect(sidecar.continuationCount).toBe(1);
    expect(sidecar.notified).toBe(false);
  });
  it('rejects an old-task journal before applying its evidence', async () => {
    await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-b'));
    const journal = path.join(root, '.ukit/storage/cache/exec-ledger/operation-isolation.json.journal');
    const rows = ['mutation', 'state'].map((role, i) => ({ v: 1, eventId: `old-${i}`, sessionKey: payload.session_id, sessionId: payload.session_id, taskInstanceId: 'task-a', requestKey: 'task-a', promptKey: 'old', type: 'receipt', event: { receipt: receipt(role) } }));
    fs.writeFileSync(journal, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    const result = await record({ kind: 'source', success: true, file: 'other.js', ts: Date.now() }, state('task-b'));
    expect(result.quarantined).toBe(2);
    expect((await gate(state('task-b'))).complete).not.toBe(true);
  });
});
