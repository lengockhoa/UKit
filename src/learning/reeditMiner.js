// reeditMiner.js — git-history miner: files that keep needing fixes.
//
// A file touched by >= minFixes "fix" commits inside the window is a repeated
// correction. The latest fixing sha is the evidence the memory write gate
// accepts (`commit:<sha>`). Session-end / explicit command only — never call
// this from a hook path (it spawns git). Degrades to [] when git is absent,
// the repo is shallow, or git times out. Never throws.

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const FIX_RE = /^(fix|hotfix)(\(|:|!|\s)/i;
// Release churn (version files, changelog, docs), generated/live mirrors, manifests,
// and tests (a test co-changes with the source it covers; the source is the lesson).
const IGNORE_RE = new RegExp([
  '(^|/)(package\\.json|yarn\\.lock|package-lock\\.json|CHANGELOG\\.md)$',
  '^docs/', '\\.md$', '^\\.ukit/', '^\\.claude/', '^\\.omp/', '^\\.codex/', '^manifests/',
  '^tests?/', '\\.(test|spec)\\.[cm]?[jt]sx?$',
].join('|'));
const MAX_FILES_PER_COMMIT = 25;
const GIT_TIMEOUT_MS = 5000;

export function parseGitLog(raw) {
  const commits = [];
  let cur = null;
  for (const line of String(raw ?? '').split('\n')) {
    if (line.startsWith('C\u0001')) {
      const [, sha, ts, ...subject] = line.split('\u0001');
      cur = { sha, ts: Number(ts), subject: subject.join('\u0001'), files: [] };
      commits.push(cur);
    } else if (cur && line.trim()) {
      cur.files.push(line.trim());
    }
  }
  return commits;
}

/**
 * @param {Array<{sha:string, ts:number, subject:string, files:string[]}>} commits newest first
 * @returns {Array<{file:string, fixes:number, sha:string, shas:string[]}>}
 */
export function mineReedits(commits, { minFixes = 3 } = {}) {
  if (!Array.isArray(commits)) return [];
  const byFile = new Map();
  for (const c of commits) {
    if (!c || !FIX_RE.test(String(c.subject ?? '')) || !Array.isArray(c.files)) continue;
    if (c.files.length > MAX_FILES_PER_COMMIT) continue;
    for (const file of c.files) {
      if (IGNORE_RE.test(file)) continue;
      const g = byFile.get(file) ?? { file, ts: -Infinity, sha: null, shas: [] };
      g.shas.push(c.sha);
      if (c.ts > g.ts) { g.ts = c.ts; g.sha = c.sha; }
      byFile.set(file, g);
    }
  }
  return [...byFile.values()]
    .filter((g) => g.shas.length >= minFixes)
    .map((g) => ({ file: g.file, fixes: g.shas.length, sha: g.sha, shas: g.shas.slice(0, 5) }))
    .sort((a, b) => b.fixes - a.fixes || a.file.localeCompare(b.file));
}

function git(cwd, args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      resolve(err ? null : String(stdout));
    });
  });
}

export async function readGitCommits(projectRoot, { sinceDays = 90, limit = 400 } = {}) {
  try {
    const shallow = await git(projectRoot, ['rev-parse', '--is-shallow-repository']);
    if (shallow === null || shallow.trim() !== 'false') return [];
    const raw = await git(projectRoot, [
      '-c', 'core.quotePath=false',
      'log', `--since=${sinceDays}.days`, '--no-merges', '--name-only', '--relative', `-n${limit}`,
      '--format=C%x01%H%x01%ct%x01%s',
    ]);
    return raw === null ? [] : parseGitLog(raw);
  } catch {
    return [];
  }
}

/**
 * Deterministic rule: a lesson about a file that is gone is useless, so drop
 * re-edit candidates whose path is not a regular file in the working tree
 * (existence only; renames are not followed). Async, bounded by candidate count.
 */
export async function dropMissingFiles(projectRoot, reedits) {
  const root = path.resolve(projectRoot);
  const kept = [];
  for (const r of Array.isArray(reedits) ? reedits : []) {
    try {
      const abs = path.resolve(root, String(r?.file ?? ''));
      if (abs.startsWith(root + path.sep) && (await fs.stat(abs)).isFile()) kept.push(r);
    } catch { /* missing or unreadable: dropped */ }
  }
  return kept;
}

export async function mineGitReedits(projectRoot, options = {}) {
  return dropMissingFiles(projectRoot, mineReedits(await readGitCommits(projectRoot, options), options));
}
