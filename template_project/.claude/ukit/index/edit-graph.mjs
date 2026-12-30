// Edit graph: compact per-file mirror/test/import edges, written next to the other
// index artifacts so an edit hook can read ONE small file instead of imports.json.
// Measured 218 ms graph step per one-file refresh on this repo; a per-file token cache was tried and gave no measurable total gain.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

export const EDIT_GRAPH_FILE = 'edit-graph.json';
const SCHEMA = 1;
const CAP = 5;
const TOGETHER = 3;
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

const hasMentionStem = (stem) => !GENERIC.has(stem) && stem.length >= 5;

// Map<stem, {testPath: count}> for the given stems; tokens: Map<testPath, Map<token,count>>.
function mentionsByStem(stems, tokens) {
  const wanted = new Set(stems);
  const out = new Map();
  for (const [t, m] of tokens) {
    for (const stem of m.size < wanted.size ? m.keys() : wanted) {
      if (!wanted.has(stem) || !m.has(stem)) continue;
      if (!out.has(stem)) out.set(stem, {});
      out.get(stem)[t] = m.get(stem);
    }
  }
  return out;
}

// {testPath: count} for a non-generic source stem.
export function mentionCountsFor(source, tokens) {
  const stem = stemOf(norm(source));
  return (hasMentionStem(stem) && mentionsByStem([stem], tokens).get(stem)) || {};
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

// Tiers (lower = earlier). coTests: [{path, count}] test files committed together
// with the source. A name/import edge that history confirms is the strongest signal,
// a repeated co-change alone comes next, then the name edges the history never saw.
export const STRONG_CO = 3;
// Grid-picked on the replay: a name edge alone outranks a weak (count 2) co-change.
export const TIER_ORDER = ['both', 'strong', 'name', 'weak'];
export function rankTestsForSource({ source, stemMatches = [], importingTests = [], mentionCounts = {}, coTests = [] } = {}, tuning = {}) {
  const strongCo = tuning.strongCo ?? STRONG_CO;
  const order = tuning.order ?? TIER_ORDER;
  const base = path.posix.basename(norm(source), path.posix.extname(norm(source))).toLowerCase();
  const generic = GENERIC.has(base) || base.length < 5;
  const count = (t) => Number((mentionCounts instanceof Map ? mentionCounts.get(t) : mentionCounts?.[t]) ?? 0);
  const co = new Map((coTests ?? []).map((c) => [c.path, Number(c.count) || 0]));
  const name = new Map(); // test -> best name tier: 0 stem, 1 import, 2 mention
  const add = (t, tier) => { if (!name.has(t) || name.get(t) > tier) name.set(t, tier); };
  for (const t of stemMatches) add(t, 0);
  for (const t of importingTests) add(t, 1);
  if (!generic) {
    const names = mentionCounts instanceof Map ? [...mentionCounts.keys()] : Object.keys(mentionCounts ?? {});
    for (const t of names) if (count(t) > 0) add(t, 2);
  }
  const klass = (t) => {
    const n = name.get(t);
    const c = co.get(t) ?? 0;
    if (n === undefined) return c >= strongCo ? 'strong' : 'weak'; // co-change only
    return c > 0 ? 'both' : 'name'; // name edge confirmed by history / name edge alone
  };
  const tierOf = (t) => order.indexOf(klass(t)) * 4 + (name.get(t) ?? 0);
  return [...new Set([...name.keys(), ...co.keys()])]
    .sort((a, b) => tierOf(a) - tierOf(b) || (co.get(b) ?? 0) - (co.get(a) ?? 0) || count(b) - count(a) || cmp(a, b));
}

// Co-change model: how often two files were committed together. Commits touching
// more than MAX_COMMIT_FILES files (merge/squash/format noise) add no pairs but
// still count toward a file's own commit total. add/remove keep a sliding window
// cheap, which is how the history bench mines "strictly before this commit".
export const CO_MAX_COMMITS = 500;
export const CO_MAX_COMMIT_FILES = 50;
export const CO_MIN_COUNT = 2;

export function createCoChange({ maxCommitFiles = CO_MAX_COMMIT_FILES } = {}) {
  const peers = new Map(); // file -> Map(other -> count)
  const commits = new Map(); // file -> number of commits touching it
  const bump = (map, key, d) => {
    const n = (map.get(key) ?? 0) + d;
    if (n > 0) map.set(key, n); else map.delete(key);
  };
  const apply = (files, d_) => {
    const set = [...new Set((files ?? []).map(norm).filter(Boolean))];
    for (const f of set) bump(commits, f, d_);
    if (set.length < 2 || set.length > maxCommitFiles) return;
    for (const a of set) {
      if (!peers.has(a)) peers.set(a, new Map());
      for (const b of set) if (a !== b) bump(peers.get(a), b, d_);
      if (!peers.get(a).size) peers.delete(a);
    }
  };
  return {
    add: (files) => apply(files, 1),
    remove: (files) => apply(files, -1),
    commitsOf: (file) => commits.get(norm(file)) ?? 0,
    // [{path, count, confidence}] strongest first (count desc, confidence desc, path asc).
    peersOf(file, { minCount = CO_MIN_COUNT } = {}) {
      const f = norm(file);
      const total = commits.get(f) ?? 0;
      const out = [];
      for (const [p, count] of peers.get(f) ?? []) if (count >= minCount) out.push({ path: p, count, confidence: count / total });
      return out.sort((x, y) => y.count - x.count || y.confidence - x.confidence || cmp(x.path, y.path));
    },
  };
}

// Co-changed peers of `source` that still exist, split into test files and the rest.
// Shared by the graph build and the history bench so both score the same evidence.
export function coChangeFor(model, source, { exists = () => true, minCount = CO_MIN_COUNT } = {}) {
  const tests = [];
  const files = [];
  const src = norm(source);
  for (const peer of model?.peersOf(src, { minCount }) ?? []) {
    if (peer.path === src || !exists(peer.path)) continue;
    (isTestSource(peer.path) ? tests : isTestPath(peer.path) ? [] : files).push(peer);
  }
  return { tests, files };
}

// "@@<sha>" header lines followed by the commit's file names (git log --name-only).
export function parseCoChangeLog(out) {
  const list = [];
  let cur = null;
  for (const line of String(out ?? '').split('\n')) {
    if (line.startsWith('@@')) {
      const sha = line.slice(2).trim();
      cur = /^[0-9a-f]{40}$/i.test(sha) ? { sha: sha.toLowerCase(), files: [] } : null;
      if (cur) list.push(cur);
    } else if (cur && line.trim()) {
      cur.files.push(norm(line));
    }
  }
  return list;
}

function git(rootDir, args, { signal, timeoutMs = 20_000 } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null);
    try {
      execFile('git', args, { cwd: rootDir, maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs, killSignal: 'SIGKILL', ...(signal ? { signal } : {}), windowsHide: true },
        (error, stdout) => resolve(error ? null : String(stdout)));
    } catch {
      resolve(null);
    }
  });
}

