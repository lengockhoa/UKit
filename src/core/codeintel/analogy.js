import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';

// Analogy lane (SPEC §4, CI-302): ranks memory `procedure` records and
// index-bound file/symbol fingerprints against the query by Jaccard overlap.
// Read-only over both stores; every failure mode degrades into `omitted`
// reasons — never throws, never fabricates analogies.
//
// fingerprint = sorted-unique normalized features:
//   lowercase [letters digits _$.-] tokens (length >= 3, minus stopwords) plus
//   camelCase/punctuation sub-splits so `routeTaskFiles` shares features with
//   "route task files" and `src/routing.js` shares `routing`.

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);

const MAX_MATCHED_FEATURES = 8;
const DEFAULT_LIMIT = 5;

function pushToken(set, raw) {
  const token = String(raw ?? '').toLowerCase();
  if (token.length >= 3 && !STOPWORDS.has(token)) set.add(token);
  // Sub-split on punctuation + camelCase boundaries so compound tokens share
  // features with their parts (e.g. `routeTaskFiles` → route/task/files).
  const split = String(raw ?? '').replace(/([\p{Ll}0-9])(\p{Lu})/gu, '$1 $2');
  for (const part of split.split(/[^\p{L}\p{M}\p{N}_$]+/u)) {
    const sub = part.toLowerCase();
    if (sub.length >= 3 && !STOPWORDS.has(sub)) set.add(sub);
  }
}

/**
 * fingerprintText(text) → string[] sorted-unique normalized features.
 */
export function fingerprintText(text) {
  const features = new Set();
  for (const token of String(text ?? '').normalize('NFC').split(/[^\p{L}\p{M}\p{N}_$.-]+/u)) {
    pushToken(features, token);
  }
  return [...features].sort();
}

/**
 * fingerprintRecord(record) → string[] | null.
 * Only `procedure` records carry an analogy fingerprint (SPEC §4).
 */
export function fingerprintRecord(record) {
  if (!record || typeof record !== 'object') return null;
  if (record.type !== 'procedure') return null;
  const parts = [record.text];
  if (record.meta && typeof record.meta === 'object') {
    parts.push(JSON.stringify(record.meta));
  }
  if (record.provenance) parts.push(record.provenance);
  return fingerprintText(parts.filter(Boolean).join(' '));
}

/**
 * fingerprintFile({ filePath, symbols }) → string[] — path-shape tokens
 * (incl. dir basenames) + symbol names.
 */
export function fingerprintFile({ filePath, symbols } = {}) {
  const features = new Set(fingerprintText(filePath));
  for (const sym of Array.isArray(symbols) ? symbols : []) {
    for (const feature of fingerprintText(sym?.name)) features.add(feature);
  }
  return [...features].sort();
}

async function readArtifact(rootDir, name) {
  try {
    const raw = await fs.readFile(getArtifactPath(rootDir, name), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.schemaVersion !== undefined && parsed.schemaVersion !== INDEX_SCHEMA_VERSION) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Memory lane — lazy-imported inside try/catch so a missing/disabled memory
// v2 store degrades instead of throwing.
async function loadProcedureCandidates(projectRoot, config) {
  if (config?.memoryV2?.enabled === false) {
    return { records: null, why: 'memory-unavailable' };
  }
  try {
    const loader = await import('../memory/storeV2Loader.js');
    const records = await import('../memory/records.js');
    if (typeof loader?.loadV2Records !== 'function' || typeof records?.isRecordUsable !== 'function') {
      return { records: null, why: 'memory-unavailable' };
    }
    const loaded = await loader.loadV2Records(projectRoot, { type: 'procedure' });
    const loadedRecords = Array.isArray(loaded?.records) ? loaded.records : [];
    if (loaded?.state !== 'ok' || loadedRecords.length === 0) {
      return { records: [], why: 'memory-unavailable' };
    }
    return { records: loadedRecords.filter((r) => records.isRecordUsable(r)), why: null };
  } catch {
    return { records: null, why: 'memory-unavailable' };
  }
}

function jaccard(querySet, candidateFeatures) {
  let shared = 0;
  const matched = [];
  for (const feature of candidateFeatures) {
    if (querySet.has(feature)) {
      shared += 1;
      if (matched.length < MAX_MATCHED_FEATURES) matched.push(feature);
    }
  }
  if (shared === 0) return null;
  const union = querySet.size + candidateFeatures.length - shared;
  return { score: shared / union, matched };
}

/**
 * findAnalogies(projectRoot, query, { limit = 5 }) →
 *   { analogies: [{ kind:'procedure'|'code', ref, path?, score, matched:string[] }],
 *     omitted: [{what,why}] }
 *
 * Jaccard over fingerprint sets; `score>0` rows only. Ties → ref localeCompare.
 */
export async function findAnalogies(projectRoot, query, { limit = DEFAULT_LIMIT } = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const effectiveLimit = Math.max(1, typeof limit === 'number' && Number.isFinite(limit) ? limit : DEFAULT_LIMIT);
  const omitted = [];
  const analogies = [];

  const queryFeatures = new Set(fingerprintText(query));
  if (queryFeatures.size === 0) {
    omitted.push({ what: 'analogy-lane', why: 'empty-query-features' });
    return { analogies, omitted };
  }

  let config = null;
  try {
    config = await loadRuntimeConfig(rootDir);
  } catch {
    config = null;
  }

  // Lane 1 — memory `procedure` records.
  const memory = await loadProcedureCandidates(rootDir, config);
  if (memory.why) {
    omitted.push({ what: 'analogy-lane', why: memory.why });
  }
  for (const record of memory.records ?? []) {
    const features = fingerprintRecord(record);
    if (!features || features.length === 0) continue;
    const hit = jaccard(queryFeatures, features);
    if (!hit) continue;
    analogies.push({ kind: 'procedure', ref: record.id, ...hit });
  }

  // Lane 2 — index files/symbols (schema-guarded artifact reads).
  const [filesArtifact, symbolsArtifact] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.files),
    readArtifact(rootDir, INDEX_ARTIFACTS.symbols),
  ]);
  if (!filesArtifact && !symbolsArtifact) {
    omitted.push({ what: 'analogy-lane', why: 'index-missing' });
  }
  const symbolsByFile = new Map();
  for (const sym of symbolsArtifact?.items ?? []) {
    if (!sym?.filePath) continue;
    const list = symbolsByFile.get(sym.filePath) ?? [];
    list.push(sym);
    symbolsByFile.set(sym.filePath, list);
  }
  const codePaths = new Set();
  for (const item of filesArtifact?.items ?? []) {
    if (item?.filePath) codePaths.add(item.filePath);
  }
  for (const filePath of symbolsByFile.keys()) codePaths.add(filePath);
  for (const filePath of codePaths) {
    const features = fingerprintFile({ filePath, symbols: symbolsByFile.get(filePath) ?? [] });
    if (features.length === 0) continue;
    const hit = jaccard(queryFeatures, features);
    if (!hit) continue;
    analogies.push({ kind: 'code', ref: filePath, path: filePath, ...hit });
  }

  analogies.sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref));
  if (analogies.length === 0 && (memory.records !== null || filesArtifact || symbolsArtifact)) {
    omitted.push({ what: 'analogy-lane', why: 'no-match' });
  }
  return { analogies: analogies.slice(0, effectiveLimit), omitted };
}
