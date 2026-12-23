// Mission recall, Level D (WP3). Progressive disclosure; all functions fail safe (never throw).
//   buildIndex({projectRoot, missionId, graph?}) -> Promise<index>   writes <mid>/terms.json (<= 512 KiB, shrinks snippets/terms to fit)
//        indexes prompts, requirements, decisions, tasks and closed (archived/superseded) items. Never stores unredacted text:
//        prompts come from the redacted journal.
//   recall(q, {projectRoot, missionId, limit=8}) -> Promise<[{id, kind, snippet, score}]>   step 1: compact index hits
//   detail(id, {projectRoot, missionId}) -> Promise<object|null>                           step 2: requirement/task/AC/decision/prompt detail
//   raw(promptId, {projectRoot, missionId}) -> string|null                                 step 3: verbatim (redacted-at-capture) prompt text
//   The index auto-rebuilds when the journal, graph revision or decision count changed since it was written.
import path from 'node:path';
import { foldText } from './classify.mjs';
import { loadGraph } from './graph.mjs';
import { getPrompt, listPrompts, readPromptText } from './journal.mjs';
import { missionDir, readJsonFile, readJsonl, writeJsonAtomicFile } from './store.mjs';
import { readMemoryItems } from './working.mjs';

export const MAX_TERMS_BYTES = 512 * 1024;

const STOPWORDS = new Set('the a an to of in on for and or with is are be it this that at by from as'.split(' '));
export function termsOf(text) {
  return [...new Set(foldText(text).replace(/[^a-z0-9_]+/g, ' ').split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w)))];
}
const termsFile = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'terms.json');
const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;

async function collect(projectRoot, missionId, graph) {
  const g = graph || await loadGraph({ projectRoot, missionId });
  const docs = {};
  const add = (id, kind, text, extra = {}) => { if (id && text && !docs[id]) docs[id] = { kind, text: String(text), ...extra }; };
  const prompts = listPrompts(projectRoot, missionId);
  for (const p of prompts) add(p.promptId, 'prompt', p.truncated ? readPromptText(projectRoot, missionId, p).text : p.text, { origin: p.origin });
  for (const r of Object.values(g.state.reqs)) add(r.id, 'requirement', r.text, { status: r.status, promptId: r.promptId });
  for (const t of Object.values(g.state.tasks)) add(t.id, 'task', t.title, { status: t.status });
  for (const e of readJsonl(path.join(missionDir(projectRoot, missionId), 'graph-archive'))) {
    const it = e?.item;
    if (!it?.id) continue;
    if (e.kind === 'reqs') add(it.id, 'requirement', it.text, { status: it.status, promptId: it.promptId, closed: true });
    else if (e.kind === 'tasks') add(it.id, 'task', it.title, { status: it.status, closed: true });
  }
  const items = readMemoryItems(projectRoot, missionId);
  for (const d of items.decisions) add(d.id, 'decision', d.text, { status: d.status, promptId: d.promptId });
  return { g, docs, key: { prompts: prompts.length, rev: g.state.rev, decisions: items.decisions.length, ids: Object.keys(docs).length } };
}

function serialize(docs, key, snipLen, termCap) {
  const index = {};
  const out = { v: 1, key, docs: {}, index };
  for (const [id, d] of Object.entries(docs)) {
    const snippet = d.text.replace(/\s+/g, ' ').slice(0, snipLen);
    out.docs[id] = { kind: d.kind, snippet, ...(d.status ? { status: d.status } : {}) };
    for (const t of termsOf(d.text).slice(0, termCap)) (index[t] || (index[t] = [])).push(id);
  }
  return out;
}

export async function buildIndex({ projectRoot, missionId, graph } = {}) {
  try {
    const { docs, key } = await collect(projectRoot, missionId, graph);
    let out; let snip = 160; let cap = 60;
    for (;;) {
      out = serialize(docs, key, snip, cap);
      if (Buffer.byteLength(JSON.stringify(out)) <= MAX_TERMS_BYTES || (snip <= 20 && cap <= 4)) break;
      snip = Math.max(20, Math.floor(snip * 0.7)); cap = Math.max(4, Math.floor(cap * 0.7));
    }
    if (Buffer.byteLength(JSON.stringify(out)) > MAX_TERMS_BYTES) {
      // last resort: drop the oldest non-prompt docs, never prompts
      const ids = Object.keys(docs).filter((i) => docs[i].kind !== 'prompt').sort((a, b) => num(a) - num(b));
      while (ids.length && Buffer.byteLength(JSON.stringify(out)) > MAX_TERMS_BYTES) {
        for (let i = 0; i < Math.max(1, ids.length >> 2); i += 1) delete docs[ids.shift()];
        out = serialize(docs, key, snip, cap);
      }
    }
    writeJsonAtomicFile(termsFile(projectRoot, missionId), out);
    return out;
  } catch { return null; }
}

