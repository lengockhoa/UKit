import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getIndexDir, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';

const GIT_TIMEOUT_MS = 3000;
// In-flight fs.stat bound for the non-git manifest overlay: coverage is the
// whole manifest (every indexed path contributes to identity), but stat calls
// run in bounded batches so in-flight I/O never scales with tree size.
const MANIFEST_STAT_BATCH = 64;
const LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'];
const SNAPSHOT_FILE = 'freshness.json';
const DIRTY_FILE = 'dirty.json';

function sha1(input) {
  return crypto.createHash('sha1').update(input).digest('hex');
}

// Deterministic JSON: object keys sorted recursively so equal values hash equal.
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

// Git spawns must never throw (SPEC §7): any failure/timeout yields null.
function runGit(rootDir, args) {
  try {
    const result = spawnSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) return null;
    return result.stdout ?? '';
  } catch {
    return null;
  }
}

export function getHeadSha(rootDir) {
  const out = runGit(rootDir, ['rev-parse', 'HEAD']);
  const sha = (out || '').trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : 'nogit';
}

// Branch key for per-branch snapshot isolation (SPEC §5):
// sanitized branch name | 'detached-<head8>' | 'nogit'. Never throws.
export function getBranchKey(rootDir) {
  const out = runGit(rootDir, ['branch', '--show-current']);
  const branch = (out || '').trim();
  if (branch) return branch.replace(/[^A-Za-z0-9._-]/g, '-');
  const head = (runGit(rootDir, ['rev-parse', 'HEAD']) || '').trim();
  if (/^[0-9a-f]{40}$/i.test(head)) return `detached-${head.slice(0, 8).toLowerCase()}`;
  return 'nogit';
}

// Porcelain v1 -z records are NUL-separated: `XY<space>path\0`. With
// `-c core.quotePath=false` paths arrive as literal UTF-8 (no quoting, no
// octal escapes, no `->` arrows). For rename/copy (R/C in XY) the NEXT NUL
// field carries the ORIG path — the record's own path is already the new
// path — so it is consumed without being emitted.
function parsePorcelainPaths(output) {
  const paths = [];
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const record = fields[i];
    if (!record) continue;
    const xy = record.slice(0, 2);
    const p = record.slice(3);
    if (p) paths.push(p);
    if (xy.includes('R') || xy.includes('C')) i++;
  }
  return paths;
}

async function statEntry(rootDir, rel) {
  try {
    const stat = await fs.stat(path.join(rootDir, rel));
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'deleted:0';
  }
}

// Read dirty.json on-disk contract {paths[], saturated} (SPEC §6).
// Returns null when the file is missing/corrupt — dirty tracking inactive.
async function readDirtySet(rootDir) {
  try {
    const raw = await fs.readFile(path.join(getIndexDir(rootDir), DIRTY_FILE), 'utf8');
    const dirty = JSON.parse(raw);
    if (!dirty || typeof dirty !== 'object') return null;
    const paths = Array.isArray(dirty.paths)
      ? dirty.paths.filter((p) => typeof p === 'string' && p.length > 0)
      : [];
    return { paths, saturated: dirty.saturated === true };
  } catch {
    return null;
  }
}

async function overlayEntriesGit(rootDir, statusOutput, extraPaths = []) {
  const entries = {};
  const seen = new Set();
  // Porcelain paths are repo-root relative; a project in a subfolder needs its
  // prefix removed before they can be stat'ed.
  const prefix = (runGit(rootDir, ['rev-parse', '--show-prefix']) || '').trim();
  const changed = parsePorcelainPaths(statusOutput)
    .map((rel) => (rel.startsWith(prefix) ? rel.slice(prefix.length) : rel));
  for (const rel of [...changed, ...extraPaths]) {
    // Skip index-internal artifacts (.cache/) — snapshot/dirty writes must not
    // self-invalidate the overlay.
    if (!rel || rel.startsWith('.cache/') || seen.has(rel)) continue;
    seen.add(rel);
    entries[rel] = await statEntry(rootDir, rel);
  }
  return entries;
}

