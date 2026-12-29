// The import graph and the tests map, kept so that a question about a change reads only the part the change reaches.
// Reader: native/crates/ukit-core/src/kept.rs, which also says how a stored path becomes a file.
//
// 256 parts, each a file named after the sha256 of its content, and `head.json` that names the parts of the present index.
// A new index is compared with the head file by file: only the parts that hold a file with other imports or other tests are
// written again. Parts never change once written and the head is replaced last, so a crash or a second session leaves every
// reader with one whole version. Whatever does not fit (older version, damaged part) is built again from the index.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SPAWN_SPECS, isTestPath } from './lib/impact.mjs';
import { readJson, sha256, writeAtomic } from './lib/kit.mjs';

export const GRAPH_STORE_SCHEMA = 1;
const PARTS = 256;
const KEEP_MS = 10 * 60_000; // a part no head names any more may still be read by a session that is running
const EXTS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.json', '.vue', '.svelte'];

const stem = (p) => { const e = EXTS.find((x) => p.endsWith(x)); return e ? p.slice(0, -e.length) : p; };
const partOf = (p) => crypto.createHash('sha256').update(stem(p).replace(/\/index$/, '')).digest()[0];
/** Every file a stored path can mean, in the order in which they are tried. */
export const meanings = (p) => [p, ...EXTS.map((e) => p + e), ...EXTS.map((e) => `${p}/index${e}`)];
/** The path an import asks for, as it is stored. */
export const storedPath = (base) => (base === '.' ? '' : base.replace(/\/$/, ''));

// What one file contributes. b: paths both the impact op and the planner follow; a: only the impact op; j: only the planner; p: names
// that are no path; m, t: the tests map lists it as a source, with these tests; x: an import only known at run time; s: starts a process.
function rowsOf(index) {
  const rows = new Map(); const row = (f) => { let r = rows.get(f); if (!r) rows.set(f, r = { k: 0, i: 0, b: new Set(), a: new Set(), j: new Set(), p: new Set(), m: 0, t: new Set(), x: 0, s: 0 }); return r; };
  for (const f of index.files) row(f.filePath).k = 1;
  for (const e of index.imports) {
    if (typeof e.to !== 'string') continue;
    const r = row(e.from); r.i = 1;
    if (SPAWN_SPECS.has(e.to) && isTestPath(e.from)) r.s = 1;
    const relative = e.to.startsWith('.'); const fixed = e.to !== '' && !e.to.includes('${') && !e.to.includes('*') && !e.dynamic && e.kind !== 'dynamic';
    if (!fixed) r.x = 1;
    if (!relative && !e.to.startsWith('/')) { if (fixed) r.p.add(e.to); continue; }
    const base = path.posix.normalize(relative ? path.posix.join(path.posix.dirname(e.from), e.to) : `./${e.to.replace(/^\/+/, '')}`); const at = storedPath(base);
    const impact = fixed && base !== '..' && !base.startsWith('../'); const planner = relative && !/^\.\.(?=$|[\\/])/.test(base);
    if (impact && planner) r.b.add(at); else if (impact) r.a.add(at); else if (planner) r.j.add(at);
  }
  for (const m of index.testsMap ?? []) { const r = row(m.sourceFile); r.m = 1; for (const t of m.tests ?? []) r.t.add(t); }
  for (const [f, r] of rows) rows.set(f, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Set ? [...v].sort() : v]).filter(([, v]) => (Array.isArray(v) ? v.length : v))));
  return rows;
}
const OWNED = [['b', 'b'], ['a', 'i'], ['j', 'j'], ['p', 'n']]; // list of a row -> kind of the entry that names its owner
const asksFor = (row) => OWNED.flatMap(([list, kind]) => (row?.[list] ?? []).map((p) => [`${kind}:${p}`, p]));

