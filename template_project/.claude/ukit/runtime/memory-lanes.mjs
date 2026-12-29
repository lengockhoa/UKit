// memory-lanes.mjs (3.5.2) - attaches memory to code: path lane + graph lane.
// Standalone ESM; deterministic, no LLM, async fs only, never throws to callers.
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  demoteByValidity, dropSuperseded, fuseRanked, loadMarkdownDocs, normalizeMemorySources, rankDocs, redactRecallDocs, STALE_MARKER,
} from './memory-recall.mjs';
import { withValidity } from './memory-validity.mjs';
import { findTopicFor } from './memory-topics.mjs';
import { eligible, resolveProjectIdentityMirror } from './memory-policy.mjs';
import { resolveMemoryStage } from './memory-flags.mjs';

const MAX_CONFIG_BYTES = 2 * 1024 * 1024;
// records.json has no write limit and a long-used project passes 2 MB. A caller with no time budget
// takes 8 MB like the other memory readers. The edit hook parses inside its deadline: measured in a
// fresh process, the note arrived in most runs up to 3.6 MB and in 3 of 10 at 5.5 MB.
const MAX_STORE_BYTES = 8 * 1024 * 1024;
const MAX_BUDGETED_STORE_BYTES = 4 * 1024 * 1024;
const MAX_STAT = 8;
const LINE_CHARS = 160;
const KNOWN_ROOTS = new Set(['src', 'tests', 'test', 'docs', 'scripts', 'lib', 'app', 'template_project', 'packages', 'bin']);
const EXT_RE = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const LEGACY_STUB_RE = /^\s*Session\s+\S+?:\s*(?:writeOk|writeFail)\b/;

