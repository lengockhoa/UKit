// Thin adapter: the index build algorithm lives once in the installed runtime
// (template_project/.claude/ukit/index/lib/index-core.mjs). Only CLI-only glue
// stays here.
import { buildCodeIndex as coreBuildCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { clearRelatedTestArtifactCache } from './relatedTests.js';

export {
  DEFAULT_DISCOVERY_DEADLINE_MS,
  INDEX_IO_CONCURRENCY,
  IndexCancelledError,
  mapLimit,
  IndexDiscoveryTimeoutError,
  IndexBuildLockTimeoutError,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  DISCOVERY_SNAPSHOT_VERSION,
  INDEX_PARSE_BATCH_SIZE,
  INDEX_BUILD_LOCK_NAME,
  INDEX_BUILD_LOCK_WAIT_MS,
  extractScriptContent,
  extractSymbols,
  discoverProjectFiles,
  hashFileContent,
  createSourceFingerprint,
  areSourceFingerprintsEqual,
  classifyArchetypes,
  stripCommentsStringAware,
  getIndexArtifactGeneratedAt,
  inspectIndexStaleness,
  isIndexStale,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

// The src-side related-tests artifact cache is independent of the core's; drop
// it after every build so readers never see pre-build artifacts.
export async function buildCodeIndex(options = {}) {
  const result = await coreBuildCodeIndex(options);
  if (!result?.preservedRuntimeCaches) clearRelatedTestArtifactCache(options?.rootDir ?? process.cwd());
  return result;
}

// Derived artifacts (CI-303/CI-305): git-history co-change mining and the
// merged code-graph store. Exported for the index CLI/install callers to run
// after buildCodeIndex — intentionally NOT inside buildCodeIndex so the core
// build's read/write discipline (atomic renames, no secondary artifact reads
// on fresh builds) stays untouched. Optional, config-gated, never fatal: a
// failure leaves the artifact absent and readers degrade to omitted/empty.
export async function buildDerivedIndexArtifacts(absoluteRoot) {
  const built = { cochange: null, codegraph: null };
  try {
    const { loadRuntimeConfig } = await import('../core/runtimeConfig.js');
    const config = await loadRuntimeConfig(absoluteRoot);
    const codeIntel = config?.codeIntel ?? {};
    if (codeIntel.cochange?.enabled !== false) {
      const { mineCoChanges } = await import('../core/codeintel/cochange.js');
      built.cochange = await mineCoChanges(absoluteRoot, {
        maxCommits: codeIntel.cochange?.maxCommits,
        timeoutMs: codeIntel.cochange?.timeoutMs,
      });
    }
    if (codeIntel.graph?.enabled !== false) {
      const { buildGraphArtifact } = await import('../core/codeintel/graph.js');
      built.codegraph = await buildGraphArtifact(absoluteRoot);
    }
  } catch {
    // Derivation is best-effort; core artifacts already landed.
  }
  return built;
}
