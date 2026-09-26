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

function parallelIr() {
  return {
    planVersion: 'v2',
    nodes: [
      { id: 'fan', op: 'PARALLEL', deps: [], children: ['a', 'b'] },
      {
        id: 'a', op: 'RUN', deps: ['fan'], timeoutMs: 1000,
        spec: { command: 'probe', sideEffects: ['read_only'] },
        retry: { sideEffectClass: 'read_only' },
        selector: { eventType: 'task.done' },
      },
      {
        id: 'b', op: 'WAIT_EVENT', deps: ['fan'], timeoutMs: 1000,
        selector: { eventType: 'task.done' },
      },
      { id: 'done', op: 'COMPLETE', deps: ['fan'] },
    ],
  };
}

function timeoutIr(overrides = {}) {
  return {
    planVersion: 'v2',
    nodes: [
      {
        id: 't', op: 'TIMEOUT', deps: [], node: 'w',
        deadlineMs: 1000, onTimeout: 'fail', ...overrides,
      },
      {
        id: 'w', op: 'WAIT_EVENT', deps: ['t'], timeoutMs: 5000,
        selector: { eventType: 'task.done' },
      },
      { id: 'done', op: 'COMPLETE', deps: ['t'] },
    ],
  };
}

describe('compilePlan — IR v2: PARALLEL', () => {
  it('compiles a bounded fan-out: children emitted, join defaults to all, order places fan before children', () => {
    const result = compilePlan(parallelIr());
    expect(result.ok, JSON.stringify(result.errors)).toBe(true);

    const { plan } = result;
    const fan = plan.nodes.get('fan');
    expect(fan.children).toEqual(['a', 'b']);
    expect(fan.join).toBe('all');
    expect(Object.isFrozen(fan.children)).toBe(true);
    expect(plan.order.indexOf('fan')).toBeLessThan(plan.order.indexOf('a'));
    expect(plan.order.indexOf('fan')).toBeLessThan(plan.order.indexOf('b'));
    expect(plan.order.indexOf('fan')).toBeLessThan(plan.order.indexOf('done'));
    expect(plan.entryNodes).toEqual(['fan']); // contained children are never entries

    // v2 plans hash distinctly from the same plan without wrappers
    expect(result.plan.planVersion).not.toBe(compilePlan(linearIr()).plan.planVersion);
  });

  it.each([
    ['empty children', { planVersion: 'v2', nodes: [{ id: 'p', op: 'PARALLEL', deps: [], children: [] }] }, 'invalid_children'],
    ['duplicate children', (() => {
      const ir = parallelIr();
      ir.nodes[0].children = ['a', 'a'];
      return ir;
    })(), 'invalid_children'],
    ['child not in plan', (() => {
      const ir = parallelIr();
      ir.nodes[0].children = ['a', 'ghost'];
      return ir;
    })(), 'missing_ref'],
    ['non-RUN/WAIT_EVENT child', (() => {
      const ir = parallelIr();
      ir.nodes[0].children = ['a', 'done'];
      ir.nodes[3].deps = ['fan'];
      return ir;
    })(), 'invalid_children'],
    ['child missing wrapper dep', (() => {
      const ir = parallelIr();
      ir.nodes[1].deps = [];
      return ir;
    })(), 'missing_ref'],
    ['cycle through a child', (() => {
      const ir = parallelIr();
      ir.nodes[0].deps = ['a']; // fan depends on its own child
      return ir;
    })(), 'cycle'],
    ['unsupported join policy', (() => {
      const ir = parallelIr();
      ir.nodes[0].join = 'quorum';
      return ir;
    })(), 'invalid_children'],
  ])('rejects %s', (_name, ir, code) => {
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain(code);
  });
});

