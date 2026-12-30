import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { withFileLock } from '../../runtime/token-utils.mjs';
import { withAsyncLock } from '../../runtime/async-lock.mjs';
import { extractPolyglotImports, resolvePolyglotImports } from './polyglot-imports.mjs';
import { embedConfig, looksLikeQuestion, semanticCandidates, fuseSemantic, semanticCacheSignature } from './semantic-lane.mjs';
import { FACT_RULES, factsOf } from './file-facts.mjs';
import { isTestLikeFile, unique as uniqueImpact } from './kit.mjs';
// native.mjs is optional like edit-graph.mjs: a partial install without it must
// keep the JS discovery path instead of losing the whole index core.
let runNativeOp = () => ({ ok: false, reason: 'not-installed' });
let nativeHashFiles = async () => null;
let nativeGrepFiles = async () => null;
let nativeStripFiles = async () => null;
let nativeMentionCounts = async () => null;
let chooseNativeForSize = () => ({ native: false, reason: 'not-installed' });
export let describeNativeChoices = () => '';
try {
  ({ runNativeOp, nativeHashFiles, nativeGrepFiles, nativeStripFiles, nativeMentionCounts, chooseNativeForSize, describeNativeChoices } = await import('./native.mjs'));
} catch {
  // keep the JS fallback
}
// edit-graph.mjs is optional: a partial install must not lose the whole index core.
let editGraphModule;
function loadEditGraphModule() {
  editGraphModule ??= import('../edit-graph.mjs').catch(() => null);
  return editGraphModule;
}

// One wall-clock ceiling for the WHOLE discovery phase: both `git ls-files`
// enumerations AND the non-git fallback walk share this single budget. Every
// stage receives only the remaining budget and expiry throws a typed
// IndexDiscoveryTimeoutError instead of degrading silently. Callers may tighten
// it with `deadlineMs` or cancel early with `signal` on
// `discoverProjectFiles(root, { signal, deadlineMs })`.
export const DEFAULT_DISCOVERY_DEADLINE_MS = 30_000;

// Typed liveness failure for project discovery: deadline expired or the
// caller's AbortSignal fired — never a silent partial result.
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

// In-flight filesystem calls during discovery; one stat per candidate at once held 10k descriptors.
export const INDEX_IO_CONCURRENCY = 64;

// Typed cancellation failure for build phases beyond discovery (stat pools,
// file reads/parse, artifact publish) when the caller's AbortSignal fires.
// Discovery keeps its own deadline/abort classification in
// IndexDiscoveryTimeoutError; this error reports explicit caller cancellation
// of the rest of the pipeline.
export class IndexCancelledError extends Error {
  constructor({ phase } = {}) {
    super(`Index work was cancelled by its AbortSignal (during ${phase}).`);
    this.name = 'IndexCancelledError';
    this.code = 'INDEX_CANCELLED';
    this.phase = phase;
  }
}

// Fixed-size worker pool; results in `items` order. An abort rejects with IndexCancelledError
// before new work starts; one failed item is `null` and never stops the rest.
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

// Gate for phases between discovery and publish: abort means nothing is written.
function assertNotAborted(signal, phase) {
  if (signal?.aborted) {
    throw new IndexCancelledError({ phase });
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
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.kt', '.cs', '.php', '.rb', '.rs', '.sql']);
const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less']);
const TRACKED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.kt', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh']);
const DISCOVERED_EXTENSIONS = new Set([...TRACKED_EXTENSIONS, ...STYLE_EXTENSIONS]);
// Bump whenever extraction output changes, so older artifacts are never reused.
export const INDEX_SCHEMA_VERSION = 20;
// Files above this size are fingerprinted by size+mtime only (sha256 null) —
// the same cap the native backend applies, so both backends agree.
export const MAX_CONTENT_HASH_BYTES = 8 * 1024 * 1024;
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Parse-phase read/extract concurrency — deliberately tighter than the
// discovery stat pool because parsing holds file content in memory.
export const INDEX_PARSE_BATCH_SIZE = 8;
const MAX_IMPORTER_HOPS = 2;
const CALL_IGNORE_WORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof',
]);

export const INDEX_ARTIFACTS = {
  meta: 'meta.json',
  files: 'files.json',
  symbols: 'symbols.json',
  imports: 'imports.json',
  calls: 'calls.json',
  testsMap: 'tests-map.json',
  hotspots: 'hotspots.json',
  archetypes: 'archetypes.json',
  relations: 'relations.json',
  analogs: 'analogs.json',
};

export function getIndexDir(rootDir) {
  return path.join(rootDir, '.cache', 'index');
}

function getArtifactPath(rootDir, artifactName) {
  return path.join(getIndexDir(rootDir), artifactName);
}

function normalizeRelative(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}

const ARTIFACT_CACHE = new Map();
const QUERY_SEARCH_BUNDLE_CACHE = new Map();
const QUERY_SUPPORT_BUNDLE_CACHE = new Map();
const QUERY_RESULT_CACHE = new Map();
const ANALOG_RESULT_CACHE = new Map();
const RELATED_TEST_LOOKUP_CACHE = new Map();
const RESOLUTION_SUFFIXES = ['', '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.vue', '/index.js', '/index.ts', '/index.jsx', '/index.tsx', '/index.mjs', '/index.cjs', '/index.vue', '.d.ts', '/index.d.ts'];
const TS_SOURCE_FOR_EMITTED = { js: ['.ts', '.tsx'], jsx: ['.tsx'], mjs: ['.mts'], cjs: ['.cts'] };
const DEFAULT_ALIAS_RULES = [
  { pattern: '@/*', targets: ['src/*', '*'] },
  { pattern: '~/*', targets: ['*', 'src/*'] },
];
const ALIAS_IMPORTER_RE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i;
const PACKAGE_MARKERS = ['tsconfig.json', 'jsconfig.json', 'package.json'];
const ALIAS_CONTEXT_CACHE = new Map();
const ROOT_ALIAS_CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];
const GENERIC_STOPWORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'be', 'by', 'do', 'for', 'from', 'help', 'i', 'in', 'into',
  'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please', 'the', 'this', 'that', 'to', 'with',
  'ban', 'cho', 'cua', 'di', 'dung', 'giup', 'hay', 'khong', 'la', 'lam', 'luon', 'mot', 'nay',
  'neu', 'nhung', 'nua', 'roi', 'toi', 'tren', 'truoc', 'va', 'voi',
]);
const VIETNAMESE_PHRASE_ALIASES = [
  // Bigrams only: the unigrams "trien"/"khai" also fold "tiến triển" (progress) / "khai" in unrelated
  // words onto implement/build/ship, which selected the delivery skill for progress questions (3.5.8).
  { regex: /\btrien khai\b/gu, expansions: ['implement', 'deploy', 'ship'] },
  { regex: /\bphat trien\b/gu, expansions: ['develop', 'build'] },
  { regex: /\bkhai bao\b/gu, expansions: ['declare'] },
  { regex: /\bbo nho dem\b/gu, expansions: ['cache'] },
  { regex: /\bduong dan\b/gu, expansions: ['route', 'path'] },
  { regex: /\bxac thuc\b/gu, expansions: ['auth', 'authentication'] },
  { regex: /\bdang nhap\b/gu, expansions: ['login', 'signin', 'auth'] },
  { regex: /\bquyen truy cap\b/gu, expansions: ['permission', 'access'] },
  { regex: /\bkiem tra\b/gu, expansions: ['review', 'check', 'verify'] },
  { regex: /\bbao mat\b/gu, expansions: ['security'] },
  { regex: /\bco so du lieu\b/gu, expansions: ['database'] },
  { regex: /\btai lieu\b/gu, expansions: ['docs', 'documentation'] },
  { regex: /\bgiao dien\b/gu, expansions: ['ui', 'interface', 'frontend'] },
  { regex: /\bthanh phan\b/gu, expansions: ['component'] },
  { regex: /\bkiem thu\b/gu, expansions: ['test', 'testing'] },
  { regex: /\bbo cuc\b/gu, expansions: ['layout'] },
  // General programming vocabulary (diacritics folded; matches with or without accents).
  { regex: /\bnhay cam\b/gu, expansions: ['sensitive'] },
  { regex: /\bbi mat\b/gu, expansions: ['secret'] },
  { regex: /\bgia tri\b/gu, expansions: ['value'] },
  { regex: /\bvan ban\b/gu, expansions: ['text'] },
  { regex: /\bsao luu\b/gu, expansions: ['backup'] },
  { regex: /\bkhoi phuc\b/gu, expansions: ['restore', 'recover'] },
  { regex: /\bdinh danh\b/gu, expansions: ['identity', 'id'] },
  { regex: /\bdu an\b/gu, expansions: ['project'] },
  { regex: /\bthu muc\b/gu, expansions: ['directory', 'dir', 'folder'] },
  { regex: /\bphan loai\b/gu, expansions: ['classify', 'category'] },
  { regex: /\buoc tinh\b/gu, expansions: ['estimate'] },
  { regex: /\bcong chan\b/gu, expansions: ['gate', 'guard'] },
  { regex: /\bcap nhat\b/gu, expansions: ['update'] },
  { regex: /\bgo cai dat\b/gu, expansions: ['uninstall'] },
  { regex: /\bcai dat\b/gu, expansions: ['install', 'setup'] },
  { regex: /\bcau hinh\b/gu, expansions: ['config', 'configuration'] },
  { regex: /\bbao cao\b/gu, expansions: ['report'] },
  { regex: /\blich su\b/gu, expansions: ['history'] },
  { regex: /\bnhat ky\b/gu, expansions: ['log'] },
  { regex: /\bchi muc\b/gu, expansions: ['index'] },
  { regex: /\bxu ly\b/gu, expansions: ['handle', 'process'] },
  { regex: /\bphan tich\b/gu, expansions: ['parse', 'analyze'] },
  { regex: /\bhet han\b/gu, expansions: ['expire', 'expiry'] },
  { regex: /\bchup anh\b/gu, expansions: ['snapshot'] },
  { regex: /\bhoan tac\b/gu, expansions: ['rollback', 'revert'] },
  { regex: /\bnguoi dung\b/gu, expansions: ['user'] },
  { regex: /\bthong bao\b/gu, expansions: ['notify', 'message'] },
  { regex: /\bsap xep\b/gu, expansions: ['sort'] },
  { regex: /\bdang ky\b/gu, expansions: ['register'] },
  { regex: /\btham so\b/gu, expansions: ['argument', 'param', 'option'] },
  { regex: /\bket qua\b/gu, expansions: ['result'] },
  { regex: /\bmac dinh\b/gu, expansions: ['default'] },
  { regex: /\bdau vao\b/gu, expansions: ['input'] },
  { regex: /\bdau ra\b/gu, expansions: ['output'] },
  { regex: /\bhang doi\b/gu, expansions: ['queue'] },
  { regex: /\bma hoa\b/gu, expansions: ['encode', 'encrypt'] },
  { regex: /\bgiai ma\b/gu, expansions: ['decode', 'decrypt'] },
  { regex: /\bbo nho\b/gu, expansions: ['memory'] },
  { regex: /\bcanh bao\b/gu, expansions: ['warning', 'warn'] },
];
const VIETNAMESE_TOKEN_ALIASES = new Map([
  ['sua', ['fix']],
  ['loi', ['bug', 'error']],
  ['them', ['add']],
  ['xoa', ['delete', 'remove']],
  ['quyen', ['permission', 'access']],
  ['token', ['token']],
  ['cache', ['cache']],
  ['route', ['route', 'path']],
  ['path', ['path', 'route']],
  ['helper', ['helper']],
  ['docker', ['docker']],
  ['compose', ['compose']],
  ['page', ['page']],
  ['component', ['component']],
  ['test', ['test', 'testing']],
  ['soat', ['review', 'audit']],
  ['kho', ['store', 'storage']],
  ['ghi', ['write', 'record']],
  ['doc', ['read']],
  ['luu', ['save', 'store', 'persist']],
  ['tim', ['find', 'search', 'resolve']],
  ['hong', ['broken', 'repair']],
  ['phut', ['minute', 'minutes']],
  ['ham', ['function']],
  ['bien', ['variable']],
  ['lop', ['class']],
  ['lenh', ['command']],
  ['chay', ['run', 'execute']],
  ['phien', ['session']],
  ['loc', ['filter']],
  ['gui', ['send', 'dispatch']],
  ['khoa', ['lock']],
  ['huy', ['cancel', 'abort']],
  ['quyet', ['decision']],
]);

// Query-time light stemming: adds the singular/base form of an English query word so
// 'files' reaches `file`, 'checks' reaches `check`, 'written' reaches `write`. Added next
// to the original token, never in place of it, and never applied to indexed text.
const IRREGULAR_STEMS = new Map([
  ['written', 'write'], ['wrote', 'write'], ['built', 'build'], ['ran', 'run'], ['saved', 'save'],
  ['found', 'find'], ['sent', 'send'], ['made', 'make'], ['read', 'read'], ['began', 'begin'],
]);

const STEM_MIN_QUERY_TOKENS = 5;

function stemToken(token) {
  if (!/^[a-z]+$/.test(token) || token.length < 4) {
    return null;
  }
  if (IRREGULAR_STEMS.has(token)) {
    return IRREGULAR_STEMS.get(token);
  }
  let stem = null;
  if (token.endsWith('ies') && token.length > 4) {
    stem = `${token.slice(0, -3)}y`;
  } else if (/(?:ches|shes|xes|sses)$/.test(token)) {
    stem = token.slice(0, -2);
  } else if (token.endsWith('s') && !/(?:ss|us|is|as|os)$/.test(token)) {
    stem = token.slice(0, -1);
  } else if (token.endsWith('ing') && token.length > 5) {
    stem = token.slice(0, -3);
  } else if (token.endsWith('ed') && token.length > 4) {
    stem = token.endsWith('ied') ? `${token.slice(0, -3)}y` : token.slice(0, -2);
  }
  return stem && stem.length >= 3 && stem !== token ? stem : null;
}

// ── Build Index ──

// Bumped only when the snapshot shape itself changes; consumers must reject
// snapshots from a different version instead of trusting unknown fields.
export const DISCOVERY_SNAPSHOT_VERSION = 1;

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
 * `index-build` lock (the same path ensureIndexFresh locks). Per-artifact
 * tmp+rename was never the problem — two builders with ASYMMETRIC write sets
 * interleaved their renames, so a reader could consume meta.json from build A
 * and files.json from build B. The lock lives inside the builder because the
 * callers (refresh-index.mjs, build-index.mjs, git hooks) were all unlocked;
 * ensureIndexFresh drives buildCodeIndexInner directly while it already
 * holds the lock, so its outer hold cannot self-deadlock.
 * Fail-closed: a lock that cannot be acquired inside the wait budget throws
 * IndexBuildLockTimeoutError instead of publishing unlocked.
 */
export async function buildCodeIndex({ rootDir = process.cwd(), changedFiles = null, discoverySnapshot = null, signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  // A signal aborted before we even look at the lock must classify exactly
  // like a discovery cancellation: callers rely on the typed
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
    async () => await publishedMeanwhile(absoluteRoot, discoverySnapshot)
      ?? buildCodeIndexInner({ rootDir: absoluteRoot, changedFiles, discoverySnapshot, signal, deadlineMs }),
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

// Another session published the index of exactly these sources after this one had looked at them: its answer is this one's answer.
async function publishedMeanwhile(rootDir, snapshot) {
  if (!isDiscoverySnapshotUsable(snapshot, rootDir) || !snapshot.fingerprint || snapshot.indexSeenMs === undefined) return null;
  const meta = await readArtifactIfExists(rootDir, INDEX_ARTIFACTS.meta);
  const generatedAtMs = parseArtifactGeneratedAt(meta);
  if (generatedAtMs === null || generatedAtMs === snapshot.indexSeenMs || meta.schemaVersion !== INDEX_SCHEMA_VERSION
    || !areSourceFingerprintsEqual(meta.sourceFingerprint, snapshot.fingerprint)
    || await hasTornArtifact(rootDir) || await hasForeignArtifact(rootDir, meta)) return null;
  const files = meta.artifactItemCounts?.[INDEX_ARTIFACTS.files] ?? snapshot.files.length;
  return { mode: 'joined', generatedAtMs, indexDir: getIndexDir(rootDir), fileCount: files, parsedCodeFileCount: 0, reusedCodeFileCount: files, removedFiles: [] };
}

async function buildCodeIndexInner({ rootDir = process.cwd(), changedFiles = null, discoverySnapshot = null, signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS } = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  // Fast path: validated hints merge into a schema-current index; anything unsafe takes the
  // full path below. The output must equal a clean rebuild.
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

  const previousFilesArtifact = await readArtifactWithDigest(absoluteRoot, INDEX_ARTIFACTS.files);
  // files.json says which parsed rows are current, and each artifact is reused only when it is the one that build published.
  const previousMeta = previousFilesArtifact.artifact ? await readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.meta) : null;
  const recordedDigests = previousMeta ? await recordedDigestsOf(absoluteRoot, previousMeta) : null;
  const readOwn = async (name) => ownArtifact(recordedDigests, name, await readArtifactWithDigest(absoluteRoot, name));
  const previousFiles = ownArtifact(recordedDigests, INDEX_ARTIFACTS.files, previousFilesArtifact);
  const canReusePrevious = previousFiles?.schemaVersion === INDEX_SCHEMA_VERSION && previousMeta?.factRules === FACT_RULES;
  if (previousFilesArtifact.artifact && !previousFiles) {
    incrementalFallbackReason ??= recordedDigests ? 'previous-artifacts-not-from-one-build' : 'previous-artifacts-without-digests';
  }
  const previousCodeFileRecords = canReusePrevious
    ? (previousFiles.items ?? []).filter((item) => CODE_EXTENSIONS.has(item?.ext))
    : [];

  const previousCodeMetaByPath = new Map(
    previousCodeFileRecords.map((item) => [item.filePath, item]),
  );

  // Reuse the caller's discovery snapshot when it describes exactly this root
  // under the current schema and snapshot version; anything else (foreign root,
  // stale schema, wrong shape) is rejected and the repository is rediscovered
  // once here. Keeps a stale-check + rebuild refresh at a single enumeration.
  const discoveredFiles = isDiscoverySnapshotUsable(discoverySnapshot, absoluteRoot)
    ? discoverySnapshot.files
    // Discovery precedes every artifact write, so a deadline expiry here aborts
    // the build before any prior index artifact can be replaced.
    : await discoverProjectFiles(absoluteRoot, { signal, deadlineMs, knownFiles: previousFiles?.items?.length });
  const sourceFingerprint = createSourceFingerprint(absoluteRoot, discoveredFiles);
  const styleFilePaths = discoveredFiles
    .map((entry) => {
      const ext = path.extname(entry.absolutePath).toLowerCase();
      if (!STYLE_EXTENSIONS.has(ext)) return null;
      return normalizeRelative(absoluteRoot, entry.absolutePath);
    })
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const fileRecords = discoveredFiles
    .map((entry) => {
      const ext = path.extname(entry.absolutePath).toLowerCase();
      if (!TRACKED_EXTENSIONS.has(ext)) return null;
      const filePath = normalizeRelative(absoluteRoot, entry.absolutePath);
      return {
        filePath,
        domain: filePath.split('/')[0] ?? 'other',
        ext,
        mtimeMs: entry.mtimeMs,
        size: entry.size,
        sha256: entry.sha256 ?? null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));
  const canReuseFilesArtifact = canReusePrevious
    && areFileRecordSnapshotsEqual(previousFiles?.items ?? [], fileRecords);

  const codeFiles = fileRecords.filter((f) => CODE_EXTENSIONS.has(f.ext));
  const symbols = [];
  let imports = [];
  const calls = [];
  const reusableCodeFiles = [];
  let filesToParse = [];
  let reusedCodeFileCount = 0;
  let canReuseParsedArtifacts = false;
  let previousRows = null; // the symbols, imports and calls this build may keep file by file
  // V5-18:267: record the basis each reuse decision actually used (digest vs
  // mtime for over-cap files), not an assumed one.
  const reusedFileBases = new Set();

  for (const file of codeFiles) {
    const previousMeta = previousCodeMetaByPath.get(file.filePath);
    const isUnchanged = isSameFileContent(previousMeta, file);

    if (isUnchanged) {
      reusableCodeFiles.push(file.filePath);
      reusedFileBases.add(reuseBasisFor(file));
      continue;
    }

    filesToParse.push(file.filePath);
  }

  if (reusableCodeFiles.length > 0) {
    const [previousSymbolsArtifact, previousImportsArtifact, previousCallsArtifact] = await Promise.all([
      readOwn(INDEX_ARTIFACTS.symbols),
      readOwn(INDEX_ARTIFACTS.imports),
      readOwn(INDEX_ARTIFACTS.calls),
    ]);
    canReuseParsedArtifacts = previousSymbolsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && previousImportsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && previousCallsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
      && Array.isArray(previousSymbolsArtifact.items)
      && Array.isArray(previousImportsArtifact.items)
      && Array.isArray(previousCallsArtifact.items);

    if (canReuseParsedArtifacts) {
      previousRows = { symbols: previousSymbolsArtifact.items, imports: previousImportsArtifact.items, calls: previousCallsArtifact.items };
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
      incrementalFallbackReason ??= 'previous-artifacts-not-from-one-build';
      filesToParse = codeFiles.map((file) => file.filePath);
    }
  }
  // V5-18: a deleted/renamed-away code file leaves no entry in codeFiles but its rows are still in the previous
  // artifacts; the artifacts may be kept verbatim only when the code file set is also unchanged (no removals).
  const canReuseAllParsedArtifacts = canReuseParsedArtifacts && filesToParse.length === 0 && reusableCodeFiles.length === codeFiles.length
    && previousCodeMetaByPath.size === codeFiles.length;

  // Parse through the same fixed pool as discovery stats: reads stay bounded
  // by INDEX_PARSE_BATCH_SIZE and the caller's signal is re-checked before
  // every new file, so an abort stops the phase with queued files unread.
  // Results come back in filesToParse order, matching the previous batch loop.
  // Native comment stripping runs beside this phase; a file parsed before the answer keeps its text until then.
  let nativeStrips = null;
  const stripping = prepareNativeStrips(absoluteRoot, filesToParse, codeFiles, signal).then((strips) => { nativeStrips = strips; });
  const importsOf = (filePath, content, scriptContent) => [
    ...extractImports(filePath, scriptContent, nativeStrips.get(filePath) ?? null),
    ...extractSupplementalImports(filePath, content),
    ...extractPolyglotImports(filePath, content),
  ];
  const parsedFiles = await mapLimit(filesToParse, INDEX_PARSE_BATCH_SIZE, async (filePath) => {
    try {
      const absolutePath = path.join(absoluteRoot, filePath);
      const content = await fs.readFile(absolutePath, 'utf8');
      const scriptContent = extractScriptContent(filePath, content);
      return {
        filePath,
        symbols: extractSymbols(filePath, scriptContent),
        imports: nativeStrips ? importsOf(filePath, content, scriptContent) : null,
        waiting: nativeStrips ? null : [content, scriptContent],
        calls: extractFunctionCalls(filePath, scriptContent),
        facts: factsOf(filePath, content),
      };
    } catch {
      return null;
    }
  }, signal, 'parse');
  await stripping;
  parsedFiles.forEach((parsed, i) => {
    if (!parsed?.waiting) return;
    try { parsed.imports = importsOf(parsed.filePath, ...parsed.waiting); parsed.waiting = null; } catch { parsedFiles[i] = null; }
  });

  recordFacts(codeFiles, previousCodeMetaByPath, filesToParse, parsedFiles);
  for (const parsedFile of parsedFiles) {
    if (!parsedFile) continue;
    symbols.push(...parsedFile.symbols);
    imports.push(...parsedFile.imports);
    calls.push(...parsedFile.calls);
  }

  const canReuseTestsMapCandidate = canReusePrevious
    && haveStableTrackedFileIdentities(previousFiles?.items ?? [], fileRecords);
  const previousTestsMapArtifact = canReuseTestsMapCandidate
    ? await readOwn(INDEX_ARTIFACTS.testsMap)
    : null;
  let canReuseTestsMap = canReuseTestsMapCandidate
    && previousTestsMapArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousTestsMapArtifact.items);
  const bugIndexSnapshot = await readBugIndexSnapshot(absoluteRoot);
  const previousHotspotsArtifact = canReusePrevious
    ? await readOwn(INDEX_ARTIFACTS.hotspots)
    : null;
  const canReuseHotspots = previousHotspotsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousHotspotsArtifact.items)
    && areBugIndexSnapshotsEqual(previousHotspotsArtifact?.sourceSnapshot, bugIndexSnapshot);
  const hotspots = canReuseHotspots
    ? previousHotspotsArtifact.items
    : await buildHotspots(absoluteRoot, bugIndexSnapshot);

  const currentCodePaths = new Set(codeFiles.map((f) => f.filePath));
  const canReuseArchetypesCandidate = canReusePrevious
    && codeFiles.every((file) => previousCodeMetaByPath.has(file.filePath));
  const previousArchetypesArtifact = canReuseArchetypesCandidate
    ? await readOwn(INDEX_ARTIFACTS.archetypes)
    : null;
  const archetypesUsable = canReuseArchetypesCandidate
    && previousArchetypesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(previousArchetypesArtifact.items)
    && previousArchetypesArtifact.items.length === codeFiles.length
    && previousArchetypesArtifact.items.every((item) => currentCodePaths.has(item.filePath));

  // Reuse cached archetypes only when every indexed code file is unchanged, or when they come out the same
  const classified = archetypesUsable && filesToParse.length === 0 ? null : classifyArchetypes(fileRecords, symbols);
  const canReuseArchetypes = archetypesUsable && (!classified || sameRowsByOwner(previousArchetypesArtifact.items, classified, (item) => item.filePath));
  const archetypes = canReuseArchetypes ? previousArchetypesArtifact.items : classified;
  imports = resolvePolyglotImports(imports, new Set(codeFiles.map((f) => f.filePath)), { rootDir: absoluteRoot });
  const needsAliasContext = importsNeedAliasContext(imports);
  const sameSymbols = canReuseAllParsedArtifacts || (previousRows !== null && sameRowsByOwner(previousRows.symbols, symbols, (item) => item?.filePath));
  // Links also depend on path settings (pythonpath, package-dir) that no code edit shows: always compare them.
  const sameImports = (previousRows !== null && sameRowsByOwner(previousRows.imports, imports, (item) => item?.from));
  canReuseTestsMap &&= sameImports;
  const testsMap = canReuseTestsMap
    ? previousTestsMapArtifact.items
    : buildTestsMap(fileRecords, imports);
  const sameCalls = canReuseAllParsedArtifacts || (previousRows !== null && sameRowsByOwner(previousRows.calls, calls, (item) => item?.filePath));
  const canReuseGraphArtifactsCandidate = canReusePrevious
    && (filesToParse.length === 0 || (sameImports && canReuseArchetypes))
    && haveStableTrackedFileIdentities(previousCodeFileRecords, codeFiles);
  const [previousRelationsArtifact, previousAnalogsArtifact] = canReuseGraphArtifactsCandidate
    ? await Promise.all([
        readOwn(INDEX_ARTIFACTS.relations),
        readOwn(INDEX_ARTIFACTS.analogs),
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
    : buildRelations(fileRecords, archetypes, testsMap, resolvedImportsBySource, resolvedStyleImportsBySource);
  const analogs = canReuseAnalogs
    ? previousAnalogsArtifact.items
    : buildAnalogs(fileRecords, archetypes, relations, resolvedImportsBySource);

  const generatedAt = new Date().toISOString();

  // No partial artifact publish: an abort landing after parsing (during the
  // artifact-graph phases above) must not replace any artifact either, so the
  // whole write block sits behind this gate.
  assertNotAborted(signal, 'publish');
  // Invalidate the process-lifetime artifact caches BEFORE the first write:
  // clearing only after all writes leaves a window where queued/concurrent
  // reads in this process keep serving the pre-rebuild generation (C80-08).
  const preservedRuntimeCaches = canReuseFilesArtifact
    && canReuseAllParsedArtifacts
    && canReuseTestsMap
    && canReuseHotspots
    && canReuseArchetypes
    && canReuseRelations
    && canReuseAnalogs;
  if (!preservedRuntimeCaches) {
    clearIndexArtifactCache(absoluteRoot);
    RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
  }
  await fs.mkdir(indexDir, { recursive: true });
  // What is not written below was read and matched above, so its recorded digest stays true.
  const artifactDigests = Object.fromEntries(Object.values(INDEX_ARTIFACTS).filter((name) => recordedDigests?.[name]).map((name) => [name, recordedDigests[name]]));
  if (!canReuseFilesArtifact) {
    artifactDigests[INDEX_ARTIFACTS.files] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: fileRecords });
  }
  for (const [name, same, items] of [[INDEX_ARTIFACTS.symbols, sameSymbols, symbols], [INDEX_ARTIFACTS.imports, sameImports, imports], [INDEX_ARTIFACTS.calls, sameCalls, calls]]) {
    if (!same) artifactDigests[name] = await writeArtifact(absoluteRoot, name, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items });
  }
  if (!canReuseTestsMap) {
    artifactDigests[INDEX_ARTIFACTS.testsMap] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: testsMap });
  }
  if (!canReuseHotspots) {
    artifactDigests[INDEX_ARTIFACTS.hotspots] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: bugIndexSnapshot, items: hotspots });
  }
  if (!canReuseArchetypes) {
    artifactDigests[INDEX_ARTIFACTS.archetypes] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: archetypes });
  }
  if (!canReuseRelations) {
    artifactDigests[INDEX_ARTIFACTS.relations] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.relations, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: styleSnapshot, items: relations });
  }
  if (!canReuseAnalogs) {
    artifactDigests[INDEX_ARTIFACTS.analogs] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: styleSnapshot, items: analogs });
  }
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.meta, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    factRules: FACT_RULES,
    sourceFingerprint,
    artifactDigests,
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
    // V5-18:267 why reuse was safe: the actual basis per reused file (digest,
    // mtime for digest-less over-cap files), omitted when nothing was reused.
    reuseBasis: reusedCodeFileCount > 0 ? [...reusedFileBases].sort().join('+') : undefined,
    reusedTestsMap: canReuseTestsMap,
    reusedHotspots: canReuseHotspots,
    reusedRelations: canReuseRelations,
    reusedAnalogs: canReuseAnalogs,
    // Rows that came out as they were although a file was parsed again; what is derived from them alone was kept.
    unchangedRows: { symbols: sameSymbols, imports: sameImports, calls: sameCalls },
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

// ── Incremental refresh (TASK-023) ──
// `changedFiles` hints merge exactly those paths into the existing artifacts, without
// discovery, only when EVERY gate holds: each hint is a safe relative path; the previous
// artifacts carry the current schema and a source fingerprint; every stat/read resolves
// (ENOENT = deletion, else full discovery); every hint's realpath stays inside the root;
// every reused artifact is a well-formed, contained item array.
// Style files are not in files.json, so the previous style list must survive in the
// relations artifact's source snapshot, or the fingerprint could not match a clean rebuild.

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

// The merge reuses every item of these artifacts verbatim and groups them by
// the covered file path. They are only safe to reuse when the array is present
// and every entry is a well-formed item whose covered path the files artifact
// still tracks — a malformed or foreign entry falls back to the bounded full
// path instead of publishing a partial artifact.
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

// C92-B-02: every rejection from tryIncrementalIndexUpdate carries a reason
// (and, for integrity failures, a detail string) instead of a bare null, so a
// torn or corrupted artifact set lands on the build summary as
// incrementalFallbackReason rather than silently forcing 'full' forever.