// Non-git fallback: hash LIVE mtimes for every index-covered path in
// files.json. Stored mtimeMs from files.json is stale by definition — only a
// live fs.stat detects post-index edits, and there is no cheaper signal
// (directory mtimes do not propagate on content writes), so coverage cannot
// be capped without losing tail edits. Work is bounded by the manifest itself
// — an index-built artifact — and stat batches are capped at
// MANIFEST_STAT_BATCH in-flight calls.
// Incremental mode: only when dirty-set tracking is active (dirty.json exists,
// not saturated) AND a prior snapshot carries overlayEntries — reuse stored
// entries for paths proven unchanged by the dirty set; live-stat dirty,
// added, and unknown paths. Stored files.json mtimes are never trusted.
async function overlayEntriesManifest(rootDir, { incremental, snapshot, dirty } = {}) {
  let items = [];
  try {
    const raw = await fs.readFile(path.join(getIndexDir(rootDir), INDEX_ARTIFACTS.files), 'utf8');
    const manifest = JSON.parse(raw);
    items = Array.isArray(manifest?.items) ? manifest.items : [];
  } catch {
    return {};
  }
  const manifestPaths = [];
  const seen = new Set();
  for (const item of items) {
    const rel = typeof item?.filePath === 'string' ? item.filePath : null;
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    manifestPaths.push(rel);
  }

  const stored = snapshot && typeof snapshot.overlayEntries === 'object' && snapshot.overlayEntries !== null
    ? snapshot.overlayEntries
    : null;
  const dirtyPaths = dirty && !dirty.saturated ? new Set(dirty.paths) : null;
  const canReuse = incremental === true && stored !== null && dirtyPaths !== null;

  const entries = {};
  // Bounded-batch live stat: every manifest path contributes to the hash.
  for (let i = 0; i < manifestPaths.length; i += MANIFEST_STAT_BATCH) {
    const batch = manifestPaths.slice(i, i + MANIFEST_STAT_BATCH);
    const values = await Promise.all(batch.map(async (rel) => {
      // Reuse only when dirty tracking proves the path unchanged and a stored
      // entry exists; otherwise stat live (never trust files.json mtimeMs).
      if (canReuse && !dirtyPaths.has(rel) && typeof stored[rel] === 'string') {
        return stored[rel];
      }
      return statEntry(rootDir, rel);
    }));
    for (let j = 0; j < batch.length; j += 1) {
      entries[batch[j]] = values[j];
    }
  }
  // Dirty paths outside the manifest still affect identity (stat live);
  // index-internal artifacts are skipped.
  if (dirtyPaths) {
    for (const rel of dirtyPaths) {
      if (rel.startsWith('.cache/')) continue;
      if (entries[rel] === undefined) entries[rel] = await statEntry(rootDir, rel);
    }
  }
  return entries;
}

function hashEntries(entries) {
  const lines = Object.keys(entries)
    .sort()
    .map((rel) => `${rel}:${entries[rel]}`);
  return sha1(lines.join('\n'));
}

async function computeOverlayEntries(rootDir, headSha, { incremental = true, snapshot } = {}) {
  const dirty = await readDirtySet(rootDir);
  if (headSha !== 'nogit') {
    const status = runGit(rootDir, ['-c', 'core.quotePath=false', 'status', '--porcelain', '-z', '--untracked-files=all', '--', '.']);
    if (status !== null) {
      // Git mode: porcelain output IS the diff — dirty.json unioned defensively.
      const extra = dirty && !dirty.saturated ? dirty.paths : [];
      return overlayEntriesGit(rootDir, status, extra);
    }
  }
  return overlayEntriesManifest(rootDir, { incremental, snapshot, dirty });
}

export async function computeOverlayHash(rootDir, headSha, { incremental = true, snapshot } = {}) {
  const entries = await computeOverlayEntries(rootDir, headSha, { incremental, snapshot });
  return hashEntries(entries);
}

export async function computeIdentity(rootDir, { incremental } = {}) {
  const headSha = getHeadSha(rootDir);
  const config = await loadRuntimeConfig(rootDir);
  const useIncremental = incremental ?? (config?.codeIntel?.freshness?.incremental !== false);
  const configHash = sha1(canonicalJson({
    codeIntel: config?.codeIntel ?? null,
    memoryV2: config?.memoryV2 ?? null,
    compact: { enabled: config?.compact?.enabled ?? null },
    INDEX_SCHEMA_VERSION,
  }));
  const snapshot = await readSnapshot(rootDir);
  const overlayEntries = await computeOverlayEntries(rootDir, headSha, {
    incremental: useIncremental,
    snapshot,
  });
  const overlayHash = hashEntries(overlayEntries);
  const identity = sha1(`${headSha}|${overlayHash}|${configHash}`);
  return {
    identity,
    headSha,
    overlayHash,
    configHash,
    branch: getBranchKey(rootDir),
    overlayEntries,
  };
}

