import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { getArtifactPath, INDEX_ARTIFACTS } from '../../index/paths.js';
import { writeJson } from '../fileOps.js';

// Co-change mining (SPEC §6 — CI-303). Parses bounded `git log --name-only`
// history into co-commit pair counts persisted as `.cache/index/cochange.json`.
// The artifact feeds `impactSet` context edges (kind:'cochange') only — it does
// NOT create edges in the structural import/call graph. Never throws: non-git
// dirs and git failures yield null.

export const COCHANGE_SCHEMA_VERSION = 1;

const MAX_FILES_PER_COMMIT = 50;
const GIT_MAX_BUFFER = 16 * 1024 * 1024;

// Same discipline as freshness.js runGit: spawnSync (no shell), bounded
// timeout/maxBuffer, null on any failure — never throws.
function runGit(rootDir, args, timeoutMs) {
  try {
    const result = spawnSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: GIT_MAX_BUFFER,
    });
    if (result.error || result.status !== 0) return null;
    return result.stdout ?? '';
  } catch {
    return null;
  }
}

function getHeadSha(rootDir, timeoutMs) {
  const out = runGit(rootDir, ['rev-parse', 'HEAD'], timeoutMs);
  const sha = (out || '').trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

// Parses `git log --name-only --format=sha:%H` output into
// [{ sha, files: string[] }] commits. File lines are the non-sha, non-blank
// lines following a `sha:` header.
function parseLog(output) {
  const commits = [];
  let current = null;
  for (const line of output.split('\n')) {
    if (line.startsWith('sha:')) {
      const sha = line.slice(4).trim();
      if (/^[0-9a-f]{40}$/i.test(sha)) {
        current = { sha: sha.toLowerCase(), files: [] };
        commits.push(current);
      } else {
        current = null;
      }
      continue;
    }
    if (!current) continue;
    const rel = line.trim();
    if (rel) current.files.push(rel);
  }
  return commits;
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * mineCoChanges(projectRoot, { maxCommits?, timeoutMs? })
 *   → artifact { schemaVersion, generatedAt, headSha,
 *                pairs: [{a,b,count,lastSha}] sorted a|b asc,
 *                fileCounts: {file: n}, truncated: bool }
 *   → null when git is unavailable/fails.
 * Writes getArtifactPath(root, 'cochange') when non-null.
 */
export async function mineCoChanges(projectRoot, { maxCommits = 500, timeoutMs = 5000 } = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const cap = Number.isFinite(Number(maxCommits)) && Number(maxCommits) > 0
    ? Math.floor(Number(maxCommits))
    : 500;
  const timeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Math.floor(Number(timeoutMs))
    : 5000;

  const headSha = getHeadSha(rootDir, timeout);
  if (!headSha) return null;

  // Fetch cap+1 so we can detect truncation when history runs deeper.
  const log = runGit(
    rootDir,
    ['-c', 'core.quotePath=false', 'log', '--name-only', '--relative', '--format=sha:%H', '-n', String(cap + 1)],
    timeout,
  );
  if (log === null) return null;

  let commits = parseLog(log);
  const truncated = commits.length > cap;
  if (truncated) commits = commits.slice(0, cap);

  const fileCountMap = new Map(); // Map: names like 'constructor' must not hit Object.prototype
  const pairs = new Map(); // 'a|b' → { a, b, count, lastSha }
  for (const commit of commits) {
    const seen = new Set(commit.files);
    for (const rel of seen) {
      fileCountMap.set(rel, (fileCountMap.get(rel) ?? 0) + 1);
    }
    // Giant commits (merge/squash noise) still count for fileCounts but are
    // skipped for pair accumulation.
    if (seen.size > MAX_FILES_PER_COMMIT) continue;
    const files = [...seen];
    for (let i = 0; i < files.length; i += 1) {
      for (let j = i + 1; j < files.length; j += 1) {
        const a = files[i] < files[j] ? files[i] : files[j];
        const b = files[i] < files[j] ? files[j] : files[i];
        const key = JSON.stringify([a, b]); // '|' may appear in file names
        const existing = pairs.get(key);
        if (existing) {
          existing.count += 1;
          // git log is newest-first: keep the first-seen sha (latest commit).
        } else {
          pairs.set(key, { a, b, count: 1, lastSha: commit.sha });
        }
      }
    }
  }

  const artifact = {
    schemaVersion: COCHANGE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    headSha,
    pairs: [...pairs.values()].sort((x, y) => pairKey(x.a, x.b).localeCompare(pairKey(y.a, y.b))),
    fileCounts: Object.fromEntries(fileCountMap),
    truncated,
  };

  try {
    await writeJson(getArtifactPath(rootDir, INDEX_ARTIFACTS.cochange), artifact);
  } catch {
    // Artifact write failure is non-fatal: caller still gets the data.
  }
  return artifact;
}

/**
 * readCoChanges(projectRoot) → artifact | null
 * Schema-guarded: schemaVersion !== COCHANGE_SCHEMA_VERSION → null.
 */
export async function readCoChanges(projectRoot) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  try {
    const raw = await fs.readFile(getArtifactPath(rootDir, INDEX_ARTIFACTS.cochange), 'utf8');
    const artifact = JSON.parse(raw);
    if (!artifact || typeof artifact !== 'object') return null;
    if (artifact.schemaVersion !== COCHANGE_SCHEMA_VERSION) return null;
    if (!Array.isArray(artifact.pairs)) return null;
    return artifact;
  } catch {
    return null;
  }
}

/**
 * coChangeEdges(projectRoot, seeds, { minCount? })
 *   → edge[] { from: seed, to: peer, kind: 'cochange',
 *              confidence: min(1, count/10), provider: 'git-cochange',
 *              evidence: 'cochange.json', snapshot: headSha }
 * Returns [] when the artifact is missing/stale or no pairs qualify.
 */
export async function coChangeEdges(projectRoot, seeds, { minCount = 2 } = {}) {
  const artifact = await readCoChanges(projectRoot);
  if (!artifact) return [];
  const threshold = Number.isFinite(Number(minCount)) ? Number(minCount) : 2;
  const seedSet = new Set(
    Array.isArray(seeds) ? seeds.filter((s) => typeof s === 'string' && s.length > 0) : [],
  );
  if (seedSet.size === 0) return [];

  const edges = [];
  for (const pair of artifact.pairs) {
    if (!pair?.a || !pair?.b || typeof pair.count !== 'number') continue;
    if (pair.count < threshold) continue;
    let from = null;
    let to = null;
    if (seedSet.has(pair.a) && !seedSet.has(pair.b)) {
      from = pair.a;
      to = pair.b;
    } else if (seedSet.has(pair.b) && !seedSet.has(pair.a)) {
      from = pair.b;
      to = pair.a;
    }
    if (!from) continue;
    edges.push({
      from,
      to,
      kind: 'cochange',
      confidence: Math.min(1, pair.count / 10),
      provider: 'git-cochange',
      evidence: 'cochange.json',
      snapshot: artifact.headSha,
    });
  }
  return edges;
}