describe('compilePlan — IR v2: TIMEOUT', () => {
  it('compiles a deadline wrapper: node/deadlineMs/onTimeout emitted, order places t before w', () => {
    const result = compilePlan(timeoutIr());
    expect(result.ok, JSON.stringify(result.errors)).toBe(true);

    const { plan } = result;
    const t = plan.nodes.get('t');
    expect(t.node).toBe('w');
    expect(t.deadlineMs).toBe(1000);
    expect(t.onTimeout).toBe('fail');
    expect(plan.order.indexOf('t')).toBeLessThan(plan.order.indexOf('w'));
    expect(plan.order.indexOf('t')).toBeLessThan(plan.order.indexOf('done'));

    // onTimeout defaults to 'fail' when omitted
    const defaulted = compilePlan(timeoutIr({ onTimeout: undefined }));
    expect(defaulted.ok).toBe(true);
    expect(defaulted.plan.nodes.get('t').onTimeout).toBe('fail');
  });

  it.each([
    ['zero deadline', timeoutIr({ deadlineMs: 0 }), 'unbounded_timeout'],
    ['non-integer deadline', timeoutIr({ deadlineMs: 1.5 }), 'unbounded_timeout'],
    ['deadline above ceiling', timeoutIr({ deadlineMs: 1_800_001 }), 'unbounded_timeout'],
    ['unknown target', timeoutIr({ node: 'ghost' }), 'missing_ref'],
    ['bad onTimeout policy', timeoutIr({ onTimeout: 'retry' }), 'invalid_timeout'],
    ['non-RUN/WAIT_EVENT target', (() => {
      const ir = timeoutIr();
      ir.nodes[0].node = 'done';
      ir.nodes[2].deps = ['t'];
      return ir;
    })(), 'invalid_children'],
  ])('rejects %s', (_name, ir, code) => {
    const result = compilePlan(ir);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain(code);
  });
});

describe('compilePlan — IR v2 flag gate (V-01)', () => {

  it('ir.planVersion:\'v2\' opts the artifact in (gate independent of caller opts)', () => {
    expect(compilePlan(parallelIr()).ok).toBe(true);
    expect(compilePlan(timeoutIr()).ok).toBe(true);
    // artifact opt-in survives an explicit stage-off caller channel
    expect(compilePlan(parallelIr(), { irVersion: 'v1' }).ok).toBe(true);
  });

  it('opts.irVersion:\'v2\' enables v2 ops for a plain artifact', () => {
    const ir = parallelIr();
    delete ir.planVersion;
    const gated = compilePlan(ir);
    expect(gated.ok).toBe(false);
    expect(errorCodes(gated)).toContain('ir_v2_disabled');
    const enabled = compilePlan(ir, { irVersion: 'v2' });
    expect(enabled.ok).toBe(true);
    expect(enabled.plan.irVersion).toBe('v2');
  });

  it('explicit allowedOps naming a v2 op is a caller opt-in', () => {
    const ir = parallelIr();
    delete ir.planVersion;
    const result = compilePlan(ir, { allowedOps: ['RUN', 'WAIT_EVENT', 'COMPLETE', 'PARALLEL'] });
    expect(result.ok).toBe(true);
    // but allowedOps that omit the v2 op still reject it
    const narrowed = compilePlan(ir, { allowedOps: ['RUN', 'WAIT_EVENT', 'COMPLETE'] });
    expect(narrowed.ok).toBe(false);
    expect(errorCodes(narrowed)).toContain('unknown_op');
  });

  it.each([
    ['artifact', () => { const ir = parallelIr(); ir.planVersion = 'v9'; return ir; }],
    ['opts', () => parallelIr()],
  ])('rejects an unknown IR version literal via %s', (_name, mk) => {
    const result = mk().planVersion === 'v9'
      ? compilePlan(mk())
      : compilePlan(mk(), { irVersion: 'beta' });
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('invalid_ir_version');
  });

  it('bounded fan-out honors maxNodes ceiling', () => {
    const result = compilePlan(parallelIr(), { maxNodes: 3 });
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('too_many_nodes');
  });

  it('v1 regression: identical planVersion with and without every opt-in channel', () => {
    const ir = linearIr();
    const base = compilePlan(ir);
    const optsV1 = compilePlan(ir, { irVersion: 'v1' });
    const optsV2 = compilePlan(ir, { irVersion: 'v2' });
    const declaredV2 = compilePlan({ ...ir, planVersion: 'v2' });
    for (const r of [base, optsV1, optsV2, declaredV2]) {
      expect(r.ok, JSON.stringify(r.errors)).toBe(true);
      expect(r.plan.planVersion).toBe(base.plan.planVersion);
      expect(r.plan.irVersion).toBe('v1'); // derived from ops used, not the opt-in label
      expect(r.plan.order).toEqual(base.plan.order);
      expect(r.plan.entryNodes).toEqual(base.plan.entryNodes);
    }
  });

  it.each([
    ['PARALLEL fan-out', () => { const ir = parallelIr(); delete ir.planVersion; return ir; }],
    ['TIMEOUT wrapper', () => { const ir = timeoutIr(); delete ir.planVersion; return ir; }],
  ])('rejects %s without an opt-in', (_name, mk) => {
    const result = compilePlan(mk());
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('ir_v2_disabled');
  });
});
