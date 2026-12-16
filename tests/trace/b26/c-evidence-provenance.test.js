// @test-size small
// Lane C family 10: operation proof from two sessions, one reconciled through the contended-lock journal, keeps its own session, task and tool-call provenance (1 case).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordLedgerEvent, readExecutionLedger, evaluateCompletion } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'b26c-prov-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const goalOf = (sid) => ({ domain: 'scheduled-job', target: 'abcd1234', desiredState: 'absent', scope: `session:${sid}`, completionSemantics: 'execute-and-verify' });
const stateOf = (sid) => ({ sessionId: sid, taskInstanceId: `task-${sid}`, requestKey: `task-${sid}`, routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Delete scheduled cron abcd1234' }, routeSummary: { executionMode: 'shared-edit', executionContract: { taskKind: 'OPERATIONAL', operationGoal: goalOf(sid), completionEvidence: ['operation-verification'] } } });
const receiptOf = (sid, role) => ({ kind: 'operation', success: true, toolUseId: `call-${sid}-${role}`, ts: Date.now(), operation: { domain: 'scheduled-job', role, target: role === 'mutation' ? 'abcd1234' : null, scope: `session:${sid}`, ...(role === 'state' ? { state: 'absent', presentTargets: [], complete: true } : {}) } });
const record = (sid, role, extra = {}) => recordLedgerEvent({ type: 'receipt', receipt: receiptOf(sid, role) }, { projectRoot: root, payload: { session_id: sid }, routeState: stateOf(sid), ...extra });
const ledgerOf = (sid) => readExecutionLedger(root, { session_id: sid });
const proofs = (bank) => Object.entries(bank).filter(([k]) => k.startsWith('[')).flatMap(([, v]) => [v.mutation, v.state].filter(Boolean));

describe('family 10: distinct evidence provenance', () => {
  it('[V5-09:100] evidence from operation ownership and reconciliation keeps distinct source, host and artifact provenance', async () => {
    // Session A records its mutation and observation directly.
    expect(await record('sess-a', 'mutation')).toMatchObject({ committed: true });
    expect(await record('sess-a', 'state')).toMatchObject({ committed: true });
    // Session B's mutation lands while its ledger is contended: it is journaled, then reconciled by the next write.
    expect(await record('sess-b', 'state')).toMatchObject({ committed: true }); // creates sess-b's ledger before the contention
    const ledgerDir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
    const lock = path.join(ledgerDir, 'sess-b.json.lock');
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner'), JSON.stringify({ pid: 1, token: 'fixture', ts: Date.now() }));
    expect(await record('sess-b', 'mutation', { deadlineMs: 50 })).toMatchObject({ journaled: true });
    fs.rmSync(lock, { recursive: true });
    const drained = await recordLedgerEvent({ type: 'receipt', receipt: { ...receiptOf('sess-b', 'state'), toolUseId: 'call-sess-b-state-2' } }, { projectRoot: root, payload: { session_id: 'sess-b' }, routeState: stateOf('sess-b') });
    expect(drained.drained).toBeGreaterThanOrEqual(1);

    // Each session owns its own ledger file; the same operation target is never merged across them.
    expect(fs.readdirSync(ledgerDir).filter((f) => f.endsWith('.json')).sort()).toEqual(['sess-a.json', 'sess-b.json']);
    const a = await ledgerOf('sess-a');
    const b = await ledgerOf('sess-b');
    expect([a.sessionKey, a.taskInstanceId]).toEqual(['sess-a', 'task-sess-a']);
    expect([b.sessionKey, b.taskInstanceId]).toEqual(['sess-b', 'task-sess-b']);
    const pa = proofs(a.operationBank);
    const pb = proofs(b.operationBank);
    // Source provenance: session and task stamp of the producer on every proof, including the reconciled one.
    expect(pa.map((p) => [p.sessionKey, p.taskInstanceId])).toEqual([['sess-a', 'task-sess-a'], ['sess-a', 'task-sess-a']]);
    expect(pb.length).toBeGreaterThanOrEqual(2);
    expect(pb.every((p) => p.sessionKey === 'sess-b' && p.taskInstanceId === 'task-sess-b')).toBe(true);
    const bMutation = pb.find((p) => p.operation.role === 'mutation');
    expect(bMutation).toMatchObject({ toolUseId: 'call-sess-b-mutation', success: true, operation: { scope: 'session:sess-b', target: 'abcd1234' } });
    // Artifact provenance: the native tool-call identity of each proof stays its own; nothing from B appears in A.
    expect(pa.map((p) => p.toolUseId).sort()).toEqual(['call-sess-a-mutation', 'call-sess-a-state']);
    expect(pa.some((p) => String(p.toolUseId).includes('sess-b'))).toBe(false);
    expect(pb.some((p) => String(p.toolUseId).includes('sess-a'))).toBe(false);
    // Each owner's completion is decided from its own proof only.
    expect((await evaluateCompletion({ state: stateOf('sess-a'), ledger: a, cwd: root })).complete).toBe(true);
    expect((await evaluateCompletion({ state: stateOf('sess-b'), ledger: b, cwd: root })).complete).toBe(true);
  });
});