// Stat every hinted path: upsert, removal, or no-op for extensions discovery never indexes.
// Returns null when a hint is ambiguous (the caller runs full discovery). Containment is
// re-checked on the RESOLVED path: stat and readFile follow symlinks out of the root.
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

    // New ignore rules add and drop files no hint names: only full discovery sees them.
    if (path.basename(relativePath) === '.gitignore') return null;

    // An accented name in another Unicode spelling than the index has (see indexedSpelling) would become a second row
    // beside the old one: discovery decides which spelling counts.
    if (!/^[\x00-\x7f]*$/.test(relativePath) && !previousRecordsByPath.has(relativePath)) {
      const composed = relativePath.normalize('NFC');
      if (relativePath !== composed || [...previousRecordsByPath.keys()].some((known) => known.normalize('NFC') === composed)) return null;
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

  const unlisted = pathsDiscoveryLeavesOut(rootDir, [...upserts.keys(), ...styleUpserts].filter((p) => !previousRecordsByPath.has(p)));
  if (!unlisted) return null;
  for (const relativePath of unlisted) {
    upserts.delete(relativePath);
    styleUpserts.delete(relativePath);
    const at = pendingHash.indexOf(relativePath);
    if (at >= 0) pendingHash.splice(at, 1);
  }

  // One native batch when available; any miss falls to the JS reference.
  const nativeHashes = await hashInBatch(rootDir, pendingHash, { maxBytes: MAX_CONTENT_HASH_BYTES });
  for (const relativePath of pendingHash) {
    const record = upserts.get(relativePath);
    record.sha256 = nativeHashes?.has(relativePath)
      ? nativeHashes.get(relativePath)
      : await hashFileContent(path.join(rootDir, relativePath), record.size);
  }

  return { upserts, removals, styleUpserts, styleRemovals };
}

// A path the index does not hold yet is taken only if discovery would list it too: not git-ignored, and without
// git not under a dot-directory. Returns the ones to leave out, or null when git has a repository here but no answer.
function pathsDiscoveryLeavesOut(rootDir, paths) {
  if (paths.length === 0) return [];
  const list = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const outsideGit = () => paths.filter((p) => p.split('/').slice(0, -1).some(shouldSkipDirectory));
  const listed = runGit(rootDir, ['--literal-pathspecs', ...list, '--', ...paths], DEFAULT_DISCOVERY_DEADLINE_MS);
  if (listed === null) {
    return runGit(rootDir, ['rev-parse', '--is-inside-work-tree'], DEFAULT_DISCOVERY_DEADLINE_MS) !== null ? null : outsideGit();
  }
  // Nothing listed for the whole project (ignored by an outer repository) reads as no git, as in discovery.
  if (listed === '' && runGit(rootDir, list, DEFAULT_DISCOVERY_DEADLINE_MS) === '') return outsideGit();
  const known = new Set(listed.split('\0').map((p) => p.normalize('NFC')));
  return paths.filter((p) => !known.has(p.normalize('NFC')));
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

  // Reused items are merged verbatim: each artifact must be well-formed and hold the item
  // count meta recorded, or a truncated file would silently drop unchanged symbols.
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
  if (metaArtifact.factRules !== FACT_RULES) return { rejected: 'fact-rules-changed' };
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
  const { recorded: recordedDigests, intact } = await intactArtifacts(absoluteRoot, metaArtifact);
  const foreign = Object.keys(artifactItemCounts).filter((name) => !intact.has(name));
  if (foreign.length > 0) {
    return { rejected: recordedDigests ? 'previous-artifacts-not-from-one-build' : 'previous-artifacts-without-digests' };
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
  const nativeStyleHashes = await hashInBatch(absoluteRoot, sortedStylePaths, { maxBytes: MAX_CONTENT_HASH_BYTES });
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
  let imports = [];
  const calls = [];
  let reusedCodeFileCount = 0;
  // V5-18:267: the actual basis per reused file — a hinted file was re-checked
  // (digest, or mtime when digest-less); an unhinted file was carried verbatim.
  const reusedFileBases = new Set();

  // Full-path ordering: reused files first (sorted), then newly parsed files
  // (sorted), so a merged artifact carries the same item order a rebuild
  // produces for the same state.
  for (const file of codeFiles) {
    if (parsedSet.has(file.filePath)) {
      continue;
    }
    reusedFileBases.add(hintUpdates.upserts.has(file.filePath)
      ? reuseBasisFor(file)
      : 'outside-hint-set');
    symbols.push(...(previousSymbolsByPath.get(file.filePath) ?? []));
    imports.push(...(previousImportsByPath.get(file.filePath) ?? []));
    calls.push(...(previousCallsByPath.get(file.filePath) ?? []));
    reusedCodeFileCount += 1;
  }

  let parsed = [];
  if (parsedFiles.length > 0) {
    const nativeStrips = await prepareNativeStrips(absoluteRoot, parsedFiles, codeFiles);
    parsed = await mapLimit(parsedFiles, INDEX_PARSE_BATCH_SIZE, async (filePath) => {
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
            ...extractPolyglotImports(filePath, content),
          ],
          calls: extractFunctionCalls(filePath, scriptContent),
          facts: factsOf(filePath, content),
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

  recordFacts([...hintUpdates.upserts.values()].filter((r) => CODE_EXTENSIONS.has(r.ext)), previousRecordsByPath, parsedFiles, parsed);
  // Derived artifacts are recomputed in memory from the merged inputs — the
  // expensive work being avoided is discovery and re-parsing, not these pure
  let canReuseTestsMap = haveStableTrackedFileIdentities(filesArtifact.items, mergedFileRecords)
    && intact.has(INDEX_ARTIFACTS.testsMap)
    && testsMapArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(testsMapArtifact.items);

  const bugIndexSnapshot = await readBugIndexSnapshot(absoluteRoot);

  const canReuseHotspots = hotspotsArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && intact.has(INDEX_ARTIFACTS.hotspots)
    && Array.isArray(hotspotsArtifact.items)
    && areBugIndexSnapshotsEqual(hotspotsArtifact?.sourceSnapshot, bugIndexSnapshot);
  const hotspots = canReuseHotspots ? hotspotsArtifact.items : await buildHotspots(absoluteRoot, bugIndexSnapshot);

  const archetypes = classifyArchetypes(mergedFileRecords, symbols);
  const canReuseArchetypes = intact.has(INDEX_ARTIFACTS.archetypes)
    && archetypesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION
    && Array.isArray(archetypesArtifact.items)
    && sameRowsByOwner(archetypesArtifact.items, archetypes, (item) => item?.filePath);
  const archetypeItems = canReuseArchetypes ? archetypesArtifact.items : archetypes;

  imports = resolvePolyglotImports(imports, new Set(codeFiles.map((f) => f.filePath)), { rootDir: absoluteRoot });
  const needsAliasContext = importsNeedAliasContext(imports);
  const importAliasState = needsAliasContext
    ? await loadImportAliasContextState({ rootDir: absoluteRoot })
    : null;
  const importAliasContext = importAliasState?.context ?? null;
  const styleSnapshot = {
    styleFiles: styleFilePaths,
    importAliasSnapshot: importAliasState?.snapshot ?? [],
  };

  const sameSymbols = !parsedArtifactsChanged || sameRowsByOwner(symbolsArtifact.items, symbols, (item) => item?.filePath);
  // Links also depend on path settings (pythonpath, package-dir) that no code edit shows: always compare them.
  const sameImports = sameRowsByOwner(importsArtifact.items, imports, (item) => item?.from);
  canReuseTestsMap &&= sameImports;
  const testsMap = canReuseTestsMap ? testsMapArtifact.items : buildTestsMap(mergedFileRecords, imports);
  const sameCalls = !parsedArtifactsChanged || sameRowsByOwner(callsArtifact.items, calls, (item) => item?.filePath);
  const graphInputsChanged = codeIdentitiesChanged || !sameImports || !canReuseArchetypes || !canReuseTestsMap || styleListChanged;
  const canReuseRelations = !graphInputsChanged
    && areStringArraysEqual(relationsArtifact?.sourceSnapshot?.styleFiles, styleFilePaths)
    && arePathSnapshotsEqual(relationsArtifact?.sourceSnapshot?.importAliasSnapshot, styleSnapshot.importAliasSnapshot);
  const canReuseAnalogs = canReuseRelations
    && intact.has(INDEX_ARTIFACTS.analogs)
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
  const artifactDigests = Object.fromEntries(Object.entries(recordedDigests).filter(([name]) => intact.has(name)));
  if (recordsChanged) {
    artifactDigests[INDEX_ARTIFACTS.files] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: mergedFileRecords });
  }
  for (const [name, same, items] of [[INDEX_ARTIFACTS.symbols, sameSymbols, symbols], [INDEX_ARTIFACTS.imports, sameImports, imports], [INDEX_ARTIFACTS.calls, sameCalls, calls]]) {
    if (!same) artifactDigests[name] = await writeArtifact(absoluteRoot, name, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items });
  }
  if (!canReuseTestsMap) {
    artifactDigests[INDEX_ARTIFACTS.testsMap] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: testsMap });
  }
  if (!canReuseHotspots) {
    artifactDigests[INDEX_ARTIFACTS.hotspots] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: bugIndexSnapshot, items: hotspots });
  }
  if (!canReuseArchetypes) {
    artifactDigests[INDEX_ARTIFACTS.archetypes] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: archetypeItems });
  }
  if (!canReuseRelations) {
    artifactDigests[INDEX_ARTIFACTS.relations] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.relations, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: styleSnapshot, items: relations });
  }
  if (!canReuseAnalogs) {
    artifactDigests[INDEX_ARTIFACTS.analogs] = await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, sourceSnapshot: styleSnapshot, items: analogs });
  }
  if (stateChanged || Object.keys(artifactDigests).some((name) => artifactDigests[name] !== recordedDigests[name])) {
    // Refresh the fingerprint over the merged discovery view (tracked records
    // + persisted style list), so staleness detection agrees with a clean
    // rebuild of the same disk state.
    await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.meta, {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      factRules: FACT_RULES,
      sourceFingerprint: refreshedFingerprint,
      artifactDigests,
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
    RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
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
    // V5-18:267 why reuse was safe: the actual basis per reused file (hinted digest/mtime check, or carried verbatim).
    reuseBasis: reusedCodeFileCount > 0 ? [...reusedFileBases].sort().join('+') : undefined,
    reusedTestsMap: canReuseTestsMap,
    reusedHotspots: canReuseHotspots,
    reusedRelations: canReuseRelations,
    reusedAnalogs: canReuseAnalogs,
    // Rows that came out as they were although a file was parsed again; what is derived from them alone was kept.
    unchangedRows: { symbols: sameSymbols, imports: sameImports, calls: sameCalls },
    preservedRuntimeCaches,
    mode: 'incremental',
    parsedFiles,
    removedFiles: [...hintUpdates.removals].sort((a, b) => a.localeCompare(b)),
  };
}

// ── Query Index ──

// The `callable` symbol regex matches any `const x = (`, so it also captures plain
// parenthesised expressions such as `const rows = (items ?? [])`. Harmless for fuzzy
// ranking, misleading in an outline that is read as a map of the file's API. Those rows
// stay in symbols.json and are dropped here instead.
function isFunctionLikeSignature(signature) {
  const normalized = String(signature ?? '');
  // computeSignature only appends `=>` directly after a balanced parameter list, so a
  // trailing arrow is a reliable marker and body text that merely contains one is not.
  if (normalized.endsWith('=>')) {
    return true;
  }
  // `function`/`class` must belong to the declaration head, not to body text the bounded
  // scan happened to include.
  return /\b(?:function|class)\b/.test(normalized.split('(')[0]);
}

// Reads symbols.json through the existing readArtifact cache (no new file reads, no new
// cache). Never throws: an absent file, a missing artifact, or a stale schema all resolve
// to [] so callers can render an outline block unconditionally.
const OUTLINE_WINDOW = 12; // matches OUTLINE_SYMBOLS_LIMIT in the CLI printers

// `focus`: symbol names the query matched (see queryMatchedSymbolNames); they are pinned into
// the first OUTLINE_WINDOW rows even when unexported, so the printed outline shows the hit.
export async function getFileOutline({ rootDir = process.cwd(), filePath, limit = 12, focus = null } = {}) {
  if (!filePath) {
    return Object.freeze([]);
  }

  const absoluteRoot = path.resolve(rootDir);
  const symbolsArtifact = await readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols);
  const safeSymbolsArtifact = ensureArtifact(symbolsArtifact);
  if (safeSymbolsArtifact.schemaVersion !== INDEX_SCHEMA_VERSION) {
    return Object.freeze([]);
  }

  // The index stores root-relative paths; callers also pass ./x and absolute ones.
  const wanted = await indexedSpelling(absoluteRoot, normalizeRelative(absoluteRoot, path.resolve(absoluteRoot, filePath)));
  const rows = safeItems(safeSymbolsArtifact)
    .filter((item) => item?.filePath === wanted && item?.line !== null && item?.line !== undefined)
    .filter((item) => item?.type !== 'callable' || isFunctionLikeSignature(item?.signature))
    .sort((a, b) => a.line - b.line);

  const seenNames = new Set();
  const deduped = [];
  for (const item of rows) {
    if (seenNames.has(item.name)) {
      continue;
    }
    seenNames.add(item.name);
    deduped.push(item);
  }
  // The first OUTLINE_WINDOW rows (what the CLI prints) hold exported/top-level symbols
  // first; unexported functions and class methods only take the remaining slots. Each
  // part stays in line order, and rows beyond the window follow in line order.
  const window = Number.isFinite(limit) ? limit : OUTLINE_WINDOW;
  let kept = deduped;
  if (deduped.length > window) {
    const pinned = new Set(focus ?? []);
    const isPinned = (item) => pinned.has(item.name);
    const ranked = [
      ...deduped.filter(isPinned),
      ...deduped.filter((item) => !isPinned(item) && !isLocalOutlineRow(item)),
      ...deduped.filter((item) => !isPinned(item) && isLocalOutlineRow(item)),
    ];
    const head = ranked.slice(0, window).sort((a, b) => a.line - b.line);
    const inHead = new Set(head);
    kept = [...head, ...deduped.filter((item) => !inHead.has(item))];
  }

  return Object.freeze(
    kept.slice(0, limit).map((item) => Object.freeze({
      line: item.line,
      name: item.name,
      type: item.type,
      signature: item.signature ?? null,
    })),
  );
}

// contentLane=false skips the error-string content search (context-resolution paths never pay for it).
export async function queryCodeIndex({ rootDir = process.cwd(), query, limit = 5, contentLane = true, semantic = false } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) return [];
  if (limit <= 0) return Object.freeze([]);

  const absoluteRoot = path.resolve(rootDir);
  const queryDescriptor = buildSearchDescriptor(normalizedQuery, { expandVietnameseAliases: true });
  if (queryDescriptor.tokens.size === 0) return Object.freeze([]);
  const queryCacheKey = JSON.stringify({
    rootDir: absoluteRoot,
    query: normalizedQuery,
    limit,
    contentLane,
    semantic: semantic ? await semanticCacheSignature(absoluteRoot) : 0,
  });
  if (QUERY_RESULT_CACHE.has(queryCacheKey)) {
    return QUERY_RESULT_CACHE.get(queryCacheKey);
  }
  const queryPromise = (async () => {
    // `laneStatus.fellBack`: the lane was asked for (question-shaped, lexical not decisive) and
    // produced nothing (timeout / HTTP error / no vectors). Such a result must not be cached.
    const laneStatus = { fellBack: false };
    const { files, searchDescriptorsByFile, tokenWeights } = await loadQuerySearchBundle(absoluteRoot);
    const preferredArchetypes = inferPreferredArchetypes(queryDescriptor.tokens);
    const includeLikelyTestFiles = shouldIncludeLikelyTestFiles(queryDescriptor);

    const directScores = new Map();
    for (const file of safeItems(files)) {
      const filePath = file.filePath;
      if (typeof filePath !== 'string' || !filePath || (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles)) continue;
      const searchDescriptor = searchDescriptorsByFile.get(filePath) ?? createFileSearchDescriptor({ filePath, symbols: [] });
      const { score, reasons } = scoreDirectFileMatch({
        queryDescriptor,
        rawQuery: normalizedQuery,
        filePath,
        searchDescriptor,
        tokenWeights,
      });

      if (score > 0) {
        directScores.set(filePath, { filePath, score, reasons: [...new Set(reasons)] });
      }
    }

    // Content lane: a message-like query with no confident symbol/path hit also searches
    // file contents through the existing bounded fallback search. It only adds a bounded
    // bonus, so it can never displace a confident hit (those skip the lane entirely).
    let bestDirect = 0;
    let contentLaneRan = false;
    let contentCutShort = [];
    for (const entry of directScores.values()) {
      bestDirect = Math.max(bestDirect, entry.score);
    }
    if (contentLane && bestDirect < CONTENT_LANE_CONFIDENT_SCORE && queryDescriptor.tokens.size >= CONTENT_LANE_MIN_TOKENS && looksLikeLiteralMessage(normalizedQuery)) {
      contentLaneRan = true;
      // A literal message sits on one source line: every query token must share the matched
      // line, otherwise this is a scattered token hit, not the message. The scan order and the
      // count/byte caps are functions of the index and file contents only (never of load or of
      // ripgrep being installed); wall-clock is a safety cap that reports 'time-budget'.
      const messageTokens = [...new Set(normalizeIdentifierTokens(queryDescriptor.rawLower))];
      let lineHits = [];
      try {
        const ordered = rankContentLaneFiles({
          files, searchDescriptorsByFile, tokenWeights, queryTokens: queryDescriptor.tokens, includeLikelyTestFiles,
        });
        const scan = await scanContentLane({ absoluteRoot, ordered, tokens: messageTokens, limit: CONTENT_LANE_LIMIT });
        lineHits = scan.hits;
        contentCutShort = scan.truncated;
      } catch {
        contentCutShort = ['error'];
      }
      lineHits.forEach((row, index) => {
        const existing = directScores.get(row.filePath);
        const reason = `content_match:${row.filePath}${row.line ? `:${row.line}` : ''}`;
        if (existing) {
          existing.score += CONTENT_LANE_BONUS;
          existing.reasons = [...new Set([...(existing.reasons ?? []), reason])];
        } else {
          directScores.set(row.filePath, {
            filePath: row.filePath,
            score: CONTENT_LANE_ONLY_SCORE - index * 0.1,
            reasons: [reason],
          });
        }
      });
    }

    if (directScores.size === 0) {
      const onlySemantic = semantic ? await applySemanticLane({ absoluteRoot, query: normalizedQuery, ranked: [], includeLikelyTestFiles, files, laneStatus }) : null;
      if (laneStatus.fellBack) QUERY_RESULT_CACHE.delete(queryCacheKey);
      if (onlySemantic) return withContentLaneStatus(freezeQueryResults(onlySemantic.slice(0, limit)), contentLaneRan, contentCutShort);
      return withContentLaneStatus(Object.freeze([]), contentLaneRan, contentCutShort, laneStatus.fellBack);
    }

    const {
      hotspotScores,
      testsMapBySource: testsBySource,
      resolvedImportsBySource,
      importersByTarget,
      archetypeByFile,
    } = await loadQuerySupportBundle(absoluteRoot);

    const enrichedDirectScores = new Map();
    for (const [filePath, entry] of directScores) {
      let score = entry.score;
      const reasons = [...(entry.reasons ?? [])];
      const archetype = archetypeByFile.get(filePath) ?? 'other';
      if (preferredArchetypes.has(archetype)) {
        score += 4;
        reasons.push(`archetype_hint:${archetype}`);
      }

      enrichedDirectScores.set(filePath, {
        filePath,
        score,
        reasons: [...new Set(reasons)],
        tests: testsBySource.get(filePath) ?? [],
      });
    }

    const relatedScores = applyImportGraphBoosts({
      directScores: enrichedDirectScores,
      resolvedImportsBySource,
      importersByTarget,
      testsMapBySource: testsBySource,
    });
    const boosted = capBoostLift({
      directScores,
      scores: applyHotspotBoosts({ scores: relatedScores, hotspotScores }),
    });
    const ranked = [...boosted.values()].map((entry) => ({ ...entry, score: finalizeScore(entry) })).sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath));
    const fused = contentLane && ranked.length > 0 && ranked[0].score < FUSION_WEAK_SCORE && queryDescriptor.tokens.size >= FUSION_MIN_TOKENS
      ? await fuseWeakQuery({ absoluteRoot, query: normalizedQuery, ranked, searchDescriptorsByFile, includeLikelyTestFiles })
      : null;
    const semanticMerged = !fused && semantic ? await applySemanticLane({ absoluteRoot, query: normalizedQuery, ranked, includeLikelyTestFiles, files, laneStatus }) : null;
    if (laneStatus.fellBack) QUERY_RESULT_CACHE.delete(queryCacheKey);
    return withContentLaneStatus(freezeQueryResults((fused ?? semanticMerged ?? ranked).slice(0, limit)), contentLaneRan, contentCutShort, laneStatus.fellBack);
  })().catch((error) => {
    QUERY_RESULT_CACHE.delete(queryCacheKey);
    throw error;
  });

  QUERY_RESULT_CACHE.set(queryCacheKey, queryPromise);
  return queryPromise;
}

// Real-embedding lane: only when the CLI passes semantic:true AND UKIT_INDEX_EMBED_URL is set.
// Applies to question-shaped queries only; any problem returns null (lexical result unchanged).
const SEMANTIC_CONFIDENT_MARGIN = 2;
async function applySemanticLane({ absoluteRoot, query, ranked, includeLikelyTestFiles, files, laneStatus = {} }) {
  try {
    if (!embedConfig() || !looksLikeQuestion(query)) return null;
    // Lexical is already decisive (top-1 clear of top-2): keep it exactly, no network call.
    if (ranked.length > 1 && ranked[0].score - ranked[1].score >= SEMANTIC_CONFIDENT_MARGIN) return null;
    const known = new Set(safeItems(files).map((f) => f?.filePath));
    const candidates = await semanticCandidates({
      rootDir: absoluteRoot,
      query,
      // Vectors can outlive a deleted/renamed file: only paths in the current index qualify.
      accept: (filePath) => known.has(filePath) && (includeLikelyTestFiles || !isLikelyTestFilePath(filePath)),
      weight: mirrorPrior,
    });
    const fused = fuseSemantic({ ranked, candidates });
    if (!fused) laneStatus.fellBack = true;
    return fused;
  } catch {
    laneStatus.fellBack = true;
    return null;
  }
}

// Opt-in lane fusion (default OFF): a weak natural-language query (best score below
// FUSION_WEAK_SCORE, >= FUSION_MIN_TOKENS tokens) is re-ranked by RRF over the scored list
// and a hashed-embedding lane (the retriever.js vector lane). Enabled by
// `.ukit/storage/config.json` -> index.fusion === true or UKIT_INDEX_FUSION=1. The flag is
// read only after the weak gate passes, and contentLane:false callers (hooks/resolveContext)
// never reach it. Never throws; async fs only.
const FUSION_WEAK_SCORE = 6;
const FUSION_MIN_TOKENS = 4;
const FUSION_RRF_K = 5;
const FUSION_VECTOR_WEIGHT = 1;
const FUSION_LANE_LIMIT = 100;
const FUSION_DOC_VECTORS = new WeakMap();

