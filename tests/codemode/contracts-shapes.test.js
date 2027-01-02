// Code Mode contracts: a producer and a shape check for every versioned contract id, optional cpu budget, task-shape hints and
// the request facts (agentId / parentTaskId) that must survive into the result. Pure unit, ~20 cases, no I/O except the run case.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as C from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const thrown = (fn) => { try { fn(); return null; } catch (e) { return e.category ?? 'no-category'; } };

const SAMPLES = {
  request: () => C.makeRequest({ program: 'return 1', projectRoot: process.cwd() }),
  result: () => C.makeResult({ status: 'ok' }),
  error: () => C.makeError('syntax', 'bad token'),
  budget: () => C.makeBudget({ maxToolCalls: 5 }),
  toolCall: () => C.makeToolCall({ id: 'c1', tool: 'read', args: { path: 'a' } }),
  cleanup: () => C.makeCleanup({ slotReleased: true, childKilled: false, listenersRemoved: true, timersCleared: true }),
  recovery: () => C.makeRecovery('timeout'),
  capability: () => C.makeCapability({ key: 'claude|p|m|a', identity: 'observed', uncertain: false, syntaxRate: 1 }),
  policy: () => C.makePolicy({ allow: true, strategy: 'programmatic', reasons: ['mode-auto'] }),
  verification: () => C.makeVerification({ target: 'src/a.js', verdict: 'matches' }),
};

describe('producers and shapes for all 10 contract ids', () => {
  it('covers every id in CONTRACT', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(Object.keys(C.CONTRACT).sort());
    expect(Object.keys(C.CONTRACT_SHAPES).sort()).toEqual(Object.keys(C.CONTRACT).sort());
  });
  it.each(Object.keys(SAMPLES))('%s: the producer emits its versioned id and passes validateShape', (kind) => {
    const obj = SAMPLES[kind]();
    expect(obj.contract).toBe(C.CONTRACT[kind]);
    expect(C.validateShape(kind, obj)).toEqual({ ok: true, fields: [] });
  });
  it.each(Object.keys(SAMPLES))('%s: a higher minor is accepted and another major is rejected', (kind) => {
    const obj = SAMPLES[kind]();
    const [name] = C.CONTRACT[kind].split('/');
    expect(C.validateShape(kind, { ...obj, contract: `${name}/1.4` }).ok).toBe(true);
    expect(C.validateShape(kind, { ...obj, contract: `${name}/2` })).toMatchObject({ ok: false, reason: 'incompatible-major' });
  });
  it('rejects a missing version and a missing required field by name', () => {
    expect(C.validateShape('recovery', { category: 'cpu' })).toMatchObject({ ok: false, reason: 'missing' });
    expect(C.validateShape('policy', { contract: C.CONTRACT.policy, allow: true, strategy: 'nonsense', reasons: [] })).toEqual({ ok: false, reason: 'bad-fields', fields: ['strategy'] });
    expect(C.validateShape('cleanup', { contract: C.CONTRACT.cleanup })).toMatchObject({ ok: false, fields: ['slotReleased', 'childKilled', 'listenersRemoved', 'timersCleared'] });
  });
  it('producers throw bad-request on an invalid field instead of emitting a bad contract', () => {
    expect(thrown(() => C.makeVerification({ target: 'a', verdict: 'maybe' }))).toBe('bad-request');
    expect(thrown(() => C.makeToolCall({ id: 'c', tool: 'read', class: 'no-such-class' }))).toBe('bad-request');
  });
  it('makeRecovery and makeError mirror RECOVERY_POLICY and map unknown categories to internal', () => {
    expect(C.makeRecovery('cpu')).toMatchObject({ category: 'cpu', action: 'reduce-then-fallback', repairable: false, technical: false, origin: 'resource' });
    expect(C.makeRecovery('syntax')).toMatchObject({ repairable: true, action: 'repair-once' });
    expect(C.makeRecovery('zzz').category).toBe('internal');
    expect(C.makeError('permission-denied', 'x')).toMatchObject({ action: 'respect-denial', origin: 'authorization' });
  });
  it('makeError bounds the message length', () => {
    expect(C.makeError('internal', 'x'.repeat(5000)).message).toHaveLength(500);
  });
});

