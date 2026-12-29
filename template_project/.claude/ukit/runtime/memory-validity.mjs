// memory-validity.mjs (3.5.3) - source anchors for memory items. A note that names
// an existing file is anchored to that file's state (sha1 + size + mtime, plus the
// git commit when known) in the sidecar .ukit/storage/memory/v2/anchors.json, so
// docs/MEMORY.md and records are never rewritten. Standalone ESM, async fs only.
// Reads (withValidity) are hook-safe; capture is CLI/write-time only.
// Env switches (read per call; unset = on):
//   UKIT_MEMORY_VALIDITY=0            kill switch: no anchors, no marker, no rank change.
//   UKIT_MEMORY_VALIDITY_RANK=<mode>  measurement knob read by demoteByValidity in
//     memory-recall.mjs: `mild[:<weight>]` (default), `label` (marker only), `hard`
//     (changed below valid; measured worse, 36/38 vs 37/38). Unknown values mean mild.
//     Not a user setting: used by scripts/bench/memory-gold-validity.mjs and tests.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { withAsyncLock } from './async-lock.mjs';
import { STALE_MARKER, validityRank } from './memory-recall.mjs';

export { STALE_MARKER, validityRank };
const MAX_FILES = 6;
const MAX_HASH_BYTES = 2 * 1024 * 1024;
const MAX_STORE_BYTES = 1024 * 1024;
// Read limit is wider than the write limit so a store an older version let grow
// past the write limit is trimmed on the next save instead of being discarded.
const MAX_LOAD_BYTES = 8 * MAX_STORE_BYTES;
const LOCK_WAIT_MS = 5000;
const MAX_ENTRIES = 2000;
const KNOWN_ROOTS = new Set(['src', 'tests', 'test', 'docs', 'scripts', 'lib', 'app', 'template_project', 'packages', 'bin']);
const EXT_RE = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;

