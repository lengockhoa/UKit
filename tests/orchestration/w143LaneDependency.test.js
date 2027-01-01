// @test-size small
import { describe, expect, it } from 'vitest';
import {
  applySubtaskStatus, buildDecompositionPlan, carryProgress, checkDispatch, nextDispatchable,
} from '../../template_project/.claude/ukit/runtime/context-budget-policy.mjs';
import { buildTierLane } from '../../template_project/.claude/ukit/index/tier-lane.mjs';

const big = (extra = {}) => buildDecompositionPlan({
  parentId: 'p1',
  goal: 'split work',
  contextTokens: 400_000,
  primaryTargets: ['src/a/one.js', 'src/b/two.js', 'src/c/three.js'],
  relatedTests: ['tests/one.test.js'],
  fileTokens: { 'src/a/one.js': 5000, 'src/b/two.js': 5000, 'src/c/three.js': 5000 },
  acceptance: ['one.js parses empty token', 'shared: public contract unchanged', 'parent-only criterion'],
  ...extra,
});

describe('V5-03 lane and dependency selection', () => {
  // V5-03 #141
  it('ready queue releases the independent subtasks first and the integrate task only after every dependency is done', () => {
    const plan = big();
    expect(plan.decompose).toBe(true);
    expect(nextDispatchable(plan).map((t) => t.id)).toEqual(['p1.1', 'p1.2', 'p1.3']);
    let p = applySubtaskStatus(plan, 'p1.1', 'running');
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['p1.2', 'p1.3']);
    p = applySubtaskStatus(applySubtaskStatus(applySubtaskStatus(p, 'p1.1', 'done'), 'p1.2', 'done'), 'p1.3', 'running');
    expect(nextDispatchable(p)).toEqual([]);
    p = applySubtaskStatus(p, 'p1.3', 'done');
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['p1.integrate']);
  });

  // V5-03 #141
  it('configured worker routing hands code and lite lanes to their bound worker agents under a smart main and hands tiny-fix to a lite worker as an instruction only (5.3.4: the smart main directs)', () => {
    const base = { mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'local-build' };
    const code = buildTierLane({ ...base, modelTier: 'code' });
    expect(code.executorTier).toBe('code');
    expect(code.delegationRequired).toBe(true);
    expect(code.instruction).toContain('feature-implementer');
    const lite = buildTierLane({ ...base, modelTier: 'lite' });
    expect(lite.instruction).toContain('ukit-small-task-maintainer');
    const tiny = buildTierLane({ ...base, modelTier: 'lite', delegationPolicy: 'disallow', executionMode: 'tiny-fix' });
    expect(tiny.instruction).toContain('ukit-small-task-maintainer');
    expect(tiny.executorTier).toBe('lite');
    expect(tiny.delegationRequired).toBeUndefined();
    const find = buildTierLane({ ...base, modelTier: 'code', executionMode: 'find-cause' });
    expect(find.instruction).toContain('bug-debugger');
  });

  // V5-03 #149
  it('checkDispatch keeps the failure semantics unknown-subtask already-done already-running deps-pending with the missing ids', () => {
    const plan = big();
    expect(checkDispatch(plan, 'p1.9')).toEqual({ ok: false, reason: 'unknown-subtask' });
    expect(checkDispatch(plan, 'p1.integrate')).toEqual({ ok: false, reason: 'deps-pending', missing: ['p1.1', 'p1.2', 'p1.3'] });
    const running = applySubtaskStatus(plan, 'p1.1', 'running');
    expect(checkDispatch(running, 'p1.1')).toEqual({ ok: false, reason: 'already-running' });
    const done = applySubtaskStatus(plan, 'p1.1', 'done');
    expect(checkDispatch(done, 'p1.1')).toEqual({ ok: false, reason: 'already-done' });
    expect(checkDispatch(done, 'p1.2').ok).toBe(true);
    expect(checkDispatch(done, 'p1.integrate').missing).toEqual(['p1.2', 'p1.3']);
  });

  // V5-03 #149
  it('missing or non-decomposed input yields an empty ready queue and unknown-subtask instead of throwing, and a failed task becomes retryable', () => {
    expect(nextDispatchable(null)).toEqual([]);
    expect(nextDispatchable({ decompose: false })).toEqual([]);
    expect(checkDispatch(undefined, 'x')).toEqual({ ok: false, reason: 'unknown-subtask' });
    const plan = big();
    const failed = applySubtaskStatus(applySubtaskStatus(plan, 'p1.2', 'running'), 'p1.2', 'pending');
    expect(checkDispatch(failed, 'p1.2').ok).toBe(true);
    expect(failed.running).toEqual([]);
    expect(failed.done).toEqual([]);
  });

  // V5-03 #159
  it('replan keeps finished work only for unchanged scope and keeps the acceptance references on each task', () => {
    const old = applySubtaskStatus(applySubtaskStatus(big(), 'p1.1', 'done'), 'p1.2', 'done');
    const changed = big({ primaryTargets: ['src/a/one.js', 'src/b/other.js', 'src/c/three.js'], fileTokens: { 'src/a/one.js': 5000, 'src/b/other.js': 5000, 'src/c/three.js': 5000 } });
    const carried = carryProgress(old, changed);
    expect(carried.done).toEqual(['p1.1']);
    expect(carried.tasks.find((t) => t.id === 'p1.1').acceptance).toEqual(['one.js parses empty token', 'shared: public contract unchanged']);
    expect(carried.tasks.find((t) => t.id === 'p1.2').acceptance).toEqual(['shared: public contract unchanged']);
    const integrate = carried.tasks.find((t) => t.id === 'p1.integrate');
    expect(integrate.acceptance).toEqual(['one.js parses empty token', 'shared: public contract unchanged', 'parent-only criterion']);
    expect(integrate.deps).toEqual(['p1.1', 'p1.2', 'p1.3']);
  });

  // V5-03 #159
  it('status transitions keep the task list and scope references untouched', () => {
    const plan = big();
    const next = applySubtaskStatus(plan, 'p1.1', 'done');
    expect(next.tasks).toBe(plan.tasks);
    expect(next.parentAcceptance).toEqual(plan.parentAcceptance);
  });

  // V5-03 #351
  it('inapplicable decomposition cases record their actual scope condition', () => {
    expect(big({ contextTokens: 50_000 })).toMatchObject({ decompose: false, reason: 'within-boundary' });
    expect(big({ coupled: true })).toMatchObject({ decompose: false, reason: 'tightly-coupled' });
    expect(big({ primaryTargets: ['src/a/one.js'] })).toMatchObject({ decompose: false, reason: 'no-clear-boundaries' });
    expect(big({ contextTokens: undefined })).toMatchObject({ decompose: false, reason: 'unknown-size' });
    expect(big({ previous: { depth: 2 } })).toMatchObject({ decompose: false, reason: 'depth-limit' });
    expect(nextDispatchable(big({ coupled: true }))).toEqual([]);
  });
});