describe('budgets and task shape', () => {
  it('cpuMs is an optional budget: absent by default, clamped to its ceiling, validated like the others', () => {
    expect(C.resolveBudgets({}).cpuMs).toBeUndefined();
    expect(C.resolveBudgets({ cpuMs: 250 }).cpuMs).toBe(250);
    expect(C.resolveBudgets({ cpuMs: 10 ** 9 }).cpuMs).toBe(C.OPTIONAL_BUDGET_CEILINGS.cpuMs);
    expect(thrown(() => C.resolveBudgets({ cpuMs: 0 }))).toBe('bad-request');
  });
  it('cpu is a failure category with a resource recovery policy', () => {
    expect(C.FAILURE_CATEGORIES).toContain('cpu');
    expect(C.recoveryFor('cpu').origin).toBe('resource');
  });
  it('normalizeTaskShape keeps the selector hints and drops malformed ones', () => {
    expect(C.normalizeTaskShape({ expectedToolCalls: 4, reads: true, writes: true, expectedResultBytes: 100, dependsOnDepth: 2, nativeAlternative: 'query-index' }))
      .toMatchObject({ expectedToolCalls: 4, reads: true, writes: true, expectedResultBytes: 100, dependsOnDepth: 2, nativeAlternative: 'query-index' });
    expect(C.normalizeTaskShape({ nativeAlternative: 'rm -rf /', dependsOnDepth: -1, expectedResultBytes: 'x' })).toMatchObject({ nativeAlternative: null, dependsOnDepth: null, expectedResultBytes: null });
  });
});

describe('request facts reach the result', () => {
  it('parentTaskId and agentId survive request -> broker session -> result', async () => {
    const p = mkProject({});
    const seen = [];
    const engine = { id: 'double', available: async () => ({ ok: true }), execute: vi.fn(async () => ({ status: 'ok', value: 1, valueText: '1', logs: [], stats: {}, engine: 'double' })) };
    const policy = { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true }) };
    const createBroker = (o) => { seen.push(o.session); return { tools: ['read'], summary: () => ({ completedOps: [], unresolvedOps: [], truncatedOps: [] }), stats: () => ({ toolCalls: 0, intermediateBytes: 0 }), stopped: () => false, denials: () => [], close() {}, dispatch: async () => [] }; };
    const r = await executeProgram({ program: 'return 1', projectRoot: p.root, sessionId: 's1', agentId: 'agent-7', parentTaskId: 'task-9', integration: 'codex' }, { engine, policy, createBroker, scheduler: null, telemetry: null, journalApi: null, env: p.env, repairs: new Map() });
    expect(r).toMatchObject({ status: 'ok', agentId: 'agent-7', parentTaskId: 'task-9' });
    expect(seen[0]).toMatchObject({ sessionId: 's1', agentId: 'agent-7', integration: 'codex' });
  });
  it('a failure result carries a recovery contract and a cleanup contract that validate', async () => {
    const p = mkProject({});
    const engine = { id: 'double', available: async () => ({ ok: true }), execute: async () => ({ status: 'error', error: { category: 'cpu', message: 'cpu budget' }, logs: [], stats: {}, engine: 'double' }) };
    const policy = { decide: async () => ({ allow: true, strategy: 'programmatic', reasons: [] }), recordOutcome: async () => ({}), readCodeModeConfig: async () => ({ enabled: true }) };
    const r = await executeProgram({ program: 'return 1', projectRoot: p.root, sessionId: 's1' }, { engine, policy, scheduler: null, telemetry: null, journalApi: null, env: p.env, repairs: new Map() });
    expect(r).toMatchObject({ status: 'fallback', category: 'cpu' });
    expect(C.validateShape('recovery', r.recovery).ok).toBe(true);
    expect(r.recovery.action).toBe('reduce-then-fallback');
    expect(C.validateShape('cleanup', r.cleanup).ok).toBe(true);
  });
});