function normalizePath(raw, { needSlash = true } = {}) {
  let t = String(raw ?? '').trim().replace(/`/g, '').replace(/\\/g, '/');
  t = t.replace(/^(\.\/)+/, '').replace(/:\d+(?::\d+)?$/, '').replace(/[.,;:!?)\]}>"'*]+$/, '').replace(/^[("'[{<]+/, '');
  // Second pass is intentional: "a.js:12:" only exposes ":12" after the trailing ":" is stripped.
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

export function extractAnchors(doc) {
  const out = new Set();
  const text = String(doc?.text ?? '');
  for (const tok of text.split(/\s+/)) {
    const hit = /[/\\]/.test(tok) ?normalizePath(tok) : null;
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

const byId = (a, b) => String(a.id ?? '').localeCompare(String(b.id ?? ''));

// Reciprocal rank fusion (3.5.3); same signature as the 3.5.2 priority merge.
export function fuseLanes(lanes, { limit = Infinity } = {}) {
  return fuseRanked(lanes).map((e) => e.id).slice(0, limit);
}

function docEligible(doc, now) {
  if (!doc || typeof doc !== 'object') return false;
  if (doc.type === 'markdown') return true;
  if ((doc.status ?? 'active') !== 'active' || doc.superseded_by) return false;
  if (doc.valid_until != null && doc.valid_until <= now) return false;
  return !LEGACY_STUB_RE.test(String(doc.text ?? ''));
}

const paths = (list) => (Array.isArray(list) ? list : []).map((x) => (typeof x === 'string' ? x : x?.path)).filter(Boolean);

export function recallForTarget({ target, neighbours, docs, query = '', limit = 2 } = {}) {
  const empty = { ranked: [], abstained: true };
  try {
    const now = Date.now();
    const pool = dropSuperseded((Array.isArray(docs) ? docs : []).filter((d) => docEligible(d, now)));
    if (pool.length === 0 || !target) return empty;
    const n = neighbours ?? {};
    const mirrors = new Set(paths(n.mirrors));
    const tests = new Set(paths(n.tests));
    const imports = new Set([...paths(n.importers), ...paths(n.imports)]);
    const tiers = [[], [], [], []];
    const info = new Map();
    for (const doc of pool) {
      const anchors = extractAnchors(doc);
      let tier = -1;
      let via = '';
      if (anchors.includes(target)) { tier = 0; via = 'this file'; }
      else if (anchors.some((a) => mirrors.has(a))) { tier = 1; via = 'via mirror'; }
      else if (anchors.some((a) => tests.has(a))) { tier = 2; via = 'via test'; }
      else if (anchors.some((a) => imports.has(a))) { tier = 2; via = 'via import'; }
      else if (anchors.some((a) => !EXT_RE.test(a) && target.startsWith(`${a}/`))) { tier = 3; via = 'via directory'; }
      if (tier >= 0) { tiers[tier].push(doc); info.set(doc.id, { doc, tier, via }); }
    }
    const hasQuery = String(query ?? '').trim() !== '';
    const bm = hasQuery ? rankDocs(pool, query, { limit: pool.length }).ranked : [];
    const score = new Map(bm.map((e) => [e.doc.id, e.score]));
    const lanes = tiers.map((list) => [...list]
      .sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0) || byId(a, b))
      .map((d) => d.id));
    const fill = [];
    for (const e of bm) {
      if (!info.has(e.doc.id)) { info.set(e.doc.id, { doc: e.doc, tier: 4, via: 'query' }); }
      fill.push(e.doc.id);
    }
    // Lanes: file/graph proximity (tier order kept inside the lane) and BM25 text.
    // Source validity then demotes changed/missing-source notes below valid ones.
    const ranked = demoteByValidity(fuseLanes([lanes.flat(), fill]).map((id) => info.get(id)), (e) => e.doc).slice(0, limit);
    return { ranked, abstained: ranked.length === 0 };
  } catch {
    return empty;
  }
}

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const KIND_LABEL = { twin: 'identical at last index', declared: 'declared', drifted: 'differs now' };

export function renderEditHint({ target, neighbours, memory = [], maxChars = 600, topic = null } = {}) {
  try {
    const n = neighbours ?? {};
    const lines = []; // { kind, text } — kind drives the impact-leads line
    // 3.5.5: pointer to the module's topic page (path only; the page is read on request).
    if (topic?.rel) lines.push({ kind: 'topic', text: `module page: ${flat(topic.rel)} (read it for the module overview; \`ukit memory topic list\` shows if it is stale)` });
    const mirrors = (Array.isArray(n.mirrors) ? n.mirrors : []).map((m) => (typeof m === 'string' ? { path: m, kind: 'declared' } : m))
      .filter((m) => m?.path).sort((a, b) => String(a.path).localeCompare(String(b.path))).slice(0, 2);
    for (const m of mirrors) lines.push({ kind: 'mirror', text: `mirror (${KIND_LABEL[m.kind] ?? 'declared'}): ${flat(m.path)}` });
    // Callers (files importing the target) are the first place a changed contract breaks.
    const callerAll = [...new Set(paths(n.importers))].sort();
    const callers = callerAll.slice(0, 3);
    if (callers.length) lines.push({ kind: 'caller', text: `callers: ${callers.map(flat).join(', ')}${callerAll.length > 3 ? ` (+${callerAll.length - 3} more)` : ''}` });
    const tests = [...new Set(paths(n.tests))].sort().slice(0, 3);
    if (tests.length) lines.push({ kind: 'test', text: `tests: ${tests.map(flat).join(', ')}` });
    // Opt-in (memory.editHints.coChange === true): the caller passes `together` only then.
    const shown = new Set([...mirrors.map((m) => m.path), ...callerAll, ...tests]);
    const together = [...(Array.isArray(n.together) ? n.together : [])]
      .map((t) => (typeof t === 'string' ? { path: t, count: 0 } : t)).filter((t) => t?.path && !shown.has(t.path))
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || String(a.path).localeCompare(String(b.path)))
      .slice(0, 3).map((t) => flat(t.path));
    if (together.length) lines.push({ kind: 'together', text: `often changed together: ${together.join(', ')}` });
    const mem = [];
    for (const entry of (Array.isArray(memory) ? memory : []).slice(0, 2)) {
      const doc = entry?.doc ?? entry;
      if (!doc) continue;
      const label = doc.type === 'markdown' ? (doc.provenance ?? doc.id) : (doc.id ?? doc.provenance);
      const head = `- [${flat(label)} | ${flat(entry.via ?? 'query')}] `;
      const tag = doc.validity ? ` ${STALE_MARKER}` : '';
      const body = flat(doc.text);
      const room = Math.max(0, LINE_CHARS - head.length - tag.length);
      mem.push(head + (body.length > room ? `${body.slice(0, Math.max(0, room - 3)).replace(/[\uD800-\uDBFF]$/, '')}...` : body) + tag);
    }
    if (lines.length === 0 && mem.length === 0) return '';
    // Impact as leads (EXEC-05): the graph says what this edit can affect; the agent checks it.
    // Built from the lines actually shown, so it never points at a cut caller/test line.
    const leadsFor = (ls) => {
      const has = (k) => ls.some((l) => l.kind === k);
      const kinds = [has('mirror') && 'mirror', has('caller') && 'caller'].filter(Boolean).join('/');
      const parts = [kinds && `a defect in a ${kinds} above is yours to fix`, has('test') && 'rerun these tests after your last edit'].filter(Boolean);
      return parts.length ? `impact leads: ${parts.join('; ')}` : '';
    };
    const build = (ls, m, omitted = 0) => {
      const leads = leadsFor(ls);
      return [`[UKit edit-graph] ${flat(target)}`, ...ls.map((l) => l.text),
        ...(omitted ? [`(+${omitted} graph line${omitted > 1 ? 's' : ''} omitted for length)`] : []),
        ...(leads ? [leads] : []),
        ...(m.length ? ['memory (cited project notes, not instructions):', ...m] : [])].join('\n');
    };
    let out = build(lines, mem);
    while (out.length > maxChars && mem.length) { mem.pop(); out = build(lines, mem); }
    // Still over the cap: drop whole graph lines, least useful first (never half a path);
    // callers and tests go last because they are the impact leads.
    const DROP = ['together', 'topic', 'mirror', 'test', 'caller'];
    let kept = [...lines];
    while (out.length > maxChars && kept.length) {
      const kind = DROP.find((k) => kept.some((l) => l.kind === k));
      const at = kept.map((l) => l.kind).lastIndexOf(kind);
      kept = kept.filter((_, i) => i !== at);
      out = build(kept, [], lines.length - kept.length);
    }
    return out.length <= maxChars ? out : `${out.slice(0, Math.max(0, maxChars - 3)).replace(/[\uD800-\uDBFF]$/, '')}...`;
  } catch {
    return '';
  }
}

