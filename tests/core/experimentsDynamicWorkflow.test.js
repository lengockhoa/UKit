import { describe, it, expect, vi } from 'vitest';

import {
  KNOWN_BLOCKS,
  composeWorkflow,
  validateComposition,
  runProgram,
} from '../../src/core/experiments/dynamicWorkflow.js';

const ENABLED = {
  experiments: {
    dynamicWorkflow: { enabled: true, maxAttemptsPerFailure: 2, noProgressCap: 3 },
  },
};
const DISABLED = { experiments: { dynamicWorkflow: { enabled: false } } };

function linearProgram() {
  return [
    { id: 'scan-context' },
    { id: 'plan', needs: ['scan-context'] },
    { id: 'edit', needs: ['plan'] },
    { id: 'verify', needs: ['edit'] },
  ];
}

describe('experiments.dynamicWorkflow — compose + validate + run', () => {
  it('composes only from the known-block catalog, validates, and runs a sandbox program honoring per-task completion', () => {
    const graph = composeWorkflow({
      blocks: linearProgram(),
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: ENABLED,
    });
    expect(graph.version).toBe(1);
    expect(graph.nodes).toHaveLength(4);
    for (const node of graph.nodes) {
      expect(KNOWN_BLOCKS[node.id]).toBeDefined();
    }

    const verdict = validateComposition(graph);
    expect(verdict.valid).toBe(true);
    expect(verdict.errors).toEqual([]);

    const calls = [];
    const result = runProgram({
      tasks: graph.nodes.map((node) => ({
        id: node.id,
        needs: node.needs,
        route: { mode: 'experiment', rigor: 'bounded' },
        completion: (r) => r.status === 'ok',
      })),
      runner: ({ task }) => {
        calls.push(task.id);
        return { status: 'ok' };
      },
      config: ENABLED,
    });
    expect(result.status).toBe('ok');
    expect(result.order).toEqual(['scan-context', 'plan', 'edit', 'verify']);
    expect(result.completed).toEqual(['scan-context', 'plan', 'edit', 'verify']);
    // Program state reuses the C10 record shape — no new store.
    expect(result.state.schemaVersion).toBe(1);
    expect(result.state.workflow.completedBlocks).toEqual([
      'scan-context',
      'plan',
      'edit',
      'verify',
    ]);
    expect(result.state.budget.consumed).toBe(4);
    expect(result.state.unresolvedFailures).toEqual([]);
  });
});

describe('experiments.dynamicWorkflow — dependency graph program', () => {
  it('runs tasks in dependency order, each with its own route and completion predicate', () => {
    const order = [];
    const result = runProgram({
      programId: 'diamond',
      tasks: [
        { id: 'a', route: { mode: 'scan' } },
        { id: 'b', needs: ['a'], route: { mode: 'edit' }, completion: (r) => r.verified === true },
        { id: 'c', needs: ['a'], route: { mode: 'edit' } },
        { id: 'd', needs: ['b', 'c'], route: { mode: 'report' } },
      ],
      runner: ({ task, attempt }) => {
        order.push(`${task.id}#${attempt}`);
        if (task.id === 'b') {
          // Flaky: first attempt fails, second satisfies the custom predicate.
          return attempt === 1 ? { status: 'fail', failure: 'transient' } : { status: 'ok', verified: true };
        }
        return { status: 'ok' };
      },
      config: ENABLED,
    });
    expect(result.status).toBe('ok');
    expect(order[0]).toBe('a#1');
    expect(order[order.length - 1]).toBe('d#1');
    expect(order.indexOf('b#1')).toBeGreaterThan(order.indexOf('a#1'));
    expect(order.indexOf('d#1')).toBeGreaterThan(order.indexOf('c#1'));
    expect(result.attempts.b).toBe(2);
    // Per-task routes recorded in the C10-shaped decision log.
    const routed = Object.fromEntries(
      result.state.decisions.map((d) => [d.taskId, d.route?.mode]),
    );
    expect(routed).toEqual({ a: 'scan', b: 'edit', c: 'edit', d: 'report' });
  });
});

