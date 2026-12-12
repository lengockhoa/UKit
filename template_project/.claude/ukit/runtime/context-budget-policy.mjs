// Context budget + adaptive decomposition policy — PURE decision functions, no fs,
// no LLM call. Advisory only: nothing here truncates context or blocks a tool call.
//
// Soft budgets are planning targets per role. The 100K figure is a COST BOUNDARY
// that only applies when pricing metadata says the model has a tier above it;
// with no metadata the boundary is `unknown` and is never assumed to be a cliff.
import crypto from 'node:crypto';
import { estimateTokenCount } from './token-utils.mjs';

export const COST_BOUNDARY_TOKENS = 100_000;

export const ROLE_SOFT_BUDGETS = Object.freeze({
  'simple-subagent': 40_000,
  subagent: 60_000,
  'implement-subagent': 80_000,
  'review-subagent': 80_000,
  orchestrator: 90_000,
});

export const DECOMPOSITION_LIMITS = Object.freeze({ maxDepth: 2, maxAttempts: 2, minSavingsRatio: 0.15 });

const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

/**
 * Uncached (fresh) vs cached input are separate: cache reads are not counted
 * against the boundary's fresh-input pressure, but the prompt window still is.
 */
export function summarizeUsage({ inputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0 } = {}) {
  const input = num(inputTokens) ?? 0;
  const read = num(cacheReadTokens) ?? 0;
  const write = num(cacheWriteTokens) ?? 0;
  return { promptTokens: input + read + write, uncachedTokens: input + write, cachedTokens: read };
}

/** Soft-budget status for a role. Never a hard limit. */
export function evaluateContextBudget({ role = 'orchestrator', promptTokens, pricing = null } = {}) {
  const tokens = num(promptTokens);
  const softBudget = ROLE_SOFT_BUDGETS[role] ?? ROLE_SOFT_BUDGETS.subagent;
  if (tokens === null) return { status: 'unknown', softBudget, boundary: 'unknown', hardLimit: false };
  const cliff = num(pricing?.longContextThresholdTokens);
  const boundary = cliff === null ? 'unknown' : cliff;
  const overBoundary = cliff !== null && tokens > cliff;
  let status = 'ok';
  if (overBoundary) status = 'over-cost-boundary';
  else if (tokens > softBudget) status = 'over-soft-budget';
  else if (tokens > softBudget * 0.8) status = 'near-soft-budget';
  return { status, softBudget, boundary, overBoundary, hardLimit: false };
}

function fingerprintOf(parentId, subtasks) {
  const body = subtasks.map((s) => [s.id, [...(s.files ?? [])].sort(), [...(s.deps ?? [])].sort()]);
  return crypto.createHash('sha256').update(JSON.stringify([parentId, body])).digest('hex').slice(0, 16);
}

/**
 * Decide whether an at-risk task should be split. Inputs are plain data from the
 * existing plan/ledger; `state` carries {depth, attempts, seenFingerprints}.
 * Returns {decompose, reason, fingerprint?, costs?}; fallback is always the orchestrator.
 */