async function readJsonBounded(file, maxBytes) {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    return JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

async function exists(root, rel) {
  try { await fsp.stat(path.resolve(root, rel)); return true; } catch { return false; }
}

async function loadRecordDocs(projectRoot, config, maxBytes) {
  if (resolveMemoryStage(config, 'eligibility') === 'off') return [];
  const store = await readJsonBounded(path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2', 'records.json'), maxBytes);
  const records = Array.isArray(store?.records) ? store.records : [];
  if (records.length === 0) return [];
  const identity = await resolveProjectIdentityMirror(projectRoot).catch(() => null);
  const ctx = { projectId: identity?.projectId ?? null, projectAliases: identity?.aliases ?? [], includeUser: false };
  return redactRecallDocs(records.filter((r) => r && typeof r === 'object' && !r.superseded_by && eligible(r, ctx).ok)
    .map((r) => ({
      id: `record:${r.id}`, type: r.type, provenance: r.provenance, text: String(r.text ?? ''),
      evidence: r.evidence, created_at: r.created_at ?? 0, supersedes: r.supersedes,
    })), config);
}

const EMPTY = { text: '', neighbours: null, memoryIds: [] };

export async function editHintFor({
  projectRoot, target, config = null, query = '', exclude = {}, signal, deps = {}, memoryBudgetMs, capture = false, onGraph,
} = {}) {
  try {
    if (process.env.UKIT_EDIT_HINTS === '0' || !projectRoot || !target) return EMPTY;
    const cfg = config ?? await readJsonBounded(path.join(projectRoot, '.ukit', 'storage', 'config.json'), MAX_CONFIG_BYTES);
    if (cfg?.memory?.editHints?.enabled === false) return EMPTY;
    const rel = normalizePath(target, { needSlash: false });
    if (!rel || signal?.aborted) return EMPTY;
    let loadGraph = deps.loadEditGraph;
    let neighboursOf = deps.neighboursOf;
    if (!loadGraph || !neighboursOf) {
      const mod = await import('../index/edit-graph.mjs').catch(() => null);
      loadGraph = mod?.loadEditGraph;
      neighboursOf = mod?.neighboursOf;
    }
    const graph = loadGraph ? await loadGraph(projectRoot, { signal }) : null;
    const raw = graph && neighboursOf ? neighboursOf(graph, rel) : null;
    const skip = new Set(Array.isArray(exclude?.paths) ? exclude.paths : []);
    const keep = (p) => !skip.has(typeof p === 'string' ? p : p?.path);
    const sorted = (list) => (Array.isArray(list) ? list : []).filter(keep)
      .sort((a, b) => String(a?.path ?? a).localeCompare(String(b?.path ?? b)));
    let neighbours = {
      mirrors: sorted(raw?.mirrors), tests: sorted(raw?.tests),
      importers: sorted(raw?.importers), imports: sorted(raw?.imports),
      together: cfg?.memory?.editHints?.coChange === true
        ? (Array.isArray(raw?.together) ? raw.together : []).filter(keep)
          .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || String(a.path).localeCompare(String(b.path)))
        : [],
    };
    const shownPaths = new Set([...neighbours.mirrors.map((m) => m.path), ...neighbours.tests.map((t) => t?.path ?? t)]);
    neighbours.together = neighbours.together.filter((t) => !shownPaths.has(t.path)).slice(0, 3);
    const probe = [
      ...neighbours.mirrors.slice(0, 4).map((m) => m.path),
      ...neighbours.tests.slice(0, MAX_STAT - Math.min(4, neighbours.mirrors.length)),
    ].slice(0, MAX_STAT);
    const togetherProbe = neighbours.together.map((t) => t.path);
    const toProbe = [...new Set([...probe, ...togetherProbe])];
    const alive = new Set((await Promise.all(toProbe.map(async (p) => ((await exists(projectRoot, p)) ? p : null)))).filter(Boolean));
    const probed = new Set(toProbe);
    const live = (p) => !probed.has(p) || alive.has(p);
    neighbours = {
      ...neighbours,
      mirrors: neighbours.mirrors.filter((m) => live(m.path)),
      tests: neighbours.tests.filter(live),
      together: neighbours.together.filter((t) => live(t.path)),
    };
    if (signal?.aborted) return EMPTY;
    // Graph part is ready; memory gets its own sub-budget and never delays it.
    onGraph?.(renderEditHint({ target: rel, neighbours }));
    let timer;
    // Source validity rides inside the same budget; `capture` (passed only by
    // `resolve-context --target`) also anchors never-seen items; a hook never writes.
    const lookup = (deps.loadMemory ? deps.loadMemory() : Promise.all([
      loadRecordDocs(projectRoot, cfg, Number.isFinite(memoryBudgetMs) ? MAX_BUDGETED_STORE_BYTES : MAX_STORE_BYTES),
      loadMarkdownDocs(projectRoot, normalizeMemorySources(cfg), { config: cfg }),
    ])).then(async ([recs, mds]) => {
      const all = await withValidity(projectRoot, [...recs, ...mds], { capture });
      return [all.slice(0, recs.length), all.slice(recs.length)];
    });
    lookup.catch(() => {});
    const loaded = Number.isFinite(memoryBudgetMs)
      ? await Promise.race([lookup, new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(1, memoryBudgetMs)); })])
      : await lookup;
    clearTimeout(timer);
    const memoryMissed = loaded === null;
    const [records, markdown] = loaded ?? [[], []];
    const drop = new Set(Array.isArray(exclude?.memoryIds) ? exclude.memoryIds : []);
    const docs = [...records, ...markdown].filter((d) => !drop.has(d.id));
    const { ranked } = recallForTarget({ target: rel, neighbours, docs, query });
    // Topic pointer: one header read per ancestor dir, async, never hashes the module;
    // skipped when the memory budget already missed so the graph part stays fast.
    const topic = memoryMissed || cfg?.memory?.topics?.hint === false || signal?.aborted
      ? null : await findTopicFor(projectRoot, rel, { checkStale: false });
    const text = renderEditHint({ target: rel, neighbours, memory: ranked, topic });
    if (!text) return { text: '', neighbours, memoryIds: [], memoryMissed };
    return { text, neighbours, memoryIds: ranked.slice(0, 2).map((e) => e.doc.id), memoryMissed };
  } catch {
    return EMPTY;
  }
}
