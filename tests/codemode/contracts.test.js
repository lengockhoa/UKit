// Code Mode contracts: versions, ids, budgets, requests, recovery policy (pure, no I/O).
import path from 'node:path';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import * as C from '../../template_project/.claude/ukit/codemode/contracts.mjs';

const root = path.resolve(os.tmpdir(), 'x');

describe('checkContract', () => {
  it('accepts the exact version and a higher minor', () => {
    expect(C.checkContract({ contract: 'ukit.codemode.result/1' }, 'result')).toEqual({ ok: true });
    expect(C.checkContract({ contract: 'ukit.codemode.result/1.7' }, 'result')).toEqual({ ok: true });
  });
  it('rejects a different major safely', () => {
    expect(C.checkContract({ contract: 'ukit.codemode.result/2' }, 'result')).toEqual({ ok: false, reason: 'incompatible-major' });
    expect(C.checkContract({ contract: 'ukit.codemode.result/0.9' }, 'result')).toEqual({ ok: false, reason: 'incompatible-major' });
  });
  it('reports missing and malformed without throwing', () => {
    expect(C.checkContract({}, 'result').reason).toBe('missing');
    expect(C.checkContract(null, 'result').reason).toBe('malformed');
    expect(C.checkContract([], 'result').reason).toBe('malformed');
    expect(C.checkContract({ contract: 'nonsense' }, 'result').reason).toBe('malformed');
    expect(C.checkContract({ contract: 'ukit.codemode.request/1' }, 'result').reason).toBe('malformed');
    expect(C.checkContract({ contract: 'ukit.codemode.result/1' }, 'no-such-kind').reason).toBe('malformed');
    expect(C.checkContract({ contract: 12 }, 'result').reason).toBe('malformed');
  });
  it('defines every contract id in versioned form', () => {
    for (const id of Object.values(C.CONTRACT)) expect(C.parseContractId(id)).not.toBeNull();
    expect(Object.keys(C.CONTRACT)).toEqual(expect.arrayContaining(['request', 'result', 'error', 'budget', 'toolCall', 'cleanup', 'recovery', 'capability', 'policy', 'verification']));
  });
});

describe('recovery policy', () => {
  it('has an entry for every failure category (req 440)', () => {
    for (const cat of C.FAILURE_CATEGORIES) {
      const p = C.RECOVERY_POLICY[cat];
      expect(p, cat).toBeDefined();
      expect(['model', 'runtime', 'resource', 'authorization', 'owner', 'product', 'effect']).toContain(p.origin);
      expect(['repair-once', 'fallback', 'reduce-then-fallback', 'reconcile-then-fallback', 'respect-denial', 'stop', 'investigate']).toContain(p.action);
      expect(typeof p.technical).toBe('boolean');
      expect(typeof p.repairable).toBe('boolean');
    }
    expect(Object.keys(C.RECOVERY_POLICY).sort()).toEqual([...C.FAILURE_CATEGORIES].sort());
  });
  it('only model-authored problems are repairable', () => {
    const repairable = C.FAILURE_CATEGORIES.filter((c) => C.RECOVERY_POLICY[c].repairable).sort();
    expect(repairable).toEqual(['invalid-args', 'model-output', 'syntax', 'unknown-tool']);
    expect(C.RECOVERY_POLICY['permission-denied'].action).toBe('respect-denial');
    expect(C.RECOVERY_POLICY['owner-stop'].action).toBe('stop');
    expect(C.RECOVERY_POLICY['runtime-crash'].technical).toBe(true);
  });
  it('is frozen and recoveryFor falls back for unknown categories', () => {
    expect(Object.isFrozen(C.RECOVERY_POLICY)).toBe(true);
    expect(C.recoveryFor('zzz')).toBe(C.RECOVERY_POLICY.internal);
  });
});

describe('ids', () => {
  it('execution ids are time sortable and unique', () => {
    const a = C.newExecutionId(1_000_000);
    const b = C.newExecutionId(2_000_000);
    expect(a).toMatch(C.EXECUTION_ID_RE);
    expect(a < b).toBe(true);
    expect(C.newExecutionId(1_000_000)).not.toBe(a);
  });
  it('operation ids embed the execution id, sequence and index', () => {
    const e = C.newExecutionId();
    const op = C.newOperationId(e, 3, 2);
    expect(op).toMatch(C.OPERATION_ID_RE);
    expect(op.startsWith(`${e}.`)).toBe(true);
    expect(() => C.newOperationId('bad', 1, 1)).toThrow(C.CodeModeError);
    expect(() => C.newOperationId(e, -1, 0)).toThrow();
    expect(() => C.newOperationId(e, 1, 1.5)).toThrow();
  });
});