export function shouldDecompose({
  parentId = 'task',
  estimatedTokens,
  pricing = null,
  subtasks = [],
  coupled = false,
  overheadPerSubtask = 4_000,
  integrationTokens = 6_000,
  reworkRisk = 0.1,
  state = {},
} = {}) {
  const limits = DECOMPOSITION_LIMITS;
  const est = num(estimatedTokens);
  if (est === null) return { decompose: false, reason: 'unknown-size' };
  const cliff = num(pricing?.longContextThresholdTokens) ?? COST_BOUNDARY_TOKENS;
  if (est <= cliff) return { decompose: false, reason: 'within-boundary' };
  if ((state.depth ?? 0) >= limits.maxDepth) return { decompose: false, reason: 'depth-limit' };
  if ((state.attempts ?? 0) >= limits.maxAttempts) return { decompose: false, reason: 'attempt-limit' };
  if (coupled) return { decompose: false, reason: 'tightly-coupled' };
  if (!Array.isArray(subtasks) || subtasks.length < 2) return { decompose: false, reason: 'no-clear-boundaries' };
  if (subtasks.some((s) => !s?.id || num(s.scopeTokens) === null)) {
    return { decompose: false, reason: 'incomplete-subtasks' };
  }
  const fingerprint = fingerprintOf(parentId, subtasks);
  if ((state.seenFingerprints ?? []).includes(fingerprint)) {
    return { decompose: false, reason: 'unchanged-decomposition', fingerprint };
  }
  const biggest = Math.max(...subtasks.map((s) => s.scopeTokens));
  if (biggest > cliff) return { decompose: false, reason: 'subtask-still-over-boundary', fingerprint };
  const decomposed =
    subtasks.reduce((sum, s) => sum + s.scopeTokens + overheadPerSubtask, 0) + integrationTokens;
  // A request above the boundary may bill the WHOLE prompt at the higher tier; the
  // premium is a planning weight (pricing.longContextPremium, default 1.5), not a price.
  const premium = num(pricing?.longContextPremium) ?? 1.5;
  const original = est * premium;
  const decomposedCost = decomposed * (1 + reworkRisk);
  const savings = (original - decomposedCost) / original;
  const costs = { original, decomposed: decomposedCost, savingsRatio: Number(savings.toFixed(3)) };
  if (savings < limits.minSavingsRatio) return { decompose: false, reason: 'not-cost-effective', fingerprint, costs };
  return { decompose: true, reason: 'cost-effective-split', fingerprint, costs };
}

/** Estimate a context's tokens with the shared estimator (no LLM, no tokenizer). */
export function estimateContextTokens(parts = []) {
  return parts.reduce((sum, p) => sum + estimateTokenCount(p), 0);
}

const HANDOFF_TOKENS = 6_000;
const MAX_SUBTASKS = 4;

/**
 * Turn the route's resolved targets into a task graph and run shouldDecompose on it.
 * Pure: file sizes arrive as `fileTokens` ({path: tokens}); no fs, no LLM. The result
 * is bounded plain data for the resumable-run record. Parent acceptance criteria are
 * kept whole on the plan and checked in full by the integration step; each subtask
 * only receives the criteria that concern its own files/tests (see splitAcceptance), so
 * splitting can never drop a requirement nor bloat every handoff. Fallback is always "main orchestrator continues".
 */
