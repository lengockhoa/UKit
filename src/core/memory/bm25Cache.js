// Persisted per-document BM25 forward index (V5-17): term frequencies and
// length for every recall document, stored at <memoryRoot>/bm25-index.json and
// keyed by doc id + content hash. rankDocs() still computes IDF/df over the
// eligible set, so rankings are identical to a full rebuild; only the costly
// tokenize+stem pass is skipped for unchanged documents. Entries are refreshed
// lazily (hash mismatch) and pruned when their doc disappears. A tokenizer or
// engine change flips the header fingerprint and drops the whole file.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { buildRuntimePaths } from '../runtimePaths.js';
import { RECALL_ENGINE_VERSION, docTermStats, tokenize } from './recallEngine.js';

const INDEX_FILE = 'bm25-index.json';
const FORMAT = 2;
const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');
// Changes whenever tokenize/stem/stopwords change behaviour, without a manual bump.
const FINGERPRINT = sha1(`${FORMAT}|${RECALL_ENGINE_VERSION}|${
  tokenize('Implementations of memoryRecall: bm25-index.js, running ordered fixes', { camel: true }).join(',')}`);

export const docHash = (doc) => sha1(`${doc.type ?? ''}|${doc.provenance === 'exec-ledger' ? 1 : 0}|${doc.text ?? ''}`);

export function bm25IndexPath(projectRoot) {
  return path.join(buildRuntimePaths(projectRoot).memoryRoot, INDEX_FILE);
}

// An entry keeps its terms as one string (` a a b `, a term repeated as often as it occurs;
// terms never contain white space). The ranking reads a handful of terms per document, so a
// lookup in the string replaces parsing and copying every term of every document.
const packTerms = (tf) => {
  let out = ' ';
  for (const [term, count] of tf) for (let i = 0; i < count; i += 1) out += `${term} `;
  return out;
};
const termView = (terms) => ({
  has: (term) => terms.includes(` ${term} `),
  get: (term) => {
    const needle = ` ${term} `;
    let count = 0;
    for (let at = terms.indexOf(needle); at !== -1; at = terms.indexOf(needle, at + needle.length - 1)) count += 1;
    return count || undefined;
  },
  keys: () => new Set(terms.split(' ').filter(Boolean)).keys(),
  // [term, 1] for every occurrence of a term beyond ASCII, the only ones that can be
  // read without their accents. Most documents have none and are not split at all.
  accented: () => (/[^\x00-\x7f]/.test(terms)
    ? terms.split(' ').filter((term) => /[^\x00-\x7f]/.test(term)).map((term) => [term, 1])
    : []),
});

async function readEntries(file) {
  try {
    const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (parsed?.fingerprint === FINGERPRINT && parsed.entries && typeof parsed.entries === 'object') return parsed.entries;
  } catch { /* missing/corrupt -> rebuild lazily */ }
  return {};
}

// loadBm25Cache(projectRoot) -> {statsOf, flush, stats}
// statsOf(doc) serves the stored entry when id + content hash match, else
// computes and remembers it; flush() writes only when something changed and
// prunes ids that are no longer live.
export async function loadBm25Cache(projectRoot) {
  const file = bm25IndexPath(projectRoot);
  const stored = new Map(Object.entries(await readEntries(file)));
  const used = new Map();
  let dirty = false;
  let reused = 0;
  let built = 0;

  const statsOf = (doc) => {
    if (doc?.id == null) return null;
    const hash = docHash(doc);
    let entry = stored.get(doc.id);
    if (entry?.h === hash) {
      reused += 1;
    } else {
      const fresh = docTermStats(doc);
      entry = { h: hash, len: fresh.length, terms: packTerms(fresh.tf) };
      stored.set(doc.id, entry);
      dirty = true;
      built += 1;
    }
    used.set(doc.id, entry);
    return { tf: termView(entry.terms), length: entry.len };
  };

  // Entries survive while their doc is live (`liveIds`), even when this call's
  // scope did not rank it; vanished docs are pruned.
  async function flush(liveIds) {
    for (const id of [...stored.keys()]) {
      if (!used.has(id) && liveIds?.has(id)) used.set(id, stored.get(id));
    }
    if (used.size !== stored.size) dirty = true;
    if (!dirty || used.size === 0) return false;
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(tmp, JSON.stringify({ fingerprint: FINGERPRINT, entries: Object.fromEntries(used) }));
      await fsp.rename(tmp, file);
      dirty = false;
      return true;
    } catch {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      return false; // best-effort: recall never depends on the cache
    }
  }

  return { statsOf, flush, stats: () => ({ reused, built }) };
}