// Inlined copy of src/core/codeintel/vectorProvider.js hashVectorize/cosine (256 dims, FNV-1a
// word + trigram features, L2-normalized) so the shipped index-core.mjs stays dependency-free.
function fusionFnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hashVectorize(text) {
  const dims = 256;
  const vec = new Array(dims).fill(0);
  for (const token of String(text ?? '').normalize('NFC').split(/[^\p{L}\p{M}\p{N}_$]+/u).map((t) => t.toLowerCase()).filter(Boolean)) {
    vec[fusionFnv1a(`w:${token}`) % dims] += 1;
    const padded = `#${token}#`;
    for (let i = 0; i + 3 <= padded.length; i += 1) vec[fusionFnv1a(`t:${padded.slice(i, i + 3)}`) % dims] += 0.1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (norm > 0) for (let i = 0; i < dims; i += 1) vec[i] /= norm;
  return vec;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

// For the test that keeps both copies the same.
export { hashVectorize as fusionHashVectorize };

async function isFusionEnabled(absoluteRoot) {
  if (process.env.UKIT_INDEX_FUSION === '1') return true;
  if (process.env.UKIT_INDEX_FUSION === '0') return false;
  try {
    const config = JSON.parse((await fs.readFile(path.join(absoluteRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, ''));
    return config?.index?.fusion === true;
  } catch {
    return false;
  }
}

async function fuseWeakQuery({ absoluteRoot, query, ranked, searchDescriptorsByFile, includeLikelyTestFiles }) {
  try {
    if (!(await isFusionEnabled(absoluteRoot))) return null;
    let docVectors = FUSION_DOC_VECTORS.get(searchDescriptorsByFile);
    if (!docVectors) {
      docVectors = new Map();
      for (const [filePath, descriptor] of searchDescriptorsByFile) {
        docVectors.set(filePath, hashVectorize(`${filePath} ${(descriptor.symbols ?? []).map((s) => s.name).join(' ')}`));
      }
      FUSION_DOC_VECTORS.set(searchDescriptorsByFile, docVectors);
    }
    const queryVector = hashVectorize(query);
    const vectorLane = [];
    for (const [filePath, vector] of docVectors) {
      if (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles) continue;
      const similarity = cosineSimilarity(queryVector, vector);
      if (similarity > 0) vectorLane.push([filePath, similarity]);
    }
    vectorLane.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const vectorPaths = vectorLane.slice(0, FUSION_LANE_LIMIT).map(([filePath]) => filePath);
    const indexPaths = ranked.slice(0, FUSION_LANE_LIMIT).map((entry) => entry.filePath);
    const rrf = new Map();
    indexPaths.forEach((filePath, i) => rrf.set(filePath, (rrf.get(filePath) ?? 0) + 1 / (FUSION_RRF_K + i + 1)));
    vectorPaths.forEach((filePath, i) => rrf.set(filePath, (rrf.get(filePath) ?? 0) + FUSION_VECTOR_WEIGHT / (FUSION_RRF_K + i + 1)));
    const byPath = new Map(ranked.map((entry) => [entry.filePath, entry]));
    const order = [...rrf.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([filePath]) => filePath);
    const floor = ranked[ranked.length - 1].score;
    const merged = order.map((filePath) => byPath.get(filePath)
      ?? { filePath, score: Math.min(0.01, floor), reasons: ['fusion:vector'], tests: [] });
    await emitFusionTelemetry(absoluteRoot, { query, indexPaths, vectorPaths, mergedPaths: merged.map((e) => e.filePath) });
    return merged;
  } catch {
    return null;
  }
}

// Same event shape and file as retriever.js emitRetrieverLaneTelemetry (query stored as sha256).
async function emitFusionTelemetry(absoluteRoot, { query, indexPaths, vectorPaths, mergedPaths }) {
  try {
    const event = {
      ts: Date.now(),
      query: crypto.createHash('sha256').update(String(query ?? '')).digest('hex'),
      mode: 'index-query',
      lanes: {
        index: { hits: indexPaths.length, weightUsed: 1, paths: indexPaths },
        vector: { hits: vectorPaths.length, weightUsed: FUSION_VECTOR_WEIGHT, paths: vectorPaths },
      },
      mergedPaths: mergedPaths.slice(0, 100),
      merge: 'rrf',
    };
    const filePath = path.join(absoluteRoot, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await withFileLock(filePath, async () => {
      try {
        const st = await fs.stat(filePath);
        if (st.size > 3 * 1024 * 1024) {
          // Same limits as retriever.js: the newest lines within 2 MiB and 2000 lines.
          const lines = (await fs.readFile(filePath, 'utf8')).split('\n').filter(Boolean);
          let from = lines.length;
          let bytes = 0;
          while (from > 0 && lines.length - from < 2000) {
            bytes += Buffer.byteLength(lines[from - 1], 'utf8') + 1;
            if (bytes > 2 * 1024 * 1024 && from < lines.length) break;
            from -= 1;
          }
          const kept = lines.slice(from);
          await fs.writeFile(filePath, kept.length ? `${kept.join('\n')}\n` : '', 'utf8');
        }
      } catch {
        // Missing file is fine; append below recreates it.
      }
      await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf8');
    });
  } catch {
    // Telemetry is advisory.
  }
}

// ── Analog Query ──
export async function queryAnalog({ rootDir = process.cwd(), filePath, limit = 5 } = {}) {
  const normalizedFilePath = String(filePath ?? '').trim();
  if (!normalizedFilePath) return [];

  const absoluteRoot = path.resolve(rootDir);
  const analogCacheKey = JSON.stringify({
    rootDir: absoluteRoot,
    filePath: normalizedFilePath,
    limit,
  });
  if (ANALOG_RESULT_CACHE.has(analogCacheKey)) {
    return ANALOG_RESULT_CACHE.get(analogCacheKey);
  }
  const analogPromise = readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs)
    .then((analogs) => {
      const safeAnalogs = ensureArtifact(analogs);
      const entry = safeItems(safeAnalogs).find((item) => item.filePath === normalizedFilePath);
      if (!entry) return Object.freeze([]);
      // `entry.analogs` is an item-row field that can be hand-corrupted into a
      // truthy non-array (e.g. analogs: 42) — `?.slice` and `?? []` do not fire
      // on those, so coerce before freezeAnalogResults' .map.
      const entryAnalogs = Array.isArray(entry.analogs) ? entry.analogs : [];
      return freezeAnalogResults(entryAnalogs.slice(0, limit));
    })
    .catch((error) => {
      ANALOG_RESULT_CACHE.delete(analogCacheKey);
      throw error;
    });

  ANALOG_RESULT_CACHE.set(analogCacheKey, analogPromise);
  return analogPromise;
}

export function clearIndexArtifactCache(rootDir = null) {
  if (!rootDir) {
    ARTIFACT_CACHE.clear();
    QUERY_SEARCH_BUNDLE_CACHE.clear();
    QUERY_SUPPORT_BUNDLE_CACHE.clear();
    QUERY_RESULT_CACHE.clear();
    ANALOG_RESULT_CACHE.clear();
    RELATED_TEST_LOOKUP_CACHE.clear();
    return;
  }

  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  for (const artifactPath of ARTIFACT_CACHE.keys()) {
    if (artifactPath.startsWith(indexDir)) {
      ARTIFACT_CACHE.delete(artifactPath);
    }
  }

  QUERY_SEARCH_BUNDLE_CACHE.delete(absoluteRoot);
  QUERY_SUPPORT_BUNDLE_CACHE.delete(absoluteRoot);
  for (const cacheKey of QUERY_RESULT_CACHE.keys()) {
    if (cacheKey.includes(`"rootDir":"${escapeJsonString(absoluteRoot)}"`)) {
      QUERY_RESULT_CACHE.delete(cacheKey);
    }
  }
  for (const cacheKey of ANALOG_RESULT_CACHE.keys()) {
    if (cacheKey.includes(`"rootDir":"${escapeJsonString(absoluteRoot)}"`)) {
      ANALOG_RESULT_CACHE.delete(cacheKey);
    }
  }
  RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
}

// Names of the symbols a query result matched, parsed from its `symbol_exact:` /
// `symbol_token:` reasons; feed to getFileOutline({ focus }).
export function queryMatchedSymbolNames(result) {
  const names = [];
  for (const reason of result?.reasons ?? []) {
    const match = /^symbol_(?:exact|compact|contains):([^:]+)$/.exec(reason) ?? /^symbol_token:([^:]+):/.exec(reason);
    if (match) {
      names.push(match[1]);
    }
  }
  return names;
}

// Non-enumerable (array equality and JSON stay unchanged), like boundedSourceSearch rows.truncated:
// `contentLane` is true when the content search ran; `contentLaneTruncated` lists why it was cut
// short ('verify-cap', 'time-budget', 'max-files', ...) so a partial scan never reads as "no match".
function withContentLaneStatus(results, ran, truncated, semanticFellBack = false) {
  // results arrive frozen, so copy before attaching the status and freeze again.
  const out = [...results];
  // true when the embedding lane was asked for and returned nothing: callers must not persist this result.
  Object.defineProperty(out, 'semanticFellBack', { value: Boolean(semanticFellBack), enumerable: false });
  Object.defineProperty(out, 'contentLane', { value: ran, enumerable: false });
  Object.defineProperty(out, 'contentLaneTruncated', { value: Object.freeze([...truncated]), enumerable: false });
  return Object.freeze(out);
}

function freezeQueryResults(results) {
  return Object.freeze(
    results.map((item) => Object.freeze({
      ...item,
      reasons: Object.freeze([...(item.reasons ?? [])]),
      tests: Object.freeze([...(item.tests ?? [])]),
    })),
  );
}

function freezeAnalogResults(results) {
  return Object.freeze(results.map((item) => Object.freeze({ ...item })));
}
// Returns the artifact's item rows as plain objects, dropping poisoned rows
// (null, undefined, primitives). Hand-corrupted or truncated `.cache/index/*.json`
// files can carry `items: [null]` or `items: "corrupted"` — every consumer that
// dereferences `item.filePath` must see only object rows.
function safeItems(artifact) {
  if (!artifact || typeof artifact !== 'object' || !Array.isArray(artifact.items)) {
    return [];
  }
  return artifact.items.filter((entry) => entry && typeof entry === 'object');
}

function ensureArtifact(artifact) {
  if (!artifact || typeof artifact !== 'object') {
    return { items: [] };
  }
  // A schema-current artifact whose `items` is not an array (truncated or
  // hand-corrupted JSON) must degrade to an empty item list — callers iterate
  // `items` unconditionally and a non-array value crashes the query path. Rows
  // that are not objects (null entries from partial writes) are dropped too.
  return {
    ...artifact,
    items: Array.isArray(artifact.items)
      ? artifact.items.filter((entry) => entry && typeof entry === 'object')
      : [],
  };
}

// C92-B-03 consumer symmetry: an artifact written under a different
// INDEX_SCHEMA_VERSION (older OR newer — a package downgrade leaves newer
// artifacts on disk) is treated as absent, exactly like getFileOutline's
// schema gate on symbols.json. Without it, queryCodeIndex scores the
// mismatched set and looks healthy while outline: silently disappears.
function safeSchemaArtifact(artifact) {
  const normalized = ensureArtifact(artifact);
  return normalized.schemaVersion === INDEX_SCHEMA_VERSION ? normalized : { items: [] };
}

// Cache keys come from JSON.stringify, so escape with it too (control characters included).
function escapeJsonString(value) {
  return JSON.stringify(String(value)).slice(1, -1);
}

// ── Context Resolver ──

const TASK_TYPE_BUDGETS = {
  trivial: { minFiles: 1, maxFiles: 2 },
  simple: { minFiles: 2, maxFiles: 5 },
  'shared-simple': { minFiles: 3, maxFiles: 8 },
  'non-trivial': { minFiles: 4, maxFiles: 8 },
};

const TRIVIAL_SIGNALS = ['typo', 'label', 'text', 'rename', 'color', 'spacing', 'toggle', 'config', 'comment'];

const RISKY_SIGNALS = [
  'auth', 'authentication', 'authorization', 'security', 'migration', 'uninstall',
  'password', 'token', 'permission', 'delete all', 'drop table', 'race', 'flaky',
  'flakiness', 'intermittent', 'timeout', 'deadlock', 'core', 'shared', 'runtime',
];
const EXPANSION_SIGNALS = [
  'similar',
  'same as',
  'like',
  'pattern',
  'clone',
  'analog',
  'follow',
  'example',
  'search',
  'find',
  'where',
  'which file',
  'across',
  'everywhere',
  'multiple',
  'project',
  'repo',
  'workspace',
  'all',
  'every',
];

// Signals must match whole words: bare `includes` let 'score' fire 'core',
// 'author' fire 'auth', 'context' fire 'text', and 'install ' fire 'all '.
// Common inflections (plural/past/-ing) still count — 'timeouts', 'migrations',
// 'deadlocked' — but 'authentication'/'authorization'/'flakiness' need explicit
// entries since their stems diverge from the base signal.
function escapeSignalRegExp(signal) {
  return signal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsSignalWord(lower, signals) {
  return signals.some((signal) => new RegExp(`\\b${escapeSignalRegExp(signal)}(?:s|es|ed|d|ing)?\\b`).test(lower));
}

// `./a/b.js`, an absolute path or Windows backslashes name the same file as the indexed repo-relative `a/b.js`; left as
// typed, the target matched no relations (no related tests) and could be listed twice. Outside the repo: unchanged.
// macOS opens `Đơn.ts` under both Unicode spellings, and git lists the composed one whatever the disk holds: a path
// the index does not know as written is looked up under its other spelling.
async function indexedSpelling(absoluteRoot, filePath) {
  if (/^[\x00-\x7f]*$/.test(filePath)) return filePath;
  const paths = safeItems(ensureArtifact(await readArtifact(absoluteRoot, INDEX_ARTIFACTS.files))).map((item) => item?.filePath);
  if (paths.includes(filePath)) return filePath;
  const composed = filePath.normalize('NFC');
  return paths.find((known) => known?.normalize('NFC') === composed) ?? filePath;
}

function toRepoTargetPath(rootDir, targetFile) {
  const inside = (root, file) => {
    const relative = path.relative(root, file);
    return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
      ? relative.split(path.sep).join('/')
      : null;
  };
  const root = path.resolve(rootDir);
  const absolute = path.resolve(root, String(targetFile));
  const direct = inside(root, absolute);
  if (direct) return direct;
  try {
    // The root or the path may be spelled through a symlink (macOS /tmp -> /private/tmp).
    return inside(realpathSync(root), path.join(realpathSync(path.dirname(absolute)), path.basename(absolute))) ?? targetFile;
  } catch {
    return targetFile;
  }
}

export async function resolveContext({
  rootDir = process.cwd(),
  intent = '',
  targetFile = null,
  taskType = null,
} = {}) {
  if (targetFile) targetFile = await indexedSpelling(path.resolve(rootDir), toRepoTargetPath(rootDir, targetFile));
  const classifiedType = taskType ?? classifyTask(intent);
  const budget = TASK_TYPE_BUDGETS[classifiedType] ?? TASK_TYPE_BUDGETS.simple;
  const queryWasUsed = shouldQueryIndex({ intent, targetFile, taskType: classifiedType });

  const result = {
    taskType: classifiedType,
    contextBudget: { ...budget, taskType: classifiedType },
    primaryTargets: [],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };

  if (targetFile) {
    addExplainedFile(result, 'primaryTargets', targetFile, 'explicit target');
  }

  if (queryWasUsed) {
    const queryResults = await queryCodeIndex({ rootDir, query: intent, limit: budget.maxFiles, contentLane: false });
    for (const qr of queryResults) {
      addExplainedFile(result, 'primaryTargets', qr.filePath, buildQueryReason(qr));
    }
  }

  if (result.primaryTargets.length === 0) {
    return result;
  }

  const { relationsArtifact, relationsMap } = await loadRelatedTestArtifacts({
    rootDir,
    analogsArtifact: { items: [] },
  });

  for (const primary of result.primaryTargets) {
    const rels = relationsMap.get(primary) ?? {};
    for (const testPath of Array.isArray(rels.tests) ? rels.tests : []) {
      addExplainedFile(result, 'relatedTests', testPath, `test linked to ${primary}`);
    }
    // `styles` is a relations field that can carry a truthy non-array after
    // hand-corruption (relations.styles: 42) — `?? []` does not fire on it.
    for (const stylePath of Array.isArray(rels.styles) ? rels.styles : []) {
      addExplainedFile(result, 'styleFiles', stylePath, `style imported by ${primary}`);
    }
  }

  const preferLocalizedDirectContext = shouldPreferLocalizedDirectTargetContext({
    result,
    taskType: classifiedType,
    targetFile,
    queryWasUsed,
  });

  if (!preferLocalizedDirectContext) {
    for (const primary of result.primaryTargets) {
      const rels = relationsMap.get(primary) ?? {};
      for (const absType of ['composables', 'utils', 'services']) {
        for (const absPath of rels[absType] ?? []) {
          if (result.primaryTargets.includes(absPath)) continue;
          addExplainedFile(result, 'sharedAbstractions', absPath, `related ${absType} used by ${primary}`);
        }
      }
    }

    const inferredTests = inferRelatedTestsFromArtifacts({
      candidateFiles: result.primaryTargets,
      analogsMap: new Map(),
      relationsMap,
      limit: budget.maxFiles,
    });

    for (const inferredTest of inferredTests) {
      addExplainedFile(result, 'relatedTests', inferredTest.filePath, inferredTest.reason);
    }
  }

  if (shouldLoadAnalogArtifacts({
    result,
    taskType: classifiedType,
    targetFile,
    maxFiles: budget.maxFiles,
    queryWasUsed,
    preferLocalizedDirectContext,
  })) {
    const { analogsMap } = await loadRelatedTestArtifacts({
      rootDir,
      relationsArtifact,
    });

    for (const primary of result.primaryTargets.slice(0, 2)) {
      const rawAnalogs = analogsMap.get(primary);
      const analogs = Array.isArray(rawAnalogs) ? rawAnalogs : [];
      for (const analog of analogs
        .filter((analogRow) => analogRow && typeof analogRow.filePath === 'string')
        .slice(0, 3)) {
        if (result.primaryTargets.includes(analog.filePath)) continue;
        addExplainedFile(
          result,
          'analogFiles',
          analog.filePath,
          `analog of ${primary}${analog.reason ? `; ${analog.reason}` : ''}`,
        );
      }
    }

    const inferredAnalogTests = inferRelatedTestsFromArtifacts({
      candidateFiles: result.primaryTargets,
      analogsMap,
      relationsMap,
      limit: budget.maxFiles,
    });

    for (const inferredTest of inferredAnalogTests) {
      addExplainedFile(result, 'relatedTests', inferredTest.filePath, inferredTest.reason);
    }
  }

  enforceContextBudget(result, budget.maxFiles);
  includeDirectTestTargets(result);

  return result;
}

export function classifyTask(intent) {
  const lower = intent.toLowerCase();

  if (containsSignalWord(lower, RISKY_SIGNALS)) {
    return 'non-trivial';
  }

  if (containsSignalWord(lower, TRIVIAL_SIGNALS)) {
    if (/\ball\b/.test(lower) || /\bevery\b/.test(lower) || /\bmultiple\b/.test(lower)) {
      return 'simple';
    }
    return 'trivial';
  }

  return 'simple';
}

function shouldQueryIndex({
  intent = '',
  targetFile = null,
  taskType = 'simple',
} = {}) {
  const normalizedIntent = String(intent || '').trim().toLowerCase();
  if (!normalizedIntent) {
    return false;
  }
  if (!targetFile) {
    return true;
  }
  if (taskType === 'non-trivial') {
    return true;
  }
  return containsSignalWord(normalizedIntent, EXPANSION_SIGNALS);
}

function enforceContextBudget(result, maxFiles) {
  const prioritizedGroups = [
    'primaryTargets',
    'relatedTests',
    'styleFiles',
    'sharedAbstractions',
    'analogFiles',
  ];
  const kept = new Set();

  for (const group of prioritizedGroups) {
    const nextItems = [];
    for (const item of result[group] ?? []) {
      if (kept.size >= maxFiles) break;
      if (kept.has(item)) continue;
      kept.add(item);
      nextItems.push(item);
    }
    result[group] = nextItems;
    result.explanations[group] = (result.explanations[group] ?? [])
      .filter((entry) => nextItems.includes(entry.filePath));
  }
}

function addExplainedFile(result, group, filePath, reason) {
  if (!result[group].includes(filePath)) {
    result[group].push(filePath);
  }

  const explanations = result.explanations[group] ?? [];
  const existing = explanations.find((entry) => entry.filePath === filePath);
  if (!existing) {
    explanations.push({ filePath, reason });
    result.explanations[group] = explanations;
    return;
  }

  if (!existing.reason.includes(reason)) {
    existing.reason = `${existing.reason}; ${reason}`;
  }
}

function shouldLoadAnalogArtifacts({
  result,
  taskType = 'simple',
  targetFile = null,
  maxFiles = 5,
  queryWasUsed = false,
  preferLocalizedDirectContext = false,
} = {}) {
  const selectedCount = countSelectedFiles(result);
  if (selectedCount >= maxFiles) {
    return false;
  }

  if (preferLocalizedDirectContext) {
    return false;
  }

  if (
    taskType === 'trivial'
    && targetFile
    && !queryWasUsed
    && (result.relatedTests?.length ?? 0) > 0
  ) {
    return false;
  }

  return true;
}

function shouldPreferLocalizedDirectTargetContext({
  result,
  taskType = 'simple',
  targetFile = null,
  queryWasUsed = false,
} = {}) {
  if (queryWasUsed || !targetFile) {
    return false;
  }

  if (taskType !== 'simple' && taskType !== 'trivial') {
    return false;
  }

  return isTestLikeFile(targetFile)
    || (result.relatedTests?.length ?? 0) > 0;
}

function countSelectedFiles(result) {
  const selected = new Set();
  for (const group of ['primaryTargets', 'relatedTests', 'styleFiles', 'sharedAbstractions', 'analogFiles']) {
    for (const filePath of result[group] ?? []) {
      selected.add(filePath);
    }
  }
  return selected.size;
}

function buildQueryReason(queryResult) {
  const reasons = queryResult.reasons ?? [];
  if (reasons.length === 0) return 'query match';
  return `query match: ${reasons.join(', ')}`;
}

function includeDirectTestTargets(result) {
  for (const primaryTarget of result.primaryTargets ?? []) {
    if (!isTestLikeFile(primaryTarget)) continue;
    addExplainedFile(result, 'relatedTests', primaryTarget, `direct test target ${primaryTarget}`);
  }
}

const RELATED_TEST_RELATION_TYPES = [
  { key: 'components', label: 'component' },
  { key: 'composables', label: 'composable' },
  { key: 'services', label: 'service' },
  { key: 'stores', label: 'store' },
  { key: 'utils', label: 'util' },
];

function buildRelatedTestLookups({
  analogsArtifact = { items: [] },
  relationsArtifact = { items: [] },
} = {}) {
  return {
    analogsMap: new Map(
      safeItems(analogsArtifact).map((item) => [item.filePath, safeArray(item.analogs)]),
    ),
    relationsMap: new Map(
      safeItems(relationsArtifact).map((item) => [item.filePath, normalizeRelations(item.relations)]),
    ),
  };
}

function inferRelatedTestsFromArtifacts({
  candidateFiles = [],
  analogsMap = new Map(),
  relationsMap = new Map(),
  limit = 5,
} = {}) {
  const normalizedCandidates = [...new Set(
    candidateFiles
      .map((filePath) => String(filePath ?? '').trim())
      .filter(Boolean),
  )];

  if (normalizedCandidates.length === 0) {
    return [];
  }

  const suggestions = new Map();

  for (const [candidateRank, candidateFile] of normalizedCandidates.entries()) {
    const rankPenalty = candidateRank * 5;
    const relations = normalizeRelations(relationsMap.get(candidateFile));

    addTestsFromSource({
      sourceFilePath: candidateFile,
      relationsMap,
      suggestions,
      score: 120 - rankPenalty,
      reason: `direct test for ${candidateFile}`,
    });

    for (const siblingFile of safeArray(relations.siblings).slice(0, 3)) {
      addTestsFromSource({
        sourceFilePath: siblingFile,
        relationsMap,
        suggestions,
        score: 90 - rankPenalty,
        reason: `sibling test via ${siblingFile}`,
      });
    }

    for (const analog of safeArray(analogsMap.get(candidateFile))
      .filter((analogRow) => analogRow && typeof analogRow.filePath === 'string')
      .slice(0, 3)) {
      addTestsFromSource({
        sourceFilePath: analog.filePath,
        relationsMap,
        suggestions,
        score: 80 + Math.round((Number(analog.score) || 0) * 20) - rankPenalty,
        reason: `analog test via ${analog.filePath}${analog.reason ? `; ${analog.reason}` : ''}`,
      });
    }

    for (const { key, label } of RELATED_TEST_RELATION_TYPES) {
      for (const relatedFile of safeArray(relations[key]).slice(0, 2)) {
        addTestsFromSource({
          sourceFilePath: relatedFile,
          relationsMap,
          suggestions,
          score: 60 - rankPenalty,
          reason: `${label} test via ${relatedFile}`,
        });
      }
    }
  }

  return [...suggestions.values()]
    .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
    .slice(0, Math.max(limit, 0))
    .map((suggestion) => ({
      filePath: suggestion.filePath,
      score: suggestion.score,
      reason: suggestion.reasons.join('; '),
    }));
}

function addTestsFromSource({
  sourceFilePath,
  relationsMap,
  suggestions,
  score,
  reason,
}) {
  if (!sourceFilePath) {
    return;
  }

  const tests = safeArray(relationsMap.get(sourceFilePath)?.tests);
  for (const testFilePath of tests) {
    if (!suggestions.has(testFilePath)) {
      suggestions.set(testFilePath, {
        filePath: testFilePath,
        score,
        reasons: [],
      });
    }

    const suggestion = suggestions.get(testFilePath);
    suggestion.score = Math.max(suggestion.score, score);
    if (!suggestion.reasons.includes(reason)) {
      suggestion.reasons.push(reason);
    }
  }
}

// Item-row fields (`analogs`, `relations.*`) can be hand-edited into non-array
// shapes (e.g. analogs: "corrupted"). `?? []` does not fire on truthy
// non-arrays, so coerce when building the lookup maps and again at consumers —
// inferRelatedTestsFromArtifacts also accepts foreign maps.
function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeRelations(relations) {
  if (!relations || typeof relations !== 'object') {
    return {};
  }
  const normalized = { ...relations };
  for (const key of ['tests', 'siblings', 'styles', ...RELATED_TEST_RELATION_TYPES.map(({ key }) => key)]) {
    normalized[key] = safeArray(normalized[key]);
  }
  return normalized;
}

// ── Bug Triage ──

// V5-16: the cargo command comes from verification-plan.mjs, loaded lazily so index-core stays loadable on its own
// (hooks and staged/partial index mirrors that do not ship verification-plan.mjs). Missing module or a non-Rust file
// -> null, and triage keeps its package-manager command.
let cargoCommandForPromise = null;
async function rustTestCommandFor(rootDir, file) {
  if (typeof file !== 'string' || !/\.rs$/i.test(file)) return null;
  cargoCommandForPromise ??= import('../verification-plan.mjs').then((m) => m.cargoTestCommandFor, () => null);
  const fn = await cargoCommandForPromise;
  if (typeof fn !== 'function') return null;
  try { return await fn(rootDir, file); } catch { return null; }
}

async function testsImporting(rootDir, filePath) {
  try {
    const { explanations } = await resolveImpactContext({ rootDir, changedFiles: [filePath] });
    return await filterExistingImpactPaths(path.resolve(rootDir), [...new Set(explanations.importers)].filter((file) => isLikelyTestFilePath(file) && isRunnableTestFile(file)).slice(0, 5));
  } catch { return []; }
}

export async function triageBug({ rootDir = process.cwd(), signature } = {}) {
  if (!signature || !signature.trim()) {
    throw new Error('Bug signature is required. Usage: node .claude/ukit/index/triage.mjs "<error signature>"');
  }

  const deepKeywords = ['race', 'flaky', 'intermittent', 'timeout', 'deadlock'];
  const queryResults = await queryCodeIndex({ rootDir, query: signature, limit: 3 });
  // src/ goes first among comparable matches only: a weak src/ hit must not outrank the file the signature names.
  const comparable = Math.max(0, ...queryResults.map((item) => item.score)) / 2;
  const preferred = (item) => (item.filePath.startsWith('src/') && item.score >= comparable ? 1 : 0);
  const prioritized = [...queryResults].sort((a, b) => preferred(b) - preferred(a) || b.score - a.score);

  const top = prioritized[0] ?? null;
  const lane = deepKeywords.some((k) => new RegExp(`\\b${k}`, 'i').test(signature))
    ? 'deep'
    : (top && top.score >= 8 ? 'fast' : 'deep');
  const ownTests = (item) => (item?.tests ?? []).filter(isRunnableTestFile);
  // No test is named after the top suspect: one that imports it still says more than the test of the next suspect.
  const importingTests = !top || ownTests(top).length > 0 ? [] : await testsImporting(rootDir, top.filePath);
  const directRecommendedTestFile = ownTests(top)[0] ?? importingTests[0] ?? prioritized.flatMap(ownTests)[0];
  const shouldLoadRelatedArtifacts = Boolean(top) || !directRecommendedTestFile;
  const relatedArtifacts = shouldLoadRelatedArtifacts
    ? await loadRelatedTestArtifacts({ rootDir })
    : null;
  const inferredRecommendedTests = directRecommendedTestFile
    ? []
    : inferRelatedTestsFromArtifacts({
      candidateFiles: prioritized.map((item) => item.filePath),
      analogsMap: relatedArtifacts?.analogsMap,
      relationsMap: relatedArtifacts?.relationsMap,
      limit: 3,
    }).filter((item) => isRunnableTestFile(item.filePath));

  const topAnalogs = top ? relatedArtifacts?.analogsMap.get(top.filePath) : null;
  const analogFiles = (Array.isArray(topAnalogs) ? topAnalogs : [])
    .filter((analog) => analog && typeof analog.filePath === 'string')
    .slice(0, 2);

  return {
    signature,
    lane,
    confidence: top ? Math.min(top.score / 20, 1) : 0,
    suspectFiles: prioritized.map((x) => x.filePath),
    analogFiles: analogFiles.map((a) => a.filePath),
    reasons: top?.reasons ?? [],
    // V5-16: a Rust test file (or, with none, a Rust top suspect) gets its crate's cargo command.
    recommendedTestCommand: await rustTestCommandFor(rootDir, directRecommendedTestFile ?? inferredRecommendedTests[0]?.filePath ?? top?.filePath)
      ?? await buildTestCommand(
        rootDir,
        directRecommendedTestFile
          ?? inferredRecommendedTests[0]?.filePath
          ?? '<target-test-file>',
      ),
    suggestedLoop: [
      'Reproduce exactly once with the failing command',
      'Open only top 1-3 suspect files from index output',
      'If analogs found, open 1 analog file for pattern reference',
      'Run one 15-minute loop: hypothesis -> patch -> targeted test',
      'If two loops fail, switch to deep debugging lane',
    ],
  };
}

export async function inferRelatedTests({
  rootDir = process.cwd(),
  candidateFiles = [],
  limit = 5,
  analogsArtifact = null,
  relationsArtifact = null,
} = {}) {
  const {
    analogsMap,
    relationsMap,
  } = await loadRelatedTestArtifacts({
    rootDir,
    analogsArtifact,
    relationsArtifact,
  });

  return inferRelatedTestsFromArtifacts({
    candidateFiles,
    limit,
    analogsMap,
    relationsMap,
  });
}

async function loadRelatedTestArtifacts({
  rootDir = process.cwd(),
  analogsArtifact = null,
  relationsArtifact = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);

  if (!analogsArtifact && !relationsArtifact) {
    if (!RELATED_TEST_LOOKUP_CACHE.has(absoluteRoot)) {
      RELATED_TEST_LOOKUP_CACHE.set(
        absoluteRoot,
        Promise.all([
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.relations),
        ])
          .then(([resolvedAnalogsArtifact, resolvedRelationsArtifact]) => ({
            analogsArtifact: resolvedAnalogsArtifact,
            relationsArtifact: resolvedRelationsArtifact,
            ...buildRelatedTestLookups({
              analogsArtifact: resolvedAnalogsArtifact,
              relationsArtifact: resolvedRelationsArtifact,
            }),
          }))
          .catch((error) => {
            RELATED_TEST_LOOKUP_CACHE.delete(absoluteRoot);
            throw error;
          }),
      );
    }

    return RELATED_TEST_LOOKUP_CACHE.get(absoluteRoot);
  }

  const [resolvedAnalogsArtifact, resolvedRelationsArtifact] = await Promise.all([
    analogsArtifact ?? readArtifact(absoluteRoot, INDEX_ARTIFACTS.analogs),
    relationsArtifact ?? readArtifact(absoluteRoot, INDEX_ARTIFACTS.relations),
  ]);

  return {
    analogsArtifact: resolvedAnalogsArtifact,
    relationsArtifact: resolvedRelationsArtifact,
    ...buildRelatedTestLookups({
      analogsArtifact: resolvedAnalogsArtifact,
      relationsArtifact: resolvedRelationsArtifact,
    }),
  };
}

// ── Index V2: Archetype Classification ──

const ARCHETYPE_RULES = [
  { pattern: /(?:^|\/)(?:__tests__|test|tests|spec|specs)\//, archetype: 'test' },
  { pattern: /(?:^|\/)pages\/.*(?:List|list)\b/, archetype: 'list-page' },
  { pattern: /(?:^|\/)pages\/.*(?:Detail|detail|View|view)\b/, archetype: 'detail-page' },
  { pattern: /(?:^|\/)pages\/.*(?:Form|form|Edit|edit|Create|create|Add|add)\b/, archetype: 'form-page' },
  { pattern: /(?:^|\/)pages\/|^app\.vue$|^layouts\//, archetype: 'page' },
  { pattern: /(?:^|\/)components\/.*(?:Modal|modal|Popup|popup|Dialog|dialog)\b/, archetype: 'modal' },
  { pattern: /(?:^|\/)components\/.*(?:Grid|grid|Table|table)\b/, archetype: 'grid' },
  { pattern: /(?:^|\/)components\//, archetype: 'component' },
  { pattern: /(?:^|\/)composables\/|^use[A-Z]/, archetype: 'composable' },
  { pattern: /(?:^|\/)hooks\//, archetype: 'hook' },
  { pattern: /(?:^|\/)(?:api|apis?|services?)\//, archetype: 'api' },
  { pattern: /(?:^|\/)store(?:s)?\//, archetype: 'store' },
  { pattern: /(?:^|\/)(?:utils?|helpers?)\//, archetype: 'util' },
  { pattern: /(?:^|\/)middleware\//, archetype: 'middleware' },
  { pattern: /(?:^|\/)layouts?\//, archetype: 'layout' },
  { pattern: /(?:^|\/)(?:config|conf|settings)\./, archetype: 'config' },
  { pattern: /(?:^|\/)migrations?\//, archetype: 'migration' },
  { pattern: /(?:^|\/)(?:models?|schemas?)\//, archetype: 'schema' },
];

export function classifyArchetypes(fileRecords, symbols) {
  const symbolNamesByPath = groupBy(symbols, (s) => s?.filePath);

  return fileRecords
    .filter((f) => CODE_EXTENSIONS.has(f.ext))
    .map((file) => {
      if (isLikelyTestFilePath(file.filePath)) {
        return { filePath: file.filePath, archetype: 'test' };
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

      return { filePath: file.filePath, archetype };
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
      if (!targetArchetype) continue;

      if (targetArchetype === 'component' || targetArchetype === 'modal' || targetArchetype === 'grid') {
        relations.components ??= [];
        if (!relations.components.includes(resolved)) relations.components.push(resolved);
      } else if (targetArchetype === 'composable' || targetArchetype === 'hook') {
        relations.composables ??= [];
        if (!relations.composables.includes(resolved)) relations.composables.push(resolved);
      } else if (targetArchetype === 'api' || targetArchetype === 'service') {
        relations.services ??= [];
        if (!relations.services.includes(resolved)) relations.services.push(resolved);
      } else if (targetArchetype === 'store') {
        relations.stores ??= [];
        if (!relations.stores.includes(resolved)) relations.stores.push(resolved);
      } else if (targetArchetype === 'util') {
        relations.utils ??= [];
        if (!relations.utils.includes(resolved)) relations.utils.push(resolved);
      }
    }

    const relatedTests = testsBySource.get(filePath) ?? [];
    if (relatedTests.length > 0) relations.tests = relatedTests;

    if (styleImports.length > 0) relations.styles = styleImports;

    const siblings = (siblingsByKey.get(`${featureDir}::${archetype}`) ?? [])
      .filter((candidate) => candidate.filePath !== filePath)
      .map((candidate) => candidate.filePath);
    if (siblings.length > 0) relations.siblings = siblings;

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
  if (parts.length >= 3) return parts.slice(0, 3).join('/');
  if (parts.length >= 2) return parts.slice(0, 2).join('/');
  return parts[0] ?? '';
}

function guessArchetypeFromPath(filePath) {
  for (const rule of ARCHETYPE_RULES) {
    if (rule.pattern.test(filePath)) return rule.archetype;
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

    return { filePath: descriptor.filePath, archetype: descriptor.archetype, analogs };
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
  if (!key) return;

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
  if (!candidatePaths) return;

  for (const candidatePath of candidatePaths) {
    if (candidatePath === selfPath) continue;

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
    if (!imp?.from || !imp?.to) continue;
    const resolved = resolveImportSpecifier({
      rootDir,
      fromFilePath: imp.from,
      specifier: imp.to,
      indexedFileSet,
      aliasContext: importAliasContext,
    });
    if (!resolved) continue;

    if (!resolvedImportsBySource.has(imp.from)) {
      resolvedImportsBySource.set(imp.from, new Set());
    }
    resolvedImportsBySource.get(imp.from).add(resolved);
  }

  return resolvedImportsBySource;
}

// ── Helpers ──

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
        if (shouldSkipDirectory(entry.name)) continue;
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
            if (!DISCOVERED_EXTENSIONS.has(ext)) continue;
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
      if (!entry.isFile()) return false;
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
        return { absolutePath: fullPath, mtimeMs: Math.floor(stat.mtimeMs), size: stat.size };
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

// Same-length copy of the given ranges as spaces (newlines kept), so offsets and line numbers stay valid.
const blankText = (text) => text.replace(/[^\n]/g, ' ');

// Unicode identifiers (`tínhTổng`, `class Đơn`): extraction patterns are written with ASCII classes and widened here.
// Plain code-unit ranges (letters and marks, not the U+2000 punctuation block): `\p{…}` with the `u` flag cost a third more time.
const IDENT_LETTERS = 'A-Za-z_\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u1fff\\u3040-\\ud7ff\\uf900-\\ufaff';
const widened = new Map();
function unicodeIdents(regex) {
  let wide = widened.get(regex.source);
  if (!wide) {
    const source = regex.source
      .replaceAll('[A-Za-z_$][A-Za-z0-9_$]*', `[${IDENT_LETTERS}$][${IDENT_LETTERS}$0-9\\u200c\\u200d]*`)
      .replaceAll('[A-Za-z_]\\w*', `[${IDENT_LETTERS}][${IDENT_LETTERS}0-9]*`);
    widened.set(regex.source, (wide = new RegExp(source, regex.flags)));
  }
  return wide;
}

// Index of the `/` closing a regex literal opened at `index`, or -1 when that slash is not one.
// `}/` and `</` are left alone: in JSX they are text and closing tags far more often than a regex.
function regexLiteralEnd(content, index) {
  const next = content[index + 1];
  if (next === '/' || next === '*' || next === '>') return -1;
  const prefix = content.slice(Math.max(0, index - 40), index).trimEnd();
  if (/[}<]$/.test(prefix) || !(prefix.endsWith('=>') || isRegexLiteralStart(prefix))) return -1;
  let inClass = false;
  const limit = Math.min(content.length, index + 1000);
  for (let i = index + 1; i < limit && content[i] !== '\n'; i += 1) {
    if (content[i] === '\\') i += 1;
    else if (content[i] === '[') inClass = true;
    else if (content[i] === ']') inClass = false;
    else if (content[i] === '/' && !inClass) return i;
  }
  return -1;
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
      if (state === 'single' && (char === "'" || char === '\n')) state = 'normal';
      else if (state === 'double' && (char === '"' || char === '\n')) state = 'normal';
      else if (state === 'template') {
        if (char === '`' && templateExpressionDepth === 0) state = 'normal';
        else if (char === '{' && content[index - 1] === '$') templateExpressionDepth += 1;
        else if (char === '}' && templateExpressionDepth > 0) templateExpressionDepth -= 1;
      }
      continue;
    }

    if (lower.startsWith('</script>', index)) return index;
    const regexEnd = char === '/' ? regexLiteralEnd(content, index) : -1;
    if (regexEnd !== -1) { index = regexEnd; continue; }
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

  // Mask instead of extract: same length as `content`, non-script chars replaced by a
  // space (newlines kept), so offsets stay 1:1 with the file on disk. See buildIndex.js.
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

// Display only: from the line start to the `)` that closes the parameter list (depth-tracked),
// or end-of-line without a paren; at most 400 chars.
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
const POLYGLOT_EXT = /\.(?:py|go|java|kt|cs|php|rb|rs)$/i;
const POLY_MEMBER_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else', 'throw', 'using', 'lock', 'foreach', 'fixed', 'match', 'await', 'yield', 'do', 'try', 'sizeof', 'typeof', 'nameof', 'default', 'when', 'base', 'this']);
const POLY_MODS = '(?:(?:public|protected|private|internal|static|final|abstract|sealed|partial|readonly|virtual|override|async|extern|unsafe|new|synchronized|native|strictfp|default|open)\\s+)*';
const POLY_JAVA_TYPE_RE = unicodeIdents(new RegExp(`^[ \\t]*(?:@\\w+(?:\\([^)]*\\))?\\s+)*${POLY_MODS}(class|@?interface|enum|struct|record(?:\\s+(?:class|struct))?)\\s+([A-Za-z_]\\w*)`));
const POLY_JAVA_METHOD_RE = unicodeIdents(new RegExp(`^[ \\t]*(?:@\\w+(?:\\([^)]*\\))?\\s+)*(?:<[^>]+>\\s+)?(?:[${IDENT_LETTERS}0-9.<>\\[\\],?]+\\s+)*?([A-Za-z_]\\w*)[ \\t]*(?:<[^>()]*>[ \\t]*)?\\(`));
const POLY_CS_TUPLE_RE = unicodeIdents(/(?<=[\s<,])\([^()]*,[^()]*\)(?=[?\[\],]*(?:>[>?\[\],]*)?\s+(?!where\b)[A-Za-z_]\w*\s*[(<])/g);
const POLY_PHP_TYPE_RE = unicodeIdents(/^[ \t]*(?:(?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+([A-Za-z_]\w*)/);
const POLY_PHP_FUNC_RE = unicodeIdents(/^[ \t]*(?:(?:public|protected|private|static|abstract|final)\s+)*function[ \t]+(?:&[ \t]*)?([A-Za-z_]\w*)/);
const POLY_RS_PUB = '(?:pub(?:\\([^)]*\\))?\\s+)?';
const POLY_RS_FN_RE = unicodeIdents(new RegExp(`^[ \\t]*(${POLY_RS_PUB})(?:(?:default|const|async|unsafe)\\s+)*(?:extern\\s+(?:"[^"]*"\\s+)?)?fn\\s+([A-Za-z_]\\w*)`));
const POLY_RS_TYPE_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_RS_PUB}(struct|enum|union|type)\\s+([A-Za-z_]\\w*)`));
const POLY_RS_TRAIT_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_RS_PUB}(?:unsafe\\s+)?trait\\s+([A-Za-z_]\\w*)`));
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
  return unicodeIdents(/^[ \t]*([A-Za-z_]\w*)/).exec(target)?.[1] ?? null;
}
const POLY_RS_MOD_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_RS_PUB}mod\\s+([A-Za-z_]\\w*)`));
// Kotlin: classes/objects/interfaces and `fun` declarations, extension receivers (`fun String.slug(`) and backtick names included.
const POLY_KT_MODS = '(?:(?:public|private|protected|internal|open|abstract|sealed|final|data|enum|inner|annotation|value|inline|expect|actual|override|suspend|operator|infix|tailrec|external)\\s+)*';
const POLY_KT_ANN = '(?:@[\\w.:]+(?:\\([^)]*\\))?\\s+)*';
const POLY_KT_TYPE_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_KT_ANN}(${POLY_KT_MODS})(?:fun\\s+)?(class|interface|object)\\s+([A-Za-z_]\\w*)`));
const POLY_KT_COMPANION_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_KT_ANN}${POLY_KT_MODS}companion\\s+object\\b`));
const POLY_KT_FUN_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_KT_ANN}(${POLY_KT_MODS})fun\\s+(?:<[^>]*>\\s*)?(?:[A-Za-z_][\\w.]*(?:<[^>]*>)?\\??\\.)?(\`[^\`]+\`|[A-Za-z_]\\w*)\\s*[(<]`));
const parenBalance = (line) => { let b = 0; for (const ch of line) { if (ch === '(') b += 1; else if (ch === ')') b -= 1; } return b; };
const POLY_RS_CONST_RE = unicodeIdents(new RegExp(`^[ \\t]*${POLY_RS_PUB}(?:const|static)\\s+(?:mut\\s+)?([A-Za-z_]\\w*)\\s*:`));
const POLY_RS_MACRO_RE = unicodeIdents(/^[ \t]*macro_rules!\s*([A-Za-z_]\w*)/);

// Same-length copy with comments (and, per mode, string bodies) blanked, so offsets/lines stay valid.
// mode 0 = comments only, 1 = + "strings", 2 = + "strings" and 'chars'.
function maskCLike(content, mode, hashComments = false) {
  const out = content.split('');
  const n = content.length;
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) {
      if (out[k] !== '\n') out[k] = ' ';
    }
  };
  let i = 0;
  let html = false; // PHP only: between `?>` and the next `<?`, where `#` is CSS or text, not a comment
  while (i < n) {
    const c = content[i];
    const d = content[i + 1];
    if (hashComments && ((c === '?' && d === '>') || (c === '<' && d === '?'))) {
      html = c === '?';
      i += 2;
    } else if ((c === '/' && d === '/') || (hashComments && !html && c === '#' && d !== '[')) {
      let end = content.indexOf('\n', i);
      if (end < 0) end = n;
      blank(i, end);
      i = end;
    } else if (mode >= 2 && c === '"' && d === '"' && content[i + 2] === '"' && !/@\$?$/.test(content.slice(Math.max(0, i - 2), i))) {
      // C# `@"""…` is a verbatim string that starts with an escaped quote, not a raw string.
      let end = content.indexOf('"""', i + 3);
      // In a Java text block (it opens with a line break) `\"""` is text.
      if (/^[ \t]*\r?\n/.test(content.slice(i + 3, i + 80))) while (end >= 0 && content[end - 1] === '\\') end = content.indexOf('"""', end + 1);
      end = end < 0 ? n : end;
      blank(i + 3, end);
      i = end + 3;
    } else if (c === '/' && d === '*') {
      let end = content.indexOf('*/', i + 2);
      end = end < 0 ? n : end + 2;
      blank(i, end);
      i = end;
    } else if (mode === 'rs' && c === 'r' && (d === '"' || d === '#') && !/[\w]/.test(content[i - 1] ?? '')) {
      // Rust raw string r"..." / r#"..."#: no escapes, ends at the quote followed by the same number of #.
      let k = i + 1;
      while (content[k] === '#') k += 1;
      if (content[k] !== '"') { i += 1; continue; }
      const close = `"${'#'.repeat(k - i - 1)}`;
      let end = content.indexOf(close, k + 1);
      end = end < 0 ? n : end + close.length;
      blank(k + 1, Math.max(k + 1, end - close.length));
      i = end;
    } else if (mode === 'rs' && c === "'") {
      // Rust char literal ('{', '\n', '\u{7f}') is masked; a lifetime ('a, 'static) is not a literal.
      const m = /^'(?:\\(?:u\{[0-9a-fA-F]{1,6}\}|x[0-9a-fA-F]{2}|.)|[^'\\\n])'/.exec(content.slice(i, i + 12));
      if (m) { blank(i + 1, i + m[0].length - 1); i += m[0].length; } else { i += 1; }
    } else if (((mode === 'rs' || mode >= 1) && c === '"') || (mode >= 2 && c === "'")) {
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

// The triple quote still open after `line`; quotes inside comments and ordinary strings do not count.
function pyDocQuoteAfter(line, open) {
  let quote = open;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (line.startsWith(quote, i)) { i += 2; quote = null; }
    } else if (c === '#') {
      break;
    } else if (c === '"' || c === "'") {
      if (line.startsWith(c.repeat(3), i)) { quote = c.repeat(3); i += 2; continue; }
      for (i += 1; i < line.length && line[i] !== c; i += 1) if (line[i] === '\\') i += 1;
    }
  }
  return quote;
}

const PY_BLOCK_RE = /^([ \t]*)(?:(?:if|elif|with|for|while|match|except|async)\b.*|(?:else|try|finally|except)[ \t]*:)/;

function extractIndentLanguageSymbols(filePath, content) {
  const isPy = /\.py$/i.test(filePath);
  const scopeRe = isPy ? /^([ \t]*)class[ \t]+([A-Za-z_]\w*)/ : /^([ \t]*)(?:module|class)[ \t]+([A-Z][\w:]*)/;
  const defRe = isPy ? /^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)/ : /^([ \t]*)def[ \t]+(?:[A-Za-z_]\w*\.)?([A-Za-z_]\w*[?!=]?)/;
  const [scopePattern, defPattern] = [unicodeIdents(scopeRe), unicodeIdents(defRe)];
  const rows = [];
  const stack = [];
  let docQuote = null;
  let offset = 0;
  for (const line of content.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    const startedInDoc = docQuote !== null;
    if (isPy) {
      docQuote = pyDocQuoteAfter(line, docQuote);
      if (startedInDoc) continue;
    }
    const scope = scopePattern.exec(line);
    const def = scope ? null : defPattern.exec(line);
    const m = scope ?? def;
    if (!m) {
      // `if TYPE_CHECKING:` or `try:` at a class's own level ends the class: a def inside it is not its method.
      const block = isPy ? PY_BLOCK_RE.exec(line) : null;
      while (block && stack.length > 0 && stack[stack.length - 1].indent >= block[1].length) stack.pop();
      continue;
    }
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

const GO_TEXT_RE = /`[^`\n]*`|\/\/[^\n]*/y;
const GO_DECLARATION_RE = /(?:func|type|var|const)\b/y;
function extractGoSymbols(content) {
  const text = maskCLike(content, 0);
  const rows = [];
  for (const m of text.matchAll(unicodeIdents(/^type[ \t]+([A-Za-z_]\w*)/gm))) {
    rows.push({ name: m[1], type: 'type', index: m.index });
  }
  // `type ( A struct {…}; B interface {…} )`: the names one bracket inside the group, not the fields deeper down.
  const specName = unicodeIdents(/([A-Za-z_]\w*)[ \t]*[^ \t\r\n;)]/y);
  for (const group of text.matchAll(/^type[ \t]*\(/gm)) {
    let depth = 1;
    let start = true; // of a type spec: after `(`, a line break or `;`
    for (let at = group.index + group[0].length; at < text.length && depth > 0; at += 1) {
      let c = text[at];
      if (c === '`' || c === '/') {
        // Brackets in a struct tag or a comment are text.
        GO_TEXT_RE.lastIndex = at;
        if (GO_TEXT_RE.test(text)) { at = GO_TEXT_RE.lastIndex; c = text[at]; }
      }
      if (c === '\n') {
        // A declaration in the first column ends a group that was left open.
        GO_DECLARATION_RE.lastIndex = at + 1;
        if (GO_DECLARATION_RE.test(text)) break;
        start = true;
      } else if (c === ';') start = true;
      else if (c === '(' || c === '{' || c === '[') depth += 1;
      else if (c === ')' || c === '}' || c === ']') { depth -= 1; start = false; } else if (start && depth === 1 && !/\s/.test(c)) {
        specName.lastIndex = at;
        const name = specName.exec(text)?.[1];
        if (name) { rows.push({ name, type: 'type', index: at }); at += name.length - 1; }
        start = false;
      }
    }
  }
  for (const m of text.matchAll(unicodeIdents(/^func[ \t]+([A-Za-z_]\w*)[ \t]*[[(]/gm))) {
    rows.push({ name: m[1], type: /^[A-Z]/.test(m[1]) ? 'function' : 'local-function', index: m.index });
  }
  for (const m of text.matchAll(unicodeIdents(/^func[ \t]*\([ \t]*(?:[A-Za-z_]\w*[ \t]+)?(?:\*[ \t]*)?([A-Za-z_]\w*)(?:\[[^\]\n]*\])?[ \t]*\)[ \t]*([A-Za-z_]\w*)/gm))) {
    rows.push({ name: m[2], type: 'method', index: m.index, parent: m[1] });
  }
  return rows;
}

// Java, Kotlin, C#, PHP and Rust: depth-tracked on a comment/string-masked copy. A container
// (class, trait, impl, mod ...) owns the lines exactly one brace level below its declaration.
function extractBraceLanguageSymbols(filePath, content) {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  const text = maskCLike(content, ext === 'rs' ? 'rs' : 2, ext === 'php');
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

    if (ext === 'kt') {
      const typeMatch = POLY_KT_TYPE_RE.exec(line);
      const companion = typeMatch ? null : POLY_KT_COMPANION_RE.exec(line);
      const fn = typeMatch || companion ? null : POLY_KT_FUN_RE.exec(line);
      // A Kotlin type may have no body (`data class P(val x: Int)`): it is a container only once a `{` opens it.
      const pushKt = (kind, name) => { stack.push({ kind, name, depth, opened: false, kt: parenBalance(line), fresh: true }); };
      if (typeMatch && (!top || atMember)) {
        const kind = /\benum\b/.test(typeMatch[1]) ? 'enum' : typeMatch[2];
        rows.push({ name: typeMatch[3], type: kind === 'class' || kind === 'object' ? 'class' : 'type', index, parent: top?.name });
        pushKt(kind, typeMatch[3]);
      } else if (companion && atMember) {
        pushKt('companion', top.name); // its members belong to the enclosing type
      } else if (fn) {
        const name = fn[2].replace(/^`|`$/g, '');
        if (!top && depth === 0) rows.push({ name, type: /\bprivate\b/.test(fn[1]) ? 'local-function' : 'function', index });
        else if (atMember) rows.push({ name, type: 'method', index, parent: top.name });
      }
    } else if (ext === 'java' || ext === 'cs') {
      const typeMatch = POLY_JAVA_TYPE_RE.exec(line);
      if (typeMatch) {
        const kind = typeMatch[1].split(/\s/)[0];
        rows.push({ name: typeMatch[2], type: kind === 'class' ? 'class' : 'type', index, parent: top?.name });
        pushContainer(kind, typeMatch[2]);
      } else if (atMember) {
        // A C# tuple in the return type, `Task<(int Id, string Name)>`, must not read as a parameter list.
        const m = POLY_JAVA_METHOD_RE.exec(ext === 'cs' ? line.replace(POLY_CS_TUPLE_RE, (t) => '_'.repeat(t.length)) : line);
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
      const constMatch = fn || trait || impl || mod || typeMatch ? null : POLY_RS_CONST_RE.exec(line);
      const macro = fn || trait || impl || mod || typeMatch || constMatch ? null : POLY_RS_MACRO_RE.exec(line);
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
      } else if (constMatch && atModuleLevel) {
        rows.push({ name: constMatch[1], type: 'const', index });
      } else if (macro && atModuleLevel) {
        rows.push({ name: macro[1], type: 'macro', index });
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
    // Kotlin: a header that ended (parentheses closed, no `,`/`:` continuation) without a `{` declared a type with no body.
    const last = stack[stack.length - 1];
    if (last && last.kt !== undefined && !last.opened) {
      if (!last.fresh) last.kt += parenBalance(line);
      last.fresh = false;
      if (last.kt <= 0 && !/[,:(]\s*$/.test(line)) stack.pop();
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

const TYPE_BRACKETS = { '>': '<', ')': '(', ']': '[', '}': '{' };
// All type texts of one file may cost this many steps for each character of it; after that, each gets TYPE_TEXT_MIN steps.
const TYPE_TEXT_STEPS = 4;
const TYPE_TEXT_MIN = 300;

// Walks a type of any length. With `stop`: the position of the first of these characters outside every bracket. Without it:
// the position just after the bracket pair that opens at `start`. -1 when there is none; outside brackets `bail` ends the walk.
function skipTypeText(code, start, budget, stop = '', bail = '') {
  const open = [];
  const limit = () => Math.min(code.length, start + Math.max(TYPE_TEXT_MIN, budget.left));
  let i = start;
  try {
    for (; i < limit(); i += 1) {
      const c = code[i];
      if (c === '=' && code[i + 1] === '>') { i += 1; continue; }
      if (!open.length) {
        if (stop.includes(c)) return i;
        if (bail.includes(c)) return -1;
      }
      if (c === '"' || c === "'" || c === '`') {
        const last = limit();
        let end = i + 1;
        while (end < last && code[end] !== c && code[end] !== '\n') end += code[end] === '\\' ? 2 : 1;
        if (code[end] === c) i = end;
        else budget.left -= end - i;
      } else if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
        const last = limit();
        const block = code[i + 1] === '*';
        for (i += 2; i < last && !(block ? code[i] === '*' && code[i + 1] === '/' : code[i + 1] === '\n');) i += 1;
        if (block) i += 1;
      } else if (c === '<' || c === '(' || c === '[' || c === '{') {
        open.push(c);
      } else if (TYPE_BRACKETS[c]) {
        if (open.at(-1) === TYPE_BRACKETS[c]) {
          open.pop();
          if (!open.length && !stop) return i + 1;
        } else if (c !== '>') return -1;
      } else if (c === '\\' || (c === ';' && open.at(-1) !== '{')) return -1;
    }
    return -1;
  } finally {
    budget.left -= i - start;
  }
}

const DECLARED_VALUE = '=\\s*(?:((?:async\\s+)?function\\b)|(?:async\\s*)?([(<])|(?:async\\s+)?[A-Za-z_$][A-Za-z0-9_$]*\\s*=>)';
const DECLARATION = new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][A-Za-z0-9_$]*)\\s*(?:${DECLARED_VALUE}|:)`, 'g');
const DECLARED_VALUE_HERE = new RegExp(DECLARED_VALUE, 'y');

const DECLARATION_HEAD = /(?<=^([ \t]*(?:export\s+)?))/my;

// Every `const|let|var` that holds a function, in one pass over the text: `(…) =>`, `x =>` and `function` values.
function findCallableDeclarations(code, budget) {
  const found = { paren: [], plain: [], fn: [] };
  const header = unicodeIdents(DECLARATION);
  const typed = unicodeIdents(DECLARED_VALUE_HERE);
  header.lastIndex = 0;
  for (let match = header.exec(code); match; match = header.exec(code)) {
    const decl = { name: match[1], index: match.index };
    let end = header.lastIndex;
    let [, , isFunction, opener] = match;
    const annotated = code[end - 1] === ':';
    if (annotated) {
      typed.lastIndex = skipTypeText(code, end, budget, '=', '\n;');
      const value = typed.lastIndex < 0 ? null : typed.exec(code);
      if (!value || value[1]) continue;
      [, isFunction, opener] = value;
      end = typed.lastIndex;
    }
    if (opener === '<') {
      end = skipTypeText(code, end - 1, budget);
      while (end > 0 && /\s/.test(code[end])) end += 1;
      if (end < 0 || code[end] !== '(') continue;
      end += 1;
    }
    header.lastIndex = end;
    if (isFunction) {
      DECLARATION_HEAD.lastIndex = decl.index;
      const head = DECLARATION_HEAD.exec(code);
      if (head) found.fn.push({ name: decl.name, index: decl.index - head[1].length });
    } else if (!opener) found.plain.push(decl);
    else if (opensArrowFunction(code, end - 1)) found.paren.push(decl);
  }
  return found;
}

// `const x = (` also opens plain parenthesised expressions (`const n = (a ?? 0)`), so only a
// parameter list whose closing paren is followed by `=>` (optionally after a return type) is a function.
function opensArrowFunction(content, open) {
  const limit = Math.min(content.length, open + 2000);
  let depth = 0;
  let close = -1;
  for (let i = open; i < limit; i += 1) {
    const c = content[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i += 1; i < limit && content[i] !== c && (c === '`' || content[i] !== '\n'); i += 1) if (content[i] === '\\') i += 1;
      continue;
    }
    const regexEnd = c === '/' ? regexLiteralEnd(content, i) : -1;
    if (regexEnd !== -1) { i = regexEnd; continue; }
    if (c === '/' && (content[i + 1] === '/' || content[i + 1] === '*')) {
      const end = content.indexOf(content[i + 1] === '/' ? '\n' : '*/', i + 2);
      i = end < 0 ? limit : end + (content[i + 1] === '/' ? 0 : 1);
      continue;
    }
    if (content[i] === '(') depth += 1;
    else if (content[i] === ')') {
      depth -= 1;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  return close >= 0 && /^\s*(?::\s*[^;\n{}=]*?(?:=>\s*[^;\n{}=]*?)?)?=>/.test(content.slice(close + 1, close + 201));
}

const CLASS_NAME = /(?:^|[^\w$.])class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
const CLASS_EXTENDS = /\s+extends\s+[\w$.]+/y;
const CLASS_BASE_CALL = /\([^)]*\)/y;
const CLASS_IMPLEMENTS = /\s+implements\s/y;

// Name and body start of every class, its type parameters and `extends`/`implements` types of any length.
function findClassBodies(code, budget) {
  const found = [];
  const classes = unicodeIdents(CLASS_NAME);
  classes.lastIndex = 0;
  for (let match = classes.exec(code); match; match = classes.exec(code)) {
    let at = classes.lastIndex;
    const take = (regex) => {
      regex.lastIndex = at;
      if (!regex.test(code)) return false;
      at = regex.lastIndex;
      return true;
    };
    const skipSpace = () => { while (/\s/.test(code[at] ?? '')) at += 1; };
    const skipTypeArguments = () => {
      const before = at;
      skipSpace();
      const end = code[at] === '<' ? skipTypeText(code, at, budget) : -1;
      at = end < 0 ? before : end;
    };
    skipTypeArguments();
    if (take(CLASS_EXTENDS)) {
      skipTypeArguments();
      take(CLASS_BASE_CALL);
    }
    if (take(CLASS_IMPLEMENTS)) at = skipTypeText(code, at, budget, '{', '}()=;');
    if (at < 0) continue;
    skipSpace();
    if (code[at] !== '{') continue;
    classes.lastIndex = at + 1;
    found.push({ name: match[1], bodyStart: at + 1 });
  }
  return found;
}

const CLASS_METHOD_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with', 'constructor', 'super']);

// Only a comment that could yield a symbol is worth blanking.
const DECLARATION_HINT = /function|class|export|const|interface|type|enum|=>|\{|window|global/;

// The `name: '...'` property of the object literal that opens just before `from`, at its own depth.
function ownNameProperty(code, from) {
  const token = /(["'])(?:\\.|(?!\1)[^\\\n])*\1|`(?:\\[\s\S]|[^\\`])*`|\/\/.*|\/\*[\s\S]*?\*\/|[{}[\]()]|(?<![\w$.])name\s*:\s*(["'])([^"'\n]+)\2/g;
  token.lastIndex = from;
  let depth = 0;
  for (let match = token.exec(code); match; match = token.exec(code)) {
    if ('{[('.includes(match[0])) depth += 1;
    else if ('}])'.includes(match[0])) { if (!depth) return null; depth -= 1; }
    else if (match[3] && !depth) return { name: match[3], index: match.index };
  }
  return null;
}

export function extractSymbols(filePath, rawContent) {
  // A byte-order mark would hide the first declaration from every line-anchored pattern.
  const content = rawContent.charCodeAt(0) === 0xFEFF ? rawContent.slice(1) : rawContent;
  // Commented-out code is not a symbol. Only comments that start their line are blanked, and not a span with an odd
  // number of backticks: its opening line sits inside a template literal that ends within the span.
  // (Here and below: the word first and what precedes it as a lookbehind; a pattern that starts with `^[ \t]*` costs 3 times more.)
  const code = POLYGLOT_EXT.test(filePath) || filePath.endsWith('.sql')
    ? content
    : content.replace(/\/\*(?<=^[ \t]*\/\*)[\s\S]*?(\*\/|(?![\s\S]))/gm, (m, end) => (end && DECLARATION_HINT.test(m) && m.split('`').length % 2 === 1 ? blankText(m) : m))
      .replace(/\/\/(?<=^[ \t]*\/\/).*$/gm, (m) => (DECLARATION_HINT.test(m) ? blankText(m) : m));
  const out = [];
  const lineStarts = computeLineStarts(content);
  const addSymbol = (name, type, matchIndex = null, extra = null) => {
    if (!name) return;
    if (matchIndex === null) {
      out.push({ name, type, filePath, line: null, signature: null });
      return;
    }
    const line = lineNumberForIndex(lineStarts, matchIndex);
    const signature = computeSignature(content, lineStarts[line - 1]);
    out.push(extra ? { name, type, filePath, line, signature, ...extra } : { name, type, filePath, line, signature });
  };
  const addMatches = (regex, type, idx = 1) => {
    for (const match of code.matchAll(unicodeIdents(regex))) {
      const name = match[idx];
      if (!name) continue;
      addSymbol(name, type, match.index - (match.groups?.head.length ?? 0));
    }
  };

  if (POLYGLOT_EXT.test(filePath)) {
    for (const row of extractPolyglotSymbols(filePath, content)) {
      addSymbol(row.name, row.type, row.index, row.parent ? { parent: row.parent } : null);
    }
    return out;
  }

  if (filePath.endsWith('.sql')) {
    const sql = blankSqlComments(content);
    const addSql = (regex, type) => {
      for (const match of sql.matchAll(regex)) addSymbol(sqlName(match[1]), type, match.index);
    };
    // Capture the object name, skipping its qualifiers (qas.fn_rpt_billing → fn_rpt_billing).
    const sqlIdent = `${SQL_QUALIFIERS}(${SQL_NAME})`;
    addSql(new RegExp(`${SQL_CREATE}${SQL_TABLE_KIND}TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'table');
    addSql(new RegExp(`${SQL_CREATE}VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'view');
    addSql(new RegExp(`${SQL_CREATE}FUNCTION\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'function');
    addSql(new RegExp(`${SQL_CREATE}PROCEDURE\\s+${sqlIdent}`, 'gi'), 'procedure');
    addSql(new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?(?:(?:NON)?CLUSTERED\\s+)?INDEX\\s+(?:CONCURRENTLY\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?(?!(?:CONCURRENTLY|ON)\\s)${sqlIdent}`, 'gi'), 'index');
    addSql(new RegExp(`CREATE\\s+(?:TYPE|DOMAIN|SEQUENCE|MATERIALIZED\\s+VIEW)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'type');
    addSql(new RegExp(`ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?${sqlIdent}`, 'gi'), 'table');

    // Column-level symbols: CREATE TABLE bodies (with parent + schema kept so
    // same-named columns in different schemas/tables stay distinct) and view
    // output aliases (`expr AS alias`).
    const sqlObjects = findSqlObjects(sql);
    for (const [objectIndex, sqlObject] of sqlObjects.entries()) {
      if (sqlObject.type === 'table') {
        for (const column of extractSqlTableColumns(sql, sqlObject)) {
          addSymbol(column.name, 'column', column.matchIndex, { parent: sqlObject.name, schema: sqlObject.schema });
        }
      }
      if (sqlObject.type === 'view') {
        const bodyEnd = objectIndex + 1 < sqlObjects.length ? sqlObjects[objectIndex + 1].matchIndex : sql.length;
        for (const alias of extractSqlViewAliases(sql.slice(sqlObject.matchIndex, Math.min(bodyEnd, sqlObject.matchIndex + 20000)))) {
          addSymbol(alias.name, 'column', sqlObject.matchIndex + alias.matchIndex, { parent: sqlObject.name, schema: sqlObject.schema });
        }
      }
    }
  } else {
    // A pattern runs only where a word it needs is in the text.
    const has = (...words) => words.some((word) => content.includes(word));
    const [hasFunction, hasClass, hasExport] = ['function', 'class', 'export'].map((word) => has(word));
    const hasDefault = hasExport && has('default');
    const hasGlobal = /window|global/.test(content);
    const hasDefine = has('define');
    const hasApp = /\b(?:Vue|app|vueApp)\s*\.\s*(?:component|config|prototype|provide)\b/.test(code);
    const typeBudget = { left: code.length * TYPE_TEXT_STEPS };
    const callables = has('=>') || hasFunction ? findCallableDeclarations(code, typeBudget) : { paren: [], plain: [], fn: [] };
    if (hasExport && hasFunction) addMatches(/export\s+(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/g, 'function');
    // CommonJS: `exports.create = async (req) => …`, `module.exports.create = function …`.
    if (has('exports.')) addMatches(/exports(?<=^(?<head>[ \t]*(?:module\s*\.\s*)?)exports)\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:function\b|\((?:[^()]|\([^()]*\)){0,2000}\)\s*(?::[^\n=]*)?=>|[A-Za-z_$][A-Za-z0-9_$]*\s*=>)/gm, 'callable', 2);
    if (hasExport && hasClass) addMatches(/export\s+(?:(?:abstract|declare)\s+)*class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'class');
    for (const decl of [...callables.paren, ...callables.plain]) addSymbol(decl.name, 'callable', decl.index);
    if (hasDefault && hasFunction) addMatches(/export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'default-function');
    if (hasDefault && hasClass) addMatches(/export\s+default\s+class\s+(?!extends\s)([A-Za-z_$][A-Za-z0-9_$]*)/g, 'default-class');
    if (hasDefault) addMatches(/export\s+default\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:;|\n|$)/g, 'default-reference');
    // A component's `name` is a property of the options object itself: a `name:` further down is data.
    if (hasDefault || hasDefine) {
      for (const opener of code.matchAll(/\b(?:export\s+default|(?:defineOptions|defineComponent)\s*\()\s*\{/g)) {
        const own = ownNameProperty(code, opener.index + opener[0].length);
        if (own) addSymbol(own.name, 'component-name', own.index);
      }
    }

    // Unexported declarations (3.5.4). Line-anchored, so `export function` / `export class`
    // (indexed above as exported) never double-count. Local types rank below exported ones.
    if (hasFunction) addMatches(/function(?<=^(?<head>[ \t]*(?:async\s+)?)function)\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*[(<]/gm, 'local-function', 2);
    for (const decl of callables.fn) addSymbol(decl.name, 'callable', decl.index);
    if (hasClass) addMatches(/class(?<=^(?<head>[ \t]*(?:abstract\s+)?)class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm, 'local-class', 2);
    if (/\.(?:ts|tsx|mts|cts|vue|svelte)$/.test(filePath)) {
      addMatches(/^[ \t]*(?:export\s+)?(?:declare\s+)?(?:const\s+)?(?:interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm, 'type');
      addMatches(/^[ \t]*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^=\n]*>)?\s*=/gm, 'type');
    }
    // Class methods: indented `name(args) {` lines inside a balanced class body.
    for (const { name: className, bodyStart } of hasClass ? findClassBodies(code, typeBudget) : []) {
      const classBody = sliceBalancedBlock(code, bodyStart);
      if (!classBody) {
        continue;
      }
      for (const methodMatch of classBody.matchAll(unicodeIdents(/^[ \t]+(?:(?:public|private|protected|override|static|async|get|set)\s+)*\*?\s*(#?[A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^()\n{}]*>)?\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\)){0,2000}\)\s*(?::[^;{}\n=]*(?:=>[^;{}\n=]*)?)?\{/gm))) {
        if (CLASS_METHOD_SKIP.has(methodMatch[1])) {
          continue;
        }
        // parent = owning class: same-named methods of different classes in one file stay distinct rows.
        addSymbol(methodMatch[1], 'method', bodyStart + methodMatch.index + methodMatch[0].indexOf(methodMatch[1]), { parent: className });
      }
    }

    // Global-registered frontend functions: reachable from anywhere without an
    // import edge, so impact analysis must treat them as verified dependencies.
    if (hasGlobal) addMatches(/\b(?:window|globalThis|global)\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
    if (hasGlobal) addMatches(/\b(?:window|globalThis|global)\s*\[\s*['"]([^'"]+)['"]\s*\]\s*=/g, 'global');
    if (hasApp && has('globalProperties')) addMatches(/\b(?:app|vueApp)\s*\.\s*config\s*\.\s*globalProperties\s*\.\s*(\$?[A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
    if (hasApp) addMatches(/\bVue\s*\.\s*prototype\s*\.\s*(\$?[A-Za-z_$][A-Za-z0-9_$]*)\s*=/g, 'global');
    if (hasApp) addMatches(/\b(?:app|vueApp)\s*\.\s*provide\s*\(\s*['"]([^'"]+)['"]/g, 'global');
    if (hasApp) addMatches(/\b(?:Vue|app|vueApp)\s*\.\s*component\s*\(\s*['"]([^'"]+)['"]/g, 'global');

    // Vue options-API methods: `methods: { submit() {...}, validate: () => ... }`.
    // Names inside the balanced `methods` block only — body-level matches keep
    // their real file line through the absolute-index offset.
    for (const methodsMatch of !has('methods') ? [] : code.matchAll(/\bmethods\s*:\s*\{/g)) {
      const methodsBody = sliceBalancedBlock(code, methodsMatch.index + methodsMatch[0].length);
      if (!methodsBody) {
        continue;
      }
      const methodsStart = methodsMatch.index + methodsMatch[0].length;
      // No two adjacent runs of blanks: long blank stretches would be matched quadratically.
      for (const methodMatch of methodsBody.matchAll(/(?:^|[,{\n])[^\S\n]*(?:async\s+)?(?:\*\s*)?([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^()\n{}]*>\s*)?\((?:[^()]|\([^)]*\))*\)\s*(?::[^;{}\n=]*(?:=>[^;{}\n=]*)?)?\{/g)) {
        if (CLASS_METHOD_SKIP.has(methodMatch[1])) continue;
        const at = methodMatch.index + methodMatch[0].indexOf(methodMatch[1]);
        // `cond ?\n pick(x) : {}` is a call: the line above ends the ternary's condition.
        const before = methodsBody.slice(Math.max(0, at - 200), at).trimEnd();
        if (before.endsWith('?') && !/^\s*[/*]/.test(before.slice(before.lastIndexOf('\n') + 1))) continue;
        addSymbol(methodMatch[1], 'method', methodsStart + at);
      }
      for (const methodMatch of methodsBody.matchAll(/(?:^|[,{]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][A-Za-z0-9_$]*\s*=>)/g)) {
        addSymbol(methodMatch[1], 'method', methodsStart + methodMatch.index + methodMatch[0].indexOf(methodMatch[1]));
      }
    }

    if (hasDefault && /\bexport\s+default\b/.test(content)) {
      addSymbol('default', 'default-export');
    }

    for (const match of !hasExport ? [] : content.matchAll(/export\s*\{([^}]+)\}(\s*from\b)?/g)) {
      // Each name stands on its own line of a long list, and a comment in the list hides none of them.
      const list = (match[1] ?? '').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, blankText);
      const listStart = match.index + match[0].indexOf('{') + 1;
      for (const part of list.matchAll(/[^,]+/g)) {
        const parsed = part[0].trim().match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/);
        if (!parsed) continue;
        addSymbol(parsed[2] ?? parsed[1], match[2] ? 're-export' : 'named-export', listStart + part.index + part[0].search(/\S/));
      }
    }
  }

  const seen = new Set();
  return out.filter((item) => {
    const key = `${item.filePath}:${item.type}:${item.name}:${item.parent ?? ''}:${item.schema ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// One SQL name as written: quoted ("Order Items", `mã`, [dbo]) or bare, in any script.
const SQL_NAME = `(?:"[^"\\n]+"|\`[^\`\\n]+\`|\\[[^\\]\\n]+\\]|[${IDENT_LETTERS}][${IDENT_LETTERS}0-9$]*)`;
const SQL_QUALIFIERS = `(?:${SQL_NAME}\\s*\\.\\s*){0,2}`;
const sqlName = (raw) => (raw && /^["`[]/.test(raw) ? raw.slice(1, -1) : raw);
const SQL_CREATE = 'CREATE\\s+(?:OR\\s+(?:REPLACE|ALTER)\\s+)?';
const SQL_TABLE_KIND = '(?:(?:GLOBAL|LOCAL)\\s+)?(?:(?:TEMP|TEMPORARY|UNLOGGED)\\s+)?';

// Offset-preserving copy without `--` and block comments; quoted text is kept, so a `--` inside a string is not a comment.
function blankSqlComments(content) {
  return content.replace(/'[^'\\]*(?:\\.[^'\\]*)*'|"[^"\n]*"|(--[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S])))/g, (match, comment) => (comment ? blankText(match) : match));
}

// Locates every CREATE <object> statement with its schema qualifier (or null)
// so same-named objects in different schemas stay distinct records. Used for
// column extraction and SQL reference segmentation.
function findSqlObjects(content) {
  const sqlQualifiedIdent = `(?:${SQL_NAME}\\s*\\.\\s*(?=${SQL_NAME}\\s*\\.))?(?:(${SQL_NAME})\\s*\\.\\s*)?(${SQL_NAME})`;
  const patterns = [
    ['table', `${SQL_CREATE}${SQL_TABLE_KIND}TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['view', `${SQL_CREATE}VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['function', `${SQL_CREATE}FUNCTION\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${sqlQualifiedIdent}`],
    ['procedure', `${SQL_CREATE}PROCEDURE\\s+${sqlQualifiedIdent}`],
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
        name: sqlName(match[2]),
        schema: sqlName(match[1]) ?? null,
        matchIndex: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  return objects.sort((a, b) => a.matchIndex - b.matchIndex);
}

const SQL_COLUMN_RE = new RegExp(`^\\s*(${SQL_NAME})`);
const SQL_ALIAS_RE = new RegExp(`\\bAS\\s+(?!(?:SELECT|WITH|VALUES|TABLE)\\b)(${SQL_NAME})\\s*(?=,|FROM|WHERE|;|\\n|$)`, 'gi');
const SQL_COLUMN_CONSTRAINT_KEYWORDS = new Set([
  'primary', 'foreign', 'unique', 'check', 'constraint', 'key', 'index', 'exclude', 'like', 'period',
]);

// Slices a CREATE TABLE body's balanced paren list and emits one row per
// top-level column definition (constraint rows are skipped).
function extractSqlTableColumns(content, sqlObject) {
  const openParen = content.slice(sqlObject.end, sqlObject.end + 500).indexOf('(');
  if (openParen === -1) {
    return [];
  }
  const openParenAbsolute = sqlObject.end + openParen;

  let depth = 0;
  let closeParen = -1;
  for (let index = openParenAbsolute; index < content.length; index += 1) {
    if (content[index] === "'") {
      const from = index;
      for (index += 1; index < content.length && content[index] !== "'"; index += 1) if (content[index] === '\\') index += 1;
      if (index >= content.length) index = from; // an unpaired quote closes nothing
    } else if (content[index] === '(') {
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
    if (char === "'" || char === '"') {
      // A comma or paren inside a quoted default belongs to the column, not to the list.
      for (index += 1; index < body.length && body[index] !== char; index += 1) if (body[index] === '\\') index += 1;
    } else if (char === '(') {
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
    const columnMatch = segment.match(SQL_COLUMN_RE);
    // A quoted `key` is a column, a bare KEY starts a constraint.
    if (columnMatch && !SQL_COLUMN_CONSTRAINT_KEYWORDS.has(columnMatch[1].toLowerCase())) {
      columns.push({ name: sqlName(columnMatch[1]), matchIndex: offset + columnMatch[0].indexOf(columnMatch[1]) });
    }
    offset += segment.length + 1;
  }
  return columns;
}

// Output aliases inside a CREATE VIEW body segment: `expr AS alias` where the
// alias is followed by a column-list boundary.
function extractSqlViewAliases(viewSegment) {
  const aliases = [];
  for (const match of viewSegment.matchAll(SQL_ALIAS_RE)) {
    aliases.push({ name: sqlName(match[1]), matchIndex: match.index + match[0].indexOf(match[1]) });
  }
  return aliases;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

    // Before appending: trimming `result` back made comments quadratic.
    if (state === 'normal' && char === '/' && (next === '/' || next === '*')) {
      if (next === '/' && /https?:$/.test(content.slice(Math.max(0, index - 6), index))) { // an address in JSX text
        result += '//';
        index += 1;
        continue;
      }
      state = next === '/' ? 'line-comment' : 'block-comment';
      index += 1;
      continue;
    }

    result += char;

    if (state === 'single' || state === 'double' || state === 'template' || state === 'regex') {
      if (escaped) {
        escaped = char === '\r' && next === '\n';
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      // Only a template goes on over a line end; anything else was an apostrophe in JSX text.
      if (char === '\n' && state !== 'template') state = 'normal';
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


// Plain-script files are parsed from their raw content, so one native batch can
// read + comment-strip them for the import extractor. .vue/.svelte are masked by
// extractScriptContent first (different input) and stay on the JS path, as does
// any file native does not answer for.
const NATIVE_STRIP_MAX_BYTES = 8 * 1024 * 1024;
async function prepareNativeStrips(absoluteRoot, filePaths, records, signal = null) {
  const plain = filePaths.filter((filePath) => !/\.(?:vue|svelte)$/.test(filePath));
  const wanted = new Set(plain);
  const bytes = records.reduce((sum, file) => sum + (wanted.has(file.filePath) ? file.size : 0), 0);
  if (!chooseNativeForSize('strip', { files: plain.length, bytes }).native) return new Map();
  return (await nativeStripFiles(absoluteRoot, plain, { maxBytes: NATIVE_STRIP_MAX_BYTES, signal })) ?? new Map();
}

/** One native hash request when the batch is large enough to pay for it; null = the caller hashes in JS. */
async function hashInBatch(root, relPaths, options) {
  return chooseNativeForSize('hash', { files: relPaths.length }).native ? nativeHashFiles(root, relPaths, options) : null;
}

/** One native request that counts source names in the test files, when they hold enough text; null = the edit graph counts in JS. */
async function countMentionsInBatch(root, testPaths, names, options, records) {
  const wanted = new Set(testPaths);
  const bytes = records.reduce((sum, file) => sum + (wanted.has(file.filePath) ? file.size : 0), 0);
  return chooseNativeForSize('mentions', { files: testPaths.length, bytes }).native ? nativeMentionCounts(root, testPaths, names, options) : null;
}

export function extractImports(filePath, content, preStripped = null) {
  const out = [];
  const stripped = preStripped ?? stripCommentsStringAware(content);
  const [hasImport, hasRequire, hasExport] = ['import', 'require', 'export'].map((word) => stripped.includes(word));
  for (const match of !hasImport ? [] : stripped.matchAll(/(?:^|[;\n])[^\S\n]*import\s*(?:[^'";]+?\s*from\s*)?['"]([^'"]+)['"]/g)) {
    out.push({ from: filePath, to: match[1], kind: 'import' });
  }
  for (const match of !hasImport ? [] : stripped.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    out.push({ from: filePath, to: match[1], kind: 'dynamic-import' });
  }
  for (const match of !hasRequire ? [] : stripped.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    out.push({ from: filePath, to: match[1], kind: 'require' });
  }
  for (const match of !hasExport ? [] : stripped.matchAll(/(?:^|[;\n])[^\S\n]*export\s+(?:type\s+)?\{[^}]+\}\s*from\s*['"]([^'"]+)['"]/g)) {
    out.push({ from: filePath, to: match[1], kind: 're-export' });
  }
  for (const match of !hasExport ? [] : stripped.matchAll(/(?:^|[;\n])[^\S\n]*export\s+(?:type\s+)?\*(?:\s+as\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*from\s*['"]([^'"]+)['"]/g)) {
    out.push({ from: filePath, to: match[1], kind: 're-export-all' });
  }
  return out;
}

function extractSupplementalImports(filePath, content) {
  if (!filePath.endsWith('.vue')) {
    return [];
  }

  const out = [];
  for (const match of content.matchAll(/<style\b[^>]*\bsrc=['"]([^'"]+)['"][^>]*>/gi)) {
    out.push({ from: filePath, to: match[1], kind: 'style-src' });
  }

  return out;
}

function extractFunctionBlocks(content) {
  const blocks = [];
  const [hasFunction, hasArrow, hasExport] = ['function', '=>', 'export'].map((word) => content.includes(word));

  for (const match of !(hasExport && hasFunction) ? [] : content.matchAll(/export\s+(async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    blocks.push({ symbol: match[2], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of !hasFunction ? [] : content.matchAll(/function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g)) {
    const prefix = content.slice(Math.max(0, match.index - 16), match.index);
    if (/export\s+$/.test(prefix)) {
      continue;
    }
    blocks.push({ symbol: match[1], exported: false, bodyStart: match.index + match[0].length });
  }

  for (const match of !(hasExport && hasArrow) ? [] : content.matchAll(/export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
    blocks.push({ symbol: match[1], exported: true, bodyStart: match.index + match[0].length });
  }

  for (const match of !hasArrow ? [] : content.matchAll(/const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*\{/g)) {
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
      if (state === 'single' && (char === "'" || char === '\n')) state = 'normal';
      else if (state === 'double' && (char === '"' || char === '\n')) state = 'normal';
      else if (state === 'template') {
        if (char === '`' && templateExpressionDepth === 0) state = 'normal';
        else if (char === '{' && content[index - 1] === '$') templateExpressionDepth += 1;
        else if (char === '}' && templateExpressionDepth > 0) templateExpressionDepth -= 1;
      }
      continue;
    }

    const regexEnd = char === '/' ? regexLiteralEnd(content, index) : -1;
    if (regexEnd !== -1) { index = regexEnd; continue; }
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
const SQL_READ_RE = new RegExp(`\\b(?:FROM|JOIN)\\s+${SQL_QUALIFIERS}(${SQL_NAME})`, 'gi');
const SQL_EXEC_RE = new RegExp(`\\bEXEC(?:UTE)?\\s+(?:@\\w+\\s*=\\s*)?${SQL_QUALIFIERS}(${SQL_NAME})`, 'gi');
const SQL_CALL_RE = new RegExp(`(?<![${IDENT_LETTERS}0-9$])([${IDENT_LETTERS}][${IDENT_LETTERS}0-9$]*)\\s*\\(`, 'g');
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
  // Comments are blanked in place: the statement offsets below must stay valid, and a commented-out CREATE is not one.
  const stripped = blankSqlComments(content);
  const objects = findSqlObjects(stripped);
  if (objects.length === 0) {
    return [];
  }

  const records = [];
  for (const [objectIndex, sqlObject] of objects.entries()) {
    const bodyEnd = objectIndex + 1 < objects.length ? objects[objectIndex + 1].matchIndex : content.length;
    const segment = stripped.slice(sqlObject.matchIndex, Math.min(bodyEnd, sqlObject.matchIndex + 20000));

    const calls = [];
    const addCall = (rawName) => {
      if (!rawName) {
        return;
      }
      const bareName = sqlName(rawName);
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

    for (const match of segment.matchAll(SQL_READ_RE)) {
      addCall(match[1]);
    }
    for (const match of segment.matchAll(SQL_EXEC_RE)) {
      addCall(match[1]);
    }
    for (const match of segment.matchAll(SQL_CALL_RE)) {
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

// The files each test imports, as project paths without their extension. An alias ("@/x") keeps only its tail.
function importedByTest(imports) {
  const targets = new Map();
  for (const { from, to } of imports) {
    if (typeof to !== 'string' || !isLikelyTestFilePath(from)) continue;
    const target = to.startsWith('.') ? path.posix.join(path.posix.dirname(from), to)
      : /^[@~]\//.test(to) ? to.slice(2) : null;
    if (!target) continue;
    if (!targets.has(from)) targets.set(from, []);
    targets.get(from).push({ path: target.replace(/\.(?:[cm]?[jt]sx?|vue|svelte|py|java)$/, ''), tail: !to.startsWith('.') });
  }
  return targets;
}

function importsSource(targets, sourceFilePath) {
  const bare = sourceFilePath.slice(0, -path.extname(sourceFilePath).length || undefined);
  const names = [bare, bare.replace(/\/(?:index|__init__)$/, '')];
  return (targets ?? []).some((target) => names.some((name) => name === target.path || (target.tail && name.endsWith(`/${target.path}`))));
}

function buildTestsMap(fileRecords, imports = []) {
  // A package marker under test/ is not a test of every package.
  const tests = fileRecords.filter((x) => isLikelyTestFilePath(x.filePath) && !/(?:^|\/)__init__\.py$/.test(x.filePath));
  const sources = fileRecords.filter((x) => CODE_EXTENSIONS.has(x.ext) && !isLikelyTestFilePath(x.filePath));
  // Every source meets every test: take each path apart once, not once per pair.
  const testParts = tests.map((test) => testPathParts(test.filePath));
  const allSourceParts = sources.map((source) => sourcePathParts(source.filePath));
  // user.test.ts belongs to user.ts: a test with a same-named source in its own language is not another language's test.
  const owned = new Set(sources.map((source, i) => `${languageFamily(source.filePath)}:${allSourceParts[i].stem}`));

  const imported = importedByTest(imports);
  // The project sources each test imports by path (relative or resolved, not an alias tail). A test that imports a
  // namesake of this source from another folder (packages/b/src/format.js) and not this one tests that file, not this.
  const bareOf = (p) => p.slice(0, -path.extname(p).length || undefined);
  const sourceByBare = new Map();
  sources.forEach((source, i) => {
    const bare = bareOf(source.filePath);
    sourceByBare.set(bare, i);
    if (/\/(?:index|__init__)$/.test(bare)) sourceByBare.set(bare.replace(/\/(?:index|__init__)$/, ''), i);
  });
  const importedSources = tests.map((test) => new Set((imported.get(test.filePath) ?? [])
    .filter((target) => !target.tail && sourceByBare.has(target.path))
    .map((target) => sourceByBare.get(target.path))));
  const testsANamesake = (testIndex, sourceIndex) => {
    const own = importedSources[testIndex];
    if (!own.size || own.has(sourceIndex)) return false;
    const stem = allSourceParts[sourceIndex].stem;
    for (const other of own) if (allSourceParts[other].stem === stem) return true;
    return false;
  };

  return sources.map((source, sourceIndex) => {
    const sourceParts = allSourceParts[sourceIndex];
    const family = languageFamily(source.filePath);
    // SQL and Rust are commonly tested from a host language.
    const keepsForeignTests = family === '.sql' || family === '.rs';
    const matches = tests
      .map((test, i) => ({
        filePath: test.filePath,
        native: testParts[i].family === family,
        score: scoreTestMatch(sourceParts, testParts[i], () => importsSource(imported.get(test.filePath), source.filePath)),
      }))
      .filter((match, i) => match.score > 0 && !testsANamesake(i, sourceIndex) && (keepsForeignTests
        || testParts[i].family === family || !owned.has(`${testParts[i].family}:${testParts[i].stem}`)))
      .sort((a, b) => b.native - a.native || b.score - a.score || a.filePath.localeCompare(b.filePath))
      .map((match) => match.filePath)
      .slice(0, 10);

    return { sourceFile: source.filePath, tests: matches };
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
    const fp = match[1];
    scores.set(fp, (scores.get(fp) ?? 0) + 1);
  }

  return [...scores.entries()].map(([filePath, count]) => ({ filePath, count })).sort((a, b) => b.count - a.count || a.filePath.localeCompare(b.filePath));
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

// Edit graph (mirror/test/import edges): rebuilt only when missing or its digest
// differs from the index fingerprint. Never fails the index build.
async function refreshEditGraph(rootDir, indexDigest, fileRecords, codeFiles, imports, aliasContext, signal) {
  const graphModule = await loadEditGraphModule();
  if (!graphModule) return;
  await graphModule.ensureEditGraph({
    rootDir,
    indexDigest,
    signal,
    inputs: () => ({
      files: fileRecords,
      imports: buildResolvedImportMap(rootDir, imports, new Set(codeFiles.map((f) => f.filePath)), aliasContext),
      declaredMirrors: IMPACT_MIRROR_PAIRS,
      countMentions: (root, tests, names, options) => countMentionsInBatch(root, tests, names, options, fileRecords),
    }),
  });
}

// The artifacts are separate files, so a crash (or a power loss) between two renames leaves files from two builds side
// by side. meta.json, written last, records the digest of every artifact that belongs to its build: an artifact that does
// not match is from another build or damaged, and is neither reused nor served.
function digestsOf(metaArtifact) {
  const recorded = metaArtifact?.artifactDigests;
  return recorded && typeof recorded === 'object' && !Array.isArray(recorded) ? recorded : null;
}

// An index of a version that recorded no digests: its artifacts are the ones no newer than its meta.json. A newer one was
// written by a build that never got to replace meta.json, so it gets no digest and counts as foreign.
async function recordedDigestsOf(rootDir, metaArtifact) {
  const recorded = digestsOf(metaArtifact);
  if (recorded || !metaArtifact?.generatedAt) return recorded;
  const adopted = {};
  await Promise.all(Object.entries(INDEX_ARTIFACTS).map(async ([key, name]) => {
    if (key === 'meta') return;
    const { artifact, digest } = await readArtifactWithDigest(rootDir, name);
    adopted[name] = artifact?.generatedAt <= metaArtifact.generatedAt ? digest : null;
  }));
  return adopted;
}

const ownArtifact = (recorded, name, { artifact, digest }) => (artifact && digest === recorded?.[name] ? artifact : null);

async function readArtifactWithDigest(rootDir, name) {
  try {
    const content = await fs.readFile(getArtifactPath(rootDir, name), 'utf8');
    return { artifact: JSON.parse(content), digest: digestOf(content) };
  } catch {
    return { artifact: null, digest: null };
  }
}

async function intactArtifacts(rootDir, metaArtifact) {
  const recorded = await recordedDigestsOf(rootDir, metaArtifact);
  if (!recorded) return { recorded: null, intact: new Set() };
  const intact = new Set();
  await Promise.all(Object.entries(INDEX_ARTIFACTS).map(async ([key, name]) => {
    if (key === 'meta' || typeof recorded[name] !== 'string') return;
    try {
      if (digestOf(await fs.readFile(getArtifactPath(rootDir, name))) === recorded[name]) intact.add(name);
    } catch {
      // missing or unreadable: not intact
    }
  }));
  return { recorded, intact };
}

async function hasForeignArtifact(rootDir, metaArtifact) {
  const { recorded, intact } = await intactArtifacts(rootDir, metaArtifact);
  return recorded !== null && Object.keys(recorded).some((name) => !intact.has(name));
}

function digestOf(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function writeArtifact(rootDir, artifactName, payload) {
  const artifactPath = getArtifactPath(rootDir, artifactName);
  const temporaryPath = `${artifactPath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const content = JSON.stringify(payload, null, 2);
  try {
    await fs.writeFile(temporaryPath, content);
    await fs.rename(temporaryPath, artifactPath);
    return digestOf(content);
  } catch (error) {
    try {
      await fs.rm(temporaryPath, { force: true });
    } catch {
      // ignore cleanup errors
    }

    throw error;
  }
}

async function readArtifact(rootDir, artifactName) {
  const artifactPath = getArtifactPath(path.resolve(rootDir), artifactName);

  if (!ARTIFACT_CACHE.has(artifactPath)) {
    ARTIFACT_CACHE.set(
      artifactPath,
      fs.readFile(artifactPath, 'utf8')
        .then((content) => {
          try { return JSON.parse(content); } catch (e) { ARTIFACT_CACHE.delete(artifactPath); return null; }
        })
        .catch((error) => {
          ARTIFACT_CACHE.delete(artifactPath);
          return null;
        }),
    );
  }

  return ARTIFACT_CACHE.get(artifactPath);
}

async function loadQuerySearchBundle(rootDir) {
  const absoluteRoot = path.resolve(rootDir);

  if (!QUERY_SEARCH_BUNDLE_CACHE.has(absoluteRoot)) {
    QUERY_SEARCH_BUNDLE_CACHE.set(
      absoluteRoot,
      Promise.all([
        readArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
        readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols),
      ])
        .then(([files, symbols]) => {
          // C92-B-03: same schema contract getFileOutline applies — a mismatched
          // artifact reads as empty instead of feeding ranking.
          const safeFiles = safeSchemaArtifact(files);
          const safeSymbols = safeSchemaArtifact(symbols);
          const symbolMap = groupBy(safeItems(safeSymbols), (item) => item.filePath);
          const searchDescriptorsByFile = buildFileSearchDescriptors(safeItems(safeFiles), symbolMap);
          return {
            files: safeFiles,
            searchDescriptorsByFile,
            tokenWeights: buildTokenWeights(searchDescriptorsByFile),
          };
        })
        .catch((error) => {
          QUERY_SEARCH_BUNDLE_CACHE.delete(absoluteRoot);
          throw error;
        }),
    );
  }

  return QUERY_SEARCH_BUNDLE_CACHE.get(absoluteRoot);
}

async function loadQuerySupportBundle(rootDir) {
  const absoluteRoot = path.resolve(rootDir);

  if (!QUERY_SUPPORT_BUNDLE_CACHE.has(absoluteRoot)) {
    QUERY_SUPPORT_BUNDLE_CACHE.set(
      absoluteRoot,
      loadQuerySearchBundle(absoluteRoot)
        .then(({ files }) => Promise.all([
          Promise.resolve(files),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.imports),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots),
          readArtifact(absoluteRoot, INDEX_ARTIFACTS.archetypes),
        ]))
        .then(async ([files, imports, testsMap, hotspots, archetypes]) => {
          const safeFiles = safeSchemaArtifact(files);
          const safeImports = safeSchemaArtifact(imports);
          const safeTestsMap = safeSchemaArtifact(testsMap);
          const safeHotspots = safeSchemaArtifact(hotspots);
          const safeArchetypes = safeSchemaArtifact(archetypes);
          const indexedFileSet = new Set(safeItems(safeFiles).map((item) => item.filePath));
          const importAliasContext = importsNeedAliasContext(safeItems(safeImports))
            ? await loadImportAliasContext({ rootDir: absoluteRoot })
            : null;
          const { resolvedImportsBySource, importersByTarget } = buildResolvedImportGraphs(
            absoluteRoot,
            safeItems(safeImports),
            indexedFileSet,
            importAliasContext,
          );

          return {
            hotspotScores: new Map(safeItems(safeHotspots).map((item) => [item.filePath, item.count])),
            testsMapBySource: new Map(safeItems(safeTestsMap).map((item) => [item.sourceFile, item.tests ?? []])),
            resolvedImportsBySource,
            importersByTarget,
            archetypeByFile: new Map(safeItems(safeArchetypes).map((item) => [item.filePath, item.archetype])),
          };
        })
        .catch((error) => {
          QUERY_SUPPORT_BUNDLE_CACHE.delete(absoluteRoot);
          throw error;
        }),
    );
  }

  return QUERY_SUPPORT_BUNDLE_CACHE.get(absoluteRoot);
}

async function readArtifactIfExists(rootDir, artifactName) {
  try {
    const artifactPath = getArtifactPath(rootDir, artifactName);
    const content = await fs.readFile(artifactPath, 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function tokenize(query) {
  return tokenizeFoldedText(foldTextForSearch(addCamelBoundaries(query)));
}

// ── Ranking constants (kept identical in src/index/queryIndex.js) ──
const PATH_EXACT_SCORE = 60;
const PATH_SUFFIX_SCORE = 48;
const PATH_BASENAME_SCORE = 40;
const SYMBOL_EXACT_SCORE = 40;
const LOCAL_SYMBOL_FACTOR = 0.85; // unexported symbols (local function/class, method, unexported type) rank below an exported symbol of the same name
const RE_EXPORT_FACTOR = 0.6; // a barrel line only forwards a name: the file that defines it ranks first
const SYMBOL_DECAY = 0.35; // k-th best symbol of a file adds score * SYMBOL_DECAY^k
const SYMBOL_REASON_LIMIT = 3;
const MIN_SUBSTRING_TOKEN_LENGTH = 3;
const BOOST_ANCHOR_MIN_RATIO = 0.5; // only direct matches scoring >= this share of the best direct score propagate importer boosts
const BOOST_LIFT_RATIO = 0.2; // import/hotspot/archetype boosts may add at most this share of a direct score (+1)
const CONTENT_LANE_CONFIDENT_SCORE = 30; // a best direct score at/above this (exact symbol or path hit) skips the content lane
const CONTENT_LANE_MIN_TOKENS = 3; // shorter queries are names, not messages
const CONTENT_LANE_LIMIT = 40; // candidates only share tokens somewhere in the file; the same-line check below keeps the real ones
const CONTENT_LANE_CODE_EXT = /\.(?:m?js|cjs|jsx?|tsx?|vue|svelte|sql|sh|py|go|java|kt|cs|php|rb|rs)$/i; // docs/data files quote queries verbatim (baselines, logs); only source carries error strings
const CONTENT_LANE_BONUS = 14; // added to a file that already has a direct score
const CONTENT_LANE_ONLY_SCORE = 13; // base for a file found only by content; below CONTENT_LANE_CONFIDENT_SCORE by design
const CONTENT_LANE_MAX_FILES = 1500; // files read per query, in priority order (primary bound)
const CONTENT_LANE_MAX_BYTES = 24 * 1024 * 1024; // characters read per query (primary bound)
const CONTENT_LANE_MAX_FILE_BYTES = 512 * 1024; // larger files are generated/data, never scanned
const CONTENT_LANE_BATCH = 24;
const CONTENT_LANE_NATIVE_CHUNK = 240; // files per native probe request (ten batches)
const CONTENT_LANE_SAFETY_MS = 5000; // safety cap only: hitting it reports 'time-budget', normal runs never do
const BOOST_ONLY_RATIO = 0.3; // files with no direct match stay below this share of the best direct score

// Rarity weight per token in (0,1]: a token present in nearly every file is worth
// ~ln2/ln(1+N), a token unique to one file is worth 1. Computed once per bundle.
function buildTokenWeights(searchDescriptorsByFile) {
  const docFrequency = new Map();
  for (const descriptor of searchDescriptorsByFile.values()) {
    const seen = new Set(descriptor.path.tokens);
    for (const symbol of descriptor.symbols) {
      for (const token of symbol.descriptor.tokens) {
        seen.add(token);
      }
    }
    for (const token of seen) {
      docFrequency.set(token, (docFrequency.get(token) ?? 0) + 1);
    }
  }
  const total = searchDescriptorsByFile.size;
  const denominator = Math.log(1 + total) || 1;
  const weights = new Map();
  for (const [token, count] of docFrequency) {
    weights.set(token, Math.max(0.05, Math.log(1 + total / count) / denominator));
  }
  return weights;
}

// Prior applied after scoring so an original beats its mirror copy on ties without
// hiding the mirror: root installed copies < template_project < everything else.
function mirrorPrior(filePath) {
  if (/^\.(?:claude|codex|omp)\//.test(filePath)) {
    return 0.8;
  }
  if (filePath.startsWith('template_project/')) {
    return 0.85;
  }
  return 1;
}

function normalizePathQuery(rawQuery) {
  const value = String(rawQuery ?? '').trim().toLowerCase().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  return value.length >= 3 && !/\s/.test(value) ? value : '';
}

// Exact path / path-suffix (whole segments) / basename match for single-term queries.
function scorePathQuery(pathQuery, filePath) {
  if (!pathQuery) {
    return null;
  }
  const lower = filePath.toLowerCase();
  const noExt = lower.replace(/\.[a-z0-9]+$/, '');
  if (pathQuery === lower) {
    return { score: PATH_EXACT_SCORE, reason: `path_exact:${filePath}` };
  }
  if (pathQuery.includes('/')) {
    if (noExt === pathQuery || lower.endsWith(`/${pathQuery}`) || noExt.endsWith(`/${pathQuery}`)) {
      return { score: PATH_SUFFIX_SCORE, reason: `path_suffix:${pathQuery}` };
    }
    return null;
  }
  const base = lower.slice(lower.lastIndexOf('/') + 1);
  if (pathQuery === base || pathQuery === base.replace(/\.[a-z0-9]+$/, '')) {
    return { score: PATH_BASENAME_SCORE, reason: `path_basename:${pathQuery}` };
  }
  return null;
}

const stemTokenCache = new Map();
function basenameStemTokens(filePath) {
  let tokens = stemTokenCache.get(filePath);
  if (!tokens) {
    tokens = buildTextSearchDescriptor(
      filePath.slice(filePath.lastIndexOf('/') + 1).replace(/\.[a-z0-9]+$/i, ''),
    ).tokens;
    if (stemTokenCache.size > 20000) stemTokenCache.clear();
    stemTokenCache.set(filePath, tokens);
  }
  return tokens;
}

// In a query of several words, a word that is itself a compound identifier
// (`JsonGraphStore _load`) names one symbol: the file declaring exactly that name
// beats files that only share its token pieces.
const NAMED_SYMBOL_BONUS = 3;
let namedWordsQuery = null;
let namedWords = new Set();
function compoundIdentifierWords(rawQuery) {
  if (rawQuery !== namedWordsQuery) {
    const words = String(rawQuery ?? '').split(/[^\p{L}\p{N}_$]+/u).filter(Boolean);
    namedWords = new Set(words.length < 2 ? [] : words
      .filter((word) => /[a-z0-9][A-Z]|[^_]_[^_]/.test(word))
      .map((word) => buildTextSearchDescriptor(word).compact)
      .filter((compact) => compact.length >= 6));
    namedWordsQuery = rawQuery;
  }
  return namedWords;
}

function scoreDirectFileMatch({ queryDescriptor, rawQuery = '', filePath, searchDescriptor, tokenWeights = null }) {
  let score = 0;
  const reasons = [];
  const weightOf = (token) => tokenWeights?.get(token) ?? 1;

  const pathHit = scorePathQuery(normalizePathQuery(rawQuery), filePath);
  if (pathHit) {
    score += pathHit.score;
    reasons.push(pathHit.reason);
  }

  if (
    queryDescriptor.compact.length >= 6
    && searchDescriptor.path.compact.includes(queryDescriptor.compact)
  ) {
    score += 6;
    reasons.push(`path_compact:${queryDescriptor.compact}`);
  }

  for (const token of queryDescriptor.tokens) {
    if (searchDescriptor.path.tokens.has(token)) {
      score += 3 * weightOf(token);
      reasons.push(`path_token:${token}`);
    } else if (token.length >= MIN_SUBSTRING_TOKEN_LENGTH && searchDescriptor.path.rawLower.includes(token)) {
      score += weightOf(token);
      reasons.push(`path_contains:${token}`);
    }
  }

  // Full basename coverage: every token of the file's own name stem is in the
  // query (sensitivePath.js <- "sensitive ... path"). Needs >= 2 stem tokens so a
  // single common word cannot trigger it.
  const stemTokens = queryDescriptor.tokens.size >= 2 ? basenameStemTokens(filePath) : null;
  if (stemTokens && stemTokens.size >= 2 && [...stemTokens].every((token) => queryDescriptor.tokens.has(token))) {
    score += 1;
    reasons.push('basename_covered');
  }

  const namedSymbols = compoundIdentifierWords(rawQuery);
  // One-character parts are not search tokens ('fn_7_3' -> 'fn'), so the compact form of such a name is
  // too short or shared with its siblings; the name typed literally is still an exact hit, ahead of them.
  const literalQuery = rawQuery.trim();
  const lossyQuery = literalQuery.length >= 3 && /(?<![\p{L}\p{N}])[\p{L}\p{N}](?![\p{L}\p{N}])|(?<=[\p{Ll}\p{N}])\p{Lu}(?!\p{Ll})/u.test(literalQuery) && literalQuery.replace(/[^\p{L}\p{N}]/gu, '').length > queryDescriptor.compact.length;

  const symbolHits = [];
  for (const symbolDescriptor of searchDescriptor.symbols) {
    if (lossyQuery && symbolDescriptor.name === literalQuery) {
      symbolHits.push({ score: (SYMBOL_EXACT_SCORE + 1) * symbolDescriptor.factor, reasons: [`symbol_exact:${symbolDescriptor.name}`] });
      continue;
    }
    if (
      queryDescriptor.compact.length >= 4
      && symbolDescriptor.descriptor.compact === queryDescriptor.compact
    ) {
      symbolHits.push({ score: SYMBOL_EXACT_SCORE * symbolDescriptor.factor, reasons: [`symbol_exact:${symbolDescriptor.name}`] });
      continue;
    }

    let symbolScore = 0;
    const symbolReasons = [];
    if (
      queryDescriptor.compact.length >= 6
      && symbolDescriptor.descriptor.compact.includes(queryDescriptor.compact)
    ) {
      symbolScore += 5;
      symbolReasons.push(`symbol_compact:${symbolDescriptor.name}`);
    }

    let symbolContributed = false;

    for (const token of queryDescriptor.tokens) {
      if (symbolDescriptor.descriptor.tokens.has(token)) {
        symbolScore += 3 * weightOf(token);
        symbolContributed = true;
        symbolReasons.push(`symbol_token:${symbolDescriptor.name}:${token}`);
      } else if (token.length >= MIN_SUBSTRING_TOKEN_LENGTH && symbolDescriptor.descriptor.rawLower.includes(token)) {
        symbolScore += weightOf(token);
        symbolContributed = true;
        symbolReasons.push(`symbol_contains:${symbolDescriptor.name}`);
      }
    }

    // Fuzzy floor for misspelt or compacted symbol queries ('custmer_code' →
    // 'customer_code'): subsequence or bounded edit-distance match on the
    // already-precomputed compacts. Only fires when the symbol earned nothing
    // from the stronger tiers above.
    if (!symbolContributed && queryDescriptor.compact.length >= 6) {
      if (symbolFuzzyMatches(queryDescriptor.compact, symbolDescriptor.descriptor.compact)) {
        symbolScore += 3;
        symbolReasons.push(`symbol_fuzzy:${symbolDescriptor.name}`);
      }
    }

    if (symbolContributed && namedSymbols.has(symbolDescriptor.descriptor.compact)) {
      symbolScore += NAMED_SYMBOL_BONUS;
      symbolReasons.push(`symbol_named:${symbolDescriptor.name}`);
    }

    if (symbolScore > 0) {
      symbolHits.push({ score: symbolScore * symbolDescriptor.factor, reasons: symbolReasons });
    }
  }

  // Best symbol dominates; further symbols add with sharp diminishing returns so
  // file size (symbol count) cannot outvote match quality.
  symbolHits.sort((a, b) => b.score - a.score);
  let decay = 1;
  symbolHits.forEach((hit, index) => {
    score += hit.score * decay;
    decay *= SYMBOL_DECAY;
    if (index < SYMBOL_REASON_LIMIT) {
      reasons.push(...hit.reasons);
    }
  });

  return { score, reasons: [...new Set(reasons)], filePath };
}

// Import-graph, hotspot and archetype boosts are context, not evidence: they may
// reorder near-equal direct matches but never lift a weak match over a strong one,
// and files with no direct match stay below the best direct match.
function capBoostLift({ directScores, scores }) {
  let maxDirect = 0;
  for (const entry of directScores.values()) {
    maxDirect = Math.max(maxDirect, entry.score);
  }
  for (const [filePath, entry] of scores) {
    const base = directScores.get(filePath)?.score;
    if (base === undefined) {
      entry.score = Math.min(entry.score, BOOST_ONLY_RATIO * maxDirect);
    } else {
      entry.score = base + Math.min(Math.max(entry.score - base, 0), BOOST_LIFT_RATIO * base + 1);
    }
  }
  return scores;
}

function finalizeScore(entry) {
  return Number((entry.score * mirrorPrior(entry.filePath)).toFixed(2));
}

// Fuzzy predicate shared by scoreDirectFileMatch and resolveSymbolCandidates:
// ordered containment (either direction, on tokens or compacts) or a bounded
// Damerau distance. Cheap length gates run first so the common non-fuzzy case
// never builds a distance matrix.
function symbolFuzzyMatches(queryCompact, symbolCompact) {
  if (!queryCompact || !symbolCompact) {
    return false;
  }
  if (Math.abs(queryCompact.length - symbolCompact.length) > 2) {
    return false;
  }
  if (isCompactCharSubsequence(queryCompact, symbolCompact) || isCompactCharSubsequence(symbolCompact, queryCompact)) {
    return true;
  }
  if (
    queryCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    && symbolCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    && boundedDamerauDistance(queryCompact, symbolCompact, 2) <= 2
  ) {
    return true;
  }
  return false;
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

// ── Symbol-level resolution ──
// exact > normalized > ordered subsequence > bounded edit distance. Fuzzy results only suggest
// (needsConfirmation); a tie inside `scoreMargin` marks the leading band ambiguous.
export function resolveSymbolCandidates(query, symbols, { limit = 8, scoreMargin = 5 } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery || !Array.isArray(symbols)) {
    return [];
  }

  const baseTokens = normalizeIdentifierTokens(normalizedQuery);
  if (baseTokens.length === 0) {
    return [];
  }
  const baseCompact = baseTokens.join('');
  const variants = expandIdentifierQueryVariants(normalizedQuery);

  const rows = [];
  const seen = new Set();
  for (const symbol of symbols) {
    if (!symbol || typeof symbol?.name !== 'string') {
      continue;
    }
    const symbolTokens = normalizeIdentifierTokens(symbol.name);
    if (symbolTokens.length === 0) {
      continue;
    }
    const dedupeKey = `${symbol.name}\u0000${symbol.filePath ?? ''}\u0000${symbol.parent ?? ''}\u0000${symbol.schema ?? ''}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const match = scoreSymbolCandidate({
      query: normalizedQuery,
      baseTokens,
      baseCompact,
      variants,
      symbol,
      symbolTokens,
      symbolCompact: symbolTokens.join(''),
    });
    if (match) {
      rows.push(match);
    }
  }

  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || String(a.filePath ?? '').localeCompare(String(b.filePath ?? '')));

  const top = rows.slice(0, Math.max(limit, 0));
  const topScore = top[0]?.score ?? 0;
  const ambiguousBand = top.filter((candidate) => topScore - candidate.score <= scoreMargin);
  const ambiguous = ambiguousBand.length > 1;

  return top.map((candidate) => ({
    ...candidate,
    needsConfirmation: candidate.confidence === 'fuzzy' || ambiguous,
  }));
}

function scoreSymbolCandidate({ query, baseTokens, baseCompact, variants, symbol, symbolTokens, symbolCompact }) {
  const row = {
    name: symbol.name,
    filePath: symbol.filePath ?? null,
    line: Number.isFinite(symbol.line) ? symbol.line : null,
    kind: symbol.type ?? 'symbol',
    parent: symbol.parent ?? null,
    schema: symbol.schema ?? null,
  };

  if (symbol.name === query) {
    return { ...row, score: 100, reason: 'exact', confidence: 'exact' };
  }
  if (symbolCompact === baseCompact) {
    return { ...row, score: 90, reason: 'normalized', confidence: 'high' };
  }

  let best = null;
  for (const variantTokens of variants) {
    const variantCompact = variantTokens.join('');
    if (isOrderedTokenSubsequence(variantTokens, symbolTokens)) {
      const candidate = { score: 70, reason: 'token-subsequence' };
      if (!best || candidate.score > best.score) {
        best = candidate;
      }
    }
    if (isCompactCharSubsequence(variantCompact, symbolCompact)) {
      const candidate = { score: 65, reason: 'compact-subsequence' };
      if (!best || candidate.score > best.score) {
        best = candidate;
      }
    }
    if (
      variantCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
      && symbolCompact.length >= FUZZY_EDIT_DISTANCE_MIN_LENGTH
    ) {
      const distance = boundedDamerauDistance(variantCompact, symbolCompact, 2);
      if (distance <= 2) {
        const candidate = { score: 60 - distance * 10, reason: `edit-distance:${distance}` };
        if (!best || candidate.score > best.score) {
          best = candidate;
        }
      }
    }
  }

  if (!best) {
    return null;
  }
  return { ...row, ...best, confidence: 'fuzzy' };
}

// Loads symbols.json (schema-gated, poisoned rows dropped) and resolves the
// query against every indexed symbol row, including SQL columns and
// global-registered frontend functions.
export async function querySymbolCandidates({ rootDir = process.cwd(), query, limit = 8, scoreMargin = 5 } = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) {
    return [];
  }

  const absoluteRoot = path.resolve(rootDir);
  const symbolsArtifact = await readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols);
  const safeSymbolsArtifact = safeSchemaArtifact(symbolsArtifact);
  const symbols = safeItems(safeSymbolsArtifact);
  // `Owner.member` or `path/file.js:name`: the owner narrows same-named symbols; an owner that matches nothing is ignored.
  const [, owner, name] = /^(.+?)(?:[.#]|::?)([\w$]+)$/.exec(normalizedQuery) ?? [];
  const owned = owner ? symbols.filter((s) => s?.name === name && (s.parent === owner || `/${s.filePath}`.endsWith(`/${owner}`))) : [];
  return resolveSymbolCandidates(owned.length ? name : normalizedQuery, owned.length ? owned : symbols, { limit, scoreMargin });
}

// ── Fallback source search (index unavailable) ──
// ripgrep, else a bounded walk with the same ignored dirs; a file must hold EVERY query token.
export const FALLBACK_SEARCH_IGNORE_DIRS = [
  'node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel',
  '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp',
  'vendor', '.venv', 'venv',
];
const FALLBACK_SEARCH_IGNORE_DIR_SET = new Set(FALLBACK_SEARCH_IGNORE_DIRS);
const FALLBACK_SEARCH_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.sql', '.json',
  '.md', '.yaml', '.yml', '.sh', '.css', '.scss', '.sass', '.less', '.html',
  '.py', '.rb', '.rs', '.go', '.java', '.kt', '.swift', '.php', '.cs', '.c', '.h', '.cpp', '.lua',
]);
const FALLBACK_SEARCH_DEFAULTS = {
  maxFiles: 2000,
  maxFileBytes: 512 * 1024,
  rgTimeoutMs: 5000,
  // Traversal bounds: maxFiles caps MATCHED candidates only, so the walk also needs a cap on
  // everything it merely visits (huge SQL/data trees, generated dirs not in the ignore set).
  maxEntries: 20000,
  maxDepth: 12,
  maxVerify: 400,
  walkBudgetMs: 3000,
};

export async function boundedSourceSearch({
  rootDir = process.cwd(),
  query,
  limit = 8,
  maxFiles = FALLBACK_SEARCH_DEFAULTS.maxFiles,
  maxFileBytes = FALLBACK_SEARCH_DEFAULTS.maxFileBytes,
  engine = 'auto',
  maxEntries = FALLBACK_SEARCH_DEFAULTS.maxEntries,
  maxDepth = FALLBACK_SEARCH_DEFAULTS.maxDepth,
  maxVerify = FALLBACK_SEARCH_DEFAULTS.maxVerify,
  walkBudgetMs = FALLBACK_SEARCH_DEFAULTS.walkBudgetMs,
} = {}) {
  const normalizedQuery = String(query ?? '').trim();
  if (!normalizedQuery) {
    return [];
  }
  const truncation = new Set();
  const foldedQuery = buildSearchDescriptor(normalizedQuery).rawLower;
  const tokens = [...new Set(normalizeIdentifierTokens(foldedQuery))];
  if (tokens.length === 0) {
    return [];
  }

  const absoluteRoot = path.resolve(rootDir);
  let candidatePaths = null;
  if (engine === 'auto') {
    candidatePaths = await ripgrepCandidatePaths({ absoluteRoot, tokens, maxFileBytes });
  }
  if (candidatePaths === null) {
    candidatePaths = await walkCandidatePaths({
      absoluteRoot, maxFiles, maxFileBytes, maxEntries, maxDepth, walkBudgetMs, truncation,
    });
  }

  const rows = [];
  let verified = 0;
  for (const relativePath of candidatePaths) {
    if (verified >= maxVerify) {
      truncation.add('verify-cap');
      break;
    }
    verified += 1;
    const verification = await readMatchingLine(absoluteRoot, relativePath, tokens, maxFileBytes);
    if (!verification) {
      continue;
    }
    rows.push({ filePath: relativePath, line: verification.line, reason: 'fallback-search' });
    if (rows.length >= Math.max(limit, 0)) {
      break;
    }
  }
  // A partial scan must never read as exhaustive: callers that care read `rows.truncated`
  // (non-enumerable, so array equality and JSON output are unchanged).
  Object.defineProperty(rows, 'truncated', { value: [...truncation], enumerable: false });
  return rows;
}

function execFileRipgrep(args, timeoutMs) {
  return new Promise((resolve) => {
    execFile('rg', args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) {
        // rg exit code 1 = "no matches" (a valid empty answer; error.code is the
        // number 1). A spawn failure (code 'ENOENT'), a timeout, or exit ≥2
        // means rg is unusable and the walk must take over.
        resolve(error.code === 1 ? '' : null);
        return;
      }
      resolve(String(stdout ?? ''));
    });
  });
}

async function ripgrepCandidatePaths({ absoluteRoot, tokens, maxFileBytes }) {
  const stdout = await execFileRipgrep(
    [
      '-i', '--no-heading', '--line-number', '--max-count', '3',
      '--max-filesize', String(Math.round(maxFileBytes / 1024)) + 'K',
      ...FALLBACK_SEARCH_IGNORE_DIRS.flatMap((dir) => ['--glob', `!${dir}/**`]),
      '--glob', '!**/*.min.*',
      ...tokens.flatMap((token) => ['-e', token]),
      absoluteRoot,
    ],
    FALLBACK_SEARCH_DEFAULTS.rgTimeoutMs,
  );
  if (stdout === null) {
    return null;
  }

  const paths = [];
  const seen = new Set();
  for (const line of stdout.split('\n')) {
    const separator = line.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    const matchedPath = line.slice(0, separator);
    if (!matchedPath || seen.has(matchedPath)) {
      continue;
    }
    seen.add(matchedPath);
    const relativePath = path.relative(absoluteRoot, matchedPath).replace(/\\/g, '/');
    if (relativePath && !/^\.\.(?=$|[\\/])/.test(relativePath)) {
      paths.push(relativePath);
    }
  }
  return paths;
}

// Depth-first walk collecting candidate text files (size- and count-bounded).
// Token verification happens once in boundedSourceSearch, so the walk only
// filters by ignore-set, extension, and size.
async function walkCandidatePaths({
  absoluteRoot, maxFiles, maxFileBytes, maxEntries, maxDepth, walkBudgetMs, truncation = new Set(),
}) {
  const results = [];
  let visited = 0;
  const deadline = Date.now() + walkBudgetMs;
  const exhausted = () => {
    if (results.length >= maxFiles) { truncation.add('max-files'); return true; }
    if (visited >= maxEntries) { truncation.add('max-entries'); return true; }
    if (Date.now() > deadline) { truncation.add('time-budget'); return true; }
    return false;
  };

  const walk = async (dir, depth) => {
    if (exhausted()) {
      return;
    }
    if (depth > maxDepth) {
      truncation.add('max-depth');
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (exhausted()) {
        return;
      }
      visited += 1;
      if (entry.isSymbolicLink()) {
        continue; // never follow links out of the tree (cycles, escapes)
      }
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (FALLBACK_SEARCH_IGNORE_DIR_SET.has(entry.name) || entry.name.startsWith('.')) {
          continue;
        }
        await walk(entryPath, depth + 1);
        continue;
      }
      if (!entry.isFile() || !FALLBACK_SEARCH_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }
      try {
        const stat = await fs.stat(entryPath);
        if (stat.size > maxFileBytes) {
          continue;
        }
      } catch {
        continue;
      }
      results.push(path.relative(absoluteRoot, entryPath).replace(/\\/g, '/'));
    }
  };

  await walk(absoluteRoot, 0);
  return results;
}

async function readMatchingLine(absoluteRoot, relativePath, tokens, maxFileBytes) {
  if (!relativePath) {
    return null;
  }
  let content;
  try {
    content = await fs.readFile(path.join(absoluteRoot, relativePath), 'utf8');
  } catch {
    return null;
  }
  if (content.length > maxFileBytes) {
    return null;
  }
  const foldedContent = buildSearchDescriptor(content.slice(0, 64 * 1024)).rawLower;
  if (!tokens.every((token) => foldedContent.includes(token))) {
    return null;
  }
  const rawLines = content.split('\n');
  const foldedLines = foldedContent.split('\n');
  for (const [index, rawLine] of rawLines.entries()) {
    const foldedLine = foldedLines[index] ?? '';
    if (tokens.every((token) => foldedLine.includes(token))) {
      return { line: index + 1 };
    }
  }
  // All tokens present in the file but never on one line — still a hit; point
  // at the first line containing any token.
  for (const [index, rawLine] of rawLines.entries()) {
    const foldedLine = foldedLines[index] ?? '';
    if (tokens.some((token) => foldedLine.includes(token))) {
      return { line: index + 1 };
    }
  }
  return { line: null };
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

// Same rows for every owner file, whatever order the files come in. An edit that leaves the parsed rows as they were (a comment,
// a function body) then ends there: what is derived from those rows is kept, not computed and written again.
function sameRowsByOwner(previousItems, nextItems, ownerOf) {
  if (!Array.isArray(previousItems) || previousItems.length !== nextItems.length) return false;
  const previous = groupBy(previousItems, ownerOf);
  const next = groupBy(nextItems, ownerOf);
  return previous.size === next.size && [...next].every(([owner, rows]) => JSON.stringify(previous.get(owner)) === JSON.stringify(rows));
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

// What the text of a file says (lib/file-facts.mjs) lies in its record: of this parse, or as it was while the content is the same.
// A file that could not be read gets `null`, not the empty facts a reader would take a missing entry for.
function recordFacts(records, previousByPath, parsedPaths, parsedFiles) {
  const now = new Map(parsedPaths.map((f) => [f, null])); for (const p of parsedFiles) if (p) now.set(p.filePath, p.facts);
  for (const record of records) {
    const facts = now.has(record.filePath) ? now.get(record.filePath) : previousByPath.get(record.filePath)?.facts;
    if (facts === null || (facts && Object.keys(facts).length)) record.facts = facts;
  }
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

// Parse reuse: the content digest decides when a record carries one; files over
// MAX_CONTENT_HASH_BYTES carry none and fall back to size+mtime.
// V5-18:267 — name the basis the reuse decision used.
function reuseBasisFor(next) {
  return typeof next?.sha256 === 'string' && next.sha256
    ? 'file-digest-unchanged'
    : 'file-mtime-unchanged-no-digest';
}

function isSameFileContent(previous, next) {
  if (!previous || !next) return false;
  if (Number(previous.size ?? -1) !== Number(next.size ?? -1)) return false;
  if (typeof next.sha256 === 'string' && next.sha256) {
    return previous.sha256 === next.sha256;
  }
  return !previous.sha256 && Number(previous.mtimeMs ?? -1) === Number(next.mtimeMs ?? -1);
}

function buildFileSearchDescriptors(files, symbolMap) {
  const descriptors = new Map();

  for (const file of files) {
    const filePath = file.filePath;
    descriptors.set(
      filePath,
      createFileSearchDescriptor({
        filePath,
        symbols: symbolMap.get(filePath) ?? [],
      }),
    );
  }

  return descriptors;
}

// Rows whose declaration is not exported. 'callable' keeps its pre-3.5.4 weight.
// Outline-only: a 'callable' const without `export` is also unexported.
function isLocalOutlineRow(item) {
  return isLocalSymbolRow(item) || (item?.type === 'callable' && !/^\s*export\b/.test(item?.signature ?? ''));
}

function isLocalSymbolRow(symbol) {
  const type = symbol?.type;
  if (type === 'local-function' || type === 'local-class' || type === 'method') {
    return true;
  }
  return type === 'type' && !/^\s*export\b/.test(symbol?.signature ?? '');
}

// Single identifiers, questions and non-ASCII (Vietnamese) prose are descriptions of behaviour, not strings
// that appear in source, so they never pay for a content search.
function looksLikeLiteralMessage(query) {
  return /^[\x20-\x7e]+$/.test(query)
    && query.split(/\s+/).length >= CONTENT_LANE_MIN_TOKENS // identifiers and short phrases are symbol queries, never a message
    && !/^(?:how|where|what|why|which|when|who|does|do|is|are|can|find|show|list)\b/i.test(query);
}

// Stable verify order: index evidence first (rarity-weighted overlap of the query tokens with
// each file's path and symbol tokens), originals before mirrors, then path order.
function rankContentLaneFiles({ files, searchDescriptorsByFile, tokenWeights, queryTokens, includeLikelyTestFiles }) {
  const rows = [];
  for (const file of safeItems(files)) {
    const filePath = file?.filePath;
    if (typeof filePath !== 'string' || !CONTENT_LANE_CODE_EXT.test(filePath)) {
      continue;
    }
    if (isLikelyTestFilePath(filePath) && !includeLikelyTestFiles) {
      continue;
    }
    let overlap = 0;
    const descriptor = searchDescriptorsByFile.get(filePath);
    if (descriptor) {
      const seen = new Set(descriptor.path.tokens);
      for (const symbol of descriptor.symbols) {
        for (const token of symbol.descriptor.tokens) {
          seen.add(token);
        }
      }
      for (const token of queryTokens) {
        if (seen.has(token)) {
          overlap += tokenWeights?.get(token) ?? 1;
        }
      }
    }
    rows.push({ filePath, overlap, mirror: mirrorPrior(filePath) < 1 ? 1 : 0, size: Number.isFinite(Number(file.size)) && Number(file.size) >= 0 ? Number(file.size) : null });
  }
  rows.sort((a, b) => (b.overlap - a.overlap) || (a.mirror - b.mirror) || (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
  return rows;
}

// Reads files in priority order (batched for speed, consumed in order) until the hit limit or a
// count/byte cap. Caps are checked at batch boundaries on counts and byte totals only, so the
// same tree yields the same hits regardless of machine load.
async function scanContentLane({ absoluteRoot, ordered, tokens, limit }) {
  const hits = [];
  const truncated = new Set();
  if (tokens.length === 0) {
    return { hits, truncated: [] };
  }
  let scanned = 0;
  let bytes = 0;
  const deadline = Date.now() + CONTENT_LANE_SAFETY_MS;
  // Optional native probe (one request per NATIVE_CHUNK files, fetched lazily). The loop below
  // is the single reference: native only supplies a file's `{size, line}` where it is
  // authoritative; every other file, and any native failure, takes the JS read.
  const nativeProbes = new Map();
  let nativeFetched = 0;
  const probed = ordered.slice(0, CONTENT_LANE_MAX_FILES);
  let nativeUsable = chooseNativeForSize('grep', { files: probed.length, bytes: probed.reduce((sum, row) => sum + (row.size ?? 0), 0) }).native;
  const ensureNativeProbes = async (end) => {
    while (nativeUsable && nativeFetched < Math.min(end, ordered.length)) {
      const chunk = ordered.slice(nativeFetched, nativeFetched + CONTENT_LANE_NATIVE_CHUNK);
      const probes = await nativeGrepFiles(absoluteRoot, chunk.map((row) => row.filePath), tokens, {
        maxBytes: CONTENT_LANE_MAX_FILE_BYTES,
        timeoutMs: Math.max(1, deadline - Date.now()),
      });
      if (!probes) {
        nativeUsable = false;
        return;
      }
      probes.forEach((probe, offset) => {
        if (probe) nativeProbes.set(nativeFetched + offset, probe);
      });
      nativeFetched += chunk.length;
    }
  };
  for (let start = 0; start < ordered.length && hits.length < limit; start += CONTENT_LANE_BATCH) {
    if (scanned >= CONTENT_LANE_MAX_FILES) { truncated.add('max-files'); break; }
    if (bytes >= CONTENT_LANE_MAX_BYTES) { truncated.add('max-bytes'); break; }
    if (Date.now() > deadline) { truncated.add('time-budget'); break; }
    const batch = ordered.slice(start, start + Math.min(CONTENT_LANE_BATCH, CONTENT_LANE_MAX_FILES - scanned));
    await ensureNativeProbes(start + batch.length);
    // Size comes from the index entry, else a stat; an oversized file is skipped before any read.
    const texts = await Promise.all(batch.map(async (row, offset) => {
      if (row.size !== null && row.size > CONTENT_LANE_MAX_FILE_BYTES) {
        return { text: '', size: 0 };
      }
      const probe = nativeProbes.get(start + offset);
      if (probe) {
        return { probe, size: probe.size };
      }
      try {
        const absolute = path.join(absoluteRoot, row.filePath);
        const size = row.size ?? (await fs.stat(absolute)).size;
        if (size > CONTENT_LANE_MAX_FILE_BYTES) {
          return { text: '', size: 0 };
        }
        const text = await fs.readFile(absolute, 'utf8');
        return { text, size: Buffer.byteLength(text, 'utf8') };
      } catch {
        return { text: '', size: 0 };
      }
    }));
    for (const [index, { text, probe, size }] of texts.entries()) {
      scanned += 1;
      bytes += size;
      let line = 0;
      if (probe) {
        line = size > 0 && size <= CONTENT_LANE_MAX_FILE_BYTES ? (probe.lines[0] ?? 0) : 0;
      } else {
        if (text.length === 0 || size > CONTENT_LANE_MAX_FILE_BYTES) {
          continue;
        }
        const lower = text.toLowerCase();
        if (!tokens.every((token) => lower.includes(token))) {
          continue;
        }
        const lineIndex = lower.split('\n').findIndex((candidate) => tokens.every((token) => candidate.includes(token)));
        line = lineIndex >= 0 ? lineIndex + 1 : 0;
      }
      if (line > 0) {
        hits.push({ filePath: batch[index].filePath, line });
        if (hits.length >= limit) {
          break;
        }
      }
    }
  }
  if (scanned >= CONTENT_LANE_MAX_FILES && scanned < ordered.length && hits.length < limit) {
    truncated.add('max-files');
  }
  return { hits, truncated: [...truncated] };
}

function createFileSearchDescriptor({ filePath, symbols }) {
  return {
    path: buildTextSearchDescriptor(filePath),
    symbols: symbols.map((symbol) => ({
      name: symbol.name,
      factor: symbol.type === 're-export' ? RE_EXPORT_FACTOR : isLocalSymbolRow(symbol) ? LOCAL_SYMBOL_FACTOR : 1,
      descriptor: buildTextSearchDescriptor(symbol.name),
    })),
  };
}

function buildTextSearchDescriptor(value) {
  return buildSearchDescriptor(value);
}

export function buildRouteSignalText(...values) {
  const baseText = values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join('\n');

  if (!baseText) {
    return '';
  }

  const withCamelBoundaries = addCamelBoundaries(baseText);
  const foldedLower = foldTextForSearch(withCamelBoundaries);
  const baseTokens = tokenizeFoldedText(foldedLower);
  const aliasTokens = collectVietnameseAliasTokens(foldedLower, baseTokens);

  return [
    String(baseText).toLowerCase(),
    foldedLower,
    [...new Set([...baseTokens, ...aliasTokens])].join(' '),
  ].filter(Boolean).join('\n');
}

export function buildSearchDescriptor(value, { expandVietnameseAliases = false } = {}) {
  const withCamelBoundaries = addCamelBoundaries(value);
  const foldedLower = foldTextForSearch(withCamelBoundaries);
  const tokens = new Set(tokenizeFoldedText(foldedLower));

  if (expandVietnameseAliases) {
    for (const token of collectVietnameseAliasTokens(foldedLower, tokens)) {
      tokens.add(token);
    }
    // Stems only for question-like queries: identifier-style queries (findRelatedItemIds,
    // collectVietnameseAliasTokens) must keep matching exact tokens.
    if (tokens.size >= STEM_MIN_QUERY_TOKENS) {
      for (const token of [...tokens]) {
        const stem = stemToken(token);
        if (stem && !GENERIC_STOPWORDS.has(stem)) {
          tokens.add(stem);
        }
      }
    }
  }

  return {
    rawLower: foldedLower,
    tokens,
    compact: [...tokens].join(''),
  };
}

// ── Fuzzy identifier resolution ──
// Any identifier casing folds to one token sequence; ordered subsequences and a bounded
// Damerau distance catch compacted and misspelt names.

export function normalizeIdentifierTokens(value) {
  return tokenizeFoldedText(foldTextForSearch(addCamelBoundaries(value)));
}

// Query variants for phrase-level matching: the folded text as-is, then the
// Vietnamese phrase aliases rewritten in place ('kiem tra null' → 'check null'),
// then token-level aliases. Each variant is an ordered, deduped token list.
export function expandIdentifierQueryVariants(value) {
  const folded = foldTextForSearch(value);
  const variants = [tokenizeFoldedText(folded)];

  for (const entry of VIETNAMESE_PHRASE_ALIASES) {
    entry.regex.lastIndex = 0;
    if (!entry.regex.test(folded)) {
      continue;
    }
    for (const expansion of entry.expansions) {
      entry.regex.lastIndex = 0;
      variants.push(tokenizeFoldedText(folded.replace(entry.regex, expansion)));
    }
  }

  variants.push(variants[0].map((token) => VIETNAMESE_TOKEN_ALIASES.get(token)?.[0] ?? token));

  const seen = new Set();
  return variants
    .map((tokens) => [...new Set(tokens)])
    .filter((tokens) => tokens.length > 0)
    .filter((tokens) => {
      const key = tokens.join('\u0000');
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

// `queryTokens` fits inside `symbolTokens` in order ('check null' ⊆ check,if,null).
export function isOrderedTokenSubsequence(queryTokens, symbolTokens) {
  if (queryTokens.length === 0 || queryTokens.length > symbolTokens.length) {
    return false;
  }
  let cursor = 0;
  for (const token of symbolTokens) {
    if (token === queryTokens[cursor]) {
      cursor += 1;
      if (cursor === queryTokens.length) {
        return true;
      }
    }
  }
  return false;
}

// Character-level ordered containment on compacted forms ('checknull' ⊂ 'checkifnull').
export function isCompactCharSubsequence(queryCompact, symbolCompact) {
  if (!queryCompact || queryCompact.length > symbolCompact.length) {
    return false;
  }
  let cursor = 0;
  for (const char of symbolCompact) {
    if (char === queryCompact[cursor]) {
      cursor += 1;
      if (cursor === queryCompact.length) {
        return true;
      }
    }
  }
  return false;
}

// Damerau-Levenshtein (with transpositions), bounded: anything farther than
// `maxDistance` short-circuits to maxDistance + 1 so callers can treat the
// result as "beyond threshold" without walking the full matrix.
export function boundedDamerauDistance(a, b, maxDistance = 2) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) {
    return 0;
  }
  if (Math.abs(left.length - right.length) > maxDistance) {
    return maxDistance + 1;
  }

  let prevPrev = null;
  let prev = Array.from({ length: right.length + 1 }, (_, j) => j);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= right.length; j += 1) {
      const substitutionCost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(
        prev[j] + 1,
        current[j - 1] + 1,
        prev[j - 1] + substitutionCost,
      );
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }
      current[j] = value;
      if (value < rowMin) {
        rowMin = value;
      }
    }
    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }
    prevPrev = prev;
    prev = current;
  }
  return prev[right.length];
}

// Minimum length both compacts must reach before edit-distance fuzzy matching
// applies — short identifiers (< 6) produce too many false neighbors.
export const FUZZY_EDIT_DISTANCE_MIN_LENGTH = 6;

function addCamelBoundaries(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

function tokenizeFoldedText(value) {
  return String(value || '')
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !GENERIC_STOPWORDS.has(token));
}

function collectVietnameseAliasTokens(foldedLower, baseTokens) {
  const aliases = [];

  for (const entry of VIETNAMESE_PHRASE_ALIASES) {
    entry.regex.lastIndex = 0;
    if (!entry.regex.test(foldedLower)) {
      continue;
    }
    aliases.push(...entry.expansions);
  }

  for (const token of baseTokens) {
    aliases.push(...(VIETNAMESE_TOKEN_ALIASES.get(token) ?? []));
  }

  return [...new Set(
    aliases
      .map((token) => foldTextForSearch(token))
      .filter((token) => token.length >= 2 && !GENERIC_STOPWORDS.has(token)),
  )];
}

function foldTextForSearch(value) {
  return String(value || '')
    .replaceAll('đ', 'd')
    .replaceAll('Đ', 'D')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

function inferPreferredArchetypes(tokens) {
  const preferred = new Set();

  const addIfAny = (signals, archetypes) => {
    if (!signals.some((signal) => tokens.has(signal))) return;
    for (const archetype of archetypes) preferred.add(archetype);
  };

  addIfAny(['page', 'screen', 'view', 'route'], ['page', 'detail-page', 'form-page', 'list-page']);
  addIfAny(['list'], ['list-page', 'grid']);
  addIfAny(['detail'], ['detail-page', 'page']);
  addIfAny(['form', 'edit', 'create', 'add'], ['form-page']);
  addIfAny(['component', 'widget', 'card', 'button'], ['component']);
  addIfAny(['modal', 'dialog', 'popup'], ['modal']);
  addIfAny(['grid', 'table'], ['grid']);
  addIfAny(['hook', 'composable', 'use'], ['hook', 'composable']);
  addIfAny(['service', 'api', 'client', 'request', 'fetch'], ['api']);
  addIfAny(['store', 'state'], ['store']);
  addIfAny(['util', 'helper', 'format'], ['util']);
  addIfAny(['test', 'spec'], ['test']);

  return preferred;
}

function shouldIncludeLikelyTestFiles(queryDescriptor) {
  return queryDescriptor.tokens.has('test')
    || queryDescriptor.tokens.has('tests')
    || queryDescriptor.tokens.has('spec')
    || queryDescriptor.tokens.has('specs')
    || queryDescriptor.rawLower.includes('.test')
    || queryDescriptor.rawLower.includes('.spec');
}

function applyImportGraphBoosts({
  directScores,
  resolvedImportsBySource,
  importersByTarget,
  testsMapBySource,
}) {
  const scores = cloneScoreMap(directScores);

  // Only strong direct matches propagate importer boosts: a weak incidental hit
  // (one common token in a sibling script) must not lend every file that imports
  // it a boost that outranks the real owner of the concept.
  let maxDirect = 0;
  for (const entry of directScores.values()) maxDirect = Math.max(maxDirect, entry.score);
  const anchorFloor = BOOST_ANCHOR_MIN_RATIO * maxDirect;
  const anchors = new Map([...directScores].filter(([, entry]) => entry.score >= anchorFloor));

  for (const [sourceFilePath] of directScores) {
    for (const targetFilePath of resolvedImportsBySource.get(sourceFilePath) ?? []) {
      const target = ensureScoreEntry(scores, targetFilePath, testsMapBySource);
      target.score += 1;
      target.reasons = [...new Set([...target.reasons, `imported_by_match:${sourceFilePath}`])];
    }
  }

  for (const [matchedFilePath] of anchors) {
    propagateImporterMatches({
      startFilePath: matchedFilePath,
      scores,
      importersByTarget,
      testsMapBySource,
    });
  }

  return scores;
}

function applyHotspotBoosts({ scores, hotspotScores }) {
  const boostedScores = cloneScoreMap(scores);

  for (const [filePath, entry] of boostedScores) {
    const hotspot = hotspotScores.get(filePath) ?? 0;
    if (hotspot <= 0) continue;

    entry.score += Math.min(hotspot * 2, 8);
    entry.reasons = [...new Set([...entry.reasons, `hotspot:${hotspot}`])];
  }

  return boostedScores;
}

function cloneScoreMap(scores) {
  const clone = new Map();

  for (const [filePath, entry] of scores) {
    clone.set(filePath, {
      filePath,
      score: entry.score,
      reasons: [...(entry.reasons ?? [])],
      tests: [...(entry.tests ?? [])],
    });
  }

  return clone;
}

function ensureScoreEntry(scores, filePath, testsMapBySource) {
  if (!scores.has(filePath)) {
    scores.set(filePath, {
      filePath,
      score: 0,
      reasons: [],
      tests: testsMapBySource.get(filePath) ?? [],
    });
  }

  return scores.get(filePath);
}

function propagateImporterMatches({
  startFilePath,
  scores,
  importersByTarget,
  testsMapBySource,
}) {
  const visited = new Set([startFilePath]);
  const queue = [{ filePath: startFilePath, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= MAX_IMPORTER_HOPS) continue;

    for (const importerFilePath of importersByTarget.get(current.filePath) ?? []) {
      if (visited.has(importerFilePath)) continue;
      visited.add(importerFilePath);

      if (isLikelyTestFilePath(importerFilePath)) continue;

      const importer = ensureScoreEntry(scores, importerFilePath, testsMapBySource);
      const scoreDelta = current.depth === 0 ? 2 : 1;
      const reason = current.depth === 0
        ? `imports_match:${startFilePath}`
        : `imports_match_via:${current.filePath}->${startFilePath}`;

      importer.score += scoreDelta;
      importer.reasons = [...new Set([...importer.reasons, reason])];
      queue.push({ filePath: importerFilePath, depth: current.depth + 1 });
    }
  }
}

function buildResolvedImportGraphs(rootDir, imports, indexedFileSet, importAliasContext) {
  const resolvedImportsBySource = new Map();
  const importersByTarget = new Map();

  for (const edge of imports) {
    if (typeof edge?.from !== 'string' || typeof edge?.to !== 'string' || !edge.from || !edge.to) continue;

    const target = resolveImportSpecifier({
      rootDir,
      fromFilePath: edge.from,
      specifier: edge.to,
      indexedFileSet,
      aliasContext: importAliasContext,
    });
    if (!target) continue;

    if (!resolvedImportsBySource.has(edge.from)) {
      resolvedImportsBySource.set(edge.from, new Set());
    }
    resolvedImportsBySource.get(edge.from).add(target);

    if (!importersByTarget.has(target)) {
      importersByTarget.set(target, new Set());
    }
    importersByTarget.get(target).add(edge.from);
  }

  return { resolvedImportsBySource, importersByTarget };
}

/** A command can be suggested for it: sample projects, mocks and helpers lie in the test tree but are not tests of this project. */
function isRunnableTestFile(filePath) {
  return Boolean(filePath) && !/(^|\/)(?:fixtures?|__fixtures__|__mocks__)\//i.test(filePath)
    && (/\.(?:test|spec)\./i.test(filePath) || !/(^|\/)(?:helpers?|support)\//i.test(filePath));
}

function isLikelyTestFilePath(rawFilePath) {
  const filePath = String(rawFilePath).replace(/\\/g, '/');
  const lower = filePath.toLowerCase();
  return (
    lower.startsWith('__tests__/')
    || lower.startsWith('test/')
    || lower.startsWith('tests/')
    || lower.startsWith('spec/')
    || lower.startsWith('specs/')
    || lower.includes('/__tests__/')
    || lower.includes('/test/')
    || lower.includes('/tests/')
    || lower.includes('/spec/')
    || lower.includes('/specs/')
    || lower.endsWith('.test.js')
    || lower.endsWith('.test.ts')
    || lower.endsWith('.test.vue')
    || lower.endsWith('.test.tsx')
    || lower.endsWith('.test.jsx')
    || lower.endsWith('.test.mjs')
    || lower.endsWith('.test.cjs')
    || lower.endsWith('.spec.js')
    || lower.endsWith('.spec.ts')
    || lower.endsWith('.spec.vue')
    || lower.endsWith('.spec.tsx')
    || lower.endsWith('.spec.jsx')
    || lower.endsWith('.spec.mjs')
    || lower.endsWith('.spec.cjs')
    || /(?:_test\.(?:go|py|rb|rs)|_spec\.rb|(?:^|\/)test_[^/]+\.py|[a-z0-9]Tests?\.(?:java|kt|cs|php))$/.test(filePath)
  );
}

async function loadImportAliasContext({ rootDir }) {
  const loaded = await loadImportAliasContextState({ rootDir });
  return loaded.context;
}

async function loadImportAliasContextState({ rootDir }) {
  const absoluteRoot = path.resolve(rootDir);
  const cached = ALIAS_CONTEXT_CACHE.get(absoluteRoot);
  if (cached) {
    const cachedEntry = await cached;
    if (await isAliasSnapshotValid(cachedEntry.snapshot)) {
      return cachedEntry;
    }
    ALIAS_CONTEXT_CACHE.delete(absoluteRoot);
  }

  const contextPromise = loadFreshImportAliasContext(absoluteRoot)
    .catch((error) => {
      ALIAS_CONTEXT_CACHE.delete(absoluteRoot);
      throw error;
    });
  ALIAS_CONTEXT_CACHE.set(absoluteRoot, contextPromise);

  return contextPromise;
}

function importsNeedAliasContext(imports = []) {
  return imports.some((entry) => specifierNeedsAliasContext(entry?.to));
}

async function loadFreshImportAliasContext(rootDir) {
  const tracker = new Map();
  const tsconfigPath = path.join(rootDir, 'tsconfig.json');
  const jsconfigPath = path.join(rootDir, 'jsconfig.json');
  const config = await loadAliasConfig(tsconfigPath, new Set(), tracker)
    ?? await loadAliasConfig(jsconfigPath, new Set(), tracker);

  for (const configName of ROOT_ALIAS_CONFIG_FILES) {
    const configPath = path.resolve(rootDir, configName);
    if (!tracker.has(configPath)) {
      tracker.set(configPath, await readPathSnapshot(configPath));
    }
  }

  const configuredRules = config?.pathRules ?? [];
  const configuredBaseUrls = config?.baseUrlDirs ?? [];

  return {
    context: {
      rootDir,
      pathRules: [
        ...configuredRules,
        ...DEFAULT_ALIAS_RULES.map((rule) => ({
          ...buildAliasRule({ pattern: rule.pattern, targets: rule.targets, baseDir: rootDir }),
          isDefault: true,
        })),
      ],
      baseUrlDirs: [...new Set(configuredBaseUrls)],
    },
    snapshot: [...tracker.values()].sort((a, b) => a.filePath.localeCompare(b.filePath)),
  };
}

/**
 * importTargetResolver({ rootDir, imports, fileSet }) -> (from, to) => indexed path | null.
 * The one way to turn an imports.json row into a file: extensions, tsconfig aliases, `./x.js` for x.ts.
 */
export async function importTargetResolver({ rootDir, imports = [], fileSet }) {
  const absoluteRoot = path.resolve(rootDir);
  const aliasContext = importsNeedAliasContext(imports)
    ? await loadImportAliasContext({ rootDir: absoluteRoot }).catch(() => null)
    : null;
  return (from, to) => (fileSet.has(to) ? to : resolveImportSpecifier({
    rootDir: absoluteRoot,
    fromFilePath: from,
    specifier: to,
    indexedFileSet: fileSet,
    aliasContext,
  }));
}

function nearestPackageDir(filePath, indexedFileSet) {
  for (let dir = path.posix.dirname(filePath); dir !== '.' && dir !== '/'; dir = path.posix.dirname(dir)) {
    if (PACKAGE_MARKERS.some((name) => indexedFileSet.has(`${dir}/${name}`))) return dir;
  }
  return null;
}

function resolveImportSpecifier({
  rootDir,
  fromFilePath,
  specifier,
  indexedFileSet,
  aliasContext,
}) {
  if (typeof specifier !== 'string' || !specifier.trim()) return null;
  // Bundler suffixes (`./icon.svg?raw`, `./w.js?worker`) name the same file.
  specifier = specifier.replace(/\?.*$/s, '');

  if (specifier.startsWith('.')) {
    // A relative specifier cannot be resolved without the importing file, so a
    // malformed (non-string) edge.from must skip the edge instead of throwing
    // inside path.posix.dirname.
    if (typeof fromFilePath !== 'string') return null;
    const fromDir = path.posix.dirname(fromFilePath);
    const base = path.posix.normalize(path.posix.join(fromDir, specifier));
    return resolveCandidateBase(base, indexedFileSet);
  }

  if (specifier.startsWith('/')) {
    return resolveCandidateBase(specifier.slice(1), indexedFileSet);
  }

  // tsconfig aliases and baseUrl mean nothing to `import json` in Python or "config" in Go.
  if (!ALIAS_IMPORTER_RE.test(String(fromFilePath ?? ''))) return null;

  for (const rule of aliasContext?.pathRules ?? []) {
    const wildcardValue = matchAliasPattern(specifier, rule.pattern);
    if (wildcardValue === null) continue;

    // Without a rule in tsconfig, `@/x` in a monorepo is the nearest package's file before the root's.
    const packageDir = rule.isDefault ? nearestPackageDir(fromFilePath, indexedFileSet) : null;
    for (const baseDir of packageDir ? [path.resolve(rootDir, packageDir), rule.baseDir] : [rule.baseDir]) {
      for (const targetPattern of rule.targets) {
        const replacedTarget = targetPattern.replaceAll('*', wildcardValue);
        const relativeBase = normalizeRelative(rootDir, path.resolve(baseDir, replacedTarget));
        const resolved = resolveCandidateBase(relativeBase, indexedFileSet);
        if (resolved) return resolved;
      }
    }
  }

  for (const baseUrlDir of aliasContext?.baseUrlDirs ?? []) {
    const absoluteBase = path.resolve(baseUrlDir, specifier);
    const relativeBase = normalizeRelative(rootDir, absoluteBase);
    const resolved = resolveCandidateBase(relativeBase, indexedFileSet);
    if (resolved) return resolved;
  }

  return null;
}

function resolveCandidateBase(relativeBase, indexedFileSet) {
  const normalizedBase = relativeBase.replace(/\\/g, '/');

  for (const suffix of RESOLUTION_SUFFIXES) {
    const candidate = path.posix.normalize(`${normalizedBase}${suffix}`);
    if (indexedFileSet.has(candidate)) return candidate;
  }

  // TS ESM convention: `./foo.js` names the emitted file; the indexed source is foo.ts/.tsx.
  const emitted = normalizedBase.match(/^(.*)\.(js|jsx|mjs|cjs)$/);
  if (emitted) {
    for (const ext of TS_SOURCE_FOR_EMITTED[emitted[2]]) {
      const candidate = path.posix.normalize(`${emitted[1]}${ext}`);
      if (indexedFileSet.has(candidate)) return candidate;
    }
  }

  return null;
}

function specifierNeedsAliasContext(specifier) {
  const normalized = String(specifier ?? '').trim();
  if (!normalized) return false;
  return !normalized.startsWith('.') && !normalized.startsWith('/');
}

function matchAliasPattern(specifier, pattern) {
  if (!pattern.includes('*')) return specifier === pattern ? '' : null;

  const [prefix, suffix] = pattern.split('*');
  if (!specifier.startsWith(prefix)) return null;
  if (suffix && !specifier.endsWith(suffix)) return null;
  if (specifier.length < prefix.length + suffix.length) return null;

  return specifier.slice(prefix.length, specifier.length - suffix.length);
}

function buildAliasRule({ pattern, targets, baseDir }) {
  return {
    pattern,
    targets: targets.map((target) => target.replace(/\\/g, '/')),
    baseDir,
  };
}

async function loadAliasConfig(configPath, visited = new Set(), tracker = null) {
  const resolvedPath = path.resolve(configPath);
  if (visited.has(resolvedPath)) return null;
  visited.add(resolvedPath);

  const snapshot = await readPathSnapshot(resolvedPath);
  if (tracker) {
    tracker.set(resolvedPath, snapshot);
  }
  if (!snapshot.exists) {
    return null;
  }

  let raw;
  try {
    raw = await fs.readFile(resolvedPath, 'utf8');
  } catch {
    return null;
  }

  let parsed;
  try {
    parsed = parseJsonc(raw);
  } catch {
    return null;
  }

  const configDir = path.dirname(resolvedPath);
  const compilerOptions = parsed?.compilerOptions ?? {};

  // `extends` is a string or (TS 5) an array in which a later entry overrides an earlier one.
  const inheritedRules = [];
  const inheritedBaseUrls = [];
  let inheritedBaseUrl = null;
  for (const value of [parsed?.extends].flat()) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const inheritedPath = await resolveExtendedConfigPath(configDir, value.trim());
    // A copy of `visited` per branch: two bases may share a parent.
    const inherited = inheritedPath ? await loadAliasConfig(inheritedPath, new Set(visited), tracker) : null;
    inheritedRules.push(...(inherited?.pathRules ?? []));
    inheritedBaseUrls.push(...(inherited?.baseUrlDirs ?? []));
    inheritedBaseUrl = inherited?.baseUrl ?? inheritedBaseUrl;
  }

  const currentRules = buildPathRules({ rootDir: configDir, compilerOptions });
  const currentBaseUrls = buildBaseUrlDirs({ rootDir: configDir, compilerOptions });

  const pathRuleMap = new Map(inheritedRules.map((rule) => [rule.pattern, rule]));
  for (const rule of currentRules) {
    pathRuleMap.set(rule.pattern, rule);
  }

  // TypeScript resolves every `paths` target against the effective baseUrl, wherever in the chain the two are written.
  const baseUrl = currentBaseUrls[0] ?? inheritedBaseUrl;
  return {
    pathRules: [...pathRuleMap.values()].map((rule) => (baseUrl ? { ...rule, baseDir: baseUrl } : rule)),
    baseUrlDirs: [...new Set([...currentBaseUrls, ...inheritedBaseUrls])],
    baseUrl,
  };
}

function buildPathRules({ rootDir, compilerOptions }) {
  const paths = compilerOptions?.paths;
  if (!paths || typeof paths !== 'object') return [];

  const baseDir = path.resolve(rootDir, String(compilerOptions?.baseUrl ?? '.'));
  return Object.entries(paths)
    .filter(([pattern, targets]) => typeof pattern === 'string' && Array.isArray(targets) && targets.length > 0)
    .map(([pattern, targets]) => buildAliasRule({
      pattern,
      targets: targets.filter((target) => typeof target === 'string'),
      baseDir,
    }));
}

function buildBaseUrlDirs({ rootDir, compilerOptions }) {
  const baseUrl = String(compilerOptions?.baseUrl ?? '').trim();
  if (!baseUrl) return [];
  return [path.resolve(rootDir, baseUrl)];
}
async function resolveExtendedConfigPath(configDir, extendsValue) {
  if (extendsValue.startsWith('.') || extendsValue.startsWith('/')) {
    const withExtension = extendsValue.endsWith('.json')
      ? extendsValue
      : `${extendsValue}.json`;
    return path.resolve(configDir, withExtension);
  }

  // Package specifiers split on the RAW value: appending `.json` first would
  // turn a bare `extends: "acme-base"` into the package name `acme-base.json`,
  // which never exists under node_modules.
  const parts = extendsValue.split('/').filter(Boolean);
  if (parts.length === 0) {
    return null;
  }

  const packageName = extendsValue.startsWith('@')
    ? parts.slice(0, 2).join('/')
    : parts[0];
  const packageRest = parts.slice(packageName.startsWith('@') ? 2 : 1).join('/');
  const packageRoot = await findNodeModulePackageRoot(configDir, packageName);
  if (!packageRoot) {
    return null;
  }

  const rest = packageRest && !packageRest.endsWith('.json')
    ? `${packageRest}.json`
    : packageRest;
  return path.join(packageRoot, rest || 'tsconfig.json');
}

async function findNodeModulePackageRoot(startDir, packageName) {
  let currentDir = path.resolve(startDir);
  while (true) {
    const candidate = path.join(currentDir, 'node_modules', packageName);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        return candidate;
      }
    } catch {}

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      return null;
    }
    currentDir = parentDir;
  }
}

async function isAliasSnapshotValid(snapshot = []) {
  const current = await Promise.all(snapshot.map((entry) => readPathSnapshot(entry.filePath)));
  return current.every((entry, index) => isSameSnapshotEntry(entry, snapshot[index]));
}

async function readPathSnapshot(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return {
      filePath,
      exists: true,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return {
      filePath,
      exists: false,
      size: null,
      mtimeMs: null,
    };
  }
}

function isSameSnapshotEntry(current, previous) {
  return current.filePath === previous.filePath
    && current.exists === previous.exists
    && current.size === previous.size
    && current.mtimeMs === previous.mtimeMs;
}

function parseJsonc(raw) {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  const withoutBlockComments = withoutBom.replace(/\/\*[\s\S]*?\*\//g, '');
  const withoutLineComments = stripLineComments(withoutBlockComments);
  const withoutTrailingCommas = withoutLineComments.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(withoutTrailingCommas);
}

function stripLineComments(raw) {
  let result = '';
  let inString = false;
  let stringQuote = '';
  let isEscaped = false;

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    const nextChar = raw[index + 1];

    if (inString) {
      result += char;
      if (isEscaped) {
        isEscaped = false;
      } else if (char === '\\') {
        isEscaped = true;
      } else if (char === stringQuote) {
        inString = false;
        stringQuote = '';
      }
      continue;
    }

    if ((char === '"' || char === "'")) {
      inString = true;
      stringQuote = char;
      result += char;
      continue;
    }

    if (char === '/' && nextChar === '/') {
      while (index < raw.length && raw[index] !== '\n') {
        index += 1;
      }
      if (index < raw.length) result += '\n';
      continue;
    }

    result += char;
  }

  return result;
}

function sourcePathParts(sourceFilePath) {
  const lower = sourceFilePath.toLowerCase();
  const base = path.basename(lower, path.extname(lower));
  const parentDir = path.posix.basename(path.posix.dirname(lower));
  const stem = base === 'index' ? parentDir : base;
  const cased = base === 'index' ? path.posix.basename(path.posix.dirname(sourceFilePath))
    : path.basename(sourceFilePath, path.extname(sourceFilePath));
  return { base, parentDir, stem, cased, asFile: `/${stem}.`, asDir: `/${stem}/` };
}

const MIN_UNBOUNDED_NAME = 5;

function languageFamily(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return /^\.(?:[cm]?jsx?|tsx?|vue|svelte)$/.test(ext) ? 'js' : ext;
}

function testPathParts(testFilePath) {
  const lower = testFilePath.toLowerCase();
  // Python names a test test_foo, Java/Kotlin/C#/PHP FooTest(s): that marker is not part of the stem.
  const ext = path.extname(testFilePath);
  const base = path.basename(testFilePath, ext);
  const named = ext === '.py' ? base.replace(/^test_/, '')
    : /^\.(?:java|kt|cs|php)$/.test(ext) ? base.replace(/(?<=[a-z0-9])Tests?$/, '')
      : base;
  const cased = normalizeTestStem(named);
  return { lower, cased, stem: cased.toLowerCase(), family: languageFamily(testFilePath) };
}

function scoreTestMatch(
  { base: sourceBase, parentDir: sourceParentDir, stem: sourceStem, cased: sourceCased, asFile, asDir },
  { lower: testPathLower, stem: testStem, cased: testCased },
  testImportsSource,
) {
  let score = 0;

  if (testStem === sourceStem) score += 100;
  if (testPathLower.includes(asFile) || testPathLower.includes(asDir)) score += 50;
  if (sourceBase === 'index' && testStem === 'index' && testPathLower.includes(`/${sourceParentDir}/`)) score += 90;
  if (sourceBase === 'index' && testStem === sourceParentDir) score += 80;
  // A private module (_zoneinfo.py) is tested under its public name.
  const bare = sourceStem.startsWith('_') ? sourceStem.replace(/^_+/, '') : sourceStem;
  if (
    sourceStem.length >= 4
    && testStem !== sourceStem
    && sourceBase !== '__init__' // test_init.py is not the test of every package
    && (containsName(testStem, bare, testCased) || containsName(sourceStem, testStem, sourceCased)
      // A test that imports the file needs no word edge: userflow imports user.js.
      || ((testStem.includes(bare) || sourceStem.includes(testStem)) && testImportsSource()))
  ) {
    score += 20;
  }

  return score;
}

// A short name counts only as a whole word of the longer one: "db" is not in feedback, nor "api" in Rapid.
function containsName(outer, inner, cased) {
  if (!inner) return false;
  for (let at = outer.indexOf(inner); at >= 0; at = outer.indexOf(inner, at + 1)) {
    const end = at + inner.length;
    // users.test.js tests user.js: a plural "s" may follow.
    if (inner.length >= MIN_UNBOUNDED_NAME || (isWordEdge(cased, at)
      && (isWordEdge(cased, end) || (cased[end] === 's' && isWordEdge(cased, end + 1))))) return true;
  }
  return false;
}

// Separator, digit or camel-case boundary.
function isWordEdge(name, at) {
  if (at <= 0 || at >= name.length) return true;
  const pair = name[at - 1] + name[at];
  return /[^\p{L}\p{N}]|\p{Ll}\p{Lu}|\p{L}\p{N}|\p{N}\p{L}/u.test(pair) || /^\p{Lu}\p{Lu}\p{Ll}/u.test(name.slice(at - 1, at + 2));
}

function normalizeTestStem(testBase) {
  return testBase
    .replace(/(?:\.test|\.spec)+$/g, '')
    .replace(/[-_.](test|spec)$/g, '');
}

/*
 * File discovery is the whole project, always — never a fixed list of "source"
 * directory names. Scope comes from the project's own ignore rules (git), which
 * is self-tuning per layout and needs no configuration. Non-git projects fall
 * back to walking the root with the same exclusion rules.
 */
// Discover project files under ONE wall-clock deadline (`deadlineMs` covers both git
// enumerations and the fallback walk) and hash them. `signal` cancels early. Throws
// IndexDiscoveryTimeoutError on expiry. Native and JS return the same records; the
// discovery policy lives only here.
export async function discoverProjectFiles(rootDir, { signal = null, deadlineMs = DEFAULT_DISCOVERY_DEADLINE_MS, knownFiles = null } = {}) {
  const budget = createDiscoveryBudget({ signal, deadlineMs });
  assertDiscoveryAlive(budget, 'start');
  const nativeFiles = await discoverWithNativeBackend(rootDir, budget, knownFiles);
  if (nativeFiles) return nativeFiles;
  const files = (await collectGitTrackedFiles(rootDir, budget)) ?? (await collectFiles([rootDir], budget));
  // Hash in one native batch when the backend reports `hash`; any file it does
  // not answer authoritatively (or any failure) uses the streamed JS reference.
  const relOf = (entry) => path.relative(rootDir, entry.absolutePath).split(path.sep).join('/');
  const nativeHashes = await hashInBatch(path.resolve(rootDir), files.map(relOf), {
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

// How many files the project has, without starting a process: the caller's last index says it, else the header of
// the git index, else a bounded walk (null = more than the bound, or unknown: native stays the choice).
// Only the cost of discovery depends on it, never the result, so an outdated number is harmless.
// The walk is part of discovery and stops at the same deadline.
const SIZE_WALK_MAX_ENTRIES = 5_000;
async function estimateProjectFiles(rootDir, knownFiles, budget) {
  if (Number.isInteger(knownFiles) && knownFiles > 0) return knownFiles;
  try {
    let gitDir = path.join(rootDir, '.git');
    if ((await fs.stat(gitDir)).isFile()) gitDir = path.resolve(rootDir, (await fs.readFile(gitDir, 'utf8')).replace(/^gitdir:\s*/, '').trim());
    const handle = await fs.open(path.join(gitDir, 'index'), 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(12), 0, 12, 0);
      if (bytesRead === 12 && buffer.toString('latin1', 0, 4) === 'DIRC' && buffer.readUInt32BE(8) > 0) return buffer.readUInt32BE(8);
    } finally {
      await handle.close();
    }
  } catch { /* no git index here: walk */ }
  let files = 0;
  let entries = 0;
  for (const queue = [rootDir]; queue.length > 0;) {
    const dir = queue.pop();
    for (const entry of await resolveDiscoveryOperation(() => fs.readdir(dir, { withFileTypes: true }).catch(() => []), budget, 'readdir')) {
      if ((entries += 1) > SIZE_WALK_MAX_ENTRIES) return null;
      if (entry.isDirectory()) {
        if (!shouldSkipDirectory(entry.name)) queue.push(path.join(dir, entry.name));
      } else if (DISCOVERED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files += 1;
    }
  }
  return files;
}

async function discoverWithNativeBackend(rootDir, budget, knownFiles) {
  if (!chooseNativeForSize('discover', { files: await estimateProjectFiles(path.resolve(rootDir), knownFiles, budget) }).native) return null;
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
  return relative !== '' && !/^\.\.(?=$|[\\/])/.test(relative) && !path.isAbsolute(relative);
}

function createDiscoverySnapshot(rootDir, files, fingerprint, indexSeenMs) {
  // Deep-frozen, and each file entry is cloned into a fresh frozen record: the
  // snapshot must stay byte-stable between the staleness inspection and the
  // build that consumes it, and a caller that keeps a reference must not be able
  // to redirect the build by mutating `entry.absolutePath` after inspection.
  return Object.freeze({
    snapshotVersion: DISCOVERY_SNAPSHOT_VERSION,
    schemaVersion: INDEX_SCHEMA_VERSION,
    rootDir,
    fingerprint: Object.freeze({ ...fingerprint }),
    indexSeenMs,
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
  return relative !== '' && !/^\.\.(?=$|[\\/])/.test(relative) && !path.isAbsolute(relative);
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
  if (!(budgetMs > 0)) return null;

  const result = spawnSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: Math.ceil(budgetMs),
    windowsHide: true,
  });
  if (result.error || result.status !== 0 || typeof result.stdout !== 'string') return null;
  return result.stdout;
}

async function collectGitTrackedFiles(rootDir, discovery = null) {
  const budget = discovery ?? createDiscoveryBudget({});
  assertDiscoveryAlive(budget, 'git');
  // `-z` also disables git path quoting, which would mangle non-ASCII filenames.
  // One git process for tracked + untracked (union, same set as two calls) — a
  // spawn costs more than the listing itself.
  const listed = runGit(rootDir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], remainingDiscoveryMs(budget));
  if (listed === null) return null;

  const relativePaths = new Set();
  for (const entry of listed.split('\0')) {
    if (entry) relativePaths.add(entry);
  }
  if (relativePaths.size === 0) return null;

  const candidates = [...relativePaths].filter((relativePath) => {
    if (!DISCOVERED_EXTENSIONS.has(path.extname(relativePath).toLowerCase())) return false;
    // Git already applied the project's own ignore rules, so dot-directories it
    // still lists are deliberate. Only committed build dirs are left to reject.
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
      if (!stat.isFile()) return null;
      // fs.stat follows symlinks. Resolve the final target before accepting a
      // tracked path so Git cannot make an external file enter the index merely
      // by tracking an escaping symlink.
      const realPath = await resolveDiscoveryPath(absolutePath, budget, 'realpath-git');
      if (!isDiscoveryPathContained(rootRealPath, realPath)) {
        return null;
      }
      return { absolutePath, mtimeMs: Math.floor(stat.mtimeMs), size: stat.size };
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
  if (EXCLUDED_DIR_NAMES.has(name)) return true;
  // Dot-directories are tool scaffolding, not project source. `ukit install`
  // writes AND gitignores `.claude/`, `.codex/`, `.ukit/`, so the git path never
  // lists them either -- skipping them keeps both discovery paths agreeing.
  return name.startsWith('.');
}

export function createSourceFingerprint(rootDir, discoveredFiles) {
  const hash = crypto.createHash('sha256');
  const normalizedEntries = discoveredFiles
    .map((entry) => {
      const filePath = normalizeRelative(rootDir, entry.absolutePath);
      if (!filePath || filePath === '.' || filePath.startsWith('../') || path.isAbsolute(filePath)) return null;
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

  // Python import links also follow path settings, which are no indexed file: without them an edit there reads as fresh.
  if (normalizedEntries.some((entry) => entry.filePath.endsWith('.py'))) {
    for (const name of ['pyproject.toml', 'setup.cfg', 'setup.py', 'pytest.ini', '.pytest.ini', 'pytest.toml', '.pytest.toml', 'tox.ini']) {
      const stat = statSync(path.join(rootDir, name), { throwIfNoEntry: false });
      if (stat) hash.update(`${name}\0${stat.mtimeMs}\0${stat.size}\n`);
    }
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

export async function buildTestCommand(rootDir, testFile) {
  const packageManager = await detectPackageManager(rootDir);
  // `npm init` writes a test script that only fails: it is not a test command (as in verification-plan).
  // `bun test` is bun's own runner and never reads the script.
  if (packageManager !== 'bun' && await hasPlaceholderTestScript(rootDir)) return null;
  // Shell string: a path with spaces, `(group)`, `[id]` or `$id` must stay one argument (as in verification-plan).
  const arg = testFile === '<target-test-file>' || /^[\w./-][\w./@+=,:-]*$/.test(testFile)
    ? testFile
    : `'${String(testFile).replace(/'/g, `'\\''`)}'`;
  if (packageManager === 'pnpm') return `pnpm test ${arg}`;
  if (packageManager === 'yarn') return `yarn test ${arg}`;
  if (packageManager === 'bun') return `bun test ${arg}`;
  return `npm test -- ${arg}`;
}

async function hasPlaceholderTestScript(rootDir) {
  try {
    const pkg = JSON.parse((await fs.readFile(path.join(rootDir, 'package.json'), 'utf8')).replace(/^\uFEFF/, ''));
    return /^\s*echo\s+\\?["']Error: no test specified\\?["']\s*&&\s*exit 1\s*$/.test(String(pkg?.scripts?.test ?? ''));
  } catch {
    return false;
  }
}

async function detectPackageManager(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  try {
    const raw = await fs.readFile(packageJsonPath, 'utf8');
    const pkg = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const declared = String(pkg?.packageManager ?? '').toLowerCase();
    if (declared.startsWith('pnpm')) return 'pnpm';
    if (declared.startsWith('yarn')) return 'yarn';
    if (declared.startsWith('bun')) return 'bun';
    if (declared.startsWith('npm')) return 'npm';
  } catch {
    // fallback below
  }

  const checks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [lockfile, pm] of checks) {
    try {
      await fs.access(path.join(rootDir, lockfile));
      return pm;
    } catch {
      // continue
    }
  }

  return 'npm';
}

const IMPACT_SHARED_PATTERNS = [
  { regex: /^\.claude\/hooks\//, label: 'installed-hook-runtime' },
  { regex: /^\.claude\/ukit\//, label: 'installed-helper-runtime' },
  { regex: /^\.codex\//, label: 'installed-codex-runtime' },
  { regex: /^src\/index\//, label: 'shared-index-runtime' },
  {
    regex: /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
    label: 'shared-install-runtime',
  },
  { regex: /^src\/core\/(output|token|compact)\//, label: 'shared-token-runtime' },
  { regex: /^template_project\/\.claude\/hooks\//, label: 'installed-hook-runtime' },
  { regex: /^template_project\/\.claude\/ukit\//, label: 'installed-helper-runtime' },
  { regex: /^manifests\/platform\.full\.yaml$/, label: 'install-manifest' },
  { regex: /^template_project\//, label: 'published-template-surface' },
];

const IMPACT_MIRROR_PAIRS = [
  {
    source: 'src/index/buildIndex.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source index behavior',
  },
  {
    source: 'src/index/queryIndex.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds source query behavior',
  },
  {
    source: 'src/index/resolveContext.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds context resolution behavior',
  },
  {
    source: 'src/index/verificationPlan.js',
    mirror: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    reason: 'installed index-core mirror embeds verification planning behavior',
  },
  {
    source: 'src/index/taskRouting.js',
    mirror: 'template_project/.claude/ukit/index/route-task.mjs',
    reason: 'installed route-task helper mirrors source task routing behavior',
  },
  {
    source: 'src/index/routeCatalog.js',
    mirror: 'template_project/.claude/ukit/index/route-catalog.mjs',
    reason: 'installed route catalog must match source route catalog',
  },
  {
    source: 'src/core/output/index.js',
    mirror: 'template_project/.claude/ukit/runtime/output-compression.mjs',
    reason: 'source output compression runtime should stay aligned with installed hook runtime',
  },
  {
    source: 'src/core/token/index.js',
    mirror: 'template_project/.claude/ukit/runtime/token-utils.mjs',
    reason: 'source token runtime should stay aligned with installed token utilities',
  },
  {
    source: 'src/core/compact/threshold.js',
    mirror: 'template_project/.claude/ukit/runtime/compact-threshold.mjs',
    reason: 'source compact threshold runtime should stay aligned with installed compact threshold hook',
  },
];

const IMPACT_RISK_TEST_RECOMMENDATIONS = {
  'shared-index-runtime': ['tests/index/indexing.test.js', 'tests/index/taskRouting.test.js'],
  'shared-install-runtime': ['tests/integration/installPipeline.main1.test.js'],
  'installed-hook-runtime': ['tests/hooks/skillRouterHook.p5.b.test.js', 'tests/integration/installPipeline.main1.test.js'],
  'published-template-surface': ['tests/integration/packageArtifact.test.js', 'tests/integration/packageArtifactProject.test.js', 'tests/integration/installPipeline.main1.test.js'],
  'install-manifest': ['tests/integration/packageArtifact.test.js', 'tests/integration/packageArtifactProject.test.js', 'tests/integration/installPipeline.main1.test.js'],
};

const DEFAULT_IMPACT_LIMITS = {
  maxCallers: 8,
  maxCallees: 8,
  maxImporters: 8,
  maxTests: 8,
  maxMirrors: 4,
};

function normalizeImpactPath(filePath) {
  return String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function classifyImpactRisk(filePaths = []) {
  const normalizedPaths = uniqueImpact(filePaths.map(normalizeImpactPath));
  const riskLabels = [];

  for (const filePath of normalizedPaths) {
    for (const entry of IMPACT_SHARED_PATTERNS) {
      if (entry.regex.test(filePath) && !riskLabels.includes(entry.label)) {
        riskLabels.push(entry.label);
      }
    }
  }

  return {
    changedFiles: normalizedPaths,
    riskLabels,
    requiresImpactCheck: riskLabels.length > 0,
  };
}

function findMirrorCounterparts(filePaths = []) {
  const normalizedSet = new Set(filePaths.map(normalizeImpactPath).filter(Boolean));
  const counterparts = [];

  for (const pair of IMPACT_MIRROR_PAIRS) {
    if (normalizedSet.has(pair.source)) {
      counterparts.push({ filePath: pair.mirror, reason: pair.reason, source: pair.source });
    }
    if (normalizedSet.has(pair.mirror)) {
      counterparts.push({ filePath: pair.source, reason: pair.reason, source: pair.mirror });
    }
  }

  return counterparts.filter((entry, index, list) => (
    list.findIndex((candidate) => candidate.filePath === entry.filePath && candidate.source === entry.source) === index
  ));
}

function resolveImpactImportTargets(fromFilePath, specifier) {
  const from = normalizeImpactPath(fromFilePath);
  const to = String(specifier ?? '').trim();
  if (!from || !to || !to.startsWith('.')) {
    return [];
  }

  const fromDir = path.posix.dirname(from);
  const base = path.posix.normalize(path.posix.join(fromDir, to));
  return uniqueImpact([
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.cjs`,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.jsx`,
    `${base}.vue`,
    path.posix.join(base, 'index.js'),
    path.posix.join(base, 'index.ts'),
    path.posix.join(base, 'index.mjs'),
  ]);
}

export async function resolveImpactContext({
  rootDir = process.cwd(),
  changedFiles = [],
  changedSymbols = [],
  limits = {},
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const budget = { ...DEFAULT_IMPACT_LIMITS, ...(limits ?? {}) };
  const normalizedChangedFiles = uniqueImpact(changedFiles.map(normalizeImpactPath));
  const normalizedChangedSymbols = uniqueImpact(changedSymbols.map((symbol) => String(symbol ?? '').trim()));

  const [callsArtifact, importsArtifact, filesArtifact, symbolsArtifact, relatedArtifacts] = await Promise.all([
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.calls),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.imports),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
    readArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols),
    loadRelatedTestArtifacts({ rootDir: absoluteRoot }),
  ]);

  const callItems = safeItems(callsArtifact);
  const importItems = safeItems(importsArtifact);
  const risk = classifyImpactRisk(normalizedChangedFiles);
  const graphModule = await loadEditGraphModule();
  const editGraph = graphModule ? await graphModule.loadEditGraph(absoluteRoot) : null;
  const mirrorCounterparts = [...findMirrorCounterparts(normalizedChangedFiles)];
  for (const changed of normalizedChangedFiles) {
    for (const mirror of graphModule?.neighboursOf(editGraph, changed).mirrors ?? []) {
      if (!mirrorCounterparts.some((m) => m.filePath === mirror.path && m.source === changed)) {
        mirrorCounterparts.push({ filePath: mirror.path, reason: `edit-graph ${mirror.kind} mirror`, source: changed });
      }
    }
  }
  mirrorCounterparts.splice(budget.maxMirrors);
  const changedFileSet = new Set(normalizedChangedFiles);
  const changedSymbolSet = new Set(normalizedChangedSymbols);
  const changedRecords = callItems.filter((item) => {
    const fileMatched = changedFileSet.has(normalizeImpactPath(item.filePath));
    if (!fileMatched) return false;
    return changedSymbolSet.size === 0 || changedSymbolSet.has(item.symbol);
  });

  const callees = [];
  for (const record of changedRecords) {
    for (const symbol of record.calls ?? []) {
      callees.push({ filePath: record.filePath, fromSymbol: record.symbol, symbol });
    }
  }

  const callers = [];
  const callerTargets = new Set([
    ...normalizedChangedSymbols,
    ...changedRecords.map((record) => record.symbol),
  ]);
  // Global-registered symbols (window.X / app.config.globalProperties.$X /
  // app.component(...)) are reachable without imports, so a bare-name call is
  // already proof for them.
  const changedGlobalSymbols = new Set(
    safeItems(symbolsArtifact)
      .filter((item) => item.type === 'global' && changedFileSet.has(normalizeImpactPath(item.filePath)))
      .map((item) => item.name),
  );
  const candidateCallers = [];
  if (callerTargets.size > 0) {
    for (const record of callItems) {
      const matchedSymbol = (record.calls ?? []).find((name) => callerTargets.has(name));
      if (!matchedSymbol) continue;
      if (changedFileSet.has(normalizeImpactPath(record.filePath))) continue;

      candidateCallers.push({
        filePath: record.filePath,
        symbol: record.symbol,
        reason: `calls ${matchedSymbol}`,
        matchedSymbol,
      });
    }
  }

  const importers = [];
  const dependencies = [];
  // Non-relative specifiers (aliases like `@/x`, `~/x`, tsconfig paths) resolve
  // through the same machinery the index builder uses; relative specifiers keep
  // the candidate-list match so a changed file absent from files.json (e.g. a
  // brand-new file) still counts.
  const indexedFileSet = new Set(safeItems(filesArtifact).map((item) => item.filePath));
  const importAliasContext = importsNeedAliasContext(importItems)
    ? await loadImportAliasContext({ rootDir: absoluteRoot }).catch(() => null)
    : null;
  for (const imp of importItems) {
    const from = normalizeImpactPath(imp.from);
    const specifier = String(imp.to ?? '').trim();
    const targets = specifier.startsWith('.')
      ? resolveImpactImportTargets(from, specifier)
      : [resolveImportSpecifier({
          rootDir: absoluteRoot,
          fromFilePath: from,
          specifier,
          indexedFileSet,
          aliasContext: importAliasContext,
        })].filter(Boolean);
    const matched = targets.find((candidate) => changedFileSet.has(normalizeImpactPath(candidate)));
    if (matched) {
      importers.push(from);
      dependencies.push(matched);
    }
  }

  // Callers only count with proof: an import edge into a changed file
  // (directly / re-export / alias), an explicit SQL reference record, or a
  // global-registered changed symbol. Name-only matches are reported as
  // unverifiedImpact instead of pretending exhaustive caller knowledge.
  const importerSet = new Set(importers);
  const isVerifiedCaller = (entry) => importerSet.has(entry.filePath)
    || String(entry.filePath ?? '').toLowerCase().endsWith('.sql')
    || changedGlobalSymbols.has(entry.matchedSymbol);
  // Output rows keep the historical { filePath, symbol, reason } shape.
  const toCallerRow = ({ filePath, symbol, reason }) => ({ filePath, symbol, reason });
  const verifiedCallers = candidateCallers.filter(isVerifiedCaller).map(toCallerRow);
  const unverifiedImpact = uniqueImpact(
    candidateCallers
      .filter((entry) => !isVerifiedCaller(entry))
      .map((entry) => entry.filePath),
  );

  const candidateFiles = uniqueImpact([
    ...normalizedChangedFiles,
    ...importers,
    ...verifiedCallers.map((item) => item.filePath),
    ...mirrorCounterparts.map((item) => item.filePath),
  ]);
  const relatedTestsFromArtifacts = inferRelatedTestsFromArtifacts({
    candidateFiles,
    analogsMap: relatedArtifacts.analogsMap,
    relationsMap: relatedArtifacts.relationsMap,
    limit: budget.maxTests,
  }).map((entry) => entry.filePath);
  // Importer test files are related tests by definition: they import the
  // changed file and live under a test directory.
  const importerTestFiles = importers.filter((filePath) => isLikelyTestFilePath(filePath));
  const relatedTests = uniqueImpact([...importerTestFiles, ...relatedTestsFromArtifacts]);

  const recommendedTestFiles = uniqueImpact([
    ...relatedTests,
    ...risk.riskLabels.flatMap((label) => IMPACT_RISK_TEST_RECOMMENDATIONS[label] ?? []),
  ]);

  // Stale-entry guard: a renamed/deleted file must not surface as impact.
  // Only the capped output lists are stat-checked, so the cost stays bounded.
  const dedupedCallers = dedupeImpactCallers(verifiedCallers);
  const existingCallers = await filterExistingImpactCallers(absoluteRoot, dedupedCallers);
  const existingImporters = await filterExistingImpactPaths(absoluteRoot, uniqueImpact(importers));
  const existingRelatedTests = await filterExistingImpactPaths(absoluteRoot, relatedTests);
  const existingUnverifiedImpact = await filterExistingImpactPaths(absoluteRoot, unverifiedImpact);

  const calleeList = uniqueImpact(callees.map((item) => JSON.stringify(item))).map((value) => JSON.parse(value));
  const callerList = existingCallers.slice(0, budget.maxCallers);
  const importerList = existingImporters.slice(0, budget.maxImporters);
  const relatedTestList = existingRelatedTests.slice(0, budget.maxTests);
  const unverifiedList = existingUnverifiedImpact.slice(0, budget.maxCallers);

  return {
    changedFiles: normalizedChangedFiles,
    changedSymbols: normalizedChangedSymbols,
    riskLabels: risk.riskLabels,
    requiresImpactCheck: risk.requiresImpactCheck,
    callees: calleeList.slice(0, budget.maxCallees),
    callers: callerList,
    importers: importerList,
    dependencies: uniqueImpact(dependencies).slice(0, budget.maxImporters),
    mirrorCounterparts,
    relatedTests: relatedTestList,
    recommendedTestFiles,
    unverifiedImpact: unverifiedList,
    truncated: {
      callers: Math.max(existingCallers.length - callerList.length, 0),
      importers: Math.max(existingImporters.length - importerList.length, 0),
      callees: Math.max(calleeList.length - budget.maxCallees, 0),
      relatedTests: Math.max(existingRelatedTests.length - relatedTestList.length, 0),
      unverifiedImpact: Math.max(existingUnverifiedImpact.length - unverifiedList.length, 0),
    },
    explanations: {
      callees: changedRecords.map((record) => `${record.filePath}:${record.symbol}`),
      callers: callerList.map((entry) => `${entry.filePath}:${entry.symbol}`),
      importers,
      relatedTests,
      mirrorCounterparts: mirrorCounterparts.map((entry) => `${entry.source} -> ${entry.filePath}`),
      unverifiedImpact: unverifiedList,
    },
  };
}

function dedupeImpactCallers(callers = []) {
  const byKey = new Map();
  for (const caller of callers) {
    const key = `${caller.filePath}\u0000${caller.symbol}`;
    if (!byKey.has(key)) {
      byKey.set(key, caller);
    }
  }
  return [...byKey.values()];
}

async function impactPathExists(rootDir, relativePath) {
  try {
    await fs.access(path.join(rootDir, relativePath));
    return true;
  } catch {
    return false;
  }
}

async function filterExistingImpactPaths(rootDir, values = []) {
  const checks = await Promise.all(values.map(async (value) => ({ value, exists: await impactPathExists(rootDir, value) })));
  return checks.filter((check) => check.exists).map((check) => check.value);
}

async function filterExistingImpactCallers(rootDir, callers = []) {
  const checks = await Promise.all(callers.map(async (entry) => ({ entry, exists: await impactPathExists(rootDir, entry.filePath) })));
  return checks.filter((check) => check.exists).map((check) => check.entry);
}

export function formatImpactConfidenceSummary(impact = {}) {
  const lines = ['Impact checked:'];
  if ((impact.changedFiles ?? []).length > 0) lines.push(`- Changed: ${(impact.changedFiles ?? []).slice(0, 3).join(', ')}`);
  if ((impact.changedSymbols ?? []).length > 0) lines.push(`- Symbols: ${(impact.changedSymbols ?? []).slice(0, 5).join(', ')}`);
  if ((impact.riskLabels ?? []).length > 0) lines.push(`- Risk: ${(impact.riskLabels ?? []).join(', ')}`);

  const calleeSymbols = (impact.callees ?? []).map((item) => item?.symbol).filter(Boolean).slice(0, 5);
  if (calleeSymbols.length > 0) lines.push(`- Callees: ${calleeSymbols.join(', ')}`);

  const callerFiles = (impact.callers ?? []).map((item) => item?.filePath).filter(Boolean).slice(0, 5);
  if (callerFiles.length > 0) lines.push(`- Callers: ${callerFiles.join(', ')}`);

  const importers = (impact.importers ?? []).slice(0, 5);
  if (importers.length > 0) lines.push(`- Importers: ${importers.join(', ')}`);

  const mirrors = (impact.mirrorCounterparts ?? []).map((item) => item?.filePath).filter(Boolean).slice(0, 3);
  if (mirrors.length > 0) lines.push(`- Mirrors: ${mirrors.join(', ')}`);

  const unverified = (impact.unverifiedImpact ?? []).slice(0, 3);
  if (unverified.length > 0) lines.push(`- Unverified impact (name-only): ${unverified.join(', ')}`);

  const relatedTests = (impact.relatedTests ?? []).slice(0, 4);
  if (relatedTests.length > 0) lines.push(`- Related tests: ${relatedTests.join(', ')}`);

  const recommendedTests = (impact.recommendedTestFiles ?? []).slice(0, 4);
  if (recommendedTests.length > 0) lines.push(`- Recommended tests: ${recommendedTests.join(', ')}`);

  return lines.join('\n');
}

function parseArtifactGeneratedAt(artifact) {
  const generatedAtRaw = String(artifact?.generatedAt ?? '').trim();

  if (!generatedAtRaw) return null;

  const generatedAtMs = Date.parse(generatedAtRaw);
  if (Number.isNaN(generatedAtMs)) return null;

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
    if (metaGeneratedAtMs !== null) return metaGeneratedAtMs;
  }

  const artifact = await readArtifactIfExists(absoluteRoot, artifactName);
  return parseArtifactGeneratedAt(artifact);
}

// V5-13:057: an artifact cut short (crash, full disk) reads as empty, so a lookup would answer "no matches" for as long as
// the sources stay unchanged. Every artifact is one JSON object, so its last bytes tell; only the tail is read.
// A cut that happens to fall right after an inner `}` is not noticed.
async function hasTornArtifact(absoluteRoot) {
  const torn = await Promise.all([...Object.values(INDEX_ARTIFACTS), 'edit-graph.json'].map(async (name) => {
    let handle = null;
    try {
      handle = await fs.open(getArtifactPath(absoluteRoot, name), 'r');
      const { size } = await handle.stat();
      const length = Math.min(size, 16);
      const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
      return !buffer.toString('utf8').trimEnd().endsWith('}');
    } catch {
      return false; // absent or unreadable: unchanged behaviour
    } finally {
      await handle?.close().catch(() => {});
    }
  }));
  return torn.includes(true);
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
    || metaArtifact?.schemaVersion !== INDEX_SCHEMA_VERSION
    || (await hasTornArtifact(absoluteRoot));

  // Legacy boolean callers (query-index, triage, verify-context) stop here and
  // let buildCodeIndex do its own discovery when a rebuild is needed.
  if (staleWithoutEnumeration && !enumerateForSnapshot) {
    return { stale: true, snapshot: null };
  }

  // Exactly one enumeration per inspection. In the refresh flow this snapshot is
  // handed to buildCodeIndex, so stale-check + rebuild enumerates the repository
  // once instead of twice.
  const discoveredFiles = await discoverProjectFiles(absoluteRoot, { signal, deadlineMs, knownFiles: metaArtifact?.artifactItemCounts?.[INDEX_ARTIFACTS.files] });
  const fingerprint = createSourceFingerprint(absoluteRoot, discoveredFiles);

  return {
    // Unchanged sources do not make a half-published set current. An index from before digests were recorded stays served.
    stale: staleWithoutEnumeration
      || !areSourceFingerprintsEqual(metaArtifact.sourceFingerprint, fingerprint)
      || await hasForeignArtifact(absoluteRoot, metaArtifact),
    snapshot: createDiscoverySnapshot(absoluteRoot, discoveredFiles, fingerprint, parseArtifactGeneratedAt(metaArtifact)),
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

/**
 * Shared freshness gate for all index CLIs/hooks. The stale check + rebuild runs
 * inside a cross-process file lock (withAsyncLock under withFileLock): without
 * it, two processes that both observe a stale index enumerate the repository
 * twice and interleave writeArtifact renames, so a reader starting mid-race can
 * consume files.json from build A and symbols.json from build B. Inside the
 * lock the staleness check re-runs, so the second contender becomes a no-op.
 * Fail-closed lock policy: if the lock cannot be acquired (an extreme hold), we
 * return the prior timestamp and the caller serves the existing index rather
 * than building unlocked.
 */
export async function ensureIndexFresh({
  rootDir = process.cwd(),
  maxAgeMs = DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  logPrefix = null,
  signal = null,
  deadlineMs = null,
  discoverySnapshot = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const discoveryOptions = {
    ...(signal ? { signal } : {}),
    ...(Number.isFinite(deadlineMs) && deadlineMs > 0 ? { deadlineMs } : {}),
  };
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir: absoluteRoot });
  const stale = lastRefreshMs === null
    || (await isIndexStale({
      rootDir: absoluteRoot,
      maxAgeMs,
      now: Date.now(),
      generatedAtMs: lastRefreshMs,
      ...discoveryOptions,
    }));

  if (!stale) {
    return lastRefreshMs;
  }

  // Shares the builder's lock: buildCodeIndex acquires `<base>.lock` for
  // base `index-build`, so this must name the same base — and drives the
  // unwrapped inner builder since this critical section already holds it.
  const lockPath = `${getIndexDir(absoluteRoot)}/${INDEX_BUILD_LOCK_NAME}`;
  const result = await withFileLock(lockPath, async () => {
    const lockedRefreshMs = await getIndexArtifactGeneratedAt({ rootDir: absoluteRoot });
    const lockedStale = lockedRefreshMs === null
      || (await isIndexStale({
        rootDir: absoluteRoot,
        maxAgeMs,
        now: Date.now(),
        generatedAtMs: lockedRefreshMs,
        ...discoveryOptions,
      }));
    if (!lockedStale) {
      return { refreshed: false, generatedAtMs: lockedRefreshMs };
    }
    const summary = await buildCodeIndexInner({ rootDir: absoluteRoot, ...discoveryOptions, discoverySnapshot });
    return { refreshed: true, summary, generatedAtMs: summary?.generatedAtMs ?? Date.now() };
  });

  if (result === undefined) {
    // Lock wait expired — serve the previous generation rather than build
    // unlocked. The drop is journaled by withFileLock. V5-18:292: the refresh
    // stays open (a live builder holds the lock), so say so on stderr instead of
    // letting the prior generation pass as current (stdout/JSON stay clean).
    if (logPrefix) {
      console.warn(`[ukit:${logPrefix}] WARNING: index refresh still pending (build lock held) — serving stale prior generation${lastRefreshMs !== null ? ` (last=${new Date(lastRefreshMs).toISOString()})` : ''}`);
    }
    return lastRefreshMs;
  }
  if (result.refreshed && logPrefix) {
    if (lastRefreshMs !== null) {
      console.log(`[ukit:${logPrefix}] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
    } else {
      console.log(`[ukit:${logPrefix}] stale index refreshed (no previous cache timestamp)`);
    }
  }
  return result.generatedAtMs ?? lastRefreshMs;
}
