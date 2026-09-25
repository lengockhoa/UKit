import { describe, it, expect } from 'vitest';

import { compilePlan } from '../../../src/core/agentRuntime/planCompiler.js';

function linearIr() {
  return {
    nodes: [
      {
        id: 'n1',
        op: 'RUN',
        deps: [],
        timeoutMs: 5000,
        spec: { command: 'echo hi', sideEffects: ['pure'] },
        retry: { sideEffectClass: 'pure' },
      },
      {
        id: 'n2',
        op: 'WAIT_EVENT',
        deps: ['n1'],
        timeoutMs: 5000,
        selector: { eventType: 'operation.completed' },
      },
      { id: 'n3', op: 'COMPLETE', deps: ['n2'] },
    ],
  };
}

function branchIr() {
  return {
    nodes: [
      {
        id: 'n1',
        op: 'RUN',
        deps: [],
        timeoutMs: 5000,
        spec: { command: 'probe', sideEffects: ['read_only'] },
        retry: { sideEffectClass: 'read_only', maxAttempts: 2, backoffMs: 10 },
      },
      {
        id: 'n2',
        op: 'WAIT_EVENT',
        deps: ['n1'],
        timeoutMs: 5000,
        selector: { eventType: 'operation.completed' },
      },
      {
        id: 'n3',
        op: 'BRANCH',
        deps: ['n2'],
        selector: { eventType: 'operation.completed', op: 'eq', fields: ['safePayload.status'] },
        branches: { ok: 'n4', fail: 'n5' },
      },
      { id: 'n4', op: 'COMPLETE', deps: ['n3'] },
      { id: 'n5', op: 'ESCALATE', deps: ['n3'] },
    ],
  };
}

const errorCodes = (result) => result.errors.map((e) => e.code);

describe('compilePlan — valid plans', () => {
  it('compiles a 3-node linear plan; frozen, stable planVersion, correct topo order', () => {
    const result = compilePlan(linearIr());
    expect(result.ok).toBe(true);

    const { plan } = result;
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.entryNodes)).toBe(true);
    expect(Object.isFrozen(plan.order)).toBe(true);
    expect(plan.entryNodes).toEqual(['n1']);
    expect(plan.order.indexOf('n1')).toBeLessThan(plan.order.indexOf('n2'));
    expect(plan.order.indexOf('n2')).toBeLessThan(plan.order.indexOf('n3'));
    expect(plan.nodes.get('n2').deps).toEqual(['n1']);

    const again = compilePlan(linearIr());
    expect(again.ok).toBe(true);
    expect(again.plan.planVersion).toBe(plan.planVersion);
    expect(typeof plan.planVersion).toBe('string');
    expect(plan.planVersion.length).toBeGreaterThan(0);
  });

  it('compiles a 5-node plan with BRANCH; branch targets resolved, plan frozen', () => {
    const result = compilePlan(branchIr());
    expect(result.ok).toBe(true);

    const { plan } = result;
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.nodes)).toBe(true);
    expect(Object.isFrozen(plan.nodes.get('n3'))).toBe(true);
    expect(Object.isFrozen(plan.nodes.get('n3').branches)).toBe(true);

    expect(plan.nodes.get('n3').branches).toEqual({ ok: 'n4', fail: 'n5' });
    expect(plan.order.indexOf('n3')).toBeLessThan(plan.order.indexOf('n4'));
    expect(plan.order.indexOf('n3')).toBeLessThan(plan.order.indexOf('n5'));
    expect(plan.order).toHaveLength(5);

    // Nodes map carries no mutation paths for the IR input.
    const ir = branchIr();
    compilePlan(ir);
    expect(ir.nodes).toHaveLength(5);
  });
});

describe('compilePlan — invalid plans never throw', () => {
  it.each([
    ['cycle', {
      nodes: [
        { id: 'a', op: 'COMPLETE', deps: ['b'] },
        { id: 'b', op: 'COMPLETE', deps: ['a'] },
      ],
    }, 'cycle'],
    ['missing dep ref', {
      nodes: [{ id: 'a', op: 'COMPLETE', deps: ['ghost'] }],
    }, 'missing_ref'],
    ['unknown opcode', {
      nodes: [{ id: 'a', op: 'HACK' }],
    }, 'unknown_op'],
    ['invalid selector', {
      nodes: [{
        id: 'a', op: 'WAIT_EVENT', deps: [], timeoutMs: 1000,
        selector: { op: 'eq' },
      }],
    }, 'invalid_selector'],
    ['unbounded retry', {
      nodes: [{
        id: 'a', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { command: 'x', sideEffects: ['pure'] },
        retry: { sideEffectClass: 'pure', maxAttempts: 0 },
      }],
    }, 'invalid_retry'],
    ['unknown sideEffectClass', {
      nodes: [{
        id: 'a', op: 'RUN', deps: [], timeoutMs: 1000,
        spec: { command: 'x', sideEffects: ['magic'] },
        retry: { sideEffectClass: 'magic' },
      }],
    }, 'unknown_side_effect_class'],
    ['plan over maxNodes', {
      nodes: [
        { id: 'a', op: 'COMPLETE', deps: [] },
        { id: 'b', op: 'COMPLETE', deps: ['a'] },
        { id: 'c', op: 'COMPLETE', deps: ['b'] },
      ],
    }, 'too_many_nodes', { maxNodes: 2 }],
  ])('rejects %s with typed error', (_name, ir, code, opts) => {
    let result;
    expect(() => { result = compilePlan(ir, opts); }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain(code);
    expect(result.errors[0]).toHaveProperty('code');
  });

  it('rejects missing branch target with missing_ref', () => {
    const result = compilePlan({
      nodes: [
        {
          id: 'a', op: 'BRANCH', deps: [],
          selector: { eventType: 't' }, branches: { ok: 'ghost' },
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('missing_ref');
  });
});

describe('compilePlan — retry bounds', () => {
  it('maxAttempts absent defaults to 1', () => {
    const result = compilePlan(linearIr());
    expect(result.ok).toBe(true);
    expect(result.plan.nodes.get('n1').retry.maxAttempts).toBe(1);
  });

  it('maxAttempts > 3 on AUTO_RETRYABLE class → invalid_retry', () => {
    const ir = linearIr();
    ir.nodes[0].retry = { sideEffectClass: 'pure', maxAttempts: 4, backoffMs: 10 };
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('invalid_retry');
  });

  it('non-idempotent class with maxAttempts > 1 → invalid_retry', () => {
    const ir = linearIr();
    ir.nodes[0].retry = { sideEffectClass: 'write', maxAttempts: 2, backoffMs: 10 };
    ir.nodes[0].spec = { command: 'x', sideEffects: ['write'] };
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('invalid_retry');
  });
});

describe('compilePlan — permission escalation', () => {
  it('RUN node retrying a class not declared in spec.sideEffects → permission_escalation', () => {
    const ir = linearIr();
    ir.nodes[0].spec = { command: 'x', sideEffects: ['pure'] };
    ir.nodes[0].retry = { sideEffectClass: 'write' };
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('permission_escalation');
  });

  it('RUN spec writes outside allowedPaths → permission_escalation', () => {
    const ir = linearIr();
    ir.nodes[0].spec = {
      command: 'x',
      sideEffects: ['write'],
      writes: ['../../etc/passwd'],
      allowedPaths: ['out/'],
    };
    ir.nodes[0].retry = { sideEffectClass: 'write' };
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('permission_escalation');
  });
});
