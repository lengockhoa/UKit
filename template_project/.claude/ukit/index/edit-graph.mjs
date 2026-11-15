// Edit graph: compact per-file mirror/test/import edges, written next to the other
// index artifacts so an edit hook can read ONE small file instead of imports.json.
// Measured 218 ms graph step per one-file refresh on this repo; a per-file token cache was tried and gave no measurable total gain.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const EDIT_GRAPH_FILE = 'edit-graph.json';
const SCHEMA = 1;
const CAP = 5;
const MIN_TWIN = 200;
const MAX_HASH = 512 * 1024;
const MAX_LOAD = 2 * 1024 * 1024;
const CODE_EXT = new Set('js mjs cjs ts tsx jsx vue sh py go java cs php rb rs json yaml yml'.split(' '));
const GENERIC = new Set('index main utils types config constants helpers'.split(' '));

const norm = (p) => String(p ?? '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '');
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const extOf = (p) => path.posix.extname(p).slice(1).toLowerCase();
const uniq = (list) => [...new Set(list)];
const cap = (list) => uniq(list).sort(cmp).slice(0, CAP);
const pairKey = (a, b) => (a < b ? `${a}\0${b}` : `${b}\0${a}`);

// Real test file: test-looking path, never under fixtures/mocks.
export function isTestPath(p) {
  const l = norm(p).toLowerCase();
  if (/(^|\/)(fixtures|__fixtures__|__mocks__)\//.test(l)) return false;
  return /(^|\/)(__tests__|tests?|specs?)\//.test(l) || /\.(test|spec)\.[cm]?[jt]sx?$|\.(test|spec)\.vue$/.test(l);
}

const SRC_RE = /\.([cm]?[jt]sx?|vue)$/;
export const isTestSource = (p) => isTestPath(p) && SRC_RE.test(norm(p));

export function stemOf(p) {
  const base = path.posix.basename(p, path.posix.extname(p)).toLowerCase();
  if (base === 'index') return path.posix.basename(path.posix.dirname(p)).toLowerCase();
  return base.replace(/(?:\.test|\.spec)+$/, '').replace(/[-_.](test|spec)$/, '');
}

// One "mention" = a whole identifier/path-segment token equal to a source stem.
export function tokenCounts(content) {
  const m = new Map();
  for (const t of String(content).toLowerCase().match(/[a-z0-9_$][a-z0-9_$-]*/g) ?? []) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
}

// {testPath: count} for a non-generic source stem; tokens: Map<testPath, Map<token,count>>.
export function mentionCountsFor(source, tokens) {
  const stem = stemOf(norm(source));
  const out = {};
  if (GENERIC.has(stem) || stem.length < 5) return out;
  for (const [t, m] of tokens) if (m.has(stem)) out[t] = m.get(stem);
  return out;
}

export function findTwinGroups(entries) {
  const groups = new Map();
  for (const e of entries ?? []) {
    const p = norm(e?.path);
    if (!p || !e.hash || !(e.size >= MIN_TWIN)) continue;
    if (/(^|\/)(fixtures|__fixtures__)\//.test(p) || /(^|\/)docs\/archive\//.test(p)) continue;
    const key = `${e.size}:${e.hash}`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(p);
  }
  const top = (p) => (p.includes('/') ? p.split('/')[0] : '.');
  return [...groups.values()]
    .map((set) => [...set].sort(cmp))
    .filter((g) => g.length >= 2 && g.length <= 4
      && (g.some((p) => CODE_EXT.has(extOf(p))) || new Set(g.map(top)).size >= 2))
    .sort((a, b) => cmp(a[0], b[0]));
}

export function rankTestsForSource({ source, stemMatches = [], importingTests = [], mentionCounts = {} } = {}) {
  const base = path.posix.basename(norm(source), path.posix.extname(norm(source))).toLowerCase();
  const generic = GENERIC.has(base) || base.length < 5;
  const count = (t) => Number((mentionCounts instanceof Map ? mentionCounts.get(t) : mentionCounts?.[t]) ?? 0);
  const rows = new Map();
  const add = (t, tier) => { if (!rows.has(t) || rows.get(t).tier > tier) rows.set(t, { t, tier }); };
  for (const t of stemMatches) add(t, 0);
  for (const t of importingTests) add(t, 1);
  if (!generic) {
    const names = mentionCounts instanceof Map ? [...mentionCounts.keys()] : Object.keys(mentionCounts ?? {});
    for (const t of names) if (count(t) > 0) add(t, 2);
  }
  return [...rows.values()]
    .sort((a, b) => a.tier - b.tier || (a.tier === 2 ? count(b.t) - count(a.t) : 0) || cmp(a.t, b.t))
    .map((r) => r.t);
}

function cleanPair(raw) {
  const clean = (v) => {
    if (typeof v !== 'string') return null;
    const p = norm(v);
    if (!p || p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.split('/').includes('..')) return null;
    return p;
  };
  const a = clean(raw?.source);
  const b = clean(raw?.mirror);
  return a && b && a !== b ? [a, b] : null;
}

async function readHints(root, readFile) {
  try {
    const cfg = JSON.parse(String(await readFile(path.join(root, '.ukit', 'storage', 'config.json'))));
    const h = cfg?.memory?.editHints ?? {};
    return {
      mirrors: Array.isArray(h.mirrors) ? h.mirrors : [],
      ignore: Array.isArray(h.ignoreMirrors) ? h.ignoreMirrors.filter((v) => typeof v === 'string').map(norm) : [],
    };
  } catch {
    return { mirrors: [], ignore: [] };
  }
}

async function pool(items, limit, worker, signal) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !signal?.aborted) await worker(items[next++]);
  }));
}

