import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import { getIndexDir } from '../../index/paths.js';

// Manifest scanner (SPEC §1) — walks the project, records a sha1 per file, and
// caches the result at `getIndexDir()/manifest.json`. The cache is validated on
// (path, mtime, size) so an unchanged tree never re-hashes, and any mtime/size
// drift forces a full rescan.

const HARD_EXCLUDES = new Set(['.git', '.cache', 'node_modules']);
const MANIFEST_CACHE = 'manifest.json';

const IGNORED_BASENAMES = new Set(['.DS_Store']);

function sha1(content) {
  return crypto.createHash('sha1').update(content).digest('hex');
}

// Minimal .gitignore subset: blank lines and `#` comments skipped, `!` negation
// unsupported (documented — negations are rare in-repo and the safe failure mode
// is scanning a file that should be ignored, never dropping a needed one).
// Supported: `name` (basename match anywhere), `dir/` (directory), `/path`
// (root-anchored), `*` single-segment wildcard.
function parseGitignore(content) {
  return String(content ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('!'));
}

function gitignorePatternToRegExp(pattern) {
  let anchored = false;
  let dirOnly = false;
  let body = pattern;
  if (body.endsWith('/')) {
    dirOnly = true;
    body = body.slice(0, -1);
  }
  if (body.startsWith('/')) {
    anchored = true;
    body = body.slice(1);
  }
  const escaped = body
    .split('**')
    .map((seg) => seg
      .split('*')
      .map((part) => part.split('?').map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]'))
      .join('[^/]*'))
    .join('.*')
    .replace(/\/\.\*\//g, '/(?:.*/)?')
    .replace(/^\.\*\//, '(?:.*/)?');
  if (anchored || body.includes('/')) {
    return { re: new RegExp(`^${escaped}(?:/.*)?$`), dirOnly };
  }
  return { re: new RegExp(`(?:^|/)${escaped}(?:/.*)?$`), dirOnly };
}

function loadIgnoreMatchers(rootDir, extraIgnore) {
  return fs.readFile(path.join(rootDir, '.gitignore'), 'utf8')
    .then((content) => [...parseGitignore(content), ...(extraIgnore ?? [])])
    .then((patterns) => patterns.map(gitignorePatternToRegExp))
    .catch(() => (extraIgnore ?? []).map(gitignorePatternToRegExp));
}

function isIgnored(relPath, isDir, matchers) {
  return matchers.some(({ re, dirOnly }) => (!dirOnly || isDir) && re.test(relPath));
}

async function walk(rootDir, matchers, options) {
  const results = [];
  const stack = [''];
  while (stack.length > 0) {
    const relDir = stack.pop();
    const absDir = path.join(rootDir, relDir);
    let entries;
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (HARD_EXCLUDES.has(entry.name)) {
          continue;
        }
        if (isIgnored(relPath, true, matchers)) {
          continue;
        }
        stack.push(relPath);
      } else if (entry.isFile()) {
        if (IGNORED_BASENAMES.has(entry.name)) {
          continue;
        }
        if (isIgnored(relPath, false, matchers)) {
          continue;
        }
        if (options?.filter && !options.filter(relPath)) {
          continue;
        }
        try {
          const stat = await fs.stat(path.join(rootDir, relPath));
          results.push({ path: relPath, mtime: stat.mtimeMs, size: stat.size });
        } catch {
          // Vanished mid-walk — skip.
        }
      }
    }
  }
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

async function readCachedManifest(rootDir) {
  try {
    const raw = await fs.readFile(path.join(getIndexDir(rootDir), MANIFEST_CACHE), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.files)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function snapshotMatches(cachedFiles, scannedFiles) {
  if (!Array.isArray(cachedFiles) || cachedFiles.length !== scannedFiles.length) {
    return false;
  }
  const byPath = new Map(cachedFiles.map((f) => [f.path, f]));
  return scannedFiles.every((entry) => {
    const cached = byPath.get(entry.path);
    return cached && cached.mtime === entry.mtime && cached.size === entry.size
      && typeof cached.sha1 === 'string';
  });
}

/**
 * scanManifest(projectRoot, { ignore, filter }) →
 *   { files: [{ path, sha1, mtime, size }], generatedAt, fromCache }
 *
 * `ignore` adds .gitignore-style patterns on top of the repo .gitignore.
 * `filter(relPath)` optionally keeps a subset of scanned files.
 * Never throws on a missing/unreadable tree — returns an empty manifest.
 */
export async function scanManifest(projectRoot, { ignore, filter } = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const matchers = await loadIgnoreMatchers(rootDir, ignore);
  const scanned = await walk(rootDir, matchers, { filter });

  const cached = await readCachedManifest(rootDir);
  if (cached && snapshotMatches(cached.files, scanned)) {
    return { files: cached.files, generatedAt: cached.generatedAt, fromCache: true };
  }

  const files = await Promise.all(scanned.map(async (entry) => {
    let fileSha = null;
    try {
      const content = await fs.readFile(path.join(rootDir, entry.path));
      fileSha = sha1(content);
    } catch {
      fileSha = null;
    }
    return { path: entry.path, sha1: fileSha, mtime: entry.mtime, size: entry.size };
  }));

  const manifest = { files, generatedAt: new Date().toISOString() };
  try {
    await fs.mkdir(getIndexDir(rootDir), { recursive: true });
    await fs.writeFile(
      path.join(getIndexDir(rootDir), MANIFEST_CACHE),
      JSON.stringify({ files, generatedAt: manifest.generatedAt }, null, 2),
    );
  } catch {
    // Cache write failure must not fail the scan.
  }
  return { ...manifest, fromCache: false };
}