describe('budgets and makeRequest', () => {
  it('has the documented defaults', () => {
    expect(C.DEFAULT_BUDGETS).toMatchObject({ heapBytes: 64 * 1024 * 1024, stackBytes: 1024 * 1024, deadlineMs: 60000, maxToolCalls: 200, maxBatch: 16, maxResultBytes: 32768, maxProgramBytes: 65536, maxToolResultBytes: 1024 * 1024, maxIntermediateBytes: 8 * 1024 * 1024, maxConcurrent: 4 });
  });
  it('builds a frozen validated request with ids, digest, deadline and cancelRef', () => {
    const r = C.makeRequest({ program: 'return 1', projectRoot: root, sessionId: 's', cancelRef: 'ref-1' }, { now: 1000 });
    expect(r.contract).toBe(C.CONTRACT.request);
    expect(r.executionId).toMatch(C.EXECUTION_ID_RE);
    expect(r.programSha256).toMatch(/^[0-9a-f]{16}$/);
    expect(r.deadlineAt).toBe(1000 + 60000);
    expect(r.cancelRef).toBe('ref-1');
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.budgets)).toBe(true);
    expect(C.checkContract(r, 'request').ok).toBe(true);
  });
  it('honours an explicit deadlineAt and clamps budgets to ceilings', () => {
    const r = C.makeRequest({ program: 'x', projectRoot: root, deadlineAt: 6000, budgets: { maxToolCalls: 5, heapBytes: 1e12 } }, { now: 1000 });
    expect(r.budgets.deadlineMs).toBe(5000);
    expect(r.budgets.maxToolCalls).toBe(5);
    expect(r.budgets.heapBytes).toBe(C.BUDGET_CEILINGS.heapBytes);
  });
  it('rejects malformed input with bad-request', () => {
    const bad = (o) => { try { C.makeRequest(o, { now: 1000 }); } catch (e) { return e.category; } return null; };
    expect(bad({ program: '', projectRoot: root })).toBe('bad-request');
    expect(bad({ program: 5, projectRoot: root })).toBe('bad-request');
    expect(bad({ program: 'x', projectRoot: 'relative/dir' })).toBe('bad-request');
    expect(bad({ program: 'x', projectRoot: root, budgets: { maxBatch: 0 } })).toBe('bad-request');
    expect(bad({ program: 'x', projectRoot: root, budgets: { maxBatch: 1.5 } })).toBe('bad-request');
    expect(bad({ program: 'x', projectRoot: root, deadlineAt: 500 })).toBe('bad-request');
    expect(bad({ program: 'x', projectRoot: root, sessionId: 'a\nb' })).toBe('bad-request');
    expect(bad(null)).toBe('bad-request');
  });
  it('normalizes the optional taskShape hint', () => {
    const r = C.makeRequest({ program: 'x', projectRoot: root, taskShape: { expectedToolCalls: 7, risk: 'low', writes: true, junk: 1 } }, { now: 1 });
    expect(r.taskShape).toEqual({ expectedToolCalls: 7, intermediateBytesEstimate: null, risk: 'low', writes: true, reads: false, expectedResultBytes: null, dependsOnDepth: null, nativeAlternative: null });
    expect(r.taskShape).not.toHaveProperty('junk');
    expect(C.makeRequest({ program: 'x', projectRoot: root }, { now: 1 }).taskShape).toBeNull();
  });
  it('exposes operation states and classes', () => {
    expect(Object.keys(C.OP_STATES)).toEqual(['NOT_STARTED', 'AUTHORIZED', 'DISPATCHED', 'SUCCEEDED', 'FAILED_BEFORE_EFFECT', 'FAILED_AFTER_EFFECT', 'UNKNOWN', 'CANCELLED', 'DENIED', 'VERIFIED']);
    expect(Object.values(C.OP_CLASSES)).toEqual(['pure', 'read-only', 'idempotent-write', 'non-idempotent-write', 'external', 'irreversible']);
  });
});
