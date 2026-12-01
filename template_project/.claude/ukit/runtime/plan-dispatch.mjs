// Thin IO over the stored decomposition plan: dependency-gated dispatch + completion of
// subtasks. Reuses the resumable-run record (no second store) and is called from the
// existing Agent|Task PreToolUse/PostToolUse hooks. Fail-open on IO trouble, fail-closed
// on an explicit dependency/duplicate violation.
import {
  readResumableRun, writeResumableRun, resumableRunPath,
} from './resumable-run.mjs';
import { withAsyncLock } from './async-lock.mjs';
import { evaluateContextBudget, SUBTASK_MARKER_RE, checkDispatch, applySubtaskStatus } from './context-budget-policy.mjs';

const ROLE_BY_AGENT = { 'feature-implementer': 'implement-subagent', 'bug-debugger': 'implement-subagent', 'code-reviewer': 'review-subagent', 'handoff-planner': 'subagent', 'ukit-small-task-maintainer': 'simple-subagent', 'ukit-vision-analyst': 'simple-subagent' };

/** Advisory soft-budget check of a subtask's scoped context for the dispatched agent role. Never blocks. */
export function subtaskBudgetAdvice(task, toolInput) {
  const agent = String(toolInput?.subagent_type ?? toolInput?.agent ?? '').toLowerCase();
  const role = ROLE_BY_AGENT[agent] ?? 'subagent';
  const verdict = evaluateContextBudget({ role, promptTokens: task?.scopeTokens });
  return { role, ...verdict };
}

export function subtaskIdFromInput(toolInput) {
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {};
  const texts = [input.prompt, input.description, input.task, ...(Array.isArray(input.tasks) ? input.tasks.flatMap((t) => [t?.task, t?.prompt, t?.description]) : [])];
  for (const t of texts) {
    const m = typeof t === 'string' ? SUBTASK_MARKER_RE.exec(t) : null;
    if (m) return m[1];
  }
  return null;
}

const parentOf = (subtaskId) => subtaskId.replace(/\.(?:\d+|integrate)$/, '');

async function load(projectRoot, subtaskId) {
  const taskId = parentOf(subtaskId);
  const read = await readResumableRun(projectRoot, { taskId });
  if (!read.record) return null;
  const decisions = read.record.decisions ?? [];
  const index = decisions.findIndex((d) => d && d.type === 'decomposition');
  return index < 0 ? null : { record: read.record, decisions, index };
}

async function save(projectRoot, loaded, plan) {
  const decisions = loaded.decisions.slice();
  decisions[loaded.index] = { type: 'decomposition', ...plan };
  return writeResumableRun(projectRoot, { ...loaded.record, decisions, updatedAt: Date.now() });
}

/** PreToolUse: `{ok:true}` (marks running) or `{ok:false, reason, missing?}`. */
export async function dispatchSubtask(projectRoot, subtaskId, toolInput = null, identity = {}) {
  const result = await withAsyncLock(`${resumableRunPath(projectRoot, parentOf(subtaskId))}.dispatch`, {},
    () => dispatchLocked(projectRoot, subtaskId, toolInput, identity));
  // Header contract: fail-open on IO trouble. A busy/aborted lock must not block the delegation.
  return result.ok ? result.value : { ok: true, tracked: false };
}

async function dispatchLocked(projectRoot, subtaskId, toolInput, identity) {
  try {
    const loaded = await load(projectRoot, subtaskId);
    if (!loaded) return { ok: true, tracked: false };
    const plan = loaded.decisions[loaded.index];
    const verdict = checkDispatch(plan, subtaskId);
    if (!verdict.ok) return verdict;
    const next = applySubtaskStatus(plan, subtaskId, 'running');
    next.attempts = { ...plan.attempts };
    if (identity.toolUseId && identity.sessionId) {
      next.attempts[subtaskId] = { toolUseId: identity.toolUseId, sessionId: identity.sessionId };
    } else {
      delete next.attempts[subtaskId];
    }
    const saved = await save(projectRoot, loaded, next);
    return { ok: true, tracked: saved.ok === true, budget: subtaskBudgetAdvice(verdict.task, toolInput) };
  } catch {
    return { ok: true, tracked: false };
  }
}

/** PostToolUse: done on success, back to pending (retryable) on failure. */
export async function completeSubtask(projectRoot, subtaskId, options) {
  const result = await withAsyncLock(`${resumableRunPath(projectRoot, parentOf(subtaskId))}.dispatch`, {},
    () => completeLocked(projectRoot, subtaskId, options));
  return result.ok ? result.value : { ok: false, reason: result.reason };
}

async function completeLocked(projectRoot, subtaskId, { success, toolUseId = null, sessionId = null, authenticated = false }) {
  try {
    const loaded = await load(projectRoot, subtaskId);
    if (!loaded) return { ok: false, reason: 'no-plan' };
    const plan = loaded.decisions[loaded.index];
    if (!plan.tasks?.some((t) => t.id === subtaskId)) return { ok: false, reason: 'unknown-subtask' };
    const attempt = plan.attempts?.[subtaskId];
    if ((attempt || authenticated) && (!attempt || attempt.toolUseId !== toolUseId || attempt.sessionId !== sessionId)) {
      return { ok: false, reason: 'attempt-mismatch' };
    }
    const next = applySubtaskStatus(plan, subtaskId, success ? 'done' : 'pending');
    next.attempts = { ...plan.attempts };
    delete next.attempts[subtaskId];
    const saved = await save(projectRoot, loaded, next);
    return { ok: saved.ok === true };
  } catch {
    return { ok: false, reason: 'io' };
  }
}
