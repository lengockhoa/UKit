import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Cross-process build serialization (C92-B-01): the same withAsyncLock
// protocol ensureIndexFresh uses in the installed index-core mirror, so every
// buildCodeIndex caller — CLI, git hook, install — serializes without needing
// its own call-site lock.
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, MAX_CONTENT_HASH_BYTES, isLikelyTestFilePath, normalizeRelative } from './paths.js';
import { importsNeedAliasContext, loadImportAliasContextState, resolveImportSpecifier } from './importResolution.js';
import { ensureEditGraph } from '../../template_project/.claude/ukit/index/edit-graph.mjs';
import { MIRROR_PAIRS } from './impactCatalog.js';
import { clearIndexArtifactCache } from './queryIndex.js';
import { nativeHashFiles, nativeStripFiles, runNativeOp } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { clearRelatedTestArtifactCache } from './relatedTests.js';

// One wall-clock ceiling for the WHOLE discovery phase: both `git ls-files`
// enumerations AND the non-git fallback walk share this single budget. The
// previous per-git-call 15s timeout let two hung enumerations cost 2 × 15s
// before discovery ever fell back to the directory walk; now every stage
// receives only the remaining budget and expiry throws a typed
// IndexDiscoveryTimeoutError instead of degrading silently.
export const DEFAULT_DISCOVERY_DEADLINE_MS = 30_000;

// Upper bound on in-flight filesystem stat calls during discovery: git
// candidate stats and the non-git fallback walk share this fixed pool.
// The previous `Promise.all(candidates.map(stat))` produced one unbounded
// promise per candidate, so a 10k-file listing held 10k concurrent stats
// (descriptors + scheduler pressure) at once. With the pool, peak in-flight
// I/O stays flat no matter the repository size.
export const INDEX_IO_CONCURRENCY = 64;

/**
 * Typed cancellation failure for build phases beyond discovery (stat pools,
 * file reads/parse, artifact publish) when the caller's AbortSignal fires.
 * Discovery keeps its own deadline/abort classification in
 * IndexDiscoveryTimeoutError; this error reports explicit caller cancellation
 * of the rest of the pipeline.
 */
export class IndexCancelledError extends Error {
  constructor({ phase } = {}) {
    super(`Index work was cancelled by its AbortSignal (during ${phase}).`);
    this.name = 'IndexCancelledError';
    this.code = 'INDEX_CANCELLED';
    this.phase = phase;
  }
}

/**
 * Fixed-concurrency worker pool over `items`.
 *
 * At most `limit` workers run at once, so in-flight I/O never scales with the
 * item count. Each worker re-checks `signal` BEFORE claiming its next item, so
 * an abort leaves queued work unstarted and the promise rejects with
 * IndexCancelledError. A worker rejection maps that one item to `null` while
 * the remaining items still process — a single failing stat/read can never
 * hang or kill the pool.
 *
 * @returns {Promise<Array>} results in `items` order (null for failed items).
 */
export async function mapLimit(items, limit, worker, signal = null, phase = 'map') {
  const concurrency = Math.max(1, Math.floor(Number(limit)) || 1);
  const results = new Array(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      if (signal?.aborted) {
        throw new IndexCancelledError({ phase });
      }
      const index = nextIndex;
      nextIndex += 1;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        if (error instanceof IndexDiscoveryTimeoutError || error instanceof IndexCancelledError) {
          throw error;
        }
        results[index] = null;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));
  return results;
}

/** Gate for phases between discovery and publish: abort means nothing is written. */
function assertNotAborted(signal, phase) {
  if (signal?.aborted) {
    throw new IndexCancelledError({ phase });
  }
}

/**
 * Typed liveness failure for project discovery. Thrown when the discovery
 * wall-clock deadline expires or the caller's AbortSignal fires — never a
 * silent partial result.
 */
export class IndexDiscoveryTimeoutError extends Error {
  constructor({ deadlineMs, phase, elapsedMs, aborted = false }) {
    super(aborted
      ? `Index discovery was aborted ${elapsedMs}ms into its ${deadlineMs}ms deadline (during ${phase}).`
      : `Index discovery exceeded its ${deadlineMs}ms wall-clock deadline (elapsed ${elapsedMs}ms, during ${phase}).`);
    this.name = 'IndexDiscoveryTimeoutError';
    this.code = 'INDEX_DISCOVERY_TIMEOUT';
    this.deadlineMs = deadlineMs;
    this.phase = phase;
    this.elapsedMs = elapsedMs;
    this.aborted = aborted;
  }
}

/**
 * Fail-closed lock timeout (C92-B-01): a contended index-build lock that stays
 * held past INDEX_BUILD_LOCK_WAIT_MS means another builder is still publishing
 * (or a dead holder's lock could not be reclaimed). Building unlocked would
 * interleave tmp+rename writes into a torn artifact set, so the caller gets a
 * typed failure instead of a race.
 */
export class IndexBuildLockTimeoutError extends Error {
  constructor({ waitedMs, lockPath }) {
    super(`Index build lock ${lockPath} was still held after ${waitedMs}ms; refusing to publish unlocked.`);
    this.name = 'IndexBuildLockTimeoutError';
    this.code = 'INDEX_BUILD_LOCK_TIMEOUT';
    this.waitedMs = waitedMs;
    this.lockPath = lockPath;
  }
}

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.cache',
  '.next',
  '.nuxt',
  '.output',
  '.vercel',
  '.turbo',
  '.yarn',
  'dist',
  'build',
  'out',
  'coverage',
  'tmp',
  'temp',
  'vendor',
  '.venv',
  'venv',
]);
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql']);
const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less']);
// `.sh` is tracked but never parsed, like `.md`/`.json`/`.yaml` — it is matched
// by path only. Without it every shipped hook script was invisible to the index.
const TRACKED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh']);
const DISCOVERED_EXTENSIONS = new Set([...TRACKED_EXTENSIONS, ...STYLE_EXTENSIONS]);
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Bumped only when the snapshot shape itself changes; consumers must reject
// snapshots from a different version instead of trusting unknown fields.
export const DISCOVERY_SNAPSHOT_VERSION = 1;
// Parse-phase read/extract concurrency — deliberately tighter than the
// discovery stat pool because parsing holds file content in memory.
export const INDEX_PARSE_BATCH_SIZE = 8;
const CALL_IGNORE_WORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof',
]);

export const INDEX_BUILD_LOCK_NAME = 'index-build';

/**
 * How long a builder waits for a build already in flight before failing
 * closed. Must comfortably cover a worst-case build of a large repo — the
 * wait replaces what used to be a silent interleaved publish, so an overly
 * short budget would trade torn artifacts for spurious timeouts.
 */
export const INDEX_BUILD_LOCK_WAIT_MS = 60_000;

/**
 * C92-B-01: every buildCodeIndex entry point publishes under the shared
 * `index-build` lock. Per-artifact tmp+rename was never the problem — two
 * builders with ASYMMETRIC write sets interleaved their renames, so a reader
 * (or the next incremental merge) could consume meta.json from build A and
 * files.json from build B. The lock lives inside the builder because the
 * callers (refresh-index.mjs, build-index.mjs, indexTools, install) were all
 * unlocked; ensureIndexFresh's own lock on the same path stays compatible —
 * it drives buildCodeIndexInner directly while it holds the lock.
 * Fail-closed: a lock that cannot be acquired inside the wait budget throws
 * IndexBuildLockTimeoutError instead of publishing unlocked.
 */
export async function buildCodeIndex({ rootDir = process.cwd(), changedFiles = null, discoverySnapshot = null, signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  // A signal aborted before we even look at the lock must classify exactly
  // like a discovery cancellation: callers/tests rely on the typed
  // IndexDiscoveryTimeoutError(aborted) and on no artifact directory ever
  // appearing for a build that never started.
  if (signal?.aborted) {
    throw new IndexDiscoveryTimeoutError({ deadlineMs, phase: 'build', elapsedMs: 0, aborted: true });
  }
  const absoluteRoot = path.resolve(rootDir);
  const lockBase = path.join(getIndexDir(absoluteRoot), INDEX_BUILD_LOCK_NAME);
  const outcome = await withAsyncLock(
    lockBase,
    { signal, deadlineMs: INDEX_BUILD_LOCK_WAIT_MS },
    () => buildCodeIndexInner({ rootDir: absoluteRoot, changedFiles, discoverySnapshot, signal, deadlineMs }),
  );
  if (outcome?.ok === true) {
    return outcome.value;
  }
  if (outcome?.reason === 'aborted') {
    throw new IndexCancelledError({ phase: 'build-lock' });
  }
  throw new IndexBuildLockTimeoutError({
    waitedMs: outcome?.waitedMs ?? INDEX_BUILD_LOCK_WAIT_MS,
    lockPath: `${lockBase}.lock`,
  });
}

async function buildCodeIndexInner({ rootDir = process.cwd(), changedFiles = null, discoverySnapshot = null, signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  // ── Incremental fast path (TASK-023) ──
  // Validated changed-file hints let an existing, schema-current index absorb
  // the change set without a full repository discovery. Every unsafe hint, and
  // every previous artifact that cannot be merged, falls back to the bounded
  // full path below — correctness wins over the optimization, and incremental
  // output must stay equivalent to a clean full rebuild.
  const changedHintPlan = normalizeChangedFileHints(changedFiles);
  let incrementalFallbackReason = changedHintPlan && !changedHintPlan.ok
    ? 'unsafe-changed-file-hints'
    : null;
  if (changedHintPlan?.ok) {
    const incremental = await tryIncrementalIndexUpdate({ absoluteRoot, indexDir, changedPaths: changedHintPlan.paths, signal });
    if (incremental?.rejected) {
      // C92-B-02: a rejected merge is no longer silent. The reason lands on the
      // build summary, and corruption-class rejections are also warned so the
      // CLI callers that ignore the summary still surface it.
      incrementalFallbackReason = incremental.detail
        ? `${incremental.rejected} (${incremental.detail})`
        : incremental.rejected;
      if (incremental.detail) {
        console.warn(`[index] incremental refresh rejected: meta.artifactItemCounts ${incremental.rejected} (${incremental.detail}) — falling back to full rebuild`);
      }
    } else if (incremental) {
      return incremental;
    }
  }

  const previousFilesArtifact = await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.files);
  const canReusePrevious = previousFilesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION;
  const previousCodeFileRecords = canReusePrevious
    ? (previousFilesArtifact.items ?? []).filter((item) => CODE_EXTENSIONS.has(item?.ext))
    : [];

  const previousCodeMetaByPath = new Map(
    previousCodeFileRecords.map((item) => [item.filePath, item]),
  );

  // Reuse the caller's discovery snapshot when it describes exactly this root
  // under the current schema and snapshot version; anything else (foreign root,
  // stale schema, wrong shape) is rejected and the repository is rediscovered
  // once here. This is what keeps a stale-check + rebuild refresh at a single
  // enumeration instead of two.
  const discoveredFiles = isDiscoverySnapshotUsable(discoverySnapshot, absoluteRoot)
    ? discoverySnapshot.files
    // Discovery precedes every artifact write, so a deadline expiry here aborts
    // the build before any prior index artifact can be replaced.
    : await discoverProjectFiles(absoluteRoot, { signal, deadlineMs });
  const sourceFingerprint = createSourceFingerprint(absoluteRoot, discoveredFiles);
  const styleFilePaths = discoveredFiles
    .map((entry) => {
      const ext = path.extname(entry.absolutePath).toLowerCase();
      if (!STYLE_EXTENSIONS.has(ext)) {
        return null;
      }
      return normalizeRelative(absoluteRoot, entry.absolutePath);
    })
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const fileRecords = discoveredFiles
    .map((entry) => {
      const ext = path.extname(entry.absolutePath).toLowerCase();
      if (!TRACKED_EXTENSIONS.has(ext)) {
        return null;
      }

      const filePath = normalizeRelative(absoluteRoot, entry.absolutePath);
      const domain = filePath.split('/')[0] ?? 'other';

      return {
        filePath,
        domain,
        ext,
        mtimeMs: entry.mtimeMs,
        size: entry.size,
        sha256: entry.sha256 ?? null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));
  const canReuseFilesArtifact = canReusePrevious
    && areFileRecordSnapshotsEqual(previousFilesArtifact?.items ?? [], fileRecords);

  const codeFiles = fileRecords.filter((record) => CODE_EXTENSIONS.has(record.ext));

  const symbols = [];
  const imports = [];
  const calls = [];
  const reusableCodeFiles = [];
  let filesToParse = [];
  let reusedCodeFileCount = 0;
  let canReuseParsedArtifacts = false;

  for (const file of codeFiles) {
    const previousMeta = previousCodeMetaByPath.get(file.filePath);
    const isUnchanged = isSameFileContent(previousMeta, file);

    if (isUnchanged) {
      reusableCodeFiles.push(file.filePath);
      continue;
    }

    filesToParse.push(file.filePath);
  }

  if (reusableCodeFiles.length > 0) {
    const [previousSymbolsArtifact, previousImportsArtifact, previousCallsArtifact] = await Promise.all([
      readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.symbols),
      readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.imports),
      readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.calls),
    ]);
    canReuseParsedArtifacts = previousSymbolsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && previousImportsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && previousCallsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && Array.isArray(previousSymbolsArtifact.items)
      && Array.isArray(previousImportsArtifact.items)
      && Array.isArray(previousCallsArtifact.items);

    if (canReuseParsedArtifacts) {
      const previousSymbolsByPath = groupBy(previousSymbolsArtifact.items ?? [], (item) => item?.filePath);
      const previousImportsByPath = groupBy(previousImportsArtifact.items ?? [], (item) => item?.from);
      const previousCallsByPath = groupBy(previousCallsArtifact.items ?? [], (item) => item?.filePath);

      for (const filePath of reusableCodeFiles) {
        symbols.push(...(previousSymbolsByPath.get(filePath) ?? []));
        imports.push(...(previousImportsByPath.get(filePath) ?? []));
        calls.push(...(previousCallsByPath.get(filePath) ?? []));
        reusedCodeFileCount += 1;
      }
    } else {
      filesToParse = codeFiles.map((file) => file.filePath);
    }
  }
  const canReuseAllParsedArtifacts = canReuseParsedArtifacts && filesToParse.length === 0 && reusableCodeFiles.length === codeFiles.length;

  // Parse through the same fixed pool as discovery stats: reads stay bounded
  // by INDEX_PARSE_BATCH_SIZE and the caller's signal is re-checked before
  // every new file, so an abort stops the phase with queued files unread.
  // Results come back in filesToParse order, matching the previous batch loop.
  const nativeStrips = await prepareNativeStrips(absoluteRoot, filesToParse);
  const parsedFiles = await mapLimit(filesToParse, INDEX_PARSE_BATCH_SIZE, async (filePath) => {
    try {
      const absolutePath = path.join(absoluteRoot, filePath);
      const content = await fs.readFile(absolutePath, 'utf8');
      const scriptContent = extractScriptContent(filePath, content);
      return {
        filePath,
        symbols: extractSymbols(filePath, scriptContent),
        imports: [
          ...extractImports(filePath, scriptContent, nativeStrips.get(filePath) ?? null),
          ...extractSupplementalImports(filePath, content),
        ],
        calls: extractFunctionCalls(filePath, scriptContent),
      };
    } catch {
      return null;
    }
  }, signal, 'parse');

  for (const parsedFile of parsedFiles) {
    if (!parsedFile) {
      continue;
    }
    symbols.push(...parsedFile.symbols);
    imports.push(...parsedFile.imports);
    calls.push(...parsedFile.calls);
  }

  const canReuseTestsMapCandidate = canReusePrevious
    && haveStableTrackedFileIdentities(previousFilesArtifact?.items ?? [], fileRecords);
  const previousTestsMapArtifact = canReuseTestsMapCandidate
    ? await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.testsMap)
    : null;
  const canReuseTestsMap = canReuseTestsMapCandidate
    && previousTestsMapArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousTestsMapArtifact.items);
  const testsMap = canReuseTestsMap
    ? previousTestsMapArtifact.items
    : buildTestsMap(fileRecords);
  const bugIndexSnapshot = await readBugIndexSnapshot(absoluteRoot);
  const previousHotspotsArtifact = canReusePrevious
    ? await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.hotspots)
    : null;
  const canReuseHotspots = previousHotspotsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousHotspotsArtifact.items)
    && areBugIndexSnapshotsEqual(previousHotspotsArtifact?.sourceSnapshot, bugIndexSnapshot);
  const hotspots = canReuseHotspots
    ? previousHotspotsArtifact.items
    : await buildHotspots(absoluteRoot, bugIndexSnapshot);

  const currentCodePaths = new Set(codeFiles.map((f) => f.filePath));
  const canReuseArchetypesCandidate = canReusePrevious
    && filesToParse.length === 0
    && codeFiles.every((file) => previousCodeMetaByPath.has(file.filePath));
  const previousArchetypesArtifact = canReuseArchetypesCandidate
    ? await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.archetypes)
    : null;
  const canReuseArchetypes = canReuseArchetypesCandidate
    && previousArchetypesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousArchetypesArtifact.items)
    && previousArchetypesArtifact.items.length === codeFiles.length
    && previousArchetypesArtifact.items.every((item) => currentCodePaths.has(item.filePath));

  // Reuse cached archetypes only when every indexed code file is unchanged
  const archetypes = canReuseArchetypes
    ? previousArchetypesArtifact.items
    : classifyArchetypes(fileRecords, symbols);
  const needsAliasContext = importsNeedAliasContext(imports);
  const canReuseGraphArtifactsCandidate = canReusePrevious
    && filesToParse.length === 0
    && haveStableTrackedFileIdentities(previousCodeFileRecords, codeFiles);
  const [previousRelationsArtifact, previousAnalogsArtifact] = canReuseGraphArtifactsCandidate
    ? await Promise.all([
        readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.relations),
        readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.analogs),
      ])
    : [null, null];
  const importAliasState = needsAliasContext
    ? await loadImportAliasContextState({ rootDir: absoluteRoot })
    : null;
  const importAliasContext = importAliasState?.context ?? null;
  const styleSnapshot = {
    styleFiles: styleFilePaths,
    importAliasSnapshot: importAliasState?.snapshot ?? [],
  };
  const canReuseRelations = canReuseGraphArtifactsCandidate
    && previousRelationsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousRelationsArtifact.items)
    && areStringArraysEqual(previousRelationsArtifact?.sourceSnapshot?.styleFiles, styleFilePaths)
    && arePathSnapshotsEqual(
      previousRelationsArtifact?.sourceSnapshot?.importAliasSnapshot,
      styleSnapshot.importAliasSnapshot,
    );
  const canReuseAnalogs = canReuseGraphArtifactsCandidate
    && previousAnalogsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousAnalogsArtifact.items)
    && areStringArraysEqual(previousAnalogsArtifact?.sourceSnapshot?.styleFiles, styleFilePaths)
    && arePathSnapshotsEqual(
      previousAnalogsArtifact?.sourceSnapshot?.importAliasSnapshot,
      styleSnapshot.importAliasSnapshot,
    );
  const indexedFileSet = new Set(codeFiles.map((file) => file.filePath));
  const resolvedImportsBySource = canReuseRelations && canReuseAnalogs
    ? null
    : buildResolvedImportMap(
        absoluteRoot,
        imports,
        indexedFileSet,
        importAliasContext,
      );
  const resolvedStyleImportsBySource = canReuseRelations
    ? null
    : buildResolvedImportMap(
        absoluteRoot,
        imports,
        new Set(styleFilePaths),
        importAliasContext,
      );
  const relations = canReuseRelations
    ? previousRelationsArtifact.items
    : buildRelations(
        fileRecords,
        archetypes,
        testsMap,
        resolvedImportsBySource,
        resolvedStyleImportsBySource,
      );
  const analogs = canReuseAnalogs
    ? previousAnalogsArtifact.items
    : buildAnalogs(fileRecords, archetypes, relations, resolvedImportsBySource);

  const generatedAt = new Date().toISOString();

  // No partial artifact publish: an abort landing after parsing (during the
  // artifact-graph phases above) must not replace any artifact either, so the
  // whole write block sits behind this gate.
  assertNotAborted(signal, 'publish');
  await fs.mkdir(indexDir, { recursive: true });
  if (!canReuseFilesArtifact) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: fileRecords,
    });
  }
  if (!canReuseAllParsedArtifacts) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: symbols,
    });
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.imports, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: imports,
    });
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.calls, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: calls,
    });
  }
  if (!canReuseTestsMap) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: testsMap,
    });
  }
  if (!canReuseHotspots) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: bugIndexSnapshot,
      items: hotspots,
    });
  }
  if (!canReuseArchetypes) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: archetypes,
    });
  }
  if (!canReuseRelations) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.relations, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: styleSnapshot,
      items: relations,
    });
  }
  if (!canReuseAnalogs) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: styleSnapshot,
      items: analogs,
    });
  }
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.meta, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    sourceFingerprint,
    // Item counts let a later incremental update prove the artifacts it reuses
    // were not truncated between builds (TASK-023 review, important #2).
    artifactItemCounts: {
      [INDEX_ARTIFACTS.files]: fileRecords.length,
      [INDEX_ARTIFACTS.symbols]: symbols.length,
      [INDEX_ARTIFACTS.imports]: imports.length,
      [INDEX_ARTIFACTS.calls]: calls.length,
      [INDEX_ARTIFACTS.relations]: relations.length,
    },
  });
  await refreshEditGraph(absoluteRoot, sourceFingerprint.digest, fileRecords, codeFiles, imports, importAliasContext, signal);
  const preservedRuntimeCaches = canReuseFilesArtifact
    && canReuseAllParsedArtifacts
    && canReuseTestsMap
    && canReuseHotspots
    && canReuseArchetypes
    && canReuseRelations
    && canReuseAnalogs;
  if (!preservedRuntimeCaches) {
    clearIndexArtifactCache(absoluteRoot);
    clearRelatedTestArtifactCache(absoluteRoot);
  }

  return {
    indexDir,
    generatedAt,
    generatedAtMs: Date.parse(generatedAt),
    fileCount: fileRecords.length,
    symbolCount: symbols.length,
    importCount: imports.length,
    testsMapCount: testsMap.length,
    hotspotCount: hotspots.length,
    archetypeCount: archetypes.length,
    relationCount: relations.length,
    analogCount: analogs.length,
    parsedCodeFileCount: filesToParse.length,
    reusedCodeFileCount,
    reusedTestsMap: canReuseTestsMap,
    reusedHotspots: canReuseHotspots,
    reusedRelations: canReuseRelations,
    reusedAnalogs: canReuseAnalogs,
    preservedRuntimeCaches,
    mode: 'full',
    // C92-B-02: when changed-file hints were offered but the incremental merge
    // refused them, this names the rejection (e.g.
    // 'artifact-item-counts-mismatch (files.json: recorded 4, actual 5)') so
    // the fallback is diagnosable instead of silently returning 'full' forever.
    incrementalFallbackReason,
    parsedFiles: filesToParse.slice(),
    removedFiles: [],
  };
}

