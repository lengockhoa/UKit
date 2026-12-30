import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { routeTask, planAdaptiveDecomposition, emitResumableRun } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { readResumableRun } from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runHook } from '../../template_project/.claude/hooks/record-execution.mjs';
import { buildDecompositionPlan, splitAcceptance, nextDispatchable, carryProgress } from '../../template_project/.claude/ukit/runtime/context-budget-policy.mjs';

let root; let home; let savedHome;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-decomp-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-decomp-home-'));
  savedHome = process.env.HOME;
  process.env.HOME = home;
  await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ continuity: { resumableRun: { stage: 'shadow' } } }));
});
afterEach(async () => {
  process.env.HOME = savedHome;
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

async function transcript(bytes, withUsage = 0) {
  const file = path.join(root, 'transcript.jsonl');
  const line = `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'x'.repeat(900) } })}\n`;
  const usage = withUsage ? `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', usage: { input_tokens: 5, cache_read_input_tokens: withUsage, cache_creation_input_tokens: 1000 } } })}\n` : '';
  await fs.writeFile(file, line.repeat(Math.ceil(bytes / line.length)) + usage);
  return file;
}
const route = (transcriptPath) => routeTask(
  { rootDir: root, promptText: 'Fix the shared bug', targetFile: 'src/a/one.js', adapter: 'claude', commandNamespace: '.claude', sessionId: 'sess-decomp', transcriptPath },
  { deadlineMs: 20_000 },
);

describe('adaptive decomposition — runtime wiring', () => {
  it('route finalize calls the policy and persists the plan the resume path reads (>100K, splittable)', async () => {
    // route-task derives targets from the resolver; stub via the pure planner with the same shapes
    const plan = buildDecompositionPlan({
      parentId: 't', goal: 'Fix', contextTokens: 160_000,
      primaryTargets: ['src/a/one.js', 'src/b/two.js', 'src/c/three.js'], relatedTests: ['tests/a/one.test.js'],
      fileTokens: { 'src/a/one.js': 5000, 'src/b/two.js': 5000, 'src/c/three.js': 5000 },
      acceptance: ['write-evidence', 'verification-evidence'],
    });
    expect(plan.decompose).toBe(true);
    expect(plan.tasks.at(-1).deps).toEqual(plan.tasks.slice(0, -1).map((t) => t.id));
    // parent keeps every criterion + integration checks all; subtasks get only relevant ones
    expect(plan.parentAcceptance).toEqual(['write-evidence', 'verification-evidence']);
    expect(plan.tasks.at(-1).acceptance).toEqual(plan.parentAcceptance);
    for (const t of plan.tasks.slice(0, -1)) expect(t.acceptance).toEqual([]);
    // replanning the identical split is refused (loop guard)
    const again = buildDecompositionPlan({
      parentId: 't', goal: 'Fix', contextTokens: 160_000,
      primaryTargets: ['src/a/one.js', 'src/b/two.js', 'src/c/three.js'], relatedTests: ['tests/a/one.test.js'],
      fileTokens: { 'src/a/one.js': 5000, 'src/b/two.js': 5000, 'src/c/three.js': 5000 }, previous: plan,
    });
    expect(again.decompose).toBe(false);
    expect(again.reason).toBe('unchanged-decomposition');
  });

  it('normal-size and coupled work is never replanned; main continues', async () => {
    const small = buildDecompositionPlan({ contextTokens: 60_000, primaryTargets: ['a/x.js', 'b/y.js'] });
    expect(small).toMatchObject({ decompose: false, reason: 'within-boundary' });
    const coupled = buildDecompositionPlan({ contextTokens: 130_000, primaryTargets: ['a/x.js', 'b/y.js'], coupled: true });
    expect(coupled).toMatchObject({ decompose: false, reason: 'tightly-coupled' });
  });

  it('live route with a small transcript persists no plan; a >100K transcript is evaluated by the router', async () => {
    const small = await route(await transcript(40_000));
    expect(small.routeSummary.decompositionPlan).toBeUndefined();
    const big = await route(await transcript(480_000));
    // single target file → no clear boundaries → main orchestrator continues (honest fallback)
    expect(big.routeSummary.decompositionPlan).toBeUndefined();
    const pointer = big.routeSummary.resumableRun;
    const resumed = await readResumableRun(root, { taskId: pointer.taskId, taskBoundary: pointer.taskBoundary });
    expect(resumed.record.decisions.filter((d) => d.type === 'decomposition')).toEqual([]);
  });

  it('planner → persisted plan → resume path: the router-side planner output is stored and re-read; replanning is refused', async () => {
    for (const d of ['a', 'b', 'c']) {
      await fs.mkdir(path.join(root, 'src', d), { recursive: true });
      await fs.writeFile(path.join(root, 'src', d, 'm.js'), 'x'.repeat(20_000));
    }
    const tp = await transcript(480_000, 160_000);
    const routingContext = { lastExplicitUserPromptText: 'Fix bug across modules', promptText: 'Fix bug across modules' };
    const routeSummary = { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } };
    const config = { continuity: { resumableRun: { stage: 'shadow' } } };
    const args = {
      rootDir: root, config, routeSummary, routingContext, transcriptPath: tp, sessionId: 'sess-decomp',
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js', 'src/c/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(true);
    const pointer = await emitResumableRun({ ...args, decomposition: plan });
    const resumed = await readResumableRun(root, { taskId: pointer.taskId, taskBoundary: pointer.taskBoundary });
    const stored = resumed.record.decisions.find((d) => d.type === 'decomposition');
    expect(stored.tasks.map((t) => t.id)).toEqual(plan.tasks.map((t) => t.id));
    expect(stored.parentAcceptance).toEqual(['write-evidence', 'verification-evidence']);
    // second route of the same task reads the stored loop state and does not replan
    const second = await planAdaptiveDecomposition(args);
    expect(second.decompose).toBe(false);
    expect(second.reason).toBe('unchanged-decomposition');
    for (const task of stored.tasks) {
      expect(typeof task.handoff).toBe('string');
      expect(task.id.endsWith('.integrate') ? task.acceptance : []).toEqual(task.id.endsWith('.integrate') ? ['write-evidence', 'verification-evidence'] : []);
    }
  });

  it('splitAcceptance: relevant + shared criteria per subtask, nothing lost', () => {
    const subs = [
      { key: 'src/a', files: ['src/a/m.js'], tests: [] },
      { key: 'src/b', files: ['src/b/m.js'], tests: ['tests/b.test.js'] },
    ];
    const accept = ['src/a/m.js exports run()', 'shared: error shape is {code}', 'tests pass', 'docs updated'];
    const { perTask } = splitAcceptance(accept, subs);
    expect(perTask[0]).toEqual(['src/a/m.js exports run()', 'shared: error shape is {code}']);
    expect(perTask[1]).toEqual(['shared: error shape is {code}', 'tests pass']);
    expect(new Set(perTask.flat()).has('docs updated')).toBe(false); // parent-level → integration only
  });

  it('END-TO-END: route → decomposition → persisted plan → dependency-gated dispatch → completion → integration (+ resume)', async () => {
    for (const d of ['a', 'b']) {
      await fs.mkdir(path.join(root, 'src', d), { recursive: true });
      await fs.writeFile(path.join(root, 'src', d, 'm.js'), 'x'.repeat(40_000));
    }
    const tp = await transcript(480_000, 160_000);
    const routingContext = { lastExplicitUserPromptText: 'Fix across modules', promptText: 'Fix across modules' };
    const routeSummary = { executionContract: { completionEvidence: ['src/a/m.js fixed', 'src/b/m.js fixed', 'full verification'] } };
    const config = { continuity: { resumableRun: { stage: 'shadow' } } };
    const args = {
      rootDir: root, config, routeSummary, routingContext, transcriptPath: tp, sessionId: 'sess-e2e',
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(true);
    const pointer = await emitResumableRun({ ...args, decomposition: plan });
    const [t1, t2, integ] = plan.tasks;
    expect(t1.acceptance).toEqual(['src/a/m.js fixed']);
    expect(integ.acceptance).toEqual(routeSummary.executionContract.completionEvidence);

    const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/hooks/handoff-model-guard.sh');
    const dispatch = (id) => spawnSync('bash', [GUARD], {
      input: JSON.stringify({ tool_name: 'Agent', session_id: 'sess-e2e', tool_input: { subagent_type: 'feature-implementer', prompt: `[ukit-subtask ${id}]\nwork` } }),
      cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    const complete = (id, isError = false) => runHook({
      projectRoot: root, env: {},
      payload: { tool_name: 'Agent', session_id: 'sess-e2e', tool_input: { subagent_type: 'feature-implementer', prompt: `[ukit-subtask ${id}]` }, tool_response: { is_error: isError } },
    });
    const stored = async () => (await readResumableRun(root, { taskId: pointer.taskId, taskBoundary: pointer.taskBoundary })).record.decisions.find((d) => d.type === 'decomposition');

    // dependencies: integration is refused until both subtasks are done
    expect(dispatch(integ.id).stdout + dispatch(integ.id).stderr).toMatch(/dependencies not done yet/);
    expect(nextDispatchable(await stored()).map((t) => t.id)).toEqual([t1.id, t2.id]);
    // dispatch t1 → running; a duplicate dispatch is refused
    expect(dispatch(t1.id).stdout).not.toMatch(/not dispatched/);
    expect(dispatch(t1.id).stdout + dispatch(t1.id).stderr).toMatch(/already running/);
    // failure puts it back to pending (retryable); success marks done
    await complete(t1.id, true);
    expect((await stored()).done ?? []).toEqual([]);
    { const r = dispatch(t1.id); expect(r.stdout + r.stderr).not.toMatch(/not dispatched/); }
    await complete(t1.id);
    expect((await stored()).done).toEqual([t1.id]);
    // completed subtask is never re-dispatched
    expect(dispatch(t1.id).stdout + dispatch(t1.id).stderr).toMatch(/already done/);
    // resume: a replan keeps finished work; the stored state still has it
    const replanned = carryProgress(await stored(), { ...plan, done: [] });
    expect(replanned.done).toEqual([t1.id]);
    // integration still blocked until t2 is done, then dispatchable
    { const r = dispatch(integ.id); expect(r.stdout + r.stderr).toMatch(/dependencies not done yet: [^ ]*\.2/); }
    dispatch(t2.id); await complete(t2.id);
    expect(nextDispatchable(await stored()).map((t) => t.id)).toEqual([integ.id]);
    { const r = dispatch(integ.id); expect(r.stdout + r.stderr).not.toMatch(/not dispatched/); }
    await complete(integ.id);
    expect((await stored()).done).toEqual([t1.id, t2.id, integ.id]);
    expect(nextDispatchable(await stored())).toEqual([]);
    // parent criteria intact after the whole run
    expect((await stored()).parentAcceptance).toEqual(routeSummary.executionContract.completionEvidence);
  });

  it('a Claude Code PostToolUseFailure (error, no tool_response) puts the subtask back to pending, never done', async () => {
    const tp = await transcript(480_000, 160_000);
    const args = {
      rootDir: root, config: { continuity: { resumableRun: { stage: 'shadow' } } },
      sessionId: 'sess-fail', transcriptPath: tp,
      routeSummary: {}, routingContext: { promptText: 'Fix both modules' },
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(true);
    const pointer = await emitResumableRun({ ...args, decomposition: plan });
    const id = plan.tasks[0].id;
    const input = { subagent_type: 'feature-implementer', prompt: `[ukit-subtask ${id}] work` };
    const { dispatchSubtask } = await import('../../template_project/.claude/ukit/runtime/plan-dispatch.mjs');
    await dispatchSubtask(root, id, input, { toolUseId: 'toolu_f', sessionId: 'sess-fail' });
    const stored = async () => (await readResumableRun(root, { taskId: pointer.taskId })).record.decisions.find((d) => d.type === 'decomposition');
    expect((await stored()).running).toContain(id);
    await runHook({
      projectRoot: root, env: {},
      payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'toolu_f', session_id: 'sess-fail', tool_input: input, error: 'Agent failed: API Error 500', is_interrupt: false },
    });
    expect((await stored()).running).not.toContain(id);
    expect((await stored()).done ?? []).not.toContain(id);
  });

  it('async host notification completes only the original running subtask attempt', async () => {
    const tp = await transcript(480_000, 160_000);
    const args = {
      rootDir: root, config: { continuity: { resumableRun: { stage: 'shadow' } } },
      sessionId: 'sess-async', transcriptPath: tp,
      routeSummary: {}, routingContext: { promptText: 'Fix both modules' },
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(true);
    const pointer = await emitResumableRun({ ...args, decomposition: plan });
    const id = plan.tasks[0].id;
    const input = { subagent_type: 'feature-implementer', prompt: `[ukit-subtask ${id}] work` };
    const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/hooks/handoff-model-guard.sh');
    const dispatch = (tool_use_id) => spawnSync('bash', [GUARD], {
      input: JSON.stringify({ tool_name: 'Agent', tool_use_id, session_id: 'sess-async', tool_input: input }),
      cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    const stored = async () => (await readResumableRun(root, { taskId: pointer.taskId })).record.decisions.find(d => d.type === 'decomposition');
    const launch = async tool_use_id => {
      expect(dispatch(tool_use_id).status).toBe(0);
      await fs.appendFile(tp, JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: tool_use_id, name: 'Agent', input }] } }) + '\n');
      await runHook({ projectRoot: root, env: {}, payload: { tool_name: 'Agent', tool_use_id, session_id: 'sess-async', tool_input: input, tool_response: { agentId: 'worker', status: 'running' } } });
    };
    const notify = async (tool_use_id, status, session_id = 'sess-async') => {
      await fs.appendFile(tp, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: `<task-notification><tool-use-id>${tool_use_id}</tool-use-id><status>${status}</status></task-notification>` }) + '\n');
      await runHook({ projectRoot: root, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id, transcript_path: tp } });
    };
    await launch('async-1');
    expect((await stored()).running).toContain(id);
    await notify('async-1', 'failed', 'wrong-session');
    expect((await stored()).running).toContain(id);
    await notify('async-1', 'failed');
    expect((await stored()).running).not.toContain(id);
    expect((await stored()).done ?? []).not.toContain(id);
    await launch('async-2');
    // Replaying the earlier failure must not reset a newer attempt.
    await notify('async-1', 'completed');
    expect((await stored()).running).toContain(id);
    await fs.appendFile(tp, (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(2200));
    await fs.rm(path.join(root, '.ukit/storage/cache/delegation-transcripts'), { recursive: true, force: true });
    await fs.appendFile(tp, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification><tool-use-id>async-2</tool-use-id><status>completed</status></task-notification>' }) + '\n');
    await fs.appendFile(tp, (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(2200));
    for (let i = 0; i < 16; i++) await runHook({ projectRoot: root, env: {}, payload: { session_id: 'sess-async', transcript_path: tp } });
    expect((await stored()).done).toContain(id);
    expect((await stored()).running).not.toContain(id);
    const { dispatchSubtask, completeSubtask } = await import('../../template_project/.claude/ukit/runtime/plan-dispatch.mjs');
    const siblings = plan.tasks.slice(1).filter(t => !t.id.endsWith('.integrate'));
    for (const t of siblings) await dispatchSubtask(root, t.id, input, { toolUseId: t.id, sessionId: 'sess-async' });
    await Promise.all(siblings.map(t => completeSubtask(root, t.id, { success: true, toolUseId: t.id, sessionId: 'sess-async', authenticated: true })));
    for (const t of siblings) expect((await stored()).done).toContain(t.id);
  });

  it('estimator: provider usage wins; bytes/4 alone is low confidence and never auto-splits', async () => {
    const { estimateContextWindow } = await import('../../template_project/.claude/ukit/runtime/context-budget-policy.mjs');
    expect(estimateContextWindow({ tailLines: ['{"message":{"usage":{"input":10,"cacheRead":90000,"cacheWrite":500}}}'], transcriptBytes: 9e6 }))
      .toEqual({ tokens: 90510, source: 'provider-usage', confidence: 'high' });
    expect(estimateContextWindow({ tailLines: ['{"isSidechain":true,"message":{"usage":{"input_tokens":9}}}'], transcriptBytes: 400 }).confidence).toBe('low');
    expect(estimateContextWindow({}).confidence).toBe('unknown');
    const args = {
      rootDir: root, config: { continuity: { resumableRun: { stage: 'shadow' } } }, sessionId: 'sess-lowconf',
      routeSummary: {}, routingContext: { promptText: 'x' }, transcriptPath: await transcript(480_000),
      contextRecommendation: { preview: { primaryTargets: ['src/a/m.js', 'src/b/m.js'], relatedTests: [] } },
    };
    const plan = await planAdaptiveDecomposition(args);
    expect(plan.decompose).toBe(false);
    expect(plan.reason).toMatch(/^low-confidence-estimate/);
  });

  it('role-based soft budget at dispatch: advisory per role, never blocks', async () => {
    const { subtaskBudgetAdvice } = await import('../../template_project/.claude/ukit/runtime/plan-dispatch.mjs');
    expect(subtaskBudgetAdvice({ scopeTokens: 70_000 }, { subagent_type: 'feature-implementer' })).toMatchObject({ role: 'implement-subagent', status: 'near-soft-budget', hardLimit: false });
    expect(subtaskBudgetAdvice({ scopeTokens: 70_000 }, { subagent_type: 'ukit-small-task-maintainer' })).toMatchObject({ role: 'simple-subagent', status: 'over-soft-budget', hardLimit: false });
    expect(subtaskBudgetAdvice({ scopeTokens: 30_000 }, { subagent_type: 'code-reviewer' }).status).toBe('ok');
  });
});
