// Measured slowest suites. Shared by vitest.config.js (run order) and run-core-batch.mjs (spread
// across release batches so no single batch inherits all the heavy files).
export const HEAVY_FIRST = [
  'tests/integration/installPipeline.test.js',
  'tests/hooks/guidanceSupplementBinding.test.js',
  'tests/hooks/historicalSemanticMetamorphic.test.js',
  'tests/hooks/nativePublicationRouting.test.js',
  'tests/hooks/handoffProvenance.test.js',
  'tests/hooks/skillRouterHook.test.js',
  'tests/hooks/releaseCompletionEvidence.test.js',
  'tests/hooks/completionClosure.test.js',
];