describe('experiments.dynamicWorkflow — invalid composition', () => {
  it('rejects cycles, unknown blocks, and budget/permission/ownership violations with named reasons', () => {
    // Cycle: a needs b, b needs a.
    const cyclic = composeWorkflow({
      blocks: [
        { id: 'plan', needs: ['verify'] },
        { id: 'verify', needs: ['plan'] },
      ],
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: ENABLED,
    });
    const cycleVerdict = validateComposition(cyclic);
    expect(cycleVerdict.valid).toBe(false);
    expect(cycleVerdict.errors.some((e) => e.startsWith('cycle'))).toBe(true);

    // Unknown block passes through compose but is rejected by validation.
    const unknown = composeWorkflow({
      blocks: [{ id: 'teleport-production' }],
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: ENABLED,
    });
    const unknownVerdict = validateComposition(unknown);
    expect(unknownVerdict.valid).toBe(false);
    expect(unknownVerdict.errors).toContain('unknown-block:teleport-production');

    // Missing dependency target.
    const dangling = composeWorkflow({
      blocks: [{ id: 'edit', needs: ['nonexistent'] }],
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: ENABLED,
    });
    const danglingVerdict = validateComposition(dangling);
    expect(danglingVerdict.valid).toBe(false);
    expect(danglingVerdict.errors).toContain('missing-dependency:nonexistent');

    // Permission violation: edit requires 'write', not granted.
    const denied = composeWorkflow({
      blocks: [{ id: 'scan-context' }, { id: 'edit', needs: ['scan-context'] }],
      constraints: { allowedPermissions: ['read'], budgetLimit: 10 },
      config: ENABLED,
    });
    const deniedVerdict = validateComposition(denied);
    expect(deniedVerdict.valid).toBe(false);
    expect(deniedVerdict.errors.some((e) => e.startsWith('permission-denied:edit'))).toBe(true);

    // Budget violation: edit(2) + verify(1) exceeds limit 2.
    const over = composeWorkflow({
      blocks: [{ id: 'edit' }, { id: 'verify', needs: ['edit'] }],
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 2 },
      config: ENABLED,
    });
    const overVerdict = validateComposition(over);
    expect(overVerdict.valid).toBe(false);
    expect(overVerdict.errors).toContain('budget-exceeded');

    // Ownership violation: edit and apply-patch both own the worktree.
    const owned = composeWorkflow({
      blocks: [{ id: 'edit' }, { id: 'apply-patch' }],
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: ENABLED,
    });
    const ownedVerdict = validateComposition(owned);
    expect(ownedVerdict.valid).toBe(false);
    expect(ownedVerdict.errors).toContain('ownership-conflict:worktree');
  });
});

describe('experiments.dynamicWorkflow — finite breakers', () => {
  it('stops a repeated identical failure at maxAttemptsPerFailure and a no-progress loop at noProgressCap — never infinite', () => {
    // Identical retry is not progress: same failure signature every attempt.
    const identicalRunner = vi.fn(() => ({ status: 'fail', failure: 'same-error' }));
    const identical = runProgram({
      tasks: [{ id: 'edit' }],
      runner: identicalRunner,
      config: ENABLED,
    });
    expect(identical.status).toBe('blocked');
    expect(identicalRunner).toHaveBeenCalledTimes(2); // maxAttemptsPerFailure
    expect(identical.blockers[0].taskId).toBe('edit');
    expect(identical.blockers[0].reason).toBe('repeated-identical-failure');
    expect(identical.state.unresolvedFailures[0].taskId).toBe('edit');

    // Distinct strategies with distinct failures still hit the global
    // no-progress cap — a 4-strategy task stops at 3 attempts.
    const noProgressRunner = vi.fn(({ strategy }) => ({
      status: 'fail',
      failure: `distinct-${strategy}`,
    }));
    const noProgress = runProgram({
      tasks: [{ id: 'edit', strategies: ['a', 'b', 'c', 'd'] }],
      runner: noProgressRunner,
      config: ENABLED,
    });
    expect(noProgress.status).toBe('blocked');
    expect(noProgressRunner).toHaveBeenCalledTimes(3); // noProgressCap
    expect(noProgress.blockers[0].reason).toBe('no-progress-cap');
    expect(noProgress.state.escalationHistory.length).toBeGreaterThan(0);
  });
});