export async function buildEditGraph({
  rootDir, files = [], imports = [], declaredMirrors = [], previousGraph = null,
  indexDigest = null, readFile = (p) => fs.readFile(p), signal = null,
} = {}) {
  const root = path.resolve(rootDir ?? '.');
  const hints = await readHints(root, readFile);
  const ignored = new Set(hints.ignore);
  const sizes = new Map();
  for (const f of files) {
    const p = norm(typeof f === 'string' ? f : f?.path ?? f?.filePath);
    if (p) sizes.set(p, Number(f?.size ?? 0));
  }

  const bySize = new Map();
  for (const [p, s] of sizes) {
    if (s < MIN_TWIN || s > MAX_HASH) continue;
    if (!bySize.has(s)) bySize.set(s, []);
    bySize.get(s).push(p);
  }
  const candidates = [...bySize.values()].filter((l) => l.length > 1).flat().sort(cmp);
  const entries = [];
  await pool(candidates, 16, async (p) => {
    try {
      entries.push({ path: p, size: sizes.get(p), hash: crypto.createHash('sha256').update(await readFile(path.join(root, p))).digest('hex') });
    } catch { /* unreadable: no twin evidence */ }
  }, signal);
  if (signal?.aborted) throw new Error('edit-graph build aborted');

  const pairs = new Map();
  const put = (a, b, k) => {
    if (a === b || !sizes.has(a) || !sizes.has(b) || ignored.has(a) || ignored.has(b)) return;
    const key = pairKey(a, b);
    if (!pairs.has(key) || k === 'declared') pairs.set(key, k);
  };
  for (const g of findTwinGroups(entries)) {
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) put(g[i], g[j], 'twin');
  }
  for (const raw of [...declaredMirrors, ...hints.mirrors]) {
    const pair = cleanPair(raw);
    if (pair) put(pair[0], pair[1], 'declared');
  }
  for (const [p, v] of Object.entries(previousGraph?.files ?? {})) {
    for (const m of Array.isArray(v?.m) ? v.m : []) {
      if ((m?.k === 'twin' || m?.k === 'drifted') && typeof m.p === 'string' && !pairs.has(pairKey(p, m.p))) put(p, m.p, 'drifted');
    }
  }

  const acc = new Map();
  const slot = (p) => {
    if (!acc.has(p)) acc.set(p, { m: [], t: [], i: new Set(), d: new Set() });
    return acc.get(p);
  };
  for (const [key, k] of pairs) {
    const [a, b] = key.split('\0');
    slot(a).m.push({ p: b, k });
    slot(b).m.push({ p: a, k });
  }
  const edges = imports instanceof Map
    ? [...imports].flatMap(([from, tos]) => [...tos].map((to) => ({ from, to })))
    : imports;
  for (const e of edges) {
    const from = norm(e?.from);
    const to = norm(e?.to);
    if (from && to && from !== to && sizes.has(from) && sizes.has(to)) {
      slot(from).d.add(to);
      slot(to).i.add(from);
    }
  }
  // Tests per source: stem match, importing tests, then whole-token mentions
  // (same evidence the history bench replays).
  const testPaths = [...sizes.keys()].filter((p) => isTestSource(p) && sizes.get(p) <= MAX_HASH).sort(cmp);
  const tokens = new Map();
  await pool(testPaths, 16, async (p) => {
    try { tokens.set(p, tokenCounts(await readFile(path.join(root, p)))); } catch { /* unreadable */ }
  }, signal);
  if (signal?.aborted) throw new Error('edit-graph build aborted');
  const byStem = new Map();
  for (const t of testPaths) byStem.set(stemOf(t), [...(byStem.get(stemOf(t)) ?? []), t]);
  for (const src of [...sizes.keys()].sort(cmp)) {
    if (isTestPath(src) || !SRC_RE.test(src)) continue;
    const ranked = rankTestsForSource({
      source: src,
      stemMatches: byStem.get(stemOf(src)) ?? [],
      importingTests: [...(acc.get(src)?.i ?? [])].filter(isTestPath),
      mentionCounts: mentionCountsFor(src, tokens),
    }).slice(0, CAP);
    if (ranked.length) slot(src).t = ranked;
  }

  const out = {};
  for (const p of [...acc.keys()].sort(cmp)) {
    const s = acc.get(p);
    const m = s.m.sort((x, y) => cmp(x.p, y.p) || cmp(x.k, y.k)).slice(0, CAP);
    const entry = { m, t: s.t, i: cap([...s.i]), d: cap([...s.d]) };
    if (m.length || entry.t.length || entry.i.length || entry.d.length) out[p] = entry;
  }
  return { schemaVersion: SCHEMA, generatedAt: new Date().toISOString(), indexDigest, files: out };
}