async function ensureIndex(projectRoot, missionId) {
  const cur = readJsonFile(termsFile(projectRoot, missionId), null);
  if (cur) {
    const prompts = listPrompts(projectRoot, missionId).length;
    const g = await loadGraph({ projectRoot, missionId });
    const dec = readMemoryItems(projectRoot, missionId).decisions.length;
    if (cur.key?.prompts === prompts && cur.key?.rev === g.state.rev && cur.key?.decisions === dec) return cur;
  }
  return buildIndex({ projectRoot, missionId });
}

export async function recall(q, { projectRoot, missionId, limit = 8 } = {}) {
  try {
    const idx = await ensureIndex(projectRoot, missionId);
    const qt = termsOf(q);
    if (!idx || !qt.length) return [];
    const scores = new Map();
    for (const t of qt) for (const id of idx.index[t] || []) scores.set(id, (scores.get(id) || 0) + 1);
    return [...scores].map(([id, hits]) => {
      const d = idx.docs[id];
      return { id, kind: d.kind, snippet: d.snippet, score: Math.round((hits / qt.length) * 100) / 100 };
    }).sort((a, b) => b.score - a.score || num(a.id) - num(b.id)).slice(0, Math.max(1, limit));
  } catch { return []; }
}

export async function detail(id, { projectRoot, missionId } = {}) {
  try {
    const g = await loadGraph({ projectRoot, missionId });
    const arch = readJsonl(path.join(missionDir(projectRoot, missionId), 'graph-archive')).map((e) => e.item).filter(Boolean);
    const find = (kind, map) => map[id] || arch.find((i) => i.id === id && (kind === 'req' ? i.text : i.title));
    if (/^P-/.test(id)) {
      const p = getPrompt(projectRoot, missionId, id);
      if (!p) return null;
      const reqs = Object.values(g.state.reqs).filter((r) => r.promptId === id).map((r) => ({ id: r.id, text: r.text, status: r.status }));
      return { id, kind: 'prompt', origin: p.origin, ts: p.ts, truncated: p.truncated,
        // V5-01 (046): what UKit saw is the payload that reached its capture; what a host did to the text before that is not visible here.
        observed: { boundary: 'mission-capture', engine: p.engine ?? null, receivedSha256: p.textSha256, redactions: p.redactions?.length ?? p.redactions ?? 0, hostTransformations: 'not-observable' },
        requirements: reqs, textPreview: p.text.slice(0, 400) };
    }
    if (/^R-/.test(id)) {
      const r = find('req', g.state.reqs);
      if (!r) return null;
      const edges = g.edges().filter((e) => e.from === id || e.to === id).slice(0, 30);
      return { ...r, kind: 'requirement', reqKind: r.kind, tasks: g.tasksForReq(id).map((t) => ({ id: t.id, status: t.status, title: t.title })), edges };
    }
    if (/^T-/.test(id)) {
      const t = find('task', g.state.tasks);
      if (!t) return null;
      return { kind: 'task', ...t, acs: (t.acIds || []).map((a) => g.state.acs[a]).filter(Boolean), blocker: g.state.blockers[id] || null };
    }
    if (/^AC-/.test(id)) { const a = g.state.acs[id] || arch.find((i) => i.id === id); return a ? { kind: 'ac', ...a } : null; }
    const d = readMemoryItems(projectRoot, missionId).decisions.find((x) => x.id === id);
    return d ? { kind: 'decision', ...d } : null;
  } catch { return null; }
}

export function raw(promptId, { projectRoot, missionId } = {}) {
  try { return readPromptText(projectRoot, missionId, promptId).text ?? null; } catch { return null; }
}
