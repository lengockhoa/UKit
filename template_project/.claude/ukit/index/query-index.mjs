#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import * as indexCore from './lib/index-core.mjs';
import { embedConfig, semanticCacheSignature } from './lib/semantic-lane.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';

const {
  queryCodeIndex,
  buildCodeIndex,
  getFileOutline,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

const OUTLINE_TOP_FILES_LIMIT = 3;
const OUTLINE_SYMBOLS_LIMIT = 12;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const limitArg = readFlagValue(args, '--limit');
const limit = Number.parseInt(limitArg ?? '5', 10);
const symbolQuery = readFlagValue(args, '--symbol');
const showOutline = !args.includes('--no-outline');
const query = collectPositionalArgs(args, ['--no-outline']);

if (!query && !symbolQuery) {
  console.error('Usage: node .claude/ukit/index/query-index.mjs "<error|symbol|path>" [--symbol <name>]');
  process.exitCode = 1;
} else if (symbolQuery) {
  await runSymbolMode(symbolQuery);
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({ rootDir, logPrefix: 'index:query' });
  const effectiveLimit = Number.isNaN(limit) ? 5 : limit;
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'query-index-cache.json');
  const requestKey = buildQueryRequestKey({
    indexGeneratedAtMs,
    query,
    limit: effectiveLimit,
    showOutline,
    // Consent + store generation + live-contract match: any config/consent change invalidates.
    semantic: await semanticCacheSignature(rootDir),
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const results = cached?.result
    ?? await queryCodeIndex({
      rootDir,
      query,
      limit: effectiveLimit,
      // CLI-only: the opt-in embedding lane (needs UKIT_INDEX_EMBED_URL); never passed from hooks.
      semantic: true,
    });
  // The status rides on the array as a non-enumerable prop, so the cache stores it explicitly.
  const contentLaneTruncated = cached ? (cached.contentLaneTruncated ?? []) : [...(results.contentLaneTruncated ?? [])];

  // A lane-on query that fell back to keywords (timeout/HTTP error/no vectors) is never persisted.
  if (!cached && !results.semanticFellBack) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result: results,
      contentLaneTruncated,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  // Stale-entry guard: entries for files that no longer exist (renamed/deleted
  // after the last build) are dropped from the output instead of pointing at
  // ghosts.
  const existingResults = await filterExistingResults(results);

  if (existingResults.length === 0) {
    console.log('[ukit:index:query] no matches');
    printContentLaneNotice(contentLaneTruncated);
    await printTextMatches(query);
  } else {
    console.log(`[ukit:index:query] top ${existingResults.length} matches for: ${query}`);
    for (const [idx, item] of existingResults.entries()) {
      console.log(`${idx + 1}. ${item.filePath} (score=${item.score})`);
      if ((item.tests ?? []).length > 0) {
        console.log(`   tests: ${item.tests.slice(0, 2).join(', ')}`);
      }
      if ((item.reasons ?? []).length > 0) {
        console.log(`   reasons: ${item.reasons.join(', ')}`);
      }
      if (showOutline && idx < OUTLINE_TOP_FILES_LIMIT) {
        await printOutlineForFile(rootDir, item.filePath, indexCore.queryMatchedSymbolNames?.(item) ?? null);
      }
    }
    printContentLaneNotice(contentLaneTruncated);
    // Ranked by words: also say where the exact text is, unless the query is a path or a known symbol.
    if (!existingResults.some((r) => r.reasons?.some((x) => x.startsWith('symbol_exact'))) && !(await fileExists(path.join(rootDir, query)))) await printTextMatches(query, 3, true);
  }
}

catch (error) {
  // Index missing, rebuild failed, or lock timed out — answer from source with
  // a bounded search instead of exiting 1.
  const fallbackRows = await runFallbackSearch(query);
  if (fallbackRows === null) {
    console.error(error && error.message ? error.message : error);
    process.exit(1);
  }
}

function printContentLaneNotice(truncated) {
  if (Array.isArray(truncated) && truncated.length > 0) {
    console.log(`content-lane: truncated (${truncated.join(',')}) — results may be incomplete`);
  }
}

async function runSymbolMode(symbolQuery) {
  try {
    await ensureFreshIndex({ rootDir, logPrefix: 'index:query' });
    const effectiveLimit = Number.isNaN(limit) ? 8 : limit;
    const resolveSymbolCandidates = typeof indexCore.querySymbolCandidates === 'function'
      ? indexCore.querySymbolCandidates
      : null;
    if (!resolveSymbolCandidates) {
      throw new Error('querySymbolCandidates unavailable in index-core');
    }
    const candidates = await resolveSymbolCandidates({ rootDir, query: symbolQuery, limit: effectiveLimit });
    printSymbolCandidates(candidates, 'index');
    if (!candidates?.length) await printTextMatches(symbolQuery);
  } catch (error) {
    const fallbackRows = await runFallbackSearch(symbolQuery);
    if (fallbackRows === null) {
      console.error(error && error.message ? error.message : error);
      process.exit(1);
    }
  }
}

// Nothing in the index: point at lines that hold the exact text (a language without a parser, a config key).
async function printTextMatches(name, max = 5, gitOnly = false) {
  const word = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`);
  // git grep sees every tracked and new file; the bounded walk serves folders without git.
  let rows = await new Promise((done) => execFile('git', ['grep', '--untracked', '-nIFz', '-e', name, '--', '.', ':!.claude', ':!.codex', ':!.omp'], { cwd: rootDir, timeout: 3000, maxBuffer: 4e6 }, (e, out) => done(e && e.code !== 1 ? null : out.split('\n').map((l) => l.split('\0')).filter((l) => l[2]))));
  if (!rows && !gitOnly) {
    rows = [];
    for (const { filePath } of await indexCore.boundedSourceSearch?.({ rootDir, query: name, limit: 40 }).catch(() => []) ?? []) {
      (await fs.readFile(path.join(rootDir, filePath), 'utf8').catch(() => '')).split('\n').forEach((l, i) => rows.push([filePath, i + 1, l]));
    }
  }
  const prose = (r) => /\.(?:md|json|txt|lock)$/.test(r[0]) + /(?:^|\/)(?:docs?|tests?)\//.test(r[0]); // source first
  const seen = new Set();
  for (const [file, line, text] of (rows ?? []).sort((a, b) => prose(a) - prose(b))) {
    if (seen.size >= max || seen.has(file) || !word.test(text)) continue;
    if (!seen.size) console.log('source: text-search (not an index entry)');
    seen.add(file);
    console.log(`${seen.size}. ${file}:${line} needs-confirmation: true`);
  }
}

function printSymbolCandidates(candidates, origin) {
  if (!candidates || candidates.length === 0) {
    console.log('[ukit:index:symbol] no matches');
    return;
  }
  console.log(`[ukit:index:symbol] top ${candidates.length} candidates`);
  console.log(`source: ${origin === 'fallback' ? 'fallback-search' : 'index'}`);
  for (const [idx, candidate] of (candidates ?? []).entries()) {
    const location = candidate.line ? `${candidate.filePath}:${candidate.line}` : String(candidate.filePath ?? '');
    const parentLabel = candidate.parent ? ` parent=${candidate.parent}${candidate.schema ? `.${candidate.schema}` : ''}` : '';
    console.log(`${idx + 1}. ${candidate.name} ${location} kind=${candidate.kind} score=${candidate.score} reason=${candidate.reason}${parentLabel}`);
    if (candidate.needsConfirmation) {
      console.log('   needs-confirmation: true (candidate, not a substitution)');
    }
  }
}

async function runFallbackSearch(searchQuery) {
  if (typeof indexCore.boundedSourceSearch !== 'function' || !searchQuery) {
    return null;
  }
  try {
    const effectiveLimit = Number.isNaN(limit) ? 5 : limit;
    const rows = await indexCore.boundedSourceSearch({ rootDir, query: searchQuery, limit: effectiveLimit });
    console.log(`[ukit:index:query] index unavailable — source: fallback-search (${rows.length} matches for: ${searchQuery})`);
    for (const [idx, row] of rows.entries()) {
      console.log(`${idx + 1}. ${row.filePath}${row.line ? `:${row.line}` : ''} (reason=${row.reason})`);
    }
    if (rows.truncated?.length) {
      console.log(`[ukit:index:query] search truncated (${rows.truncated.join(',')}) — results are NOT exhaustive`);
    }
    return rows;
  } catch (fallbackError) {
    console.error(`fallback-search failed: ${fallbackError && fallbackError.message ? fallbackError.message : fallbackError}`);
    return null;
  }
}

async function filterExistingResults(results) {
  if (!Array.isArray(results)) {
    return [];
  }
  const checks = await Promise.all(results.map(async (item) => ({
    item,
    exists: await fileExists(path.join(rootDir, item.filePath)),
  })));
  return checks.filter((check) => check.exists).map((check) => check.item);
}

async function fileExists(absolutePath) {
  try {
    await fs.access(absolutePath);
    return true;
  } catch {
    return false;
  }
}

async function printOutlineForFile(root, filePath, focus = null) {
  if (typeof getFileOutline !== 'function') {
    return;
  }
  const outline = await getFileOutline({ rootDir: root, filePath, limit: Infinity, focus });
  if (outline.length === 0) {
    return;
  }

  const shown = outline.slice(0, OUTLINE_SYMBOLS_LIMIT);
  const remaining = outline.length - shown.length;
  const labels = shown.map((item) => String(item.line));
  if (remaining > 0) {
    labels.push(`+${remaining}`);
  }
  const labelWidth = Math.max(...labels.map((label) => label.length)) + 1;

  console.log('   outline:');
  for (const item of shown) {
    console.log(`   ${String(item.line).padStart(labelWidth)}: ${item.signature ?? item.name}`);
  }
  if (remaining > 0) {
    console.log(`   ${`+${remaining}`.padStart(labelWidth)} more symbols`);
  }
}

async function ensureFreshIndex({ rootDir, logPrefix }) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir, logPrefix });
  }
  // Fallback for stubbed/legacy index-cores (tests inject minimal modules).
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;
  if (!stale) return lastRefreshMs;
  const summary = await buildCodeIndex({ rootDir });
  // Prefer the build's own generatedAtMs; only re-read when the stubbed
  // build didn't report one (keeps generatedAt call count at 1).
  return Number.isFinite(summary?.generatedAtMs)
    ? summary.generatedAtMs
    : getIndexArtifactGeneratedAt({ rootDir });
}

function buildQueryRequestKey({
  indexGeneratedAtMs = null,
  query = '',
  limit = 5,
  showOutline = true,
  semantic = 0,
} = {}) {
  return buildCompactMachineKey('query-v2', {
    indexGeneratedAtMs,
    query: String(query || '').trim(),
    limit: Number(limit),
    showOutline: Boolean(showOutline),
    ...(semantic ? { semantic } : {}),
  });
}

function buildCompactMachineKey(prefix, payload) {
  return `${prefix}:${stableMachineDigest(payload)}`;
}

function stableMachineDigest(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
}

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith('--')) {
    return argv[exact + 1];
  }
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function collectPositionalArgs(argv, booleanFlags = []) {
  return argv
    .filter((arg, index) => !isFlagOrValue(argv, index, booleanFlags))
    .join(' ')
    .trim();
}

function isFlagOrValue(argv, index, booleanFlags = []) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    // A bare token following a `--flag` is that flag's value — the previous
    // parser let unknown flags (e.g. `--foo bar`) leak `bar` into the query.
    // Boolean flags (`--no-outline`) and `--flag=value` forms consume nothing.
    if (!prev || !prev.startsWith('--')) return false;
    if (booleanFlags.includes(prev) || prev.includes('=')) return false;
    return true;
  }
  return true;
}