const graphPath = (rootDir) => path.join(path.resolve(rootDir), '.cache', 'index', EDIT_GRAPH_FILE);

export async function writeEditGraph(rootDir, graph) {
  const target = graphPath(rootDir);
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await fs.writeFile(tmp, JSON.stringify(graph));
    await fs.rename(tmp, target);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function loadEditGraph(rootDir, { signal } = {}) {
  try {
    if (signal?.aborted) return null;
    const file = graphPath(rootDir);
    if ((await fs.stat(file)).size > MAX_LOAD) return null;
    const graph = JSON.parse(await fs.readFile(file, { encoding: 'utf8', signal }));
    const ok = graph && graph.schemaVersion === SCHEMA && graph.files && typeof graph.files === 'object' && !Array.isArray(graph.files);
    return ok ? graph : null;
  } catch {
    return null;
  }
}

export function neighboursOf(graph, filePath) {
  const e = graph?.files && Object.hasOwn(graph.files, norm(filePath)) ? graph.files[norm(filePath)] : null;
  const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return {
    mirrors: (Array.isArray(e?.m) ? e.m : []).filter((x) => typeof x?.p === 'string').map((x) => ({ path: x.p, kind: x.k })),
    tests: strs(e?.t),
    importers: strs(e?.i),
    imports: strs(e?.d),
  };
}

// Index-build entry: rebuild only when the artifact is missing or its digest is
// stale. Never throws, so a graph failure cannot fail the index build.
// `inputs` may be a function so the (costly) import resolution runs only on rebuild.
export async function ensureEditGraph({ rootDir, indexDigest, inputs, signal } = {}) {
  try {
    const previousGraph = await loadEditGraph(rootDir);
    if (previousGraph && indexDigest && previousGraph.indexDigest === indexDigest) return previousGraph;
    const graph = await buildEditGraph({ rootDir, indexDigest, previousGraph, signal, ...(typeof inputs === 'function' ? await inputs() : inputs) });
    await writeEditGraph(rootDir, graph);
    return graph;
  } catch {
    return null;
  }
}