// ── Incremental refresh (TASK-023) ──────────────────────────────────────────
//
// `changedFiles` hints let refresh skip repository discovery entirely: the
// caller (a watcher or git-status driven hook) asserts which paths changed and
// the update merges exactly those paths into the existing artifacts. The path
// is taken only when EVERY gate holds:
//   - every hint is a safe project-relative path (no absolute form, no `..`
//     segment, no NUL byte), deduplicated and normalized;
//   - the previous meta/files/symbols/imports/calls/relations artifacts all
//     carry the current schema version and a source fingerprint to refresh;
//   - every stat and read resolves unambiguously (ENOENT means deletion,
//     anything else means "unknown" and falls back to full discovery);
//   - every existing hint still resolves (through `realpath`) to a target
//     inside the resolved root, so a symlink cannot pull external content into
//     the index that a clean discovery would have excluded;
//   - every reused artifact is a well-formed item array whose entries stay
//     contained in the files artifact, so a truncated artifact cannot make the
//     merge publish a partial artifact.
// Style files need one extra gate: discovery lists them but files.json never
// tracks them, so the previous style list only survives inside the relations
// artifact's source snapshot — without it the refreshed fingerprint could not
// match a clean rebuild.

function normalizeChangedFileHints(changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    return null;
  }

  const paths = [];
  const seen = new Set();
  for (const raw of changedFiles) {
    if (typeof raw !== 'string' || raw.includes('\0')) {
      return { ok: false, paths: [] };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    // An absolute hint (POSIX or Windows drive form) can never describe a
    // project-relative path, and a `..` segment cannot be trusted to stay
    // contained — either rejects the whole hint set so the safe full
    // discovery path runs instead.
    if (path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
      return { ok: false, paths: [] };
    }
    const segments = trimmed.split(/[\\/]+/);
    if (segments.some((segment) => segment === '..')) {
      return { ok: false, paths: [] };
    }
    const normalized = segments.filter((segment) => segment && segment !== '.').join('/');
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    paths.push(normalized);
  }

  if (paths.length === 0) {
    // Hints were requested but none survived validation: treat the request as
    // ambiguous instead of silently doing nothing.
    return { ok: false, paths: [] };
  }
  return { ok: true, paths };
}

function isSafeContainedRelative(rootDir, relativePath) {
  if (!relativePath || path.isAbsolute(relativePath)) {
    return false;
  }
  // Round-trip containment check: joining and re-relativizing must return the
  // exact hint, which rules out separator or prefix surprises.
  return path.relative(rootDir, path.join(rootDir, relativePath)) === relativePath;
}

function isSafeArtifactItem(item) {
  return Boolean(item)
    && typeof item === 'object'
    && !Array.isArray(item)
    && isSafeArtifactItemPath(item.filePath);
}

function isSafeArtifactItemPath(relativePath) {
  return typeof relativePath === 'string'
    && relativePath !== ''
    && !path.isAbsolute(relativePath)
    && !relativePath.split(/[\\/]+/).some((segment) => segment === '..');
}

function isValidFileRecord(item) {
  return isSafeArtifactItem(item)
    && typeof item.domain === 'string'
    && typeof item.ext === 'string'
    && Number.isFinite(Number(item.mtimeMs))
    && Number.isFinite(Number(item.size));
}

/**
 * The merge reuses every item of these artifacts verbatim and groups them by
 * the covered file path. They are only safe to reuse when the array is present
 * and every entry is a well-formed item whose covered path the files artifact
 * still tracks — a malformed or foreign entry falls back to the bounded full
 * path instead of publishing a partial artifact.
 */
function isValidCoveredItems(items, fileRecords, keyFn) {
  if (!Array.isArray(items)) {
    return false;
  }
  const trackedPaths = new Set(fileRecords.map((record) => record.filePath));
  return items.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return false;
    }
    const key = keyFn(item);
    return isSafeArtifactItemPath(key) && trackedPaths.has(key);
  });
}

/**
 * C92-B-02: every rejection from tryIncrementalIndexUpdate carries a reason
 * (and, for integrity failures, a detail string) instead of a bare null, so a
 * torn or corrupted artifact set lands on the build summary as
 * incrementalFallbackReason rather than silently forcing 'full' forever.
 */

/**
 * Stat every hinted path and classify it as an upsert, a removal, or — for
 * extensions discovery never indexes — a no-op. Returns null when a hint
 * cannot be resolved unambiguously so the caller falls back to full discovery.
 *
 * Containment is re-checked against the RESOLVED root for every hint that still
 * exists: `fs.stat` and `fs.readFile` both follow symlinks, so the lexical check
 * alone would let `src/escape.js -> /outside/secret.js` pull external content
 * into an incremental update that a clean discovery excludes.
 */
async function resolveChangedHintUpdates(rootDir, changedPaths, previousRecordsByPath) {
  const upserts = new Map();
  const removals = new Set();
  const styleUpserts = new Set();
  const styleRemovals = new Set();
  const pendingHash = [];

  let rootRealPath = null;
  try {
    rootRealPath = await fs.realpath(rootDir);
  } catch {
    // The root itself cannot be resolved: no hint is trustworthy.
    return null;
  }

  for (const relativePath of changedPaths) {
    if (!isSafeContainedRelative(rootDir, relativePath)) {
      return null;
    }
    // Hints under directories discovery never indexes are no-ops, not trust
    // failures: `node_modules/`, `.cache/` and friends bypassed this lane and
    // entered the index as phantom rows that kept the index perpetually stale.
    // Same predicate as collectGitTrackedFiles.
    if (relativePath.split('/').some((segment) => EXCLUDED_DIR_NAMES.has(segment))) {
      continue;
    }

    const absolutePath = path.join(rootDir, relativePath);
    let stat = null;
    try {
      stat = await fs.stat(absolutePath);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        return null;
      }
    }

    if (stat && !stat.isFile()) {
      return null;
    }

    if (stat) {
      let realPath = null;
      try {
        realPath = await fs.realpath(absolutePath);
      } catch {
        // Vanished or unresolvable between stat and realpath: unknown state.
        return null;
      }
      if (!isDiscoveryPathContained(rootRealPath, realPath)) {
        return null;
      }
    }

    const ext = path.extname(relativePath).toLowerCase();
    if (!stat) {
      // Missing file: a removal when the index knows it, a no-op otherwise.
      if (previousRecordsByPath.has(relativePath)) {
        removals.add(relativePath);
      } else if (STYLE_EXTENSIONS.has(ext)) {
        styleRemovals.add(relativePath);
      }
      continue;
    }

    if (TRACKED_EXTENSIONS.has(ext)) {
      upserts.set(relativePath, {
        filePath: relativePath,
        domain: relativePath.split('/')[0] ?? 'other',
        ext,
        mtimeMs: Math.floor(stat.mtimeMs),
        size: stat.size,
        sha256: null, // filled by the batch hash below
      });
      pendingHash.push(relativePath);
    } else if (STYLE_EXTENSIONS.has(ext)) {
      styleUpserts.add(relativePath);
    }
    // Any other extension is never discovered, so a full rebuild would ignore
    // it too — the hint is a safe no-op.
  }

  // One native batch when available; any miss falls to the JS reference.
  const nativeHashes = await nativeHashFiles(rootDir, pendingHash, { maxBytes: MAX_CONTENT_HASH_BYTES });
  for (const relativePath of pendingHash) {
    const record = upserts.get(relativePath);
    record.sha256 = nativeHashes?.has(relativePath)
      ? nativeHashes.get(relativePath)
      : await hashFileContent(path.join(rootDir, relativePath), record.size);
  }

  return { upserts, removals, styleUpserts, styleRemovals };
}