export function getSnapshotPath(rootDir, { branch } = {}) {
  const key = branch ?? getBranchKey(rootDir);
  return path.join(getIndexDir(rootDir), `freshness-${key}.json`);
}

async function readSnapshotFile(snapshotPath) {
  try {
    const raw = await fs.readFile(snapshotPath, 'utf8');
    const snapshot = JSON.parse(raw);
    if (!snapshot || typeof snapshot !== 'object' || typeof snapshot.identity !== 'string') {
      return null;
    }
    return snapshot;
  } catch {
    return null;
  }
}

export async function readSnapshot(rootDir) {
  // Current branch's file first, then legacy freshness.json (C26 read-compat).
  const branchSnapshot = await readSnapshotFile(getSnapshotPath(rootDir));
  if (branchSnapshot) return branchSnapshot;
  return readSnapshotFile(path.join(getIndexDir(rootDir), SNAPSHOT_FILE));
}

export async function writeSnapshot(rootDir, snapshot) {
  const snapshotPath = getSnapshotPath(rootDir);
  const legacyPath = path.join(getIndexDir(rootDir), SNAPSHOT_FILE);
  await fs.mkdir(path.dirname(snapshotPath), { recursive: true });
  const payload = JSON.stringify(snapshot, null, 2);
  await fs.writeFile(snapshotPath, payload);
  // Legacy alias: older readers still look at freshness.json.
  if (legacyPath !== snapshotPath) {
    await fs.writeFile(legacyPath, payload);
  }
}

function levelIndex(level) {
  return LEVELS.indexOf(level);
}

function clampLevel(level, maxLevel) {
  const cap = levelIndex(maxLevel);
  if (cap === -1) return level;
  return levelIndex(level) > cap ? maxLevel : level;
}

// Lowest L that repairs the staleness:
// - no usable snapshot → L2 (batch incremental over unknown state)
// - configHash changed → L4 (schema/config drift needs full rebuild)
// - headSha changed → L2 (batch incremental)
// - overlayHash only → L1 (dirty-file refresh)
function repairLevel(snapshot, current) {
  if (!snapshot) return 'L2';
  if (snapshot.configHash !== current.configHash) return 'L4';
  if (snapshot.headSha !== current.headSha) return 'L2';
  return 'L1';
}

// The index builder's own freshness check (source fingerprint, schema, age); never throws.
async function indexBuildCurrent(rootDir) {
  try {
    const { isIndexStale, getIndexArtifactGeneratedAt } = await import('../../index/buildIndex.js');
    // No built index at all is never current (isIndexStale alone reads an empty tree as fresh).
    if (await getIndexArtifactGeneratedAt({ rootDir }) === null) return false;
    return (await isIndexStale({ rootDir })) === false;
  } catch {
    return false;
  }
}

export async function guardLevel(rootDir, { maxLevel = 'L4' } = {}) {
  const [identity, snapshot] = await Promise.all([
    computeIdentity(rootDir),
    readSnapshot(rootDir),
  ]);
  let stale = !snapshot || snapshot.identity !== identity.identity;
  // Only `ukit index build|refresh` writes the snapshot. `ukit install` and the git-hook /
  // agent refresh (refresh-index.mjs) rebuild the same index without it, so a fresh install or
  // any commit read as stale. An index the index builder itself reads as current is fresh,
  // unless the codeintel config changed since the snapshot (that drift the builder cannot see).
  if (stale && (!snapshot || snapshot.configHash === identity.configHash) && await indexBuildCurrent(rootDir)) {
    stale = false;
  }
  const recommendedLevel = stale
    ? clampLevel(repairLevel(snapshot, identity), maxLevel)
    : 'L0';
  return { identity, snapshot, stale, recommendedLevel };
}