const partFile = (dir, name) => path.join(dir, `${name}.json`);
function readPart(dir, name) { // throws unless it is exactly what its name says
  if (!name) return {};
  const bytes = fs.readFileSync(partFile(dir, name)); if (sha256(bytes) !== name) throw new Error('damaged part');
  return JSON.parse(bytes);
}
function sweep(dir, ...heads) {
  const named = new Set(heads.flatMap((h) => h?.shards ?? [])); const old = Date.now() - KEEP_MS;
  for (const n of fs.readdirSync(dir)) {
    if (n === 'head.json' || named.has(n.replace(/\.json$/, ''))) continue;
    try { if (fs.statSync(path.join(dir, n)).mtimeMs < old) fs.unlinkSync(path.join(dir, n)); } catch { /* somebody else did */ }
  }
}
const headValid = (h) => h?.schema === GRAPH_STORE_SCHEMA && Array.isArray(h.shards) && h.shards.length === PARTS && h.shards.every((s) => s === '' || /^[0-9a-f]{64}$/.test(s)) && h.files && typeof h.files === 'object' && Array.isArray(h.dynamic) && Array.isArray(h.spawn);

/** A reader found a part missing or damaged: the next call builds everything again. */
export const dropGraph = (dir) => { try { fs.unlinkSync(path.join(dir, 'head.json')); } catch { /* there is none */ } };

/**
 * The kept graph of this index, brought up to date: { dir, shards, dynamic, spawn, wrote, files }. `wrote` is the number of parts
 * written and `files` that of the files whose entries moved. `rebuild` starts again from nothing. Throws when `dir` cannot be written.
 */
export function keepGraph(dir, index, { rebuild = false } = {}) {
  const file = path.join(dir, 'head.json'); const digests = index.meta?.artifactDigests ?? {};
  const from = digests['imports.json'] && digests['tests-map.json'] ? sha256(JSON.stringify([index.meta.schemaVersion, digests['imports.json'], digests['tests-map.json'], sha256(index.files.map((f) => f.filePath).join('\n'))])) : null;
  const stored = rebuild ? null : readJson(file); const head = headValid(stored) ? stored : null;
  const give = (h, wrote, files) => ({ dir, shards: h.shards, dynamic: h.dynamic, spawn: h.spawn, wrote, files });
  if (head && from && head.from === from) return give(head, 0, 0);

  const rows = rowsOf(index); const known = Object.fromEntries([...rows].map(([f, r]) => [f, sha256(JSON.stringify(r)).slice(0, 20)]));
  const moved = [...new Set([...Object.keys(known), ...Object.keys(head?.files ?? {})])].filter((f) => known[f] !== head?.files[f]);
  const open = new Map(); const shards = head ? [...head.shards] : Array(PARTS).fill('');
  try {
    const part = (p) => { const n = partOf(p); if (!open.has(n)) open.set(n, new Map(Object.entries(readPart(dir, shards[n])))); return open.get(n); };
    for (const f of moved) {
      const before = part(f).get(`f:${f}`); if (head?.files[f] && !before) throw new Error('a file of the head is in no part');
      const now = rows.get(f); if (now) part(f).set(`f:${f}`, now); else part(f).delete(`f:${f}`);
      const asked = new Map(asksFor(now)); const had = new Map(asksFor(before));
      for (const [key, p] of had) if (!asked.has(key)) { const left = (part(p).get(key)?.o ?? []).filter((x) => x !== f); if (left.length) part(p).set(key, { o: left }); else part(p).delete(key); }
      for (const [key, p] of asked) if (!had.has(key)) part(p).set(key, { o: [...new Set([...(part(p).get(key)?.o ?? []), f])].sort() });
    }
  } catch (e) { if (head) return keepGraph(dir, index, { rebuild: true }); throw e; }

  fs.mkdirSync(dir, { recursive: true }); let wrote = 0;
  for (const [n, entries] of open) {
    const text = entries.size ? JSON.stringify(Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1)))) : ''; const name = text && sha256(text);
    if (name === shards[n]) continue;
    if (name && (!head || !fs.existsSync(partFile(dir, name)))) writeAtomic(partFile(dir, name), text);
    else if (name) { const now = new Date(); fs.utimesSync(partFile(dir, name), now, now); } // no sweep takes it before the head names it
    shards[n] = name; wrote += 1;
  }
  const own = (flag) => [...rows].filter(([, r]) => r[flag]).map(([f]) => f).sort();
  const next = { schema: GRAPH_STORE_SCHEMA, from, shards, dynamic: own('x'), spawn: own('s'), files: known };
  writeAtomic(file, JSON.stringify(next)); sweep(dir, head, next);
  return give(next, wrote, moved.length);
}