async function tryIncrementalIndexUpdate({ absoluteRoot, indexDir, changedPaths, signal }) {
  assertNotAborted(signal, 'incremental-stat');

  const [
    metaArtifact,
    filesArtifact,
    symbolsArtifact,
    importsArtifact,
    callsArtifact,
    testsMapArtifact,
    hotspotsArtifact,
    archetypesArtifact,
    relationsArtifact,
    analogsArtifact,
  ] = await Promise.all([
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.meta),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.files),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.symbols),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.imports),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.calls),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.testsMap),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.hotspots),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.archetypes),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.relations),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.analogs),
  ]);

  // A schema version matching is not enough: the merge reuses these items
  // verbatim, so each artifact must still be a well-formed item array whose
  // entries belong to the files artifact, at the item count the meta artifact
  // recorded when it was published. A schema-current but truncated
  // symbols.json would otherwise cause the update to publish only the changed
  // file's symbols and silently drop every unchanged file's.
  const artifactItemCounts = {
    [INDEX_ARTIFACTS.files]: filesArtifact?.items?.length ?? -1,
    [INDEX_ARTIFACTS.symbols]: symbolsArtifact?.items?.length ?? -1,
    [INDEX_ARTIFACTS.imports]: importsArtifact?.items?.length ?? -1,
    [INDEX_ARTIFACTS.calls]: callsArtifact?.items?.length ?? -1,
    [INDEX_ARTIFACTS.relations]: relationsArtifact?.items?.length ?? -1,
  };
  const previousArtifactsSchemaAndShapeUsable = [
    metaArtifact,
    filesArtifact,
    symbolsArtifact,
    importsArtifact,
    callsArtifact,
    relationsArtifact,
  ].every((artifact) => artifact?.schemaVersion === INDEX_SCHEMA_VERSION)
    && Boolean(metaArtifact?.sourceFingerprint)
    && Array.isArray(filesArtifact.items)
    && filesArtifact.items.every((item) => isValidFileRecord(item))
    && isValidCoveredItems(symbolsArtifact.items, filesArtifact.items, (item) => item.filePath)
    && isValidCoveredItems(importsArtifact.items, filesArtifact.items, (item) => item.from)
    && isValidCoveredItems(callsArtifact.items, filesArtifact.items, (item) => item.filePath)
    && isValidCoveredItems(relationsArtifact.items, filesArtifact.items, (item) => item.filePath)
    && Array.isArray(relationsArtifact?.sourceSnapshot?.styleFiles);
  if (!previousArtifactsSchemaAndShapeUsable) {
    return { rejected: 'previous-artifacts-unusable' };
  }
  // C92-B-02: the count gate used to fold silently into the same null as every
  // other unusability, so a torn publish permanently disabled incremental
  // refresh with no diagnostic. Name the artifacts that disagree with meta.
  const recordedCounts = metaArtifact?.artifactItemCounts;
  const countsRecorded = recordedCounts && typeof recordedCounts === 'object' && !Array.isArray(recordedCounts);
  const countMismatchDetail = !countsRecorded
    ? 'artifactItemCounts missing from meta.json'
    : Object.entries(artifactItemCounts)
        .filter(([name, actual]) => Number(recordedCounts[name]) !== actual)
        .map(([name, actual]) => `${name}: recorded ${recordedCounts[name] ?? 'missing'}, actual ${actual}`)
        .join(', ');
  if (!countsRecorded || countMismatchDetail) {
    return { rejected: 'artifact-item-counts-mismatch', detail: countMismatchDetail };
  }

  const previousRecordsByPath = new Map(filesArtifact.items.map((item) => [item.filePath, item]));
  const hintUpdates = await resolveChangedHintUpdates(absoluteRoot, changedPaths, previousRecordsByPath);
  if (!hintUpdates) {
    return { rejected: 'changed-hints-unresolvable' };
  }

  // Merge the hint outcome into one sorted record set — the same shape and
  // ordering the full discovery path produces.
  const mergedRecordsByPath = new Map(previousRecordsByPath);
  for (const removedPath of hintUpdates.removals) {
    mergedRecordsByPath.delete(removedPath);
  }
  for (const [upsertedPath, record] of hintUpdates.upserts) {
    mergedRecordsByPath.set(upsertedPath, record);
  }
  const mergedFileRecords = [...mergedRecordsByPath.values()]
    .sort((a, b) => a.filePath.localeCompare(b.filePath));

  const recordsChanged = !areFileRecordSnapshotsEqual(filesArtifact.items, mergedFileRecords);

  // Only hinted code files whose on-disk identity actually moved are
  // re-parsed; an unchanged hint must not rewrite anything.
  const parsedFiles = [];
  for (const [filePath, record] of hintUpdates.upserts) {
    if (!CODE_EXTENSIONS.has(record.ext)) {
      continue;
    }
    const previous = previousRecordsByPath.get(filePath);
    const unchanged = isSameFileContent(previous, record);
    if (!unchanged) {
      parsedFiles.push(filePath);
    }
  }
  parsedFiles.sort((a, b) => a.localeCompare(b));

  // Re-apply style hints to the persisted style list; a listed style file that
  // vanished without a hint is real drift the update heals the same way a full
  // rebuild would (by dropping it).
  const styleSet = new Set(relationsArtifact.sourceSnapshot.styleFiles);
  let styleListChanged = false;
  for (const stylePath of hintUpdates.styleUpserts) {
    if (!styleSet.has(stylePath)) {
      styleSet.add(stylePath);
      styleListChanged = true;
    }
  }
  for (const stylePath of hintUpdates.styleRemovals) {
    if (styleSet.has(stylePath)) {
      styleSet.delete(stylePath);
      styleListChanged = true;
    }
  }
  const sortedStylePaths = [...styleSet].sort((a, b) => a.localeCompare(b));
  const nativeStyleHashes = await nativeHashFiles(absoluteRoot, sortedStylePaths, { maxBytes: MAX_CONTENT_HASH_BYTES });
  const styleEntries = (await mapLimit(sortedStylePaths, INDEX_IO_CONCURRENCY, async (stylePath) => {
    try {
      const stat = await fs.stat(path.join(absoluteRoot, stylePath));
      return {
        absolutePath: path.join(absoluteRoot, stylePath),
        mtimeMs: Math.floor(stat.mtimeMs),
        size: stat.size,
        sha256: nativeStyleHashes?.has(stylePath)
          ? nativeStyleHashes.get(stylePath)
          : await hashFileContent(path.join(absoluteRoot, stylePath), stat.size),
      };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        styleListChanged = true;
        return null;
      }
      // Unknown stat failure: cannot reconstruct the fingerprint input.
      return { statError: true };
    }
  }, signal, 'stat-style'));
  if (styleEntries.some((entry) => entry?.statError)) {
    return { rejected: 'style-stat-unresolvable' };
  }
  const styleFilePaths = styleEntries.filter(Boolean).map((entry) => normalizeRelative(absoluteRoot, entry.absolutePath));

  const previousSymbolsByPath = groupBy(symbolsArtifact.items ?? [], (item) => item?.filePath);
  const previousImportsByPath = groupBy(importsArtifact.items ?? [], (item) => item?.from);
  const previousCallsByPath = groupBy(callsArtifact.items ?? [], (item) => item?.filePath);

  const parsedSet = new Set(parsedFiles);
  const codeFiles = mergedFileRecords.filter((record) => CODE_EXTENSIONS.has(record.ext));
  // A removal (or an add) changes code-file membership even when nothing is
  // re-parsed — the merged artifacts must drop (or carry) that file's items.
  const codeIdentitiesChanged = !haveStableTrackedFileIdentities(
    filesArtifact.items.filter((item) => CODE_EXTENSIONS.has(item?.ext)),
    codeFiles,
  );
  const parsedArtifactsChanged = parsedFiles.length > 0 || codeIdentitiesChanged;
  const symbols = [];
  const imports = [];
  const calls = [];
  let reusedCodeFileCount = 0;

  // Full-path ordering: reused files first (sorted), then newly parsed files
  // (sorted), so a merged artifact carries the same item order a rebuild
  // produces for the same state.
  for (const file of codeFiles) {
    if (parsedSet.has(file.filePath)) {
      continue;
    }
    symbols.push(...(previousSymbolsByPath.get(file.filePath) ?? []));
    imports.push(...(previousImportsByPath.get(file.filePath) ?? []));
    calls.push(...(previousCallsByPath.get(file.filePath) ?? []));
    reusedCodeFileCount += 1;
  }

  if (parsedFiles.length > 0) {
    const nativeStrips = await prepareNativeStrips(absoluteRoot, parsedFiles);
    const parsed = await mapLimit(parsedFiles, INDEX_PARSE_BATCH_SIZE, async (filePath) => {
      try {
        const absolutePath = path.join(absoluteRoot, filePath);
        const content = await fs.readFile(absolutePath, 'utf8');
        const scriptContent = extractScriptContent(filePath, content);
        return {
          filePath,
          symbols: extractSymbols(filePath, scriptContent),
          imports: [
            ...extractImports(filePath, scriptContent, nativeStrips.get(filePath) ?? null),
            ...extractSupplementalImports(filePath, content),
          ],
          calls: extractFunctionCalls(filePath, scriptContent),
        };
      } catch {
        return null;
      }
    }, signal, 'parse');

    for (const parsedFile of parsed) {
      if (!parsedFile) {
        continue;
      }
      symbols.push(...parsedFile.symbols);
      imports.push(...parsedFile.imports);
      calls.push(...parsedFile.calls);
    }
  }

  // Derived artifacts are recomputed in memory from the merged inputs — the
  // expensive work being avoided is discovery and re-parsing, not these pure
  // transformations, so their output stays identical to a clean rebuild.
  const canReuseTestsMap = haveStableTrackedFileIdentities(filesArtifact.items, mergedFileRecords)
    && testsMapArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(testsMapArtifact.items);
  const testsMap = canReuseTestsMap ? testsMapArtifact.items : buildTestsMap(mergedFileRecords);

  const bugIndexSnapshot = await readBugIndexSnapshot(absoluteRoot);
  const canReuseHotspots = hotspotsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(hotspotsArtifact.items)
    && areBugIndexSnapshotsEqual(hotspotsArtifact?.sourceSnapshot, bugIndexSnapshot);
  const hotspots = canReuseHotspots ? hotspotsArtifact.items : await buildHotspots(absoluteRoot, bugIndexSnapshot);

  const archetypes = classifyArchetypes(mergedFileRecords, symbols);
  const previousCodePaths = new Set(
    filesArtifact.items.filter((item) => CODE_EXTENSIONS.has(item?.ext)).map((item) => item.filePath),
  );
  const currentCodePaths = new Set(codeFiles.map((file) => file.filePath));
  const canReuseArchetypes = parsedFiles.length === 0
    && !recordsChanged
    && archetypesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(archetypesArtifact.items)
    && codeFiles.every((file) => previousCodePaths.has(file.filePath))
    && archetypesArtifact.items.length === archetypes.length
    && archetypesArtifact.items.every((item) => currentCodePaths.has(item?.filePath));
  const archetypeItems = canReuseArchetypes ? archetypesArtifact.items : archetypes;

  const needsAliasContext = importsNeedAliasContext(imports);
  const importAliasState = needsAliasContext
    ? await loadImportAliasContextState({ rootDir: absoluteRoot })
    : null;
  const importAliasContext = importAliasState?.context ?? null;
  const styleSnapshot = {
    styleFiles: styleFilePaths,
    importAliasSnapshot: importAliasState?.snapshot ?? [],
  };

  const graphInputsChanged = parsedArtifactsChanged || styleListChanged;
  const canReuseRelations = !graphInputsChanged
    && areStringArraysEqual(relationsArtifact?.sourceSnapshot?.styleFiles, styleFilePaths)
    && arePathSnapshotsEqual(relationsArtifact?.sourceSnapshot?.importAliasSnapshot, styleSnapshot.importAliasSnapshot);
  const canReuseAnalogs = canReuseRelations
    && analogsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(analogsArtifact.items);

  let relations = relationsArtifact.items;
  let analogs = analogsArtifact?.items ?? null;
  if (!canReuseRelations || !canReuseAnalogs) {
    const indexedFileSet = new Set(codeFiles.map((file) => file.filePath));
    const resolvedImportsBySource = buildResolvedImportMap(absoluteRoot, imports, indexedFileSet, importAliasContext);
    const resolvedStyleImportsBySource = buildResolvedImportMap(absoluteRoot, imports, new Set(styleFilePaths), importAliasContext);
    if (!canReuseRelations) {
      relations = buildRelations(mergedFileRecords, archetypeItems, testsMap, resolvedImportsBySource, resolvedStyleImportsBySource);
    }
    if (!canReuseAnalogs) {
      analogs = buildAnalogs(mergedFileRecords, archetypeItems, relations, resolvedImportsBySource);
    }
  }

  // The fingerprint covers the merged discovery view (tracked records +
  // persisted style list), so recomputing it detects a style file whose
  // content/mtime moved without changing list membership — something
  // `styleListChanged` alone cannot see, and which a clean full rebuild would
  // fold into `meta.sourceFingerprint`.
  const mergedDiscoveredEntries = [
    ...mergedFileRecords.map((record) => ({
      absolutePath: path.join(absoluteRoot, record.filePath),
      mtimeMs: record.mtimeMs,
      size: record.size,
      sha256: record.sha256 ?? null,
    })),
    ...styleEntries.filter(Boolean),
  ];
  const refreshedFingerprint = createSourceFingerprint(absoluteRoot, mergedDiscoveredEntries);
  const fingerprintChanged = !areSourceFingerprintsEqual(metaArtifact.sourceFingerprint, refreshedFingerprint);

  const stateChanged = recordsChanged
    || parsedFiles.length > 0
    || styleListChanged
    || fingerprintChanged;
  const generatedAt = new Date().toISOString();

  // Same publish gate as the full path: an abort landing after parsing must
  // not replace any artifact.
  assertNotAborted(signal, 'publish');
  await fs.mkdir(indexDir, { recursive: true });
  if (recordsChanged) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: mergedFileRecords,
    });
  }
  if (parsedArtifactsChanged) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: symbols,
    });
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.imports, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: imports,
    });
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.calls, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: calls,
    });
  }
  if (!canReuseTestsMap) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: testsMap,
    });
  }
  if (!canReuseHotspots) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: bugIndexSnapshot,
      items: hotspots,
    });
  }
  if (!canReuseArchetypes) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      items: archetypeItems,
    });
  }
  if (!canReuseRelations) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.relations, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: styleSnapshot,
      items: relations,
    });
  }
  if (!canReuseAnalogs) {
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceSnapshot: styleSnapshot,
      items: analogs,
    });
  }
  if (stateChanged) {
    // Refresh the fingerprint over the merged discovery view (tracked records
    // + persisted style list), so staleness detection agrees with a clean
    // rebuild of the same disk state.
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.meta, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir: absoluteRoot,
      sourceFingerprint: refreshedFingerprint,
      // Keep the truncation guard armed for the next incremental update: these
      // are the counts of the artifacts that now hold those items.
      artifactItemCounts: {
        [INDEX_ARTIFACTS.files]: mergedFileRecords.length,
        [INDEX_ARTIFACTS.symbols]: symbols.length,
        [INDEX_ARTIFACTS.imports]: imports.length,
        [INDEX_ARTIFACTS.calls]: calls.length,
        [INDEX_ARTIFACTS.relations]: relations.length,
      },
    });
  }

  const preservedRuntimeCaches = !recordsChanged
    && !parsedArtifactsChanged
    && !styleListChanged
    && canReuseTestsMap
    && canReuseHotspots
    && canReuseArchetypes
    && canReuseRelations
    && canReuseAnalogs;
  if (!preservedRuntimeCaches) {
    clearIndexArtifactCache(absoluteRoot);
    clearRelatedTestArtifactCache(absoluteRoot);
  }
  await refreshEditGraph(absoluteRoot, refreshedFingerprint.digest, mergedFileRecords, codeFiles, imports, importAliasContext, signal);

  return {
    indexDir,
    generatedAt,
    generatedAtMs: Date.parse(generatedAt),
    fileCount: mergedFileRecords.length,
    symbolCount: symbols.length,
    importCount: imports.length,
    testsMapCount: testsMap.length,
    hotspotCount: hotspots.length,
    archetypeCount: archetypeItems.length,
    relationCount: relations.length,
    analogCount: analogs?.length ?? 0,
    parsedCodeFileCount: parsedFiles.length,
    reusedCodeFileCount,
    reusedTestsMap: canReuseTestsMap,
    reusedHotspots: canReuseHotspots,
    reusedRelations: canReuseRelations,
    reusedAnalogs: canReuseAnalogs,
    preservedRuntimeCaches,
    mode: 'incremental',
    parsedFiles,
    removedFiles: [...hintUpdates.removals].sort((a, b) => a.localeCompare(b)),
  };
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

async function collectFiles(scanRoots, discovery = null) {
  const budget = discovery ?? createDiscoveryBudget({});
  const result = [];
  const stack = [...scanRoots];
  const rootPath = path.resolve(scanRoots[0]);
  let rootRealPath = null;
  try {
    rootRealPath = await resolveDiscoveryPath(rootPath, budget, 'realpath-root');
  } catch (error) {
    if (error instanceof IndexDiscoveryTimeoutError) {
      throw error;
    }
  }

  const isInsideRoot = (realPath) => isDiscoveryPathContained(rootRealPath, realPath);
  const visitedDirectoryRealPaths = new Set();

  while (stack.length > 0) {
    assertDiscoveryAlive(budget, 'walk');
    const current = stack.pop();
    let currentRealPath;
    try {
      currentRealPath = await resolveDiscoveryPath(current, budget, 'realpath');
    } catch (error) {
      if (error instanceof IndexDiscoveryTimeoutError) {
        throw error;
      }
      continue;
    }

    if (!isInsideRoot(currentRealPath)) {
      continue;
    }

    if (visitedDirectoryRealPaths.has(currentRealPath)) {
      continue;
    }
    visitedDirectoryRealPaths.add(currentRealPath);

    let entries;
    try {
      entries = await resolveDiscoveryOperation(
        () => fs.readdir(current, { withFileTypes: true }),
        budget,
        'readdir',
      );
    } catch (error) {
      if (error instanceof IndexDiscoveryTimeoutError) {
        throw error;
      }
      continue;
    }

    const symlinkDirectories = [];
    const directDirectories = [];
    const symlinkFiles = [];
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDirectory(entry.name)) {
          continue;
        }
        directDirectories.push(fullPath);
      } else if (entry.isSymbolicLink()) {
        try {
          const stat = await resolveDiscoveryOperation(
            () => fs.stat(fullPath),
            budget,
            'stat-symlink',
          );
          if (stat.isDirectory() && !shouldSkipDirectory(entry.name)) {
            // Containment is re-checked from the link's realpath when the
            // directory is popped, so an escaping symlinked subtree is pruned.
            symlinkDirectories.push(fullPath);
            continue;
          }

          if (stat.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!DISCOVERED_EXTENSIONS.has(ext)) {
              continue;
            }
            // A symlinked FILE is indexed only when its real path stays inside
            // the root; the link itself may point anywhere on disk.
            let realFilePath = null;
            try {
              realFilePath = await resolveDiscoveryPath(fullPath, budget, 'realpath-symlink');
            } catch (error) {
              if (error instanceof IndexDiscoveryTimeoutError) {
                throw error;
              }
              realFilePath = null;
            }
            if (isInsideRoot(realFilePath)) {
              symlinkFiles.push({
                absolutePath: fullPath,
                mtimeMs: Math.floor(stat.mtimeMs),
                size: stat.size,
              });
            }
          }
        } catch (error) {
          // A stalled stat/realpath past the shared deadline must surface as the
          // typed timeout, not be misclassified as a broken symlink and resolve
          // to silently truncated discovery.
          if (error instanceof IndexDiscoveryTimeoutError) {
            throw error;
          }
          // broken symlink, skip
        }
      }
    }
    stack.push(...symlinkDirectories, ...directDirectories);

    const fileEntries = entries.filter((entry) => {
      if (!entry.isFile()) {
        return false;
      }
      const ext = path.extname(entry.name).toLowerCase();
      return DISCOVERED_EXTENSIONS.has(ext);
    });
    const fileStats = (await mapLimit(fileEntries, INDEX_IO_CONCURRENCY, async (entry) => {
      try {
        const fullPath = path.join(current, entry.name);
        const stat = await resolveDiscoveryOperation(
          () => fs.stat(fullPath),
          budget,
          'stat-walk',
        );
        return {
          absolutePath: fullPath,
          mtimeMs: Math.floor(stat.mtimeMs),
          size: stat.size,
        };
      } catch (error) {
        if (error instanceof IndexDiscoveryTimeoutError) {
          throw error;
        }
        return null;
      }
    }, budget.signal, 'stat-walk')).filter(Boolean);
    result.push(...fileStats, ...symlinkFiles);
  }

  return result;
}


