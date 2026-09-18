// hook-chain-budget.mjs — single source of truth for the PreToolUse chain budget.
//
// TASK-018 review fix round 1. The chain has TWO deadlines and they must never
// disagree:
//   - INNER (hook-chain-runner.mjs): the chain's own total budget, plus the
//     per-child budget every script may use.
//   - OUTER (ukit-bridge.js): the `pi.exec` timeout that supervises the runner
//     process itself.
//
// When the outer timeout was a separate hardcoded formula (10s/4s/16s under a
// fixed 30s cap) while the runner honored UKIT_HOOK_CHAIN_BASE_MS /
// UKIT_HOOK_CHILD_BUDGET_MS / UKIT_HOOK_CHAIN_CEILING_MS, a chain configured for
// 60-120s was killed by the bridge at 14-20s. The killed runner produced no
// verifiable per-script verdict, which is a transport failure — and for
// Edit|Write that is fail-closed, so every edit was blocked until the operator
// removed the env var. Both sides now resolve the same numbers here.
//
// The clamps are intentionally generous (up to 120s) because they are an
// explicit operator/test affordance, not a default: an unconfigured chain still
// resolves to the 10s/12s/52s defaults documented below.
//
// BUG-C22-25: the child fallback MUST cover a child's own internal worst case —
// every staged .sh hook stages stdin (UKIT_HOOK_STAGE_MS default 2000) then arms
// a node deadline of 3000-8000ms, so a child legitimately needs up to ~10s. The
// old 4000ms fallback killed legal hooks mid-evaluation (recorded
// failureKind:'timeout'; on tool_call chains the killed script can be a
// FAIL_CLOSED gate). 12000 = 2000 stage + 8000 deadline + 2000 margin. The
// ceiling fallback scales with it: 4 chained children × 12000 + 4000 slack.

export const CHAIN_BUDGET_SPECS = {
  base: { name: 'UKIT_HOOK_CHAIN_BASE_MS', fallback: 10000, min: 500, max: 60000 },
  child: { name: 'UKIT_HOOK_CHILD_BUDGET_MS', fallback: 12000, min: 100, max: 60000 },
  ceiling: { name: 'UKIT_HOOK_CHAIN_CEILING_MS', fallback: 52000, min: 500, max: 120000 },
};

// Margin the outer timeout adds on top of the runner's own budget: enough to
// cover the runner's TERM→KILL grace (hook-process.mjs KILL_GRACE_MS) plus its
// hard-settle slack, so the runner always wins the race against its supervisor.
export const CHAIN_EXEC_MARGIN_MS = 4000;

// The largest budget the clamps above can produce: `min(max(base, n×child),
// max(ceiling, base))` is bounded by the larger of the two maxima. Derived rather
// than hardcoded so this bound cannot drift from the specs above.
export const MAX_CHAIN_BUDGET_MS = Math.max(
  CHAIN_BUDGET_SPECS.base.max,
  CHAIN_BUDGET_SPECS.ceiling.max,
);

/**
 * Read one budget env knob, clamped. A missing, non-finite, or non-positive value
 * falls back to the default; anything else is clamped into [min, max] so a typo
 * (or a hostile value) can never disable the deadline.
 */
export function envBudgetMs(spec, env = process.env) {
  const raw = Number(env?.[spec.name]);
  if (!Number.isFinite(raw) || raw <= 0) return spec.fallback;
  return Math.min(spec.max, Math.max(spec.min, raw));
}

export function resolveChainBaseBudgetMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.base, env);
}

export function resolveChainChildBudgetMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.child, env);
}

export function resolveChainCeilingMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.ceiling, env);
}

/**
 * The chain's total budget for `scriptCount` scripts. The floor guarantees every
 * child can run its full per-child budget; the ceiling is the explicit
 * critical-path cap that stops the old linear growth (n × 4s reached 24s for six
 * hooks) from silently inflating PreToolUse latency.
 */
export function resolveChainBudgetMs(scriptCount, env = process.env) {
  const count = Number.isFinite(scriptCount) && scriptCount > 0 ? scriptCount : 1;
  const base = resolveChainBaseBudgetMs(env);
  const ceiling = resolveChainCeilingMs(env);
  return Math.min(
    Math.max(base, count * resolveChainChildBudgetMs(env)),
    Math.max(ceiling, base),
  );
}

/**
 * The outer `pi.exec` timeout for a chain of `scriptCount` scripts. Always
 * strictly larger than resolveChainBudgetMs() for the same chain shape, so the
 * bridge never kills a healthy runner mid-chain, and always bounded, so the
 * bridge can never hang without a deadline.
 */
export function resolveChainExecTimeoutMs(scriptCount, env = process.env) {
  return Math.min(
    MAX_CHAIN_BUDGET_MS + CHAIN_EXEC_MARGIN_MS,
    resolveChainBudgetMs(scriptCount, env) + CHAIN_EXEC_MARGIN_MS,
  );
}