export async function gitHead(rootDir, opts = {}) {
  const sha = String(await git(rootDir, ['rev-parse', 'HEAD'], { timeoutMs: 5000, ...opts }) ?? '').trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

// Bounded history for the graph build. Graph build/refresh only, never the hook path.
// Non-git directory or any git failure -> null (graph still builds without co-change).
export async function mineCoChange(rootDir, { maxCommits = CO_MAX_COMMITS, signal, timeoutMs } = {}) {
  const root = path.resolve(rootDir ?? '.');
  const head = await gitHead(root, { signal });
  if (!head) return null;
  const log = await git(root, ['-c', 'core.quotePath=false', 'log', '--no-renames', '--name-only', '--format=@@%H', '--relative', '-n', String(maxCommits)], { signal, timeoutMs });
  if (log === null) return null;
  return { head, commits: parseCoChangeLog(log).map((c) => c.files) };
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
    const cfg = JSON.parse(String(await readFile(path.join(root, '.ukit', 'storage', 'config.json'))).replace(/^\uFEFF/, ''));
    const h = cfg?.memory?.editHints ?? {};
    return {
      mirrors: Array.isArray(h.mirrors) ? h.mirrors : [],
      ignore: Array.isArray(h.ignoreMirrors) ? h.ignoreMirrors.filter((v) => typeof v === 'string').map(norm) : [],
      coChange: h.coChange === true, // the "changed together" line only; test co-change is always mined
    };
  } catch {
    return { mirrors: [], ignore: [], coChange: false };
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
  indexDigest = null, readFile = (p) => fs.readFile(p), countMentions = null, signal = null,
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
    if (!acc.has(p)) acc.set(p, { m: [], t: [], c: [], i: new Set(), d: new Set() });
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
  const sources = [...sizes.keys()].filter((p) => !isTestPath(p) && SRC_RE.test(p)).sort(cmp);
  const stems = uniq(sources.map(stemOf)).filter(hasMentionStem);
  // `countMentions` (the native batch) runs while git answers; it may leave files out, or everything (null): those are counted here.
  const mining = mineCoChange(root, { signal });
  const tokens = (await countMentions?.(root, testPaths, stems, { maxBytes: MAX_HASH, signal })) ?? new Map();
  await pool(testPaths.filter((p) => !tokens.has(p)), 16, async (p) => {
    try { tokens.set(p, tokenCounts(await readFile(path.join(root, p)))); } catch { /* unreadable */ }
  }, signal);
  const mentions = mentionsByStem(stems, tokens);
  const byStem = new Map();
  for (const t of testPaths) byStem.set(stemOf(t), [...(byStem.get(stemOf(t)) ?? []), t]);
  // Co-change from bounded git history (async, abortable; null outside git or on any
  // git failure, in which case the graph is the name/import graph only).
  const mined = await mining;
  if (signal?.aborted) throw new Error('edit-graph build aborted');
  const model = createCoChange();
  for (const files of mined?.commits ?? []) model.add(files);
  // A test that imports a namesake of a source from another folder (packages/b/src/format.js) and not the source
  // itself names that namesake, not this source: its name and mentions are no edge to this one.
  const testsANamesake = (t, src) => {
    const d = acc.get(t)?.d;
    if (!d?.size || d.has(src)) return false;
    const stem = stemOf(src);
    for (const p of d) if (!isTestPath(p) && stemOf(p) === stem) return true;
    return false;
  };
  for (const src of sources) {
    const co = coChangeFor(model, src, { exists: (p) => sizes.has(p) });
    const mentioned = mentions.get(stemOf(src)) ?? {};
    const ranked = rankTestsForSource({
      source: src,
      stemMatches: (byStem.get(stemOf(src)) ?? []).filter((t) => !testsANamesake(t, src)),
      importingTests: [...(acc.get(src)?.i ?? [])].filter(isTestPath),
      mentionCounts: Object.fromEntries((mentioned instanceof Map ? [...mentioned] : Object.entries(mentioned)).filter(([t]) => !testsANamesake(t, src))),
      coTests: co.tests,
    }).slice(0, CAP);
    if (ranked.length) slot(src).t = ranked;
    const twins = new Set((acc.get(src)?.m ?? []).map((x) => x.p));
    const together = co.files.filter((x) => !twins.has(x.path) && !ignored.has(x.path)).slice(0, TOGETHER).map((x) => ({ p: x.path, n: x.count }));
    if (hints.coChange && together.length) slot(src).c = together;
  }

  const out = {};
  for (const p of [...acc.keys()].sort(cmp)) {
    const s = acc.get(p);
    const m = s.m.sort((x, y) => cmp(x.p, y.p) || cmp(x.k, y.k)).slice(0, CAP);
    const entry = { m, t: s.t, i: cap([...s.i]), d: cap([...s.d]) };
    if (s.c.length) entry.c = s.c;
    if (m.length || entry.t.length || entry.i.length || entry.d.length || s.c.length) out[p] = entry;
  }
  // head: the commit the co-change evidence was mined at; a moved HEAD triggers a rebuild.
  return { schemaVersion: SCHEMA, generatedAt: new Date().toISOString(), indexDigest, head: mined?.head ?? null, files: out };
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
    together: (Array.isArray(e?.c) ? e.c : []).filter((x) => typeof x?.p === 'string').map((x) => ({ path: x.p, count: Number(x.n) || 0 })),
  };
}

// Index-build entry: rebuild only when the artifact is missing or its digest is
// stale. Never throws, so a graph failure cannot fail the index build.
// `inputs` may be a function so the (costly) import resolution runs only on rebuild.
export async function ensureEditGraph({ rootDir, indexDigest, inputs, signal } = {}) {
  try {
    const previousGraph = await loadEditGraph(rootDir);
    const head = await gitHead(path.resolve(rootDir), { signal });
    if (previousGraph && indexDigest && previousGraph.indexDigest === indexDigest && (previousGraph.head ?? null) === head) return previousGraph;
    const graph = await buildEditGraph({ rootDir, indexDigest, previousGraph, signal, ...(typeof inputs === 'function' ? await inputs() : inputs) });
    await writeEditGraph(rootDir, graph);
    return graph;
  } catch {
    return null;
  }
}