export function normalizePath(raw, { needSlash = true } = {}) {
  let t = String(raw ?? '').trim().replace(/`/g, '').replace(/\\/g, '/');
  t = t.replace(/^(\.\/)+/, '').replace(/:\d+(?::\d+)?$/, '').replace(/[.,;:!?)\]}>"'*]+$/, '').replace(/^[("'[{<]+/, '');
  t = t.replace(/:\d+(?::\d+)?$/, '');
  if (!t || t.includes('://') || t.startsWith('/') || /^[A-Za-z]:/.test(t) || t.startsWith('~')) return null;
  const segs = t.split('/');
  if (segs.some((s) => s === '..' || s === '')) {
    if (!(t.endsWith('/') && segs.slice(0, -1).every((s) => s && s !== '..'))) return null;
    segs.pop();
  }
  const clean = segs.join('/');
  const last = segs[segs.length - 1];
  if (EXT_RE.test(last) && last.length > 2) return needSlash && segs.length < 2 ? null : clean;
  if (segs.length >= 2 && (t.endsWith('/') || KNOWN_ROOTS.has(segs[0]))) return clean;
  return null;
}

export const isFilePath = (p) => EXT_RE.test(String(p).split('/').pop());

export function extractAnchors(doc) {
  const out = new Set();
  for (const tok of String(doc?.text ?? '').split(/\s+/)) {
    const hit = /[/\\]/.test(tok) ? normalizePath(tok) : null;
    if (hit) out.add(hit);
  }
  for (const ev of Array.isArray(doc?.evidence) ? doc.evidence : []) {
    if (typeof ev === 'string') { const p = normalizePath(ev, { needSlash: false }); if (p) out.add(p); continue; }
    if (ev?.kind && ev.kind !== 'file') continue;
    const p = normalizePath(ev?.locator, { needSlash: false });
    if (p) out.add(p);
  }
  return [...out].sort();
}

// Episodes and exec-ledger stubs describe a session, not a claim about a file.
const anchorable = (doc) => doc && doc.type !== 'episode' && doc.provenance !== 'exec-ledger';

// Stable identity: records by id, markdown bullets by path + text hash (a line
// shift keeps the anchor; an edited bullet is a new, unanchored item).
export function anchorKey(doc) {
  if (doc?.type === 'markdown') {
    const rel = String(doc.provenance ?? '').replace(/:\d+$/, '');
    return `md:${rel}:${crypto.createHash('sha1').update(String(doc.text ?? '')).digest('hex').slice(0, 12)}`;
  }
  return `rec:${String(doc?.id ?? '').replace(/^record:/, '')}`;
}

const storePath = (root) => path.join(root, '.ukit', 'storage', 'memory', 'v2', 'anchors.json');

export async function loadAnchors(root) {
  try {
    const file = storePath(root);
    const st = await fsp.stat(file);
    if (!st.isFile() || st.size > MAX_LOAD_BYTES) return { version: 1, anchors: {} };
    const doc = JSON.parse(await fsp.readFile(file, 'utf8'));
    return { version: 1, anchors: doc && typeof doc.anchors === 'object' && doc.anchors ? doc.anchors : {} };
  } catch {
    return { version: 1, anchors: {} };
  }
}

// Oldest entries go first, until both the entry cap and the byte limit hold. The ones just
// captured go last, whatever date a stored entry claims: they are dropped only when one
// capture is over the limits by itself.
function trimAnchors(anchors, keep) {
  const sizeOf = (k) => Buffer.byteLength(JSON.stringify({ [k]: anchors[k] }));
  const keys = Object.keys(anchors).sort((a, b) => (anchors[a]?.at ?? 0) - (anchors[b]?.at ?? 0));
  let bytes = keys.reduce((sum, k) => sum + sizeOf(k), 64);
  let count = keys.length;
  for (const k of [...keys.filter((key) => !keep.has(key)), ...keys.filter((key) => keep.has(key))]) {
    if (count <= MAX_ENTRIES && bytes <= MAX_STORE_BYTES) break;
    bytes -= sizeOf(k);
    count -= 1;
    delete anchors[k];
  }
}

async function saveAnchors(root, store, keep) {
  trimAnchors(store.anchors, keep);
  const file = storePath(root);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, `${JSON.stringify(store)}\n`, 'utf8');
    await fsp.rename(tmp, file);
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {}); // a half-written copy (full disk) must not pile up
    throw error;
  }
}

// Two writers (parallel sessions, parallel `memory v2 add`) must not overwrite
// each other: re-read and merge under the lock. Returns the lock outcome; its value is the
// set of keys the saved store holds (a capture over the limits does not keep them all).
async function mergeAnchors(root, entries) {
  await fsp.mkdir(path.dirname(storePath(root)), { recursive: true });
  const outcome = await withAsyncLock(storePath(root), { deadlineMs: LOCK_WAIT_MS }, async () => {
    const store = await loadAnchors(root);
    Object.assign(store.anchors, entries);
    await saveAnchors(root, store, new Set(Object.keys(entries)));
    return new Set(Object.keys(store.anchors));
  });
  return outcome;
}

async function fileState(root, rel) {
  const st = await fsp.stat(path.resolve(root, rel));
  if (!st.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
  const sha1 = st.size <= MAX_HASH_BYTES
    ? crypto.createHash('sha1').update(await fsp.readFile(path.resolve(root, rel))).digest('hex') : null;
  return { sha1, size: st.size, mtimeMs: st.mtimeMs };
}

function headCommit(root) {
  return new Promise((resolve) => {
    try {
      execFile('git', ['rev-parse', 'HEAD'], { cwd: root, timeout: 1500 }, (err, out) => {
        const sha = String(out ?? '').trim();
        resolve(!err && /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null);
      });
    } catch { resolve(null); }
  });
}

async function buildEntry(root, doc, commit) {
  const files = {};
  for (const rel of extractAnchors(doc).filter(isFilePath).slice(0, MAX_FILES)) {
    try { files[rel] = await fileState(root, rel); } catch { /* names a path that does not exist: not anchored */ }
  }
  return Object.keys(files).length ? { at: Date.now(), commit: commit ?? null, files } : null;
}

// 'valid' | 'changed' | 'missing'. A deleted file outranks a changed one.
// `memo` is per withValidity call: each distinct file is stat-ed / hashed once
// however many notes name it.
const memoStat = (root, rel, memo) => {
  if (!memo.stat.has(rel)) {
    memo.stat.set(rel, fsp.stat(path.resolve(root, rel)).then((st) => ({ st }), (err) => ({ err })));
  }
  return memo.stat.get(rel);
};
const memoSha1 = (root, rel, memo) => {
  // The caller already stat-ed (and size-matched) the file: only read it here.
  if (!memo.sha1.has(rel)) {
    memo.sha1.set(rel, fsp.readFile(path.resolve(root, rel))
      .then((buf) => crypto.createHash('sha1').update(buf).digest('hex'), () => undefined));
  }
  return memo.sha1.get(rel);
};

async function evaluateEntry(root, entry, memo = { stat: new Map(), sha1: new Map() }) {
  let changed = false;
  for (const [rel, was] of Object.entries(entry?.files ?? {}).slice(0, MAX_FILES)) {
    if (!was || typeof was !== 'object') continue; // corrupt file state: cannot prove a change
    const { st, err } = await memoStat(root, rel, memo);
    if (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return 'missing';
      continue;
    }
    if (!st.isFile()) return 'missing';
    if (st.size === was.size && st.mtimeMs === was.mtimeMs) continue;
    // A different size already proves a different content: no read, no hash.
    if (!was.sha1 || st.size !== was.size) { changed = true; continue; }
    const sha1 = await memoSha1(root, rel, memo);
    if (sha1 !== undefined && sha1 !== was.sha1) changed = true; // unreadable (undefined): do not claim a change
  }
  return changed ? 'changed' : 'valid';
}

const FILE_WORK_CONCURRENCY = 4;

async function mapLimited(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Observations (3.5.4) are backed by episodes (meta.evidence.episodes), not a file:
// labelled with the live evidence count; with every evidence episode gone they are
// marked validity 'missing' (STALE_MARKER, ranked last) - the same mechanism.
const OBS_MAX_BYTES = 8 * 1024 * 1024;
const readJsonSmall = async (file) => {
  try {
    const st = await fsp.stat(file);
    return st.isFile() && st.size <= OBS_MAX_BYTES ? JSON.parse(await fsp.readFile(file, 'utf8')) : undefined;
  } catch (error) { return error?.code === 'ENOENT' ? null : undefined; } // null: no file; undefined: not read
};
async function annotateObservations(root, docs) {
  if (!docs.some((d) => d?.type === 'observation')) return docs;
  const dir = path.join(root, '.ukit', 'storage', 'memory', 'v2');
  const [store, archive] = await Promise.all([readJsonSmall(path.join(dir, 'records.json')), readJsonSmall(path.join(dir, 'episodes-archive.json'))]);
  // A store too large (or unreadable) to check proves nothing about the episodes: no label.
  if (store === undefined || archive === undefined) return docs;
  const all = [...(Array.isArray(store?.records) ? store.records : []), ...(Array.isArray(archive?.records) ? archive.records : [])];
  const known = new Set(all.filter((r) => r?.type === 'episode').map((r) => r.id));
  const byId = new Map(all.map((r) => [r?.id, r]));
  return docs.map((doc) => {
    if (doc?.type !== 'observation') return doc;
    const rec = byId.get(String(doc.id ?? '').replace(/^record:/, ''));
    const ids = rec?.meta?.evidence?.episodes ?? doc.meta?.evidence?.episodes;
    const live = Array.isArray(ids) ? ids.filter((id) => known.has(id)).length : 0;
    const label = ` (observation, seen in ${live} episode${live === 1 ? '' : 's'})`;
    return { ...doc, text: `${doc.text ?? ''}${label}`, ...(live === 0 ? { validity: 'missing' } : {}) };
  });
}

// Adds `validity: 'changed'|'missing'` to docs whose anchored source moved on;
// every other doc is returned untouched (same object). `capture` also anchors
// docs that have no anchor yet (CLI/write time only, never inside a hook).
export async function withValidity(root, docs, { capture = false } = {}) {
  const list = Array.isArray(docs) ? docs : [];
  if (!root || process.env.UKIT_MEMORY_VALIDITY === '0') return list;
  try {
    const store = await loadAnchors(root);
    const captured = {};
    let commit;
    const memo = { stat: new Map(), sha1: new Map() };
    const out = await mapLimited(list, FILE_WORK_CONCURRENCY, async (doc) => {
      if (!anchorable(doc)) return doc;
      const key = anchorKey(doc);
      const entry = store.anchors[key];
      if (entry) {
        const verdict = await evaluateEntry(root, entry, memo);
        return verdict === 'valid' ? doc : { ...doc, validity: verdict };
      }
      if (capture && extractAnchors(doc).some(isFilePath)) {
        commit ??= headCommit(root);
        const built = await buildEntry(root, doc, await commit);
        if (built) captured[key] = built;
      }
      return doc;
    });
    if (Object.keys(captured).length > 0) await mergeAnchors(root, captured);
    return await annotateObservations(root, out);
  } catch {
    return list;
  }
}

// Write-time / `ukit memory v2 confirm`: (re)anchor docs to the files' state now.
// Returns how many are anchored in the saved store, or null when another writer held the store.
export async function captureAnchors(root, docs) {
  try {
    if (!root || process.env.UKIT_MEMORY_VALIDITY === '0') return 0;
    // No git spawn / store read unless a doc actually names a file.
    const todo = (Array.isArray(docs) ? docs : []).filter((d) => anchorable(d) && extractAnchors(d).some(isFilePath));
    if (todo.length === 0) return 0;
    const captured = {};
    const commit = await headCommit(root);
    const keys = [];
    for (const doc of todo) {
      const built = await buildEntry(root, doc, commit);
      if (!built) continue;
      captured[anchorKey(doc)] = built;
      keys.push(anchorKey(doc));
    }
    if (keys.length === 0) return 0;
    const outcome = await mergeAnchors(root, captured);
    if (outcome?.ok !== true) return outcome?.reason === 'busy' ? null : 0;
    return keys.filter((key) => outcome.value.has(key)).length;
  } catch {
    return 0;
  }
}

export const staleSuffix = (doc) => (doc?.validity ? ` ${STALE_MARKER}` : '');
