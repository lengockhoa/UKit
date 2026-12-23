// UVE shadow harness: the selection step. The selector is given ONLY what a normal user session has - the project root, the
// test universe and the changed paths. The harness's own knowledge of the outcome (baseline failures, failing/outside tests,
// false negatives, seeded-fault labels) lives in the calling context and is never copied into the planner input, whatever
// extra fields the caller holds. Kept as its own module so the boundary is testable (uve-shadow.mjs runs on import).
export function blindSelectionInput({ root, universe, changed }) {
  return { root, universe, changed, runner: { name: 'vitest' }, lastEnv: null, semanticEnabled: false };
}

export function runBlindSelection(uve, ctx) {
  return uve.planWithUve(blindSelectionInput(ctx));
}

// The harness's own node_modules symlink is not a change: `node_modules/` in .gitignore does not match a symlink, so it
// would force every plan to run all tests.
export const changedPaths = (diff, untracked) => [diff, untracked].flatMap((out) => out.split('\n')).filter((f) => f && !f.startsWith('.ukit/') && !f.startsWith('.cache/') && f !== 'node_modules');

/**
 * Why a comparison would prove nothing: an edit of ordinary source that selects every test cannot miss one. Hours of full runs
 * would then say "no miss" about a selection that never happened, so the harness stops at once. Null: the plan really chose.
 */
export function vacuousPlan(mutation, plan) {
  if (!['function', 'module', 'shared-core'].includes(mutation.category) || Object.values(plan.files).some((r) => r.status !== 'required')) return null;
  return `every test is selected (${plan.forcedAll?.[0] ?? Object.values(plan.files)[0]?.reasons?.[0] ?? 'no reason given'}); refusing a vacuous run`;
}
