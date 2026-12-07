// Measured slowest suites. Shared by vitest.config.js (run order) and run-core-batch.mjs (spread
// across release batches so no single batch inherits all the heavy files).
export const HEAVY_FIRST = [
  'tests/integration/installPipeline.main1.test.js',
  'tests/integration/installPipeline.main2.test.js',
  'tests/integration/installPipeline.main3.test.js',
  'tests/integration/installPipeline.main4.test.js',
  'tests/integration/installPipeline.main5.test.js',
  'tests/integration/installPipeline.main6.test.js',
  'tests/integration/installPipeline.main7.test.js',
  'tests/integration/installPipeline.omp.test.js',
  'tests/integration/installPipeline.identity.test.js',
  'tests/integration/installPipeline.seed.test.js',
  'tests/integration/installPipeline.update.test.js',
  'tests/hooks/guidanceSupplementBinding.test.js',
  'tests/hooks/historicalSemanticMetamorphic.test.js',
  'tests/hooks/nativePublicationRouting.test.js',
  'tests/hooks/handoffProvenance.a.test.js',
  'tests/hooks/handoffProvenance.b.test.js',
  'tests/hooks/handoffProvenance.c.test.js',
  'tests/hooks/handoffProvenance.d.test.js',
  'tests/hooks/skillRouterHook.p1.a.test.js',
  'tests/hooks/skillRouterHook.p1.b.test.js',
  'tests/hooks/skillRouterHook.p1.c.test.js',
  'tests/hooks/skillRouterHook.p2.a.test.js',
  'tests/hooks/skillRouterHook.p2.b.test.js',
  'tests/hooks/skillRouterHook.p2.c.test.js',
  'tests/hooks/skillRouterHook.p3.a.test.js',
  'tests/hooks/skillRouterHook.p3.b.test.js',
  'tests/hooks/skillRouterHook.p3.c.test.js',
  'tests/hooks/skillRouterHook.p4.a.test.js',
  'tests/hooks/skillRouterHook.p4.b.test.js',
  'tests/hooks/skillRouterHook.p4.c.test.js',
  'tests/hooks/skillRouterHook.p4.d.test.js',
  'tests/hooks/skillRouterHook.p4.e.test.js',
  'tests/hooks/skillRouterHook.p4.f.test.js',
  'tests/hooks/skillRouterHook.p4.g.test.js',
  'tests/hooks/skillRouterHook.p4.h.test.js',
  'tests/hooks/skillRouterHook.p4.i.test.js',
  'tests/hooks/skillRouterHook.p5.a.test.js',
  'tests/hooks/skillRouterHook.p5.b.test.js',
  'tests/hooks/skillRouterHook.p5.c.test.js',
  'tests/hooks/skillRouterHook.p6.test.js',
  'tests/hooks/releaseCompletionEvidence.a.test.js',
  'tests/hooks/releaseCompletionEvidence.b.test.js',
  'tests/hooks/releaseCompletionEvidence.c.test.js',
  'tests/hooks/releaseCompletionEvidence.d.test.js',
  'tests/hooks/releaseCompletionEvidence.e.test.js',
  'tests/hooks/releaseCompletionEvidence.f.test.js',
  'tests/hooks/releaseCompletionEvidence.g.test.js',
];

// Priority files (failed on the last run + area-mates, repo-relative, planned order) come from the
// release batch runner via UKIT_TEST_PRIORITY_FILES; they rank ahead of the heavy-first list.
export function parsePriorityEnv(raw) {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}

// Pure rank of a spec module id: priority files (given order) < HEAVY_FIRST (list order) < the rest.
export function rankSpec(moduleId, priority = []) {
  const id = String(moduleId ?? '').replace(/\\/g, '/');
  const p = priority.findIndex((rel) => id.endsWith(`/${rel}`));
  if (p !== -1) return p - priority.length - 1;
  const h = HEAVY_FIRST.findIndex((rel) => id.endsWith(`/${rel}`));
  return h === -1 ? HEAVY_FIRST.length : h;
}