export function stripCommentsStringAware(content) {
  let result = '';
  let state = 'normal';
  let escaped = false;
  let templateExpressionDepth = 0;
  let regexCharClass = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];

    if (state === 'line-comment') {
      if (char === '\n') {
        result += char;
        state = 'normal';
      }
      continue;
    }

    if (state === 'block-comment') {
      if (char === '*' && next === '/') {
        index += 1;
        state = 'normal';
      }
      continue;
    }

    result += char;

    if (state === 'single' || state === 'double' || state === 'template' || state === 'regex') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (state === 'single' && char === "'") state = 'normal';
      if (state === 'double' && char === '"') state = 'normal';
      if (state === 'template') {
        if (char === '`' && templateExpressionDepth === 0) state = 'normal';
        else if (char === '{' && content[index - 1] === '$') templateExpressionDepth += 1;
        else if (char === '}' && templateExpressionDepth > 0) templateExpressionDepth -= 1;
      }
      if (state === 'regex') {
        if (char === '[') regexCharClass = true;
        else if (char === ']') regexCharClass = false;
        else if (char === '/' && !regexCharClass) state = 'normal';
      }
      continue;
    }

    if (char === '/' && next === '/') {
      result = result.slice(0, -1);
      state = 'line-comment';
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      result = result.slice(0, -1);
      state = 'block-comment';
      index += 1;
      continue;
    }
    if (char === "'") state = 'single';
    else if (char === '"') state = 'double';
    else if (char === '`') state = 'template';
    else if (char === '/' && isRegexLiteralStart(result.slice(0, -1))) {
      state = 'regex';
      regexCharClass = false;
    }
  }

  return result;
}

function isRegexLiteralStart(prefix) {
  const trimmed = prefix.trimEnd();
  return !trimmed || /(?:[=(:,!&|?{};\[\n]|\b(?:return|throw|case|delete|typeof|void|new|in|of|yield|await)\s*)$/.test(trimmed);
}

function findScriptClose(content, startIndex) {
  const lower = content.toLowerCase();
  let state = 'normal';
  let escaped = false;
  let templateExpressionDepth = 0;

  for (let index = startIndex; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];

    if (state === 'line-comment') {
      if (char === '\n') state = 'normal';
      continue;
    }
    if (state === 'block-comment') {
      if (char === '*' && next === '/') {
        index += 1;
        state = 'normal';
      }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (state === 'single' && char === "'") state = 'normal';
      else if (state === 'double' && char === '"') state = 'normal';
      else if (state === 'template') {
        if (char === '`' && templateExpressionDepth === 0) state = 'normal';
        else if (char === '{' && content[index - 1] === '$') templateExpressionDepth += 1;
        else if (char === '}' && templateExpressionDepth > 0) templateExpressionDepth -= 1;
      }
      continue;
    }

    if (lower.startsWith('</script>', index)) return index;
    if (char === '/' && next === '/') {
      state = 'line-comment';
      index += 1;
    } else if (char === '/' && next === '*') {
      state = 'block-comment';
      index += 1;
    } else if (char === "'") state = 'single';
    else if (char === '"') state = 'double';
    else if (char === '`') state = 'template';
  }

  return -1;
}

export function extractScriptContent(filePath, content) {
  if (!/\.(?:vue|svelte)$/.test(filePath)) {
    return content;
  }

  // Mask instead of extract: the returned string is the same length as `content`,
  // with every character outside a <script> body replaced by a space (newlines kept).
  // That keeps offsets mapped 1:1 to the original file, so line numbers computed
  // against this string are correct for the file on disk. Extracting and `join('\n')`ing
  // the bodies (the old approach) destroys that positional relationship.
  const masked = content.replace(/[^\n]/g, ' ').split('');
  let foundAny = false;
  const startTagPattern = /<script[^>]*>/gi;
  for (const match of content.matchAll(startTagPattern)) {
    const bodyStart = match.index + match[0].length;
    const bodyEnd = findScriptClose(content, bodyStart);
    if (bodyEnd !== -1) {
      foundAny = true;
      for (let i = bodyStart; i < bodyEnd; i += 1) {
        masked[i] = content[i];
      }
    }
  }
  if (!foundAny) return '';
  return masked.join('');
}


// Precompute the start offset of every line once per file, so `line` for a match
// can be found with a binary search instead of `content.slice(0, i).split('\n').length`
// (which is O(n) per symbol, O(n^2) across a large file).
function computeLineStarts(content) {
  const starts = [0];
  for (let index = 0; index < content.length; index += 1) {
    if (content[index] === '\n') {
      starts.push(index + 1);
    }
  }
  return starts;
}

function lineNumberForIndex(lineStarts, index) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lineStarts[mid] <= index) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low + 1;
}

// Display string only, not a parse: scan forward from the start of the matched line to the
// `)` that closes the parameter list, or to end-of-line when the line opens no paren. Depth
// is tracked rather than stopping at the first `)`, otherwise a default-valued parameter
// truncates mid-expression (`function f({ root = process.cwd() } = {})` would cut at the
// `)` of `process.cwd()`). The scan is capped at 400 chars so a malformed file cannot walk
// the whole buffer.
function computeSignature(content, lineStartIndex) {
  const boundedEnd = Math.min(content.length, lineStartIndex + 400);
  let sliceEnd = boundedEnd;
  let depth = 0;
  let sawOpenParen = false;
  for (let index = lineStartIndex; index < boundedEnd; index += 1) {
    const char = content[index];
    if (char === '(') {
      depth += 1;
      sawOpenParen = true;
    } else if (char === ')') {
      depth -= 1;
      if (sawOpenParen && depth <= 0) {
        sliceEnd = index + 1;
        break;
      }
    } else if (char === '\n' && !sawOpenParen) {
      sliceEnd = index;
      break;
    }
  }

  // Keep a trailing `=>` so an arrow function stays distinguishable from an ordinary
  // parenthesised expression. getFileOutline relies on that to filter outline noise.
  const arrowMatch = /^\s*=>/.exec(content.slice(sliceEnd, Math.min(content.length, sliceEnd + 8)));
  if (arrowMatch) {
    sliceEnd += arrowMatch[0].length;
  }

  const collapsed = content.slice(lineStartIndex, sliceEnd).replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 200) {
    return collapsed;
  }
  return `${collapsed.slice(0, 199)}…`;
}