describe('experiments.dynamicWorkflow — disabled by default', () => {
  it('produces zero calls and zero prompt content when disabled', () => {
    const runner = vi.fn();
    const graph = composeWorkflow({
      blocks: linearProgram(),
      constraints: { allowedPermissions: ['read', 'write', 'execute'], budgetLimit: 10 },
      config: DISABLED,
    });
    expect(graph.status).toBe('disabled');
    expect(graph.reasons).toContain('experiment-disabled');

    const result = runProgram({
      tasks: [{ id: 'edit' }],
      runner,
      config: DISABLED,
    });
    expect(runner).not.toHaveBeenCalled();
    expect(result.status).toBe('disabled');
    expect(result.reasons).toContain('experiment-disabled');
    expect(JSON.stringify(result)).not.toMatch(/prompt|content/i);

    // Absent config defaults to disabled.
    const absent = runProgram({ tasks: [{ id: 'edit' }], runner, config: null });
    expect(absent.status).toBe('disabled');
    expect(runner).not.toHaveBeenCalled();
  });
});

describe('experiments.dynamicWorkflow — fallback degradation', () => {
  it('degrades to the best stable workflow when a composed step fails mid-run, with no auto-promotion', () => {
    const fallback = vi.fn(() => ({ status: 'ok', workflowId: 'stable-linear' }));
    const result = runProgram({
      programId: 'with-fallback',
      tasks: [
        { id: 'scan-context' },
        { id: 'edit', needs: ['scan-context'] },
        { id: 'verify', needs: ['edit'] },
      ],
      runner: ({ task }) =>
        task.id === 'edit'
          ? { status: 'fail', failure: 'disk-full' }
          : { status: 'ok' },
      fallback,
      config: ENABLED,
    });
    expect(result.status).toBe('degraded');
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(result.fallback.workflowId).toBe('stable-linear');
    // Downstream of the blocked step is skipped; upstream stays complete.
    expect(result.completed).toEqual(['scan-context']);
    expect(result.skipped).toContain('verify');
    // No auto-promotion of the experimental composition.
    expect(result.promoted).toBe(false);
    expect(ENABLED.experiments.dynamicWorkflow).toEqual({
      enabled: true,
      maxAttemptsPerFailure: 2,
      noProgressCap: 3,
    });
  });
});

describe('experiments.dynamicWorkflow — runner/fallback throws degrade, never escape', () => {
  it('still completes a healthy program through the normal path', () => {
    const result = runProgram({
      tasks: [{ id: 'edit' }],
      runner: () => ({ status: 'ok' }),
      config: ENABLED,
    });
    expect(result.status).toBe('ok');
    expect(result.completed).toEqual(['edit']);
    expect(result.blockers).toEqual([]);
  });

  it('treats a throwing runner as a failure result — recorded, then handled by the fallback path', () => {
    const fallback = vi.fn(() => ({ status: 'ok', workflowId: 'stable-linear' }));
    const result = runProgram({
      tasks: [{ id: 'edit' }],
      runner: () => {
        throw new Error('boom');
      },
      fallback,
      config: ENABLED,
    });
    // The throw is classified as an identical repeated failure — bounded by
    // maxAttemptsPerFailure — then degraded via fallback, never an exception.
    expect(result.status).toBe('degraded');
    expect(result.attempts.edit).toBe(2);
    expect(result.blockers).toHaveLength(1);
    expect(result.blockers[0].taskId).toBe('edit');
    expect(result.blockers[0].reason).toBe('repeated-identical-failure');
    expect(result.blockers[0].signature).toBe('boom');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('treats a throwing fallback as blocked — pushes a fallback-threw blocker', () => {
    const result = runProgram({
      tasks: [{ id: 'edit' }],
      runner: () => ({ status: 'fail', failure: 'disk-full' }),
      fallback: () => {
        throw new Error('fallback exploded');
      },
      config: ENABLED,
    });
    expect(result.status).toBe('blocked');
    expect(result.blockers).toContainEqual({ taskId: null, reason: 'fallback-threw' });
  });

  it('runner throw never escapes runProgram as an exception', () => {
    let result;
    expect(() => {
      result = runProgram({
        tasks: [{ id: 'edit' }],
        runner: () => {
          throw new Error('boom');
        },
        config: ENABLED,
      });
    }).not.toThrow();
    expect(result.status).toBe('blocked');
  });
});
