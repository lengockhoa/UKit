// store.js — tech-intel storage under <project>/.ukit/storage/tech-intel (gitignored, 0600).
// results/ = content-addressed analysis results (evictable); envelopes/ = per-run audit (kept).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

import { buildRuntimePaths } from '../runtimePaths.js';

export const EVIDENCE_SCHEMA = 'ukit.techintel.evidence.v1';
export const DEFAULT_CACHE = Object.freeze({ maxEntries: 64, maxBytes: 256 * 1024 * 1024, ttlDays: 30 });
export const MIN_FREE_BYTES = 300 * 1024 * 1024;

export function techPaths(projectRoot) {
  const root = path.join(buildRuntimePaths(projectRoot).storageRoot, 'tech-intel');
  return {
    root,
    results: path.join(root, 'results'),
    envelopes: path.join(root, 'envelopes'),
    runs: path.join(root, 'runs'),
    tmp: path.join(root, 'tmp'),
    jobLock: path.join(root, 'job'),
  };
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function cacheKey({ inputDigests, op, params, reaVersion, profileId, schema = EVIDENCE_SCHEMA }) {
  return sha256(JSON.stringify({ i: [...inputDigests], op, p: params, v: reaVersion, f: profileId, s: schema }));
}

const SAFE_ID = /^[A-Za-z0-9_-]{6,80}$/;
export const isSafeId = (id) => typeof id === 'string' && SAFE_ID.test(id);

async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data, { mode: 0o600 });
  await fs.rename(tmp, file);
}

/** Strip target-local paths so a result is path-independent. */
export function stripLocalPath(rea) {
  const clone = JSON.parse(JSON.stringify(rea));
  if (clone?.subject) delete clone.subject.local_path;
  if (clone?.normalized_result) delete clone.normalized_result.input_path;
  return clone;
}

export async function writeResult(projectRoot, key, reaJson) {
  if (!isSafeId(key)) throw new Error('bad result key');
  const p = techPaths(projectRoot);
  const stripped = stripLocalPath(reaJson);
  const raw = stripped.raw_result;
  const body = { ...stripped, raw_result: undefined };
  const doc = { schema: 'ukit.techintel.result.v1', key, storedAt: Date.now(), result: body };
  await writeAtomic(path.join(p.results, `${key}.json`), JSON.stringify(doc));
  if (raw != null) await writeAtomic(path.join(p.results, `${key}.raw.gz`), zlib.gzipSync(JSON.stringify(raw)));
  return doc;
}

export async function readResult(projectRoot, key) {
  if (!isSafeId(key)) return null;
  const file = path.join(techPaths(projectRoot).results, `${key}.json`);
  try {
    const doc = JSON.parse(await fs.readFile(file, 'utf8'));
    const now = new Date();
    fs.utimes(file, now, now).catch(() => {}); // LRU touch
    return doc;
  } catch { return null; }
}

export async function writeEnvelope(projectRoot, envelope) {
  if (!isSafeId(envelope.evidenceId)) throw new Error('bad evidence id');
  await writeAtomic(path.join(techPaths(projectRoot).envelopes, `${envelope.evidenceId}.json`), JSON.stringify(envelope, null, 1));
  return envelope;
}

export async function readEnvelope(projectRoot, id) {
  if (!isSafeId(id)) return null;
  try { return JSON.parse(await fs.readFile(path.join(techPaths(projectRoot).envelopes, `${id}.json`), 'utf8')); } catch { return null; }
}

export async function listEnvelopes(projectRoot) {
  const dir = techPaths(projectRoot).envelopes;
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try { out.push(JSON.parse(await fs.readFile(path.join(dir, n), 'utf8'))); } catch { /* skip corrupt */ }
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

async function resultFiles(projectRoot) {
  const dir = techPaths(projectRoot).results;
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  const groups = new Map();
  for (const n of names) {
    const key = n.replace(/\.(raw\.gz|json)$/, '');
    if (key === n || n.endsWith('.tmp')) continue;
    const st = await fs.stat(path.join(dir, n)).catch(() => null);
    if (!st) continue;
    const g = groups.get(key) ?? { key, bytes: 0, mtime: 0, files: [] };
    g.bytes += st.size; g.mtime = Math.max(g.mtime, st.mtimeMs); g.files.push(path.join(dir, n));
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** LRU/TTL eviction of results only. Envelopes are never touched. */
export async function evictResults(projectRoot, limits = {}, now = Date.now()) {
  const lim = { ...DEFAULT_CACHE, ...limits };
  let groups = (await resultFiles(projectRoot)).sort((a, b) => a.mtime - b.mtime);
  const removed = [];
  const drop = async (g) => { for (const f of g.files) await fs.rm(f, { force: true }); removed.push(g.key); };
  const ttl = lim.ttlDays * 86_400_000;
  for (const g of groups) if (now - g.mtime > ttl) await drop(g);
  groups = groups.filter((g) => !removed.includes(g.key));
  let bytes = groups.reduce((s, g) => s + g.bytes, 0);
  while (groups.length > 0 && (groups.length > lim.maxEntries || bytes > lim.maxBytes)) {
    const g = groups.shift(); bytes -= g.bytes; await drop(g);
  }
  return { removed, entries: groups.length, bytes };
}

export async function cacheStatus(projectRoot) {
  const g = await resultFiles(projectRoot);
  return { entries: g.length, bytes: g.reduce((s, x) => s + x.bytes, 0) };
}

export async function clearCache(projectRoot) {
  const g = await resultFiles(projectRoot);
  for (const x of g) for (const f of x.files) await fs.rm(f, { force: true });
  return { removed: g.length };
}

export async function freeDiskBytes(dir) {
  try {
    await fs.mkdir(dir, { recursive: true });
    const s = await fs.statfs(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch { return Infinity; } // unknown => do not block
}

/** Make sure `.ukit/storage` is git-ignored in this project (report-only helper). */
export async function gitignoreCoversStorage(projectRoot) {
  try {
    const text = await fs.readFile(path.join(projectRoot, '.gitignore'), 'utf8');
    return text.split(/\r?\n/).some((l) => ['/.ukit/', '.ukit/', '/.ukit', '.ukit', '/.ukit/storage/', '.ukit/storage/'].includes(l.trim()));
  } catch { return false; }
}