// ── Non-JS languages (3.5.5): line/indent/brace based, no parser. Rows are { name, type, index, parent? }.
// Kinds follow the JS lane: exported/public top-level -> function|class, private -> local-*, members -> method,
// interface/enum/struct/trait/type aliases -> type.
const POLYGLOT_EXT = /\.(?:py|go|java|cs|php|rb|rs)$/i;
const POLY_MEMBER_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else', 'throw', 'using', 'lock', 'foreach', 'fixed', 'match', 'await', 'yield', 'do', 'try', 'sizeof', 'typeof', 'nameof', 'default', 'when', 'base', 'this']);
const POLY_MODS = '(?:(?:public|protected|private|internal|static|final|abstract|sealed|partial|readonly|virtual|override|async|extern|unsafe|new|synchronized|native|strictfp|default|open)\\s+)*';
const POLY_JAVA_TYPE_RE = new RegExp(`^[ \\t]*(?:@\\w+(?:\\([^)]*\\))?\\s+)*${POLY_MODS}(class|interface|enum|struct|record(?:\\s+(?:class|struct))?)\\s+([A-Za-z_]\\w*)`);
const POLY_JAVA_METHOD_RE = new RegExp(`^[ \\t]*(?:@\\w+(?:\\([^)]*\\))?\\s+)*(?:<[^>]+>\\s+)?(?:[\\w.<>\\[\\],?]+\\s+)*?([A-Za-z_]\\w*)[ \\t]*(?:<[^>()]*>[ \\t]*)?\\(`);
const POLY_PHP_TYPE_RE = /^[ \t]*(?:(?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+([A-Za-z_]\w*)/;
const POLY_PHP_FUNC_RE = /^[ \t]*(?:(?:public|protected|private|static|abstract|final)\s+)*function[ \t]+(?:&[ \t]*)?([A-Za-z_]\w*)/;
const POLY_RS_PUB = '(?:pub(?:\\([^)]*\\))?\\s+)?';
const POLY_RS_FN_RE = new RegExp(`^[ \\t]*(${POLY_RS_PUB})(?:(?:default|const|async|unsafe)\\s+)*(?:extern\\s+(?:"[^"]*"\\s+)?)?fn\\s+([A-Za-z_]\\w*)`);
const POLY_RS_TYPE_RE = new RegExp(`^[ \\t]*${POLY_RS_PUB}(struct|enum|union|type)\\s+([A-Za-z_]\\w*)`);
const POLY_RS_TRAIT_RE = new RegExp(`^[ \\t]*${POLY_RS_PUB}(?:unsafe\\s+)?trait\\s+([A-Za-z_]\\w*)`);
// Bounds against pathological input (regex stalls): files above 512 KB (the content-lane per-file cap) are not
// extracted, and any line over 2000 chars is blanked in place (offsets preserved) before the per-line patterns run.
const POLY_MAX_FILE_CHARS = 512 * 1024;
const POLY_MAX_LINE_CHARS = 2000;
// impl header -> implemented type name, without a backtracking pattern: skip a balanced <generics>, then the
// type after the first `for` (trait impl) or the first identifier (inherent impl).
function polyRsImplName(line) {
  const head = /^[ \t]*(?:unsafe[ \t]+)?impl\b/.exec(line);
  if (!head) return null;
  let rest = line.slice(head[0].length).replace(/^[ \t]+/, '');
  if (rest[0] === '<') {
    let depth = 0;
    let k = 0;
    for (; k < rest.length; k += 1) {
      if (rest[k] === '<') depth += 1;
      else if (rest[k] === '>' && (depth -= 1) === 0) break;
    }
    rest = rest.slice(k + 1);
  }
  const cut = rest.search(/[{]|[ \t]where\b/);
  const header = cut < 0 ? rest : rest.slice(0, cut);
  const forAt = header.search(/(?:^|[ \t])for[ \t]/);
  const target = forAt < 0 ? header : header.slice(forAt).replace(/^[ \t]*for[ \t]+/, '');
  return /^[ \t]*([A-Za-z_]\w*)/.exec(target)?.[1] ?? null;
}
const POLY_RS_MOD_RE = new RegExp(`^[ \\t]*${POLY_RS_PUB}mod\\s+([A-Za-z_]\\w*)`);

// Same-length copy with comments (and, per mode, string bodies) blanked, so offsets/lines stay valid.
// mode 0 = comments only, 1 = + "strings", 2 = + "strings" and 'chars'.
function maskCLike(content, mode) {
  const out = content.split('');
  const n = content.length;
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };
  let i = 0;
  while (i < n) {
    const c = content[i];
    const d = content[i + 1];
    if (c === '/' && d === '/') {
      let end = content.indexOf('\n', i);
      if (end < 0) end = n;
      blank(i, end);
      i = end;
    } else if (c === '/' && d === '*') {
      let end = content.indexOf('*/', i + 2);
      end = end < 0 ? n : end + 2;
      blank(i, end);
      i = end;
    } else if ((mode >= 1 && c === '"') || (mode >= 2 && c === "'")) {
      let k = i + 1;
      while (k < n && content[k] !== c && content[k] !== '\n') {
        if (content[k] === '\\') k += 1;
        k += 1;
      }
      blank(i + 1, Math.min(k, n));
      i = k + 1;
    } else {
      i += 1;
    }
  }
  return out.join('');
}

function extractIndentLanguageSymbols(filePath, content) {
  const isPy = /\.py$/i.test(filePath);
  const scopeRe = isPy ? /^([ \t]*)class[ \t]+([A-Za-z_]\w*)/ : /^([ \t]*)(?:module|class)[ \t]+([A-Z][\w:]*)/;
  const defRe = isPy ? /^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)/ : /^([ \t]*)def[ \t]+(?:[A-Za-z_]\w*\.)?([A-Za-z_]\w*[?!=]?)/;
  const rows = [];
  const stack = [];
  let docQuote = null;
  let offset = 0;
  for (const line of content.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    const startedInDoc = docQuote !== null;
    if (isPy) {
      for (const quote of ['"""', "'''"]) {
        const count = line.split(quote).length - 1;
        if (count % 2 === 1) docQuote = docQuote === quote ? null : (docQuote ?? quote);
      }
      if (startedInDoc) continue;
    }
    const scope = scopeRe.exec(line);
    const def = scope ? null : defRe.exec(line);
    const m = scope ?? def;
    if (!m) continue;
    const indent = m[1].length;
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const top = stack[stack.length - 1];
    const name = m[2];
    const index = lineStart + indent;
    if (scope) {
      if (!top || top.kind === 'scope') {
        rows.push({ name, type: isPy && name.startsWith('_') ? 'local-class' : 'class', index, parent: top?.name });
      }
      stack.push({ indent, kind: 'scope', name });
    } else {
      if (!top) {
        rows.push({ name, type: isPy && name.startsWith('_') ? 'local-function' : 'function', index });
      } else if (top.kind === 'scope') {
        rows.push({ name, type: 'method', index, parent: top.name });
      }
      stack.push({ indent, kind: 'def', name });
    }
  }
  return rows;
}

function extractGoSymbols(content) {
  const text = maskCLike(content, 0);
  const rows = [];
  for (const m of text.matchAll(/^type[ \t]+([A-Za-z_]\w*)/gm)) {
    rows.push({ name: m[1], type: 'type', index: m.index });
  }
  for (const m of text.matchAll(/^func[ \t]+([A-Za-z_]\w*)[ \t]*[[(]/gm)) {
    rows.push({ name: m[1], type: /^[A-Z]/.test(m[1]) ? 'function' : 'local-function', index: m.index });
  }
  for (const m of text.matchAll(/^func[ \t]*\([ \t]*(?:[A-Za-z_]\w*[ \t]+)?(?:\*[ \t]*)?([A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]*\)[ \t]*([A-Za-z_]\w*)/gm)) {
    rows.push({ name: m[2], type: 'method', index: m.index, parent: m[1] });
  }
  return rows;
}

// Java, C#, PHP and Rust: depth-tracked on a comment/string-masked copy. A container
// (class, trait, impl, mod ...) owns the lines exactly one brace level below its declaration.
function extractBraceLanguageSymbols(filePath, content) {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  const text = maskCLike(content, ext === 'rs' ? 1 : 2);
  const rows = [];
  const stack = [];
  let depth = 0;
  let offset = 0;
  for (const line of text.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    while (stack.length > 0 && stack[stack.length - 1].opened && depth <= stack[stack.length - 1].depth) stack.pop();
    const top = stack[stack.length - 1];
    const atMember = top ? depth === top.depth + 1 : false;
    const index = lineStart + Math.max(0, line.search(/\S/));
    const pushContainer = (kind, name) => {
      if (line.includes(';') && !line.includes('{')) return;
      stack.push({ kind, name, depth, opened: false });
    };

    if (ext === 'java' || ext === 'cs') {
      const typeMatch = POLY_JAVA_TYPE_RE.exec(line);
      if (typeMatch) {
        const kind = typeMatch[1].split(/\s/)[0];
        rows.push({ name: typeMatch[2], type: kind === 'class' ? 'class' : 'type', index, parent: top?.name });
        pushContainer(kind, typeMatch[2]);
      } else if (atMember) {
        const m = POLY_JAVA_METHOD_RE.exec(line);
        if (m && !POLY_MEMBER_SKIP.has(m[1]) && !(top.kind === 'enum' && /^[A-Z0-9_]+$/.test(m[1]))) {
          rows.push({ name: m[1], type: 'method', index, parent: top.name });
        }
      }
    } else if (ext === 'php') {
      const typeMatch = POLY_PHP_TYPE_RE.exec(line);
      const fn = typeMatch ? null : POLY_PHP_FUNC_RE.exec(line);
      if (typeMatch) {
        rows.push({ name: typeMatch[2], type: typeMatch[1] === 'class' ? 'class' : 'type', index, parent: top?.name });
        pushContainer(typeMatch[1], typeMatch[2]);
      } else if (fn && !top) {
        rows.push({ name: fn[1], type: 'function', index });
      } else if (fn && atMember) {
        rows.push({ name: fn[1], type: 'method', index, parent: top.name });
      }
    } else {
      const fn = POLY_RS_FN_RE.exec(line);
      const trait = fn ? null : POLY_RS_TRAIT_RE.exec(line);
      const impl = fn || trait ? null : polyRsImplName(line);
      const mod = fn || trait || impl ? null : POLY_RS_MOD_RE.exec(line);
      const typeMatch = fn || trait || impl || mod ? null : POLY_RS_TYPE_RE.exec(line);
      const atModuleLevel = top ? top.kind === 'mod' && atMember : depth === 0;
      if (fn) {
        const container = top && (top.kind === 'impl' || top.kind === 'trait');
        if (container && atMember) {
          rows.push({ name: fn[2], type: 'method', index, parent: top.name });
        } else if (atModuleLevel) {
          rows.push({ name: fn[2], type: fn[1].trim() ? 'function' : 'local-function', index });
        }
      } else if (trait) {
        if (atModuleLevel) rows.push({ name: trait[1], type: 'type', index });
        pushContainer('trait', trait[1]);
      } else if (impl) {
        pushContainer('impl', impl);
      } else if (mod) {
        pushContainer('mod', mod[1]);
      } else if (typeMatch && atModuleLevel) {
        rows.push({ name: typeMatch[2], type: 'type', index });
      }
    }

    let maxDepth = depth;
    for (let k = 0; k < line.length; k += 1) {
      if (line[k] === '{') {
        depth += 1;
        if (depth > maxDepth) maxDepth = depth;
      } else if (line[k] === '}' && depth > 0) {
        depth -= 1;
      }
    }
    for (const entry of stack) {
      if (!entry.opened && maxDepth > entry.depth) entry.opened = true;
    }
  }
  return rows;
}

function extractPolyglotSymbols(filePath, rawContent) {
  if (rawContent.length > POLY_MAX_FILE_CHARS) return [];
  const parts = rawContent.split('\n');
  const content = parts.some((l) => l.length > POLY_MAX_LINE_CHARS)
    ? parts.map((l) => (l.length > POLY_MAX_LINE_CHARS ? ' '.repeat(l.length) : l)).join('\n')
    : rawContent;
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  let rows;
  if (ext === 'py' || ext === 'rb') rows = extractIndentLanguageSymbols(filePath, content);
  else if (ext === 'go') rows = extractGoSymbols(content);
  else rows = extractBraceLanguageSymbols(filePath, content);
  const seen = new Set();
  return rows.filter((row) => {
    const key = `${row.type}:${row.name}:${row.parent ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// `const x = (` also opens plain parenthesised expressions (`const n = (a ?? 0)`), so only a
// parameter list whose closing paren is followed by `=>` (optionally after a return type) is a function.
function findParenArrowDeclarations(content) {
  const found = [];
  for (const match of content.matchAll(/(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(/g)) {
    const open = match.index + match[0].length - 1;
    const limit = Math.min(content.length, open + 2000);
    let depth = 0;
    let close = -1;
    for (let i = open; i < limit; i += 1) {
      if (content[i] === '(') depth += 1;
      else if (content[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    if (close >= 0 && /^\s*(?::\s*[^;\n{}=]*?(?:=>\s*[^;\n{}=]*?)?)?=>/.test(content.slice(close + 1, close + 201))) {
      found.push({ name: match[1], index: match.index });
    }
  }
  return found;
}

const CLASS_METHOD_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with', 'constructor', 'super']);

export function extractSymbols(filePath, content) {
  const symbols = [];
  const lineStarts = computeLineStarts(content);
  const addSymbol = (name, type, matchIndex = null, extra = null) => {
    if (!name) {
      return;
    }
    if (matchIndex === null) {
      symbols.push({ name, type, filePath, line: null, signature: null });
      return;
    }
    const line = lineNumberForIndex(lineStarts, matchIndex);
    const signature = computeSignature(content, lineStarts[line - 1]);
    symbols.push(extra ? { name, type, filePath, line, signature, ...extra } : { name, type, filePath, line, signature });
  };
  const addMatches = (regex, type, groupIndex = 1) => {
    for (const match of content.matchAll(regex)) {
      const symbolName = match[groupIndex];
      if (!symbolName) {
        continue;
      }
      addSymbol(symbolName, type, match.index);
    }
  };

  if (POLYGLOT_EXT.test(filePath)) {
    for (const row of extractPolyglotSymbols(filePath, content)) {
      addSymbol(row.name, row.type, row.index, row.parent ? { parent: row.parent } : null);
    }
    return symbols;
  }

  if (filePath.endsWith('.sql')) {
    // Capture the object name, skipping an optional schema qualifier (qas.fn_rpt_billing → fn_rpt_billing).
    const sqlIdent = '(?:(?:["`]?[A-Za-z_][A-Za-z0-9_$]*["`]?)\\s*\\.\\s*)?["`]?([A-Za-z_][A-Za-z0-9_$]*)["`]?';
    addMatches(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'table');
    addMatches(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'view');
    addMatches(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'function');
    addMatches(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?PROCEDURE\\s+${sqlIdent}`, 'gi'), 'procedure');
    addMatches(new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'index');
    addMatches(new RegExp(`CREATE\\s+(?:TYPE|DOMAIN|SEQUENCE|MATERIALIZED\\s+VIEW)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'type');
    addMatches(new RegExp(`ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'table');

    // Column-level symbols: CREATE TABLE bodies (with parent + schema kept so
    // same-named columns in different schemas/tables stay distinct) and view
    // output aliases (`expr AS alias`).
    const sqlObjects = findSqlObjects(content);
    for (const [objectIndex, sqlObject] of sqlObjects.entries()) {
      if (sqlObject.type === 'table') {
        for (const column of extractSqlTableColumns(content, sqlObject)) {
          addSymbol(column.name, 'column', column.matchIndex, { parent: sqlObject.name, schema: sqlObject.schema });
        }
      }
      if (sqlObject.type === 'view') {
        const bodyEnd = objectIndex + 1 < sqlObjects.length ? sqlObjects[objectIndex + 1].matchIndex : content.length;
        for (const alias of extractSqlViewAliases(content.slice(sqlObject.matchIndex, Math.min(bodyEnd, sqlObject.matchIndex + 20000)))) {
          addSymbol(alias.name, 'column', sqlObject.matchIndex + alias.matchIndex, { parent: sqlObject.name, schema: sqlObject.schema });
        }
      }
    }

    return dedupeBy(symbols, (item) => `${item.filePath}:${item.type}:${item.name}:${item.parent ?? ''}:${item.schema ?? ''}`);
  }

  addMatches(/export\s+(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/g, 'function');
  addMatches(/export\s+(?:(?:abstract|declare)\s+)*class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'class');
  for (const decl of findParenArrowDeclarations(content)) {
    addSymbol(decl.name, 'callable', decl.index);
  }
  addMatches(/(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?[A-Za-z_$][A-Za-z0-9_$]*\s*=>/g, 'callable');
  addMatches(/export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'default-function');
  addMatches(/export\s+default\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'default-class');
  addMatches(/export\s+default\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:;|\n|$)/g, 'default-reference');
  addMatches(/defineOptions\(\s*\{[\s\S]*?name\s*:\s*['"]([^'"]+)['"]/g, 'component-name');
  addMatches(/defineComponent\(\s*\{[\s\S]*?name\s*:\s*['"]([^'"]+)['"]/g, 'component-name');
  addMatches(/export\s+default\s*\{[\s\S]*?name\s*:\s*['"]([^'"]+)['"]/g, 'component-name');

  // Unexported declarations (3.5.4). Line-anchored, so `export function` / `export class`
  // (indexed above as exported) never double-count. Local types rank below exported ones.
  addMatches(/^[ \t]*(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*[(<]/gm, 'local-function');
  addMatches(/^[ \t]*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?function\b/gm, 'callable');
  addMatches(/^[ \t]*(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm, 'local-class');
  if (/\.(?:ts|tsx|mts|cts|vue|svelte)$/.test(filePath)) {
    addMatches(/^[ \t]*(?:export\s+)?(?:declare\s+)?(?:const\s+)?(?:interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm, 'type');
    addMatches(/^[ \t]*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^=\n]*>)?\s*=/gm, 'type');
  }
  // Class methods: indented `name(args) {` lines inside a balanced class body.
  for (const classMatch of content.matchAll(/(?:^|[^\w$.])class\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s+extends\s+[\w$.]+(?:\([^)]*\))?)?\s*\{/g)) {
    const bodyStart = classMatch.index + classMatch[0].length;
    const classBody = sliceBalancedBlock(content, bodyStart);
    if (!classBody) {
      continue;
    }
    for (const methodMatch of classBody.matchAll(/^[ \t]+(?:(?:static|async|get|set)\s+)*\*?\s*(#?[A-Za-z_$][A-Za-z0-9_$]*)\s*\([^()]*\)\s*\{/gm)) {
      if (CLASS_METHOD_SKIP.has(methodMatch[1])) {
        continue;
      }
      addSymbol(methodMatch[1], 'method', bodyStart + methodMatch.index + methodMatch[0].indexOf(methodMatch[1]));
    }
  }

  // Global-registered frontend functions: reachable from anywhere without an
  // import edge, so impact analysis must treat them as verified dependencies.
  addMatches(/\b(?:window|globalThis|global)\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
  addMatches(/\b(?:window|globalThis|global)\s*\[\s*['"]([^'"]+)['"]\s*\]\s*=/g, 'global');
  addMatches(/\b(?:app|vueApp)\s*\.\s*config\s*\.\s*globalProperties\s*\.\s*(\$?[A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
  addMatches(/\bVue\s*\.\s*prototype\s*\.\s*(\$?[A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
  addMatches(/\b(?:app|vueApp)\s*\.\s*provide\s*\(\s*['"]([^'"]+)['"]/g, 'global');
  addMatches(/\b(?:Vue|app|vueApp)\s*\.\s*component\s*\(\s*['"]([^'"]+)['"]/g, 'global');

  // Vue options-API methods: `methods: { submit() {...}, validate: () => ... }`.
  // Names inside the balanced `methods` block only — body-level matches keep
  // their real file line through the absolute-index offset.
  for (const methodsMatch of content.matchAll(/\bmethods\s*:\s*\{/g)) {
    const methodsBody = sliceBalancedBlock(content, methodsMatch.index + methodsMatch[0].length);
    if (!methodsBody) {
      continue;
    }
    const methodsStart = methodsMatch.index + methodsMatch[0].length;
    for (const methodMatch of methodsBody.matchAll(/(?:^|[,{\n]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*\((?:[^()]|\([^)]*\))*\)\s*\{/g)) {
      addSymbol(methodMatch[1], 'method', methodsStart + methodMatch.index + methodMatch[0].indexOf(methodMatch[1]));
    }
    for (const methodMatch of methodsBody.matchAll(/(?:^|[,{]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][A-Za-z0-9_$]*\s*=>)/g)) {
      addSymbol(methodMatch[1], 'method', methodsStart + methodMatch.index + methodMatch[0].indexOf(methodMatch[1]));
    }
  }

  if (/\bexport\s+default\b/.test(content)) {
    addSymbol('default', 'default-export');
  }

  for (const match of content.matchAll(/export\s*\{([^}]+)\}/g)) {
    const block = match[1] ?? '';
    const candidates = block.split(',').map((part) => part.trim()).filter(Boolean);
    for (const candidate of candidates) {
      const aliasMatch = candidate.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/);
      if (!aliasMatch) {
        continue;
      }
      addSymbol(aliasMatch[2] ?? aliasMatch[1], 'named-export', match.index);
    }
  }

  return dedupeBy(symbols, (item) => `${item.filePath}:${item.type}:${item.name}:${item.parent ?? ''}:${item.schema ?? ''}`);
}

// Locates every CREATE <object> statement with its schema qualifier (or null)
// so same-named objects in different schemas stay distinct records. Used for
// column extraction and SQL reference segmentation.
function findSqlObjects(content) {
  const sqlQualifiedIdent = '(?:(["`]?[A-Za-z_][A-Za-z0-9_$]*["`]?)\\s*\\.\\s*)?["`]?([A-Za-z_][A-Za-z0-9_$]*)["`]?';
  const patterns = [
    ['table', `CREATE\\s+(?:OR\\s+REPLACE\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['view', `CREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['function', `CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['procedure', `CREATE\\s+(?:OR\\s+REPLACE\\s+)?PROCEDURE\\s+${sqlQualifiedIdent}`],
    ['type', `CREATE\\s+(?:TYPE|DOMAIN|SEQUENCE)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
  ];
  const objects = [];
  for (const [type, pattern] of patterns) {
    for (const match of content.matchAll(new RegExp(pattern, 'gi'))) {
      if (!match[2]) {
        continue;
      }
      objects.push({
        type,
        name: match[2],
        schema: match[1] ? match[1].replace(/["`]/g, '') : null,
        matchIndex: match.index,
      });
    }
  }
  return objects.sort((a, b) => a.matchIndex - b.matchIndex);
}

const SQL_COLUMN_CONSTRAINT_KEYWORDS = new Set([
  'primary', 'foreign', 'unique', 'check', 'constraint', 'key', 'index', 'exclude', 'like', 'period',
]);

// Slices a CREATE TABLE body's balanced paren list and emits one row per
// top-level column definition (constraint rows are skipped).
function extractSqlTableColumns(content, sqlObject) {
  const headerPattern = new RegExp(
    `CREATE\\s+(?:OR\\s+REPLACE\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:(?:["\`]?[A-Za-z_][A-Za-z0-9_$]*["\`]?)\\s*\\.\\s*)?["\`]?${escapeRegExp(sqlObject.name)}["\`]?`,
    'gi',
  );
  headerPattern.lastIndex = sqlObject.matchIndex;
  const headerMatch = headerPattern.exec(content);
  if (!headerMatch) {
    return [];
  }
  const openParenSearchEnd = Math.min(content.length, headerMatch.index + headerMatch[0].length + 500);
  const openParen = content.slice(headerMatch.index + headerMatch[0].length - 1, openParenSearchEnd).indexOf('(');
  if (openParen === -1) {
    return [];
  }
  const openParenAbsolute = headerMatch.index + headerMatch[0].length - 1 + openParen;

  let depth = 0;
  let closeParen = -1;
  for (let index = openParenAbsolute; index < content.length; index += 1) {
    if (content[index] === '(') {
      depth += 1;
    } else if (content[index] === ')') {
      depth -= 1;
      if (depth === 0) {
        closeParen = index;
        break;
      }
    }
  }
  if (closeParen === -1) {
    return [];
  }

  const body = content.slice(openParenAbsolute + 1, closeParen);
  const columns = [];
  let topLevelDepth = 0;
  let segmentStart = 0;
  const segments = [];
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === '(') {
      topLevelDepth += 1;
    } else if (char === ')') {
      topLevelDepth -= 1;
    } else if (char === ',' && topLevelDepth === 0) {
      segments.push(body.slice(segmentStart, index));
      segmentStart = index + 1;
    }
  }
  segments.push(body.slice(segmentStart));

  let offset = openParenAbsolute + 1;
  for (const segment of segments) {
    const columnMatch = segment.match(/^\s*["`]?([A-Za-z_][A-Za-z0-9_$]*)["`]?/);
    const columnName = columnMatch?.[1];
    if (columnName && !SQL_COLUMN_CONSTRAINT_KEYWORDS.has(columnName.toLowerCase())) {
      columns.push({ name: columnName, matchIndex: offset + columnMatch[0].indexOf(columnMatch[1]) });
    }
    offset += segment.length + 1;
  }
  return columns;
}

// Output aliases inside a CREATE VIEW body segment: `expr AS alias` where the
// alias is followed by a column-list boundary.
function extractSqlViewAliases(viewSegment) {
  const aliases = [];
  for (const match of viewSegment.matchAll(/\bAS\s+["`]?([A-Za-z_][A-Za-z0-9_$]*)["`]?\s*(?=\s*(?:,|FROM|WHERE|;|\n|$))/gi)) {
    aliases.push({ name: match[1], matchIndex: match.index + match[0].indexOf(match[1]) });
  }
  return aliases;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Plain-script files are parsed from their raw content, so one native batch can
// read + comment-strip them for the import extractor. .vue/.svelte are masked by
// extractScriptContent first (different input) and stay on the JS path, as does
// any file native does not answer for.
const NATIVE_STRIP_MAX_BYTES = 8 * 1024 * 1024;
async function prepareNativeStrips(absoluteRoot, filePaths) {
  const plain = filePaths.filter((filePath) => !/\.(?:vue|svelte)$/.test(filePath));
  return (await nativeStripFiles(absoluteRoot, plain, { maxBytes: NATIVE_STRIP_MAX_BYTES })) ?? new Map();
}

function extractImports(filePath, content, preStripped = null) {
  const stripped = preStripped ?? stripCommentsStringAware(content);
  const imports = [];

  for (const match of stripped.matchAll(/(?:^|[;\n])\s*import\s*(?:[^'";]+?\s*from\s*)?['"]([^'"]+)['"]/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'import',
    });
  }

  for (const match of stripped.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'dynamic-import',
    });
  }

  for (const match of stripped.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'require',
    });
  }

  for (const match of stripped.matchAll(/(?:^|[;\n])\s*export\s+(?:type\s+)?\{[^}]+\}\s*from\s*['"]([^'"]+)['"]/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 're-export',
    });
  }

  for (const match of stripped.matchAll(/(?:^|[;\n])\s*export\s+\*(?:\s+as\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*from\s*['"]([^'"]+)['"]/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 're-export-all',
    });
  }

  return imports;
}

function extractSupplementalImports(filePath, content) {
  if (!filePath.endsWith('.vue')) {
    return [];
  }

  const imports = [];
  for (const match of content.matchAll(/<style\b[^>]*\bsrc=['"]([^'"]+)['"][^>]*>/gi)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'style-src',
    });
  }

  return imports;
}

function extractFunctionBlocks(content) {
  const blocks = [];

  for (const match of content.matchAll(/export\s+(async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    blocks.push({ symbol: match[2], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    const prefix = content.slice(Math.max(0, match.index - 16), match.index);
    if (/export\s+$/.test(prefix)) {
      continue;
    }
    blocks.push({ symbol: match[1], exported: false, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
    blocks.push({ symbol: match[1], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of content.matchAll(/const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
    const prefix = content.slice(Math.max(0, match.index - 16), match.index);
    if (/export\s+$/.test(prefix)) {
      continue;
    }
    blocks.push({ symbol: match[1], exported: false, bodyStart: match.index + match[0].length });
  }

  return blocks
    .map((block) => ({ ...block, body: sliceBalancedBlock(content, block.bodyStart) }))
    .filter((block) => block.body);
}

function sliceBalancedBlock(content, startIndex) {
  let depth = 1;
  let state = 'normal';
  let escaped = false;
  let templateExpressionDepth = 0;

  for (let index = startIndex; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];

    if (state === 'line-comment') {
      if (char === '\n') state = 'normal';
      continue;
    }
    if (state === 'block-comment') {
      if (char === '*' && next === '/') {
        index += 1;
        state = 'normal';
      }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (state === 'single' && char === "'") state = 'normal';
      else if (state === 'double' && char === '"') state = 'normal';
      else if (state === 'template') {
        if (char === '`' && templateExpressionDepth === 0) state = 'normal';
        else if (char === '{' && content[index - 1] === '$') templateExpressionDepth += 1;
        else if (char === '}' && templateExpressionDepth > 0) templateExpressionDepth -= 1;
      }
      continue;
    }

    if (char === '/' && next === '/') {
      state = 'line-comment';
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      state = 'block-comment';
      index += 1;
      continue;
    }
    if (char === "'") {
      state = 'single';
      continue;
    }
    if (char === '"') {
      state = 'double';
      continue;
    }
    if (char === '`') {
      state = 'template';
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth === 0) return content.slice(startIndex, index);
  }

  return '';
}

// SQL keywords that appear before `(` in procedural/plain SQL but are not
// object references (SELECT count(, IF(, CAST(...) — plus common column type
// names, since `VARCHAR(20)` in a table body is a type, not a call.
const SQL_CALL_KEYWORDS = new Set([
  'select', 'from', 'where', 'and', 'or', 'not', 'case', 'when', 'then', 'else',
  'end', 'join', 'inner', 'left', 'right', 'outer', 'full', 'cross', 'on',
  'group', 'order', 'by', 'having', 'limit', 'offset', 'union', 'all',
  'distinct', 'as', 'insert', 'into', 'values', 'update', 'set', 'delete',
  'create', 'table', 'view', 'function', 'procedure', 'index', 'alter', 'drop',
  'if', 'exists', 'begin', 'commit', 'rollback', 'return', 'declare', 'exec',
  'execute', 'call', 'with', 'cast', 'coalesce', 'nullif', 'extract', 'primary',
  'foreign', 'references', 'key', 'constraint', 'default', 'unique', 'check',
  'asc', 'desc', 'is', 'in', 'like', 'between', 'null', 'true', 'false',
  'interval', 'date', 'using', 'natural', 'returns', 'language', 'temporary',
  'varchar', 'char', 'nvarchar', 'nchar', 'int', 'integer', 'bigint', 'smallint',
  'tinyint', 'text', 'boolean', 'bool', 'datetime', 'timestamp', 'timestamptz',
  'decimal', 'numeric', 'float', 'double', 'real', 'json', 'jsonb', 'uuid',
  'serial', 'bigserial', 'blob', 'bytea', 'bit', 'money', 'xml', 'enum',
  'count', 'sum', 'avg', 'min', 'max', 'round', 'upper', 'lower', 'trim',
  'length', 'concat', 'substring', 'replace', 'abs', 'ceil', 'floor', 'now',
  'current_timestamp', 'current_date', 'year', 'month', 'day', 'hour', 'minute',
  'second', 'convert', 'try_cast', 'iif', 'stuff', 'format', 'getdate',
]);

// SQL reference extraction: one calls-record per created object whose segment
// (its statement through the next CREATE) lists the SQL objects it touches —
// FROM/JOIN targets, EXEC targets, and `name(` function calls. This is the
// dependency edge impact analysis uses to surface dependent views/functions.
function extractSqlFunctionCalls(filePath, content) {
  const objects = findSqlObjects(content);
  if (objects.length === 0) {
    return [];
  }
  const stripped = content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '');

  const records = [];
  for (const [objectIndex, sqlObject] of objects.entries()) {
    const bodyEnd = objectIndex + 1 < objects.length ? objects[objectIndex + 1].matchIndex : content.length;
    const segment = stripped.slice(sqlObject.matchIndex, Math.min(bodyEnd, sqlObject.matchIndex + 20000));

    const calls = [];
    const addCall = (rawName) => {
      if (!rawName) {
        return;
      }
      const bareName = rawName.split('.').pop().replace(/["`]/g, '');
      if (!bareName || bareName.toLowerCase() === sqlObject.name.toLowerCase()) {
        return;
      }
      if (SQL_CALL_KEYWORDS.has(bareName.toLowerCase())) {
        return;
      }
      if (!calls.includes(bareName)) {
        calls.push(bareName);
      }
    };

    for (const match of segment.matchAll(/\b(?:FROM|JOIN)\s+["`]?([A-Za-z_][A-Za-z0-9_$]*(?:\s*\.\s*["`]?[A-Za-z_][A-Za-z0-9_$]*)?)/gi)) {
      addCall(match[1]);
    }
    for (const match of segment.matchAll(/\bEXEC(?:UTE)?\s+(?:@\w+\s*=\s*)?["`]?([A-Za-z_][A-Za-z0-9_$]*)/gi)) {
      addCall(match[1]);
    }
    for (const match of segment.matchAll(/\b([A-Za-z_][A-Za-z0-9_$]*)\s*\(/g)) {
      addCall(match[1]);
    }

    records.push({
      filePath,
      symbol: sqlObject.name,
      exported: true,
      calls,
    });
  }
  return records;
}

function extractFunctionCalls(filePath, content) {
  if (filePath.endsWith('.sql')) {
    return extractSqlFunctionCalls(filePath, content);
  }
  return extractFunctionBlocks(content).map((block) => {
    const calls = [];
    for (const match of block.body.matchAll(/(?:\b|\.)([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) {
      const name = match[1];
      if (!name || CALL_IGNORE_WORDS.has(name)) {
        continue;
      }
      if (!calls.includes(name)) {
        calls.push(name);
      }
    }
    return {
      filePath,
      symbol: block.symbol,
      exported: block.exported,
      calls,
    };
  });
}

function buildTestsMap(fileRecords) {
  const testFiles = fileRecords.filter((file) => isLikelyTestFilePath(file.filePath));
  const sourceFiles = fileRecords.filter((file) => CODE_EXTENSIONS.has(file.ext) && !isLikelyTestFilePath(file.filePath));

  return sourceFiles.map((sourceFile) => {
    const matches = testFiles
      .map((testFile) => ({
        filePath: testFile.filePath,
        score: scoreTestMatch(sourceFile.filePath, testFile.filePath),
      }))
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
      .map((match) => match.filePath)
      .slice(0, 10);

    return {
      sourceFile: sourceFile.filePath,
      tests: matches,
    };
  });
}

async function buildHotspots(rootDir, bugIndexSnapshot = null) {
  const snapshot = bugIndexSnapshot ?? await readBugIndexSnapshot(rootDir);
  if (!snapshot.exists) {
    return [];
  }
  const bugIndexPath = path.join(rootDir, 'docs', 'BUG_INDEX.md');
  let content;
  try {
    content = await fs.readFile(bugIndexPath, 'utf8');
  } catch {
    return [];
  }

  const scores = new Map();
  const filePattern = /([A-Za-z0-9_@()[\].-]+(?:\/[A-Za-z0-9_@()[\].-]+)+\.(?:tsx|jsx|ts|js|mjs|cjs|vue))/g;

  for (const match of content.matchAll(filePattern)) {
    const filePath = match[1];
    scores.set(filePath, (scores.get(filePath) ?? 0) + 1);
  }

  return [...scores.entries()]
    .map(([filePath, count]) => ({ filePath, count }))
    .sort((a, b) => b.count - a.count || a.filePath.localeCompare(b.filePath));
}

async function readBugIndexSnapshot(rootDir) {
  const bugIndexPath = path.join(rootDir, 'docs', 'BUG_INDEX.md');

  try {
    const stat = await fs.stat(bugIndexPath);
    return {
      exists: true,
      mtimeMs: Math.floor(stat.mtimeMs),
      size: stat.size,
    };
  } catch {
    return { exists: false };
  }
}

function areBugIndexSnapshotsEqual(previousSnapshot, nextSnapshot) {
  if (!previousSnapshot || !nextSnapshot) {
    return false;
  }

  if (previousSnapshot.exists !== nextSnapshot.exists) {
    return false;
  }

  if (!previousSnapshot.exists) {
    return true;
  }

  return previousSnapshot.mtimeMs === nextSnapshot.mtimeMs
    && previousSnapshot.size === nextSnapshot.size;
}

/*
 * File discovery is the whole project, always — never a fixed list of "source"
 * directory names.
 *
 * The old rule scanned `src|tests|test|specs|spec|__tests__|manifests` and only
 * fell back to the project root when NONE of them existed. Partial matches were
 * the trap: a repo with a top-level `tests/` but its code in `packages/` indexed
 * `tests/` and silently nothing else. UKit's own repo hit exactly that — `src`,
 * `tests` and `manifests` all exist, so `template_project/` (the entire shipped payload)
 * was never indexed, and three releases shipped features that were dead on
 * arrival because the index kept pointing at `src/` and the hand-maintained
 * `.claude/` dev mirror instead.
 *
 * Scope now comes from the project's OWN ignore rules rather than a guess about
 * its layout: git lists tracked files plus untracked-not-ignored ones. That is
 * self-tuning per project and needs no configuration — end users still only run
 * `ukit install`. It also removes noise the name-based walk cannot see: build
 * output a project gitignores, and `.claude/`/`.ukit/`, which `ensureGitignore`
 * writes into every installed project, so UKit's own scaffolding stops competing
 * with the user's real code in query results.
 *
 * Non-git projects fall back to walking the root with the same exclusion rules.
 */
/**
 * Discover project files under ONE top-level wall-clock deadline.
 *
 * @param {string} rootDir - project root.
 * @param {{ signal?: AbortSignal|null, deadlineMs?: number }} [options]
 *   `deadlineMs` is a single ceiling divided across both git enumerations and
 *   the non-git fallback walk — not a per-call timeout. `signal` cancels early
 *   and surfaces through the same typed error. A non-positive or non-finite
 *   `deadlineMs` means "no budget": discovery throws immediately.
 * @returns {Promise<Array<{absolutePath: string, mtimeMs: number, size: number, sha256: string|null}>>}
 * @throws {IndexDiscoveryTimeoutError} when the deadline expires or `signal` aborts.
 */
export async function discoverProjectFiles(rootDir, { signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  const budget = createDiscoveryBudget({ signal, deadlineMs });
  assertDiscoveryAlive(budget, 'start');
  const nativeFiles = await discoverWithNativeBackend(rootDir, budget);
  if (nativeFiles) {
    return nativeFiles;
  }
  const files = (await collectGitTrackedFiles(rootDir, budget)) ?? (await collectFiles([rootDir], budget));
  // Hash in one native batch when the backend reports `hash`; any file it does
  // not answer authoritatively (or any failure) uses the streamed JS reference.
  const relOf = (entry) => path.relative(rootDir, entry.absolutePath).split(path.sep).join('/');
  const nativeHashes = await nativeHashFiles(path.resolve(rootDir), files.map(relOf), {
    maxBytes: MAX_CONTENT_HASH_BYTES,
    timeoutMs: Math.max(1, Math.ceil(remainingDiscoveryMs(budget))),
    signal: budget.signal,
  });
  return mapLimit(files, INDEX_IO_CONCURRENCY, async (entry) => {
    const rel = relOf(entry);
    return {
      ...entry,
      sha256: nativeHashes?.has(rel) ? nativeHashes.get(rel) : await hashFileContent(entry.absolutePath, entry.size, budget),
    };
  }, budget.signal, 'hash');
}

async function discoverWithNativeBackend(rootDir, budget) {
  const remainingMs = Math.max(1, Math.ceil(remainingDiscoveryMs(budget)));
  const result = await runNativeOp('discover', {
    root: path.resolve(rootDir),
    extensions: [...DISCOVERED_EXTENSIONS],
    excludedDirs: [...EXCLUDED_DIR_NAMES],
    deadlineMs: remainingMs,
    maxHashBytes: MAX_CONTENT_HASH_BYTES,
  }, { timeoutMs: remainingMs, signal: budget.signal });
  if (!result.ok) {
    if (result.reason === 'timeout' || result.reason === 'aborted') {
      throw new IndexDiscoveryTimeoutError({
        deadlineMs: budget.deadlineMs,
        phase: 'native-discover',
        elapsedMs: Date.now() - budget.startedAt,
        aborted: result.reason === 'aborted',
      });
    }
    return null; // backend unusable: same records from the JS path
  }
  const files = Array.isArray(result.value?.files) ? result.value.files : null;
  if (!files) return null;
  return files.map((file) => ({
    absolutePath: path.join(rootDir, file.path),
    mtimeMs: Number(file.mtimeMs),
    size: Number(file.size),
    sha256: typeof file.sha256 === 'string' ? file.sha256 : null,
  }));
}

/** sha256 hex of a file's bytes, or null when it is over the cap or unreadable. */
export async function hashFileContent(absolutePath, size = null, budget = null) {
  if (Number.isFinite(size) && size > MAX_CONTENT_HASH_BYTES) return null;
  try {
    // Streamed (not fs.readFile): bounded memory, and hashing is not a parse read.
    const read = () => new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      let total = 0;
      const stream = createReadStream(absolutePath);
      stream.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_CONTENT_HASH_BYTES) { stream.destroy(); resolve(null); return; }
        hash.update(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
    return budget ? await resolveDiscoveryOperation(read, budget, 'hash') : await read();
  } catch (error) {
    if (error instanceof IndexDiscoveryTimeoutError) throw error;
    return null;
  }
}

function createDiscoveryBudget({ signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  const effectiveDeadlineMs = Number.isFinite(deadlineMs) && deadlineMs > 0 ? deadlineMs : 0;
  const startedAt = Date.now();
  return {
    signal,
    deadlineMs: effectiveDeadlineMs,
    startedAt,
    deadline: startedAt + effectiveDeadlineMs,
  };
}

function assertDiscoveryAlive({ signal, deadlineMs, deadline, startedAt }, phase) {
  const elapsedMs = Date.now() - startedAt;
  if (signal?.aborted) {
    throw new IndexDiscoveryTimeoutError({ deadlineMs, phase, elapsedMs, aborted: true });
  }
  if (Date.now() >= deadline) {
    throw new IndexDiscoveryTimeoutError({ deadlineMs, phase, elapsedMs });
  }
}

function discoveryOperationTimeout(budget, phase) {
  assertDiscoveryAlive(budget, phase);
  return Math.max(1, Math.ceil(remainingDiscoveryMs(budget)));
}

async function resolveDiscoveryOperation(operation, budget, phase) {
  const timeoutMs = discoveryOperationTimeout(budget, phase);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new IndexDiscoveryTimeoutError({
        deadlineMs: budget.deadlineMs,
        phase,
        elapsedMs: Date.now() - budget.startedAt,
      }));
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(operation), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function resolveDiscoveryPath(filePath, budget, phase) {
  return resolveDiscoveryOperation(() => fs.realpath(filePath), budget, phase);
}

function remainingDiscoveryMs({ deadline }) {
  return deadline - Date.now();
}

function isDiscoveryPathContained(rootRealPath, realPath) {
  if (!rootRealPath || !realPath) {
    return false;
  }
  if (realPath === rootRealPath) {
    return true;
  }
  const relative = path.relative(rootRealPath, realPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function createDiscoverySnapshot(rootDir, files, fingerprint) {
  // Deep-frozen, and each file entry is cloned into a fresh frozen record: the
  // snapshot must stay byte-stable between the staleness inspection and the
  // build that consumes it, and a caller that keeps a reference must not be able
  // to redirect the build by mutating `entry.absolutePath` after inspection.
  return Object.freeze({
    snapshotVersion: DISCOVERY_SNAPSHOT_VERSION,
    schemaVersion: INDEX_SCHEMA_VERSION,
    rootDir,
    fingerprint: Object.freeze({ ...fingerprint }),
    files: Object.freeze(files.map((entry) => Object.freeze({
      absolutePath: entry?.absolutePath,
      mtimeMs: entry?.mtimeMs,
      size: entry?.size,
      sha256: entry?.sha256 ?? null,
    }))),
  });
}

function isSnapshotPathContained(rootDir, absolutePath) {
  if (typeof absolutePath !== 'string' || absolutePath === '' || !path.isAbsolute(absolutePath)) {
    return false;
  }
  const resolved = path.resolve(absolutePath);
  // A file entry can never be the root directory itself.
  if (resolved === rootDir) {
    return false;
  }
  const relative = path.relative(rootDir, resolved);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function isDiscoverySnapshotUsable(discoverySnapshot, absoluteRoot) {
  return Boolean(discoverySnapshot)
    && discoverySnapshot.snapshotVersion === DISCOVERY_SNAPSHOT_VERSION
    && discoverySnapshot.schemaVersion === INDEX_SCHEMA_VERSION
    && typeof discoverySnapshot.rootDir === 'string'
    && path.resolve(discoverySnapshot.rootDir) === absoluteRoot
    && Array.isArray(discoverySnapshot.files)
    // Fail closed: a snapshot is reusable only when EVERY entry is an absolute
    // path contained by the snapshotted root. A mutated, relative, or foreign
    // entry makes the whole snapshot untrusted — the repository is rediscovered
    // once instead of letting caller-supplied paths steer the build.
    && discoverySnapshot.files.every((entry) => Boolean(entry)
      && typeof entry === 'object'
      && isSnapshotPathContained(absoluteRoot, entry.absolutePath));
}

function runGit(rootDir, args, budgetMs) {
  // spawnSync treats `timeout: 0` as "no timeout", so an exhausted budget must
  // short-circuit here instead of ever reaching an unbounded git call.
  if (!(budgetMs > 0)) {
    return null;
  }

  const result = spawnSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: Math.ceil(budgetMs),
    windowsHide: true,
  });

  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') {
    return null;
  }

  return result.stdout;
}

/**
 * @returns {Promise<Array<{absolutePath: string, mtimeMs: number, size: number}>|null>}
 *   `null` when this is not a usable git worktree, so the caller can fall back.
 */
async function collectGitTrackedFiles(rootDir, discovery = null) {
  const budget = discovery ?? createDiscoveryBudget({});
  assertDiscoveryAlive(budget, 'git');
  // `-z` matters beyond separators: it also disables git's path quoting, which
  // would otherwise mangle non-ASCII filenames.
  const tracked = runGit(rootDir, ['ls-files', '-z'], remainingDiscoveryMs(budget));
  if (tracked === null) {
    return null;
  }
  // Both enumerations draw from the same budget: a first call that hung pays
  // the whole ceiling, and the second call (and the fallback walk after it)
  // only ever gets the remaining time.
  assertDiscoveryAlive(budget, 'git');
  const untracked = runGit(rootDir, ['ls-files', '-z', '--others', '--exclude-standard'], remainingDiscoveryMs(budget)) ?? '';

  const relativePaths = new Set();
  for (const entry of `${tracked}${untracked}`.split('\0')) {
    if (entry) {
      relativePaths.add(entry);
    }
  }
  if (relativePaths.size === 0) {
    return null;
  }

  const candidates = [...relativePaths].filter((relativePath) => {
    if (!DISCOVERED_EXTENSIONS.has(path.extname(relativePath).toLowerCase())) {
      return false;
    }
    // Git already applied the project's own ignore rules, so dot-directories it
    // still lists are deliberate (UKit's `template_project/.claude/**` is force-added).
    // All that is left to defend against is a build directory someone committed.
    return !relativePath.split('/').some((segment) => EXCLUDED_DIR_NAMES.has(segment));
  });

  // Fixed pool instead of one unbounded promise per candidate: peak in-flight
  // stats stay at INDEX_IO_CONCURRENCY for a listing of any size, and an
  // aborted signal stops the fan-out with queued candidates unstat'ed.
  let rootRealPath;
  try {
    rootRealPath = await resolveDiscoveryPath(path.resolve(rootDir), budget, 'realpath-root');
  } catch (error) {
    if (error instanceof IndexDiscoveryTimeoutError) {
      throw error;
    }
    return null;
  }

  const entries = await mapLimit(candidates, INDEX_IO_CONCURRENCY, async (relativePath) => {
    const absolutePath = path.join(rootDir, relativePath);
    try {
      const stat = await resolveDiscoveryOperation(
        () => fs.stat(absolutePath),
        budget,
        'stat-git',
      );
      if (!stat.isFile()) {
        return null;
      }
      // fs.stat follows symlinks. Resolve the final target before accepting a
      // tracked path so Git cannot make an external file enter the index merely
      // by tracking an escaping symlink.
      const realPath = await resolveDiscoveryPath(absolutePath, budget, 'realpath-git');
      if (!isDiscoveryPathContained(rootRealPath, realPath)) {
        return null;
      }
      return {
        absolutePath,
        mtimeMs: Math.floor(stat.mtimeMs),
        size: stat.size,
      };
    } catch (error) {
      if (error instanceof IndexDiscoveryTimeoutError) {
        throw error;
      }
      // staged deletion, broken symlink, or an unreadable path
      return null;
    }
  }, budget.signal, 'stat-git');

  return entries.filter(Boolean);
}

function shouldSkipDirectory(name) {
  if (EXCLUDED_DIR_NAMES.has(name)) {
    return true;
  }

  // Dot-directories are tool scaffolding, not project source. `.claude/`,
  // `.codex/` and `.ukit/` matter most: `ukit install` writes them into every
  // project AND gitignores them, so the git path never lists them either.
  // Skipping them here keeps both discovery paths agreeing, and stops UKit's own
  // ~450 scaffolding files from crowding out the user's code in query results.
  return name.startsWith('.');
}

export function createSourceFingerprint(rootDir, discoveredFiles) {
  const hash = crypto.createHash('sha256');
  const normalizedEntries = discoveredFiles
    .map((entry) => {
      const filePath = normalizeRelative(rootDir, entry.absolutePath);
      if (!filePath || filePath === '.' || filePath.startsWith('../') || path.isAbsolute(filePath)) {
        return null;
      }
      return {
        filePath,
        mtimeMs: Number(entry.mtimeMs ?? -1),
        size: Number(entry.size ?? -1),
        sha256: typeof entry.sha256 === 'string' ? entry.sha256 : '-',
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));

  let newestMtimeMs = 0;
  for (const entry of normalizedEntries) {
    newestMtimeMs = Math.max(newestMtimeMs, entry.mtimeMs);
    hash.update(entry.filePath);
    hash.update('\0');
    hash.update(String(entry.mtimeMs));
    hash.update('\0');
    hash.update(String(entry.size));
    hash.update('\0');
    hash.update(entry.sha256);
    hash.update('\n');
  }

  return {
    fileCount: normalizedEntries.length,
    newestMtimeMs,
    digest: hash.digest('base64url'),
  };
}

export function areSourceFingerprintsEqual(previousFingerprint, nextFingerprint) {
  return previousFingerprint?.fileCount === nextFingerprint?.fileCount
    && previousFingerprint?.newestMtimeMs === nextFingerprint?.newestMtimeMs
    && previousFingerprint?.digest === nextFingerprint?.digest;
}

// Edit graph (mirror/test/import edges): rebuilt only when missing or its digest
// differs from the index fingerprint. Never fails the index build.
async function refreshEditGraph(rootDir, indexDigest, fileRecords, codeFiles, imports, aliasContext, signal) {
  await ensureEditGraph({
    rootDir,
    indexDigest,
    signal,
    inputs: () => {
      const resolved = buildResolvedImportMap(rootDir, imports, new Set(codeFiles.map((f) => f.filePath)), aliasContext);
      return {
        files: fileRecords,
        imports: resolved,
        declaredMirrors: MIRROR_PAIRS,
      };
    },
  });
}

async function writeArtifact(rootDir, artifactName, payload) {
  const artifactPath = getArtifactPath(rootDir, artifactName);
  const temporaryPath = `${artifactPath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  try {
    await fs.writeFile(temporaryPath, JSON.stringify(payload, null, 2));
    await fs.rename(temporaryPath, artifactPath);
  } catch (error) {
    try {
      await fs.rm(temporaryPath, { force: true });
    } catch {
      // ignore cleanup errors
    }

    throw error;
  }
}

async function readArtifactIfExists(rootDir, artifactName) {
  try {
    const artifactPath = getArtifactPath(rootDir, artifactName);
    const raw = await fs.readFile(artifactPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
  }
  return map;
}

function dedupeBy(list, keyFn) {
  const seen = new Set();
  const result = [];

  for (const item of list) {
    const key = keyFn(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }

  return result;
}

function haveStableTrackedFileIdentities(previousRecords, nextRecords) {
  if (previousRecords.length !== nextRecords.length) {
    return false;
  }

  return previousRecords.every((record, index) => {
    const nextRecord = nextRecords[index];
    return nextRecord
      && record?.filePath === nextRecord.filePath
      && record?.ext === nextRecord.ext;
  });
}

function areStringArraysEqual(previousValues, nextValues) {
  if (!Array.isArray(previousValues) || !Array.isArray(nextValues)) {
    return false;
  }

  if (previousValues.length !== nextValues.length) {
    return false;
  }

  return previousValues.every((value, index) => value === nextValues[index]);
}

function arePathSnapshotsEqual(previousSnapshot, nextSnapshot) {
  if (!Array.isArray(previousSnapshot) || !Array.isArray(nextSnapshot)) {
    return false;
  }

  if (previousSnapshot.length !== nextSnapshot.length) {
    return false;
  }

  return previousSnapshot.every((entry, index) => {
    const nextEntry = nextSnapshot[index];
    return nextEntry
      && entry?.filePath === nextEntry.filePath
      && entry?.exists === nextEntry.exists
      && entry?.size === nextEntry.size
      && entry?.mtimeMs === nextEntry.mtimeMs;
  });
}

function areFileRecordSnapshotsEqual(previousRecords, nextRecords) {
  if (previousRecords.length !== nextRecords.length) {
    return false;
  }

  return previousRecords.every((record, index) => {
    const nextRecord = nextRecords[index];
    return nextRecord
      && record?.filePath === nextRecord.filePath
      && record?.domain === nextRecord.domain
      && record?.ext === nextRecord.ext
      && Number(record?.mtimeMs ?? -1) === Number(nextRecord.mtimeMs ?? -1)
      && Number(record?.size ?? -1) === Number(nextRecord.size ?? -1)
      && (record?.sha256 ?? null) === (nextRecord.sha256 ?? null);
  });
}

// Content identity for parse reuse. With a content hash on both sides the
// bytes decide (a touch or checkout that keeps content keeps the parse; an
// edit that keeps size+mtime is re-parsed). Files over MAX_CONTENT_HASH_BYTES
// carry no hash and fall back to size+mtime.
function isSameFileContent(previous, next) {
  if (!previous || !next) return false;
  if (Number(previous.size ?? -1) !== Number(next.size ?? -1)) return false;
  if (typeof next.sha256 === 'string' && next.sha256) {
    return previous.sha256 === next.sha256;
  }
  return !previous.sha256 && Number(previous.mtimeMs ?? -1) === Number(next.mtimeMs ?? -1);
}

// ── Index V2: Archetype Classification ──

const ARCHETYPE_RULES = [
  // Test (check first)
  { pattern: /(?:^|\/)(?:__tests__|test|tests|spec|specs)\//, archetype: 'test' },
  // FE page subtypes
  { pattern: /(?:^|\/)pages\/.*(?:List|list)\b/, archetype: 'list-page' },
  { pattern: /(?:^|\/)pages\/.*(?:Detail|detail|View|view)\b/, archetype: 'detail-page' },
  { pattern: /(?:^|\/)pages\/.*(?:Form|form|Edit|edit|Create|create|Add|add)\b/, archetype: 'form-page' },
  { pattern: /(?:^|\/)pages\/|^app\.vue$|^layouts\//, archetype: 'page' },
  // FE component subtypes
  { pattern: /(?:^|\/)components\/.*(?:Modal|modal|Popup|popup|Dialog|dialog)\b/, archetype: 'modal' },
  { pattern: /(?:^|\/)components\/.*(?:Grid|grid|Table|table)\b/, archetype: 'grid' },
  { pattern: /(?:^|\/)components\//, archetype: 'component' },
  // Composables / hooks
  { pattern: /(?:^|\/)composables\/|^use[A-Z]/, archetype: 'composable' },
  { pattern: /(?:^|\/)hooks\//, archetype: 'hook' },
  // API / service layers
  { pattern: /(?:^|\/)(?:api|apis?|services?)\//, archetype: 'api' },
  // Store / state
  { pattern: /(?:^|\/)store(?:s)?\//, archetype: 'store' },
  // Utils / helpers
  { pattern: /(?:^|\/)(?:utils?|helpers?)\//, archetype: 'util' },
  // Middleware
  { pattern: /(?:^|\/)middleware\//, archetype: 'middleware' },
  // Layout
  { pattern: /(?:^|\/)layouts?\//, archetype: 'layout' },
  // Config
  { pattern: /(?:^|\/)(?:config|conf|settings)\./, archetype: 'config' },
  // Migration
  { pattern: /(?:^|\/)migrations?\//, archetype: 'migration' },
  // Schema / model
  { pattern: /(?:^|\/)(?:models?|schemas?)\//, archetype: 'schema' },
];

export function classifyArchetypes(fileRecords, symbols) {
  const symbolNamesByPath = groupBy(symbols, (s) => s?.filePath);

  return fileRecords
    .filter((f) => CODE_EXTENSIONS.has(f.ext))
    .map((file) => {
      if (isLikelyTestFilePath(file.filePath)) {
        return {
          filePath: file.filePath,
          archetype: 'test',
        };
      }

      let archetype = null;

      for (const rule of ARCHETYPE_RULES) {
        if (rule.pattern.test(file.filePath)) {
          archetype = rule.archetype;
          break;
        }
      }

      if (!archetype) {
        const fileSymbols = symbolNamesByPath.get(file.filePath) ?? [];
        const hasDefaultExport = fileSymbols.some((s) => s?.name === 'default');
        const hasComponentSignal = file.ext === '.vue'
          || fileSymbols.some((s) =>
            s?.type === 'component-name'
            || (typeof s?.name === 'string'
              && (s.name.toLowerCase().includes('component')
                || s.name.toLowerCase().includes('page'))),
          );

        if ((hasDefaultExport || file.ext === '.vue') && hasComponentSignal) {
          archetype = 'component';
        } else {
          archetype = 'other';
        }
      }

      return {
        filePath: file.filePath,
        archetype,
      };
    });
}

// ── Index V2: Feature Relations ──

function buildRelations(fileRecords, archetypes, testsMap, resolvedImportsBySource, resolvedStyleImportsBySource = new Map()) {
  const archetypeMap = new Map(archetypes.map((a) => [a.filePath, a.archetype]));
  const testsBySource = new Map((testsMap ?? []).map((t) => [t.sourceFile, t.tests ?? []]));
  const codeFiles = fileRecords.filter((f) => CODE_EXTENSIONS.has(f.ext));
  const featureDirByFile = new Map(codeFiles.map((file) => [file.filePath, getFeatureDir(file.filePath)]));
  const siblingsByKey = groupBy(
    codeFiles,
    (file) => `${featureDirByFile.get(file.filePath)}::${archetypeMap.get(file.filePath) ?? 'other'}`,
  );

  return codeFiles.map((file) => {
    const filePath = file.filePath;
    const archetype = archetypeMap.get(filePath) ?? 'other';
    const fileImports = [...(resolvedImportsBySource.get(filePath) ?? new Set())];
    const styleImports = [...(resolvedStyleImportsBySource.get(filePath) ?? new Set())];
    const featureDir = featureDirByFile.get(filePath) ?? '';

    const relations = {};

    for (const resolved of fileImports) {
      const targetArchetype = archetypeMap.get(resolved) ?? guessArchetypeFromPath(resolved);
      if (!targetArchetype) {
        continue;
      }

      if (targetArchetype === 'component' || targetArchetype === 'modal' || targetArchetype === 'grid') {
        relations.components ??= [];
        if (!relations.components.includes(resolved)) {
          relations.components.push(resolved);
        }
      } else if (targetArchetype === 'composable' || targetArchetype === 'hook') {
        relations.composables ??= [];
        if (!relations.composables.includes(resolved)) {
          relations.composables.push(resolved);
        }
      } else if (targetArchetype === 'api' || targetArchetype === 'service') {
        relations.services ??= [];
        if (!relations.services.includes(resolved)) {
          relations.services.push(resolved);
        }
      } else if (targetArchetype === 'store') {
        relations.stores ??= [];
        if (!relations.stores.includes(resolved)) {
          relations.stores.push(resolved);
        }
      } else if (targetArchetype === 'util') {
        relations.utils ??= [];
        if (!relations.utils.includes(resolved)) {
          relations.utils.push(resolved);
        }
      }
    }

    const relatedTests = testsBySource.get(filePath) ?? [];
    if (relatedTests.length > 0) {
      relations.tests = relatedTests;
    }

    if (styleImports.length > 0) {
      relations.styles = styleImports;
    }

    const siblings = (siblingsByKey.get(`${featureDir}::${archetype}`) ?? [])
      .filter((candidate) => candidate.filePath !== filePath)
      .map((candidate) => candidate.filePath);
    if (siblings.length > 0) {
      relations.siblings = siblings;
    }

    const hasAnyRelation = Object.keys(relations).length > 0;
    return {
      filePath,
      archetype,
      ...(hasAnyRelation ? { relations } : {}),
    };
  });
}

function getFeatureDir(filePath) {
  const parts = filePath.split('/');
  // e.g., "src/pages/customer/List.vue" → "src/pages/customer"
  // or "src/components/CustomerGrid.vue" → "src/components"
  if (parts.length >= 3) {
    return parts.slice(0, 3).join('/');
  }
  if (parts.length >= 2) {
    return parts.slice(0, 2).join('/');
  }
  return parts[0] ?? '';
}

function guessArchetypeFromPath(filePath) {
  for (const rule of ARCHETYPE_RULES) {
    if (rule.pattern.test(filePath)) {
      return rule.archetype;
    }
  }
  return null;
}

// ── Index V2: Analog Candidates ──

const ANALOG_RELATION_TYPES = ['components', 'composables', 'services'];

function buildAnalogs(fileRecords, archetypes, relations, resolvedImportsByFile) {
  const archetypeMap = new Map(archetypes.map((a) => [a.filePath, a.archetype]));
  const codeFiles = fileRecords.filter((f) => CODE_EXTENSIONS.has(f.ext));
  const relationLookupByFile = new Map(
    relations.map((relation) => [relation.filePath, buildAnalogRelationLookup(relation.relations ?? {})]),
  );
  const descriptors = codeFiles.map((file) => buildAnalogDescriptor({
    filePath: file.filePath,
    archetype: archetypeMap.get(file.filePath) ?? 'other',
    imports: resolvedImportsByFile.get(file.filePath) ?? new Set(),
    relationLookup: relationLookupByFile.get(file.filePath) ?? buildAnalogRelationLookup(),
  }));
  const analogIndexesByArchetype = buildAnalogIndexes(descriptors);

  return descriptors.map((descriptor) => {
    const analogIndex = analogIndexesByArchetype.get(descriptor.archetype) ?? createEmptyAnalogIndex();
    const candidateScores = new Map();

    for (const importPath of descriptor.imports) {
      accumulateAnalogCandidates({
        candidatePaths: analogIndex.byImport.get(importPath),
        selfPath: descriptor.filePath,
        candidateScores,
        scoreDelta: 3,
        applyReason: (candidate) => candidate.sharedImports.add(importPath),
      });
    }

    if (descriptor.featureDir) {
      accumulateAnalogCandidates({
        candidatePaths: analogIndex.byFeatureDir.get(descriptor.featureDir),
        selfPath: descriptor.filePath,
        candidateScores,
        scoreDelta: 2,
        applyReason: (candidate) => {
          candidate.sameFeatureDir = true;
        },
      });
    }

    for (const relType of ANALOG_RELATION_TYPES) {
      for (const target of descriptor.relationLookup[relType]) {
        accumulateAnalogCandidates({
          candidatePaths: analogIndex.byRelationTarget.get(`${relType}:${target}`),
          selfPath: descriptor.filePath,
          candidateScores,
          scoreDelta: 2,
          applyReason: (candidate) => {
            candidate.sharedRelations[relType].add(target);
          },
        });
      }
    }

    if (descriptor.namePrefix3.length >= 3) {
      accumulateAnalogCandidates({
        candidatePaths: analogIndex.byNamePrefix.get(descriptor.namePrefix3),
        selfPath: descriptor.filePath,
        candidateScores,
        scoreDelta: 1,
        applyReason: (candidate) => {
          candidate.namePrefix = descriptor.namePrefix3;
        },
      });
    }

    const analogs = [...candidateScores.entries()]
      .map(([filePath, candidate]) => ({
        filePath,
        score: Math.min(candidate.score / 10, 1),
        reason: formatAnalogReasons(candidate),
      }))
      .filter((candidate) => candidate.reason)
      .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
      .slice(0, 5);

    return {
      filePath: descriptor.filePath,
      archetype: descriptor.archetype,
      analogs,
    };
  });
}

function buildAnalogDescriptor({ filePath, archetype, imports, relationLookup }) {
  const baseName = path.basename(filePath, path.extname(filePath)).toLowerCase();

  return {
    filePath,
    archetype,
    featureDir: getFeatureDir(filePath),
    imports,
    relationLookup,
    namePrefix3: baseName.slice(0, 3),
  };
}

function buildAnalogIndexes(descriptors) {
  const indexesByArchetype = new Map();

  for (const descriptor of descriptors) {
    let analogIndex = indexesByArchetype.get(descriptor.archetype);
    if (!analogIndex) {
      analogIndex = createEmptyAnalogIndex();
      indexesByArchetype.set(descriptor.archetype, analogIndex);
    }

    for (const importPath of descriptor.imports) {
      indexAnalogValue(analogIndex.byImport, importPath, descriptor.filePath);
    }

    if (descriptor.featureDir) {
      indexAnalogValue(analogIndex.byFeatureDir, descriptor.featureDir, descriptor.filePath);
    }

    for (const relType of ANALOG_RELATION_TYPES) {
      for (const target of descriptor.relationLookup[relType]) {
        indexAnalogValue(analogIndex.byRelationTarget, `${relType}:${target}`, descriptor.filePath);
      }
    }

    if (descriptor.namePrefix3.length >= 3) {
      indexAnalogValue(analogIndex.byNamePrefix, descriptor.namePrefix3, descriptor.filePath);
    }
  }

  return indexesByArchetype;
}

function createEmptyAnalogIndex() {
  return {
    byImport: new Map(),
    byFeatureDir: new Map(),
    byRelationTarget: new Map(),
    byNamePrefix: new Map(),
  };
}

function indexAnalogValue(indexMap, key, filePath) {
  if (!key) {
    return;
  }

  if (!indexMap.has(key)) {
    indexMap.set(key, new Set());
  }
  indexMap.get(key).add(filePath);
}

function buildAnalogRelationLookup(relations = {}) {
  return {
    components: new Set(relations.components ?? []),
    composables: new Set(relations.composables ?? []),
    services: new Set(relations.services ?? []),
  };
}

function accumulateAnalogCandidates({
  candidatePaths,
  selfPath,
  candidateScores,
  scoreDelta,
  applyReason,
}) {
  if (!candidatePaths) {
    return;
  }

  for (const candidatePath of candidatePaths) {
    if (candidatePath === selfPath) {
      continue;
    }

    if (!candidateScores.has(candidatePath)) {
      candidateScores.set(candidatePath, {
        score: 0,
        sharedImports: new Set(),
        sameFeatureDir: false,
        sharedRelations: buildAnalogRelationLookup(),
        namePrefix: '',
      });
    }

    const candidate = candidateScores.get(candidatePath);
    candidate.score += scoreDelta;
    applyReason(candidate);
  }
}

function formatAnalogReasons(candidate) {
  const reasons = [];

  if (candidate.sharedImports.size > 0) {
    reasons.push(`shared imports: ${[...candidate.sharedImports].slice(0, 3).join(', ')}`);
  }
  if (candidate.sameFeatureDir) {
    reasons.push('same feature dir');
  }
  for (const relType of ANALOG_RELATION_TYPES) {
    const sharedTargets = [...candidate.sharedRelations[relType]];
    if (sharedTargets.length > 0) {
      reasons.push(`shared ${relType}: ${sharedTargets.join(', ')}`);
    }
  }
  if (candidate.namePrefix) {
    reasons.push(`similar name prefix: ${candidate.namePrefix}`);
  }

  return reasons.join('; ');
}

function buildResolvedImportMap(rootDir, imports, indexedFileSet, importAliasContext) {
  const resolvedImportsBySource = new Map();

  for (const imp of imports) {
    if (!imp?.from || !imp?.to) {
      continue;
    }

    const resolved = resolveImportSpecifier({
      rootDir,
      fromFilePath: imp.from,
      specifier: imp.to,
      indexedFileSet,
      aliasContext: importAliasContext,
    });
    if (!resolved) {
      continue;
    }

    if (!resolvedImportsBySource.has(imp.from)) {
      resolvedImportsBySource.set(imp.from, new Set());
    }
    resolvedImportsBySource.get(imp.from).add(resolved);
  }

  return resolvedImportsBySource;
}

function scoreTestMatch(sourceFilePath, testFilePath) {
  const sourcePathLower = sourceFilePath.toLowerCase();
  const testPathLower = testFilePath.toLowerCase();
  const sourceBase = path.basename(sourcePathLower, path.extname(sourcePathLower));
  const sourceParentDir = path.posix.basename(path.posix.dirname(sourcePathLower));
  const sourceStem = sourceBase === 'index' ? sourceParentDir : sourceBase;
  const testBase = path.basename(testPathLower, path.extname(testPathLower));
  const testStem = normalizeTestStem(testBase);

  let score = 0;

  if (testStem === sourceStem) {
    score += 100;
  }
  if (testPathLower.includes(`/${sourceStem}.`) || testPathLower.includes(`/${sourceStem}/`)) {
    score += 50;
  }
  if (sourceBase === 'index' && testStem === 'index' && testPathLower.includes(`/${sourceParentDir}/`)) {
    score += 90;
  }
  if (sourceBase === 'index' && testStem === sourceParentDir) {
    score += 80;
  }
  if (
    sourceStem.length >= 4
    && testStem !== sourceStem
    && (testStem.includes(sourceStem) || sourceStem.includes(testStem))
  ) {
    score += 20;
  }

  return score;
}

function normalizeTestStem(testBase) {
  return testBase
    .replace(/(?:\.test|\.spec)+$/g, '')
    .replace(/[-_.](test|spec)$/g, '')
    .toLowerCase();
}

function parseArtifactGeneratedAt(artifact) {
  const generatedAtRaw = String(artifact?.generatedAt ?? '').trim();

  if (!generatedAtRaw) {
    return null;
  }

  const generatedAtMs = Date.parse(generatedAtRaw);
  if (Number.isNaN(generatedAtMs)) {
    return null;
  }

  return generatedAtMs;
}

export async function getIndexArtifactGeneratedAt({
  rootDir = process.cwd(),
  artifactName = INDEX_ARTIFACTS.files,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  if (artifactName === INDEX_ARTIFACTS.files || artifactName === INDEX_ARTIFACTS.meta) {
    const metaArtifact = await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.meta);
    const metaGeneratedAtMs = parseArtifactGeneratedAt(metaArtifact);
    if (metaGeneratedAtMs !== null) {
      return metaGeneratedAtMs;
    }
  }

  const artifact = await readArtifactIfExists(absoluteRoot, artifactName);
  return parseArtifactGeneratedAt(artifact);
}

async function evaluateIndexStaleness({ rootDir, maxAgeMs, now, generatedAtMs, enumerateForSnapshot, signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS }) {
  const absoluteRoot = path.resolve(rootDir);
  const metaArtifact = await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.meta);
  const effectiveGeneratedAtMs = Number.isFinite(generatedAtMs)
    ? generatedAtMs
    : parseArtifactGeneratedAt(metaArtifact);

  const staleWithoutEnumeration = effectiveGeneratedAtMs === null
    || typeof maxAgeMs !== 'number'
    || Number.isNaN(maxAgeMs)
    || maxAgeMs < 0
    || (now - effectiveGeneratedAtMs) >= maxAgeMs
    || !metaArtifact?.sourceFingerprint
    // C92-B-03: an artifact set written under a different INDEX_SCHEMA_VERSION
    // — older OR newer — is not fresh. `!==` covers the package-downgrade
    // direction too; serving the old schema made `outline:` silently vanish
    // while ranking kept answering.
    || metaArtifact?.schemaVersion !== INDEX_SCHEMA_VERSION;

  // Legacy boolean callers (query-index, triage, verify-context) stop here and
  // let buildCodeIndex do its own discovery when a rebuild is needed.
  if (staleWithoutEnumeration && !enumerateForSnapshot) {
    return { stale: true, snapshot: null };
  }

  // Exactly one enumeration per inspection. In the refresh flow this snapshot is
  // handed to buildCodeIndex, so stale-check + rebuild enumerates the repository
  // once instead of twice.
  const discoveredFiles = await discoverProjectFiles(absoluteRoot, { signal, deadlineMs });
  const fingerprint = createSourceFingerprint(absoluteRoot, discoveredFiles);

  return {
    stale: staleWithoutEnumeration
      ? true
      : !areSourceFingerprintsEqual(metaArtifact.sourceFingerprint, fingerprint),
    snapshot: createDiscoverySnapshot(absoluteRoot, discoveredFiles, fingerprint),
  };
}

export async function inspectIndexStaleness({
  rootDir = process.cwd(),
  maxAgeMs = DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  now = Date.now(),
  generatedAtMs = null,
  signal = null,
  deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS,
} = {}) {
  return evaluateIndexStaleness({ rootDir, maxAgeMs, now, generatedAtMs, enumerateForSnapshot: true, signal, deadlineMs });
}

export async function isIndexStale({
  rootDir = process.cwd(),
  maxAgeMs = DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  now = Date.now(),
  generatedAtMs = null,
  signal = null,
  deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS,
} = {}) {
  const { stale } = await evaluateIndexStaleness({ rootDir, maxAgeMs, now, generatedAtMs, enumerateForSnapshot: false, signal, deadlineMs });
  return stale;
}
