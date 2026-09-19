import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { getIndexDir, getArtifactPath, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';

const GIT_TIMEOUT_MS = 3000;
const NON_GIT_MANIFEST_CAP = 2000;
const LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'];
const SNAPSHOT_FILE = 'freshness.json';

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

function parsePorcelainPaths(output) {
  const paths = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    let p = line.slice(3);
    // rename entries: "old -> new" — track the new path
    const arrow = p.indexOf(' -> ');
    if (arrow !== -1) p = p.slice(arrow + 4);
    p = p.trim();
    if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
    if (p) paths.push(p);
  }
  return paths;
}

async function overlayHashGit(rootDir, statusOutput) {
  const entries = [];
  for (const rel of parsePorcelainPaths(statusOutput)) {
    try {
      const stat = await fs.stat(path.join(rootDir, rel));
      entries.push(`${rel}:${stat.mtimeMs}:${stat.size}`);
    } catch {
      entries.push(`${rel}:deleted:0`);
    }
  }
  entries.sort();
  return sha1(entries.join('\n'));
}

// Non-git fallback: hash LIVE mtimes for index-covered files (files.json),
// capped at NON_GIT_MANIFEST_CAP entries. Stored mtimeMs from files.json is
// stale by definition — only live fs.stat detects post-index edits.
async function overlayHashManifest(rootDir) {
  try {
    const raw = await fs.readFile(getArtifactPath(rootDir, 'files'), 'utf8');
    const manifest = JSON.parse(raw);
    const items = Array.isArray(manifest?.items) ? manifest.items : [];
    const entries = [];
    for (const item of items.slice(0, NON_GIT_MANIFEST_CAP)) {
      const rel = typeof item?.filePath === 'string' ? item.filePath : null;
      if (!rel) continue;
      try {
        const stat = await fs.stat(path.join(rootDir, rel));
        entries.push(`${rel}:${stat.mtimeMs}:${stat.size}`);
      } catch {
        entries.push(`${rel}:deleted:0`);
      }
    }
    entries.sort();
    return sha1(entries.join('\n'));
  } catch {
    return sha1('');
  }
}

export async function computeOverlayHash(rootDir, headSha) {
  if (headSha === 'nogit') return overlayHashManifest(rootDir);
  const status = runGit(rootDir, ['status', '--porcelain']);
  if (status === null) return overlayHashManifest(rootDir);
  return overlayHashGit(rootDir, status);
}

export async function computeConfigHash(rootDir) {
  const config = await loadRuntimeConfig(rootDir);
  return sha1(canonicalJson({
    codeIntel: config?.codeIntel ?? null,
    memoryV2: config?.memoryV2 ?? null,
    compact: { enabled: config?.compact?.enabled ?? null },
    INDEX_SCHEMA_VERSION,
  }));
}

export async function computeIdentity(rootDir) {
  const headSha = getHeadSha(rootDir);
  const [overlayHash, configHash] = await Promise.all([
    computeOverlayHash(rootDir, headSha),
    computeConfigHash(rootDir),
  ]);
  const identity = sha1(`${headSha}|${overlayHash}|${configHash}`);
  return { identity, headSha, overlayHash, configHash };
}

export function getSnapshotPath(rootDir) {
  return path.join(getIndexDir(rootDir), SNAPSHOT_FILE);
}

export async function readSnapshot(rootDir) {
  try {
    const raw = await fs.readFile(getSnapshotPath(rootDir), 'utf8');
    const snapshot = JSON.parse(raw);
    if (!snapshot || typeof snapshot !== 'object' || typeof snapshot.identity !== 'string') {
      return null;
    }
    return snapshot;
  } catch {
    return null;
  }
}

export async function writeSnapshot(rootDir, snapshot) {
  const snapshotPath = getSnapshotPath(rootDir);
  await fs.mkdir(path.dirname(snapshotPath), { recursive: true });
  await fs.writeFile(snapshotPath, JSON.stringify(snapshot, null, 2));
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

export async function guardLevel(rootDir, { maxLevel = 'L4' } = {}) {
  const [identity, snapshot] = await Promise.all([
    computeIdentity(rootDir),
    readSnapshot(rootDir),
  ]);
  const stale = !snapshot || snapshot.identity !== identity.identity;
  const recommendedLevel = stale
    ? clampLevel(repairLevel(snapshot, identity), maxLevel)
    : 'L0';
  return { identity, snapshot, stale, recommendedLevel };
}
