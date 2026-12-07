// Measured slowest suites. Shared by vitest.config.js (run order) and run-core-batch.mjs (spread
// across release batches so no single batch inherits all the heavy files).
export const HEAVY_FIRST = [
  'tests/integration/installPipeline.test.js',
  'tests/hooks/guidanceSupplementBinding.test.js',
  'tests/hooks/historicalSemanticMetamorphic.test.js',
  'tests/hooks/nativePublicationRouting.test.js',
  'tests/hooks/handoffProvenance.a.test.js',
  'tests/hooks/handoffProvenance.b.test.js',
  'tests/hooks/handoffProvenance.c.test.js',
  'tests/hooks/handoffProvenance.d.test.js',
  'tests/hooks/skillRouterHook.test.js',
  'tests/hooks/releaseCompletionEvidence.a.test.js',
  'tests/hooks/releaseCompletionEvidence.b.test.js',
  'tests/hooks/releaseCompletionEvidence.c.test.js',
  'tests/hooks/releaseCompletionEvidence.d.test.js',
  'tests/hooks/releaseCompletionEvidence.e.test.js',
  'tests/hooks/releaseCompletionEvidence.f.test.js',
  'tests/hooks/releaseCompletionEvidence.g.test.js',
  'tests/hooks/completionClosure.test.js',
];