export function buildDecompositionPlan({
  parentId = 'task',
  goal = '',
  contextTokens,
  primaryTargets = [],
  relatedTests = [],
  fileTokens = {},
  acceptance = [],
  coupled = false,
  pricing = null,
  previous = null,
} = {}) {
  const state = {
    depth: previous?.depth ?? 0,
    attempts: previous?.attempts ?? 0,
    seenFingerprints: previous?.seenFingerprints ?? [],
  };
  const groups = new Map();
  for (const file of primaryTargets) {
    const parts = String(file).split('/');
    const key = parts.length > 2 ? parts.slice(0, 2).join('/') : parts.length > 1 ? parts[0] : '.';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  // Groups past MAX_SUBTASKS fold into the last subtask: slicing them off silently dropped their files from every subtask.
  const grouped = [...groups.entries()];
  if (grouped.length > MAX_SUBTASKS) {
    const last = grouped[MAX_SUBTASKS - 1];
    last[1] = [...last[1], ...grouped.slice(MAX_SUBTASKS).flatMap(([, f]) => f)];
  }
  const subtasks = grouped.slice(0, MAX_SUBTASKS).map(([key, files], i) => {
    const tests = relatedTests.filter((t) => files.some((f) => t.includes(String(f).split('/').pop().replace(/\.[^.]+$/, ''))));
    const scopeTokens = [...files, ...tests].reduce((s, f) => s + (num(fileTokens[f]) ?? 2_000), 0) + HANDOFF_TOKENS;
    return { id: `${parentId}.${i + 1}`, key, files, tests, deps: [], scopeTokens };
  });
  const decision = shouldDecompose({
    parentId, estimatedTokens: contextTokens, pricing, subtasks, coupled, state,
  });
  if (!decision.decompose) {
    return { decompose: false, reason: decision.reason, fingerprint: decision.fingerprint ?? null, estimatedTokens: num(contextTokens), depth: state.depth, attempts: state.attempts, seenFingerprints: state.seenFingerprints };
  }
  const accept = acceptance.slice(0, 8).map((a) => String(a).slice(0, 200));
  const split = splitAcceptance(accept, subtasks);
  const tasks = subtasks.map((s, i) => ({
    id: s.id,
    goal: `${String(goal).slice(0, 200)} [scope: ${s.key}]`.slice(0, 400),
    files: s.files.slice(0, 12),
    tests: s.tests.slice(0, 6),
    deps: s.deps,
    scopeTokens: s.scopeTokens,
    acceptance: split.perTask[i],
    handoff: `Scoped context only (${s.files.length} file(s)); return changed files + verification result, not history.`,
  }));
  tasks.push({
    id: `${parentId}.integrate`,
    goal: 'Integrate subtask results and run parent verification',
    files: [],
    tests: [],
    deps: tasks.map((t) => t.id),
    scopeTokens: HANDOFF_TOKENS,
    acceptance: accept, // integration verifies EVERY parent criterion
    handoff: 'Main orchestrator merges handoffs and verifies parent acceptance.',
  });
  return {
    decompose: true,
    reason: decision.reason,
    fingerprint: decision.fingerprint,
    estimatedTokens: num(contextTokens),
    costs: decision.costs,
    depth: state.depth + 1,
    attempts: state.attempts + 1,
    seenFingerprints: [...state.seenFingerprints, decision.fingerprint].slice(-4),
    parentAcceptance: accept,
    tasks,
  };
}

const basenameOf = (f) => String(f).split('/').pop().replace(/\.[^.]+$/, '').toLowerCase();

/**
 * Distribute parent criteria: a criterion that names a subtask's file/dir (or its
 * basename) goes to that subtask; test-ish criteria go to subtasks that own tests;
 * `shared:`/`contract:` criteria go to every subtask (shared contract); anything else
 * is parent-level and only checked at integration. Nothing is lost: integration holds all.
 */
export function splitAcceptance(accept, subtasks) {
  const perTask = subtasks.map(() => []);
  for (const c of accept) {
    const lc = c.toLowerCase();
    const shared = /^(shared|contract):/.test(lc);
    subtasks.forEach((s, i) => {
      const names = [s.key, ...s.files, ...s.files.map(basenameOf)].map((n) => String(n).toLowerCase()).filter((n) => n.length > 2 && n !== '.');
      const direct = names.some((n) => lc.includes(n));
      const testy = /\btests?\b/.test(lc) && s.tests.length > 0;
      if (shared || direct || testy) perTask[i].push(c);
    });
  }
  return { perTask };
}

// ---- task-graph execution (pure) -------------------------------------------------
// Progress lives on the stored decomposition entry as `done`/`running` id arrays so the
// existing resumable-run record carries it across resume. Bounded: <= 5 ids each.

export const SUBTASK_MARKER_RE = /\[ukit-subtask\s+([A-Za-z0-9_-]+\.(?:\d+|integrate))\]/;

export function planProgress(plan) {
  return { done: new Set(plan?.done ?? []), running: new Set(plan?.running ?? []) };
}

/** Longest chain of tasks still waiting behind each task (0 = nothing depends on it). */
function downstreamDepth(plan) {
  const memo = new Map();
  const dependents = (id) => plan.tasks.filter((t) => t.deps.includes(id));
  // DFS with on-stack detection; a depth computed while a cycle was cut is not memoized.
  let cut = false;
  const walk = (id, seen) => {
    if (memo.has(id)) return memo.get(id);
    if (seen.has(id)) { cut = true; return 0; }
    seen.add(id);
    const before = cut;
    cut = false;
    const d = Math.max(0, ...dependents(id).map((t) => 1 + walk(t.id, seen)));
    const cycled = cut;
    seen.delete(id);
    if (!cycled) memo.set(id, d);
    cut = before || cycled;
    return d;
  };
  return (id) => walk(id, new Set());
}

/** Tasks whose deps are all done and that are neither done nor running, critical path first (longest dependent chain; ties keep plan order). */
export function nextDispatchable(plan) {
  if (!plan?.decompose) return [];
  const { done, running } = planProgress(plan);
  const depth = downstreamDepth(plan);
  const ready = plan.tasks.filter((t) => !done.has(t.id) && !running.has(t.id) && t.deps.every((d) => done.has(d)));
  return ready.map((t, i) => ({ t, i, d: depth(t.id) })).sort((a, b) => b.d - a.d || a.i - b.i).map((x) => x.t);
}

/** Gate for dispatching one task id. */
export function checkDispatch(plan, taskId) {
  const task = plan?.tasks?.find((t) => t.id === taskId);
  if (!task) return { ok: false, reason: 'unknown-subtask' };
  const { done, running } = planProgress(plan);
  if (done.has(taskId)) return { ok: false, reason: 'already-done' };
  if (running.has(taskId)) return { ok: false, reason: 'already-running' };
  const missing = task.deps.filter((d) => !done.has(d));
  if (missing.length) return { ok: false, reason: 'deps-pending', missing };
  return { ok: true, task };
}

/** Pure status transition: 'running' | 'done' | 'pending' (failed → retryable). */
export function applySubtaskStatus(plan, taskId, status) {
  const { done, running } = planProgress(plan);
  running.delete(taskId);
  done.delete(taskId); // 'pending' (failed -> retryable) and 'running' must leave `done`
  if (status === 'done') done.add(taskId);
  if (status === 'running') running.add(taskId);
  return { ...plan, done: [...done], running: [...running] };
}

/** Carry finished work over a replan when the subtask is unchanged. */
export function carryProgress(oldPlan, newPlan) {
  if (!oldPlan?.decompose || !newPlan?.decompose) return newPlan;
  const same = (a) => {
    const b = oldPlan.tasks.find((t) => t.id === a.id);
    return b && JSON.stringify(b.files) === JSON.stringify(a.files);
  };
  const done = (oldPlan.done ?? []).filter((id) => newPlan.tasks.some((t) => t.id === id && same(t)));
  return { ...newPlan, done };
}

/** The scoped dispatch text for one subtask: its own files/criteria only, no parent history. */
export function buildSubtaskPrompt(task) {
  return [
    `[ukit-subtask ${task.id}]`,
    `Goal: ${task.goal}`,
    task.files.length ? `Files: ${task.files.join(', ')}` : null,
    task.tests.length ? `Tests: ${task.tests.join(', ')}` : null,
    task.acceptance.length ? `Acceptance: ${task.acceptance.join(' | ')}` : null,
    task.handoff,
  ].filter(Boolean).join('\n');
}

// ---- layered context-size estimate -------------------------------------------------
// Priority: (1) actual provider usage on the newest main-chain assistant turn (Claude Code
// `message.usage`, OMP `usage`/`message.usage`) = prompt of that request, confidence HIGH;
// (2) a caller-supplied window metric (MEDIUM); (3) transcript bytes/4 = UNRELIABLE upper
// bound (LOW: JSON/tool-output overhead inflates it). LOW never triggers an automatic split.

function promptFromUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const input = num(u.input_tokens ?? u.input) ?? 0;
  const read = num(u.cache_read_input_tokens ?? u.cacheRead) ?? 0;
  const write = num(u.cache_creation_input_tokens ?? u.cacheWrite) ?? 0;
  const total = input + read + write;
  return total > 0 ? total : null;
}

export function contextFromUsageLines(lines = []) {
  for (let i = lines.length - 1; i >= 0; i--) {
    let row;
    try { row = JSON.parse(lines[i]); } catch { continue; }
    if (!row || typeof row !== 'object' || row.isSidechain === true) continue;
    const tokens = promptFromUsage(row.message?.usage ?? row.usage);
    if (tokens !== null) return tokens;
  }
  return null;
}

export function estimateContextWindow({ tailLines = [], windowTokens = null, transcriptBytes = null } = {}) {
  const used = contextFromUsageLines(tailLines);
  if (used !== null) return { tokens: used, source: 'provider-usage', confidence: 'high' };
  const win = num(windowTokens);
  if (win !== null && win > 0) return { tokens: win, source: 'window-metric', confidence: 'medium' };
  const bytes = num(transcriptBytes);
  if (bytes !== null) return { tokens: Math.ceil(bytes / 4), source: 'transcript-bytes', confidence: 'low' };
  return { tokens: null, source: 'unknown', confidence: 'unknown' };
}

export const MIN_AUTO_SPLIT_CONFIDENCE = new Set(['high', 'medium']);
