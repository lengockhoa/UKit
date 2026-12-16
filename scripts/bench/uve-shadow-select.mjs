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
