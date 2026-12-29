// Mission working memory, Level C (WP3). Contract:
//   recordMemoryItem({projectRoot, missionId, bucket, text, promptId?, acId?, status?}) -> Promise<{ok,id}>
//        bucket: decision | hypothesis | assumption | failure. Stored as events (decision.add, hypothesis.add, ...).
//   readMemoryItems(projectRoot, missionId) -> {decisions[{id,text,status,promptId}], hypotheses[{id,text,acId}], assumptions[], failures[]}
//        a rejected decision keeps status 'rejected' (never dropped). Text is redacted before it is stored.
//   buildWorkingMemory({projectRoot, missionId, graph?, foreign?, now?}) -> Promise<working>   (persisted to <mid>/working.json)
//        working = {v, builtAt, graphRev, focus, activeTask:{id,title,status,paths}|null, ac:[{id,status,text}],
//                   recentDecisions(<=5), files[], pendingOps[], nextAction, assumptions[]}
import crypto from 'node:crypto';
import path from 'node:path';
import { redactText } from './redact.mjs';
import { loadGraph } from './graph.mjs';
import {
  appendEvent, missionDir, readEventsOfKinds, writeJsonAtomicFile,
} from './store.mjs';

const BUCKETS = { decision: 'decision.add', hypothesis: 'hypothesis.add', assumption: 'assumption.add', failure: 'failure.add' };
const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 6);
const PREFIX = { decision: 'D', hypothesis: 'H', assumption: 'A', failure: 'F' };
export const MEMORY_ITEM_MAX = 400; // chars kept per memory item (after redaction)

export async function recordMemoryItem({ projectRoot, missionId, bucket, text, promptId, acId, status, source } = {}) {
  try {
    const kind = BUCKETS[bucket];
    if (!kind || !text) return { ok: false, reason: 'invalid' };
    const full = redactText(String(text)).text;
    const clean = full.slice(0, MEMORY_ITEM_MAX);
    const id = `${PREFIX[bucket]}-${sha(clean)}`;
    const data = { id, text: clean };
    if (promptId) data.promptId = promptId;
    if (acId) data.acId = acId;
    if (source) data.source = redactText(String(source)).text.slice(0, 160); // where an unverified claim came from (V5-08 #047)
    if (bucket === 'decision') data.status = status === 'rejected' ? 'rejected' : 'accepted';
    // The dedupe ring remembers ids for 512 events, so a status flip back (accepted -> rejected -> accepted)
    // must carry a fresh key or the last flip is dropped as a duplicate and the stale status wins.
    let dedupeKey = `${id}:${data.status || ''}`;
    if (bucket === 'decision') {
      const cur = readMemoryItems(projectRoot, missionId).decisions.find((x) => x.id === id);
      if (cur && cur.status === data.status) return { ok: true, id };
      if (cur) dedupeKey += `:${Date.now()}:${crypto.randomBytes(3).toString('hex')}`;
    }
    const r = await appendEvent(projectRoot, missionId, { kind, dedupeKey, ref: { promptId }, data });
    // kept/length let a caller say truthfully when the stored text is shorter than what it was given.
    return { ok: Boolean(r.ok), id, kept: clean.length, length: full.length, truncated: full.length > clean.length };
  } catch { return { ok: false, reason: 'error' }; }
}

export function readMemoryItems(projectRoot, missionId) {
  const out = { decisions: [], hypotheses: [], assumptions: [], failures: [] };
  try {
    const put = (list, d) => { const i = list.findIndex((x) => x.id === d.id); if (i >= 0) list[i] = { ...list[i], ...d }; else list.push(d); };
    for (const e of readEventsOfKinds(projectRoot, missionId, Object.values(BUCKETS))) {
      const d = e.data;
      if (!d || !d.id) continue;
      if (e.kind === 'decision.add') put(out.decisions, d);
      else if (e.kind === 'hypothesis.add') put(out.hypotheses, d);
      else if (e.kind === 'assumption.add') put(out.assumptions, d);
      else if (e.kind === 'failure.add') put(out.failures, d);
    }
  } catch { /* fail safe */ }
  return out;
}

const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;

// `foreign`: requirement ids another session asked for; a task made only of those is never this session's active task.
export function activeTaskOf(graph, foreign = null) {
  const own = (t) => !foreign?.size || !(t.reqIds || []).length || t.reqIds.some((id) => !foreign.has(id));
  const tasks = Object.values(graph.state.tasks).filter(own);
  const cur = tasks.filter((t) => t.status === 'in_progress').sort((a, b) => (b.ts || 0) - (a.ts || 0) || num(b.id) - num(a.id))[0];
  return cur || graph.readySet().filter(own)[0] || null;
}

export async function buildWorkingMemory({ projectRoot, missionId, graph, items: read = null, foreign = null, now = Date.now(), persist = true } = {}) {
  try {
    const g = graph || await loadGraph({ projectRoot, missionId });
    const items = read || readMemoryItems(projectRoot, missionId); // `read`: the caller's own scan of the same journal
    const task = activeTaskOf(g, foreign);
    const req = task ? g.state.reqs[task.reqIds?.[0]] : null;
    const acs = task ? (task.acIds || []).map((id) => g.state.acs[id]).filter(Boolean).map((a) => ({ id: a.id, status: a.status, text: g.acText(a) })) : [];
    const blocker = task ? g.state.blockers[task.id] : null;
    const files = [...new Set(Object.values(g.state.tasks).filter((t) => t.status === 'in_progress').flatMap((t) => t.paths || []))].slice(0, 20);
    const pendingOps = Object.values(g.state.tasks)
      .filter((t) => t.status === 'in_progress' || t.status === 'done_unverified' || t.status === 'invalidated')
      .slice(0, 10).map((t) => `${t.id} ${t.status}: ${t.title.slice(0, 80)}`);
    for (const [tid, b] of Object.entries(g.state.blockers)) for (const op of b.deniedOps || []) pendingOps.push(`${tid} denied (never re-propose): ${String(op).slice(0, 80)}`);
    let nextAction;
    if (blocker) nextAction = `Resolve blocker ${blocker.code} on ${task.id}: ${blocker.reason}`.slice(0, 200);
    else if (task?.status === 'in_progress') nextAction = `Continue ${task.id}: ${task.title}`.slice(0, 200);
    else if (task) nextAction = `Start ${task.id}: ${task.title}`.slice(0, 200);
    else if (foreign?.size && activeTaskOf(g)) nextAction = 'No open task of this session; the open tasks belong to another session';
    else nextAction = g.isComplete().complete ? 'Verify mission completeness' : 'Create tasks for uncovered requirements';
    const working = {
      v: 1, builtAt: now, graphRev: g.state.rev,
      focus: (req?.text || task?.title || '').slice(0, 200),
      activeTask: task ? { id: task.id, title: task.title, status: task.status, paths: task.paths || [] } : null,
      ac: acs, recentDecisions: items.decisions.filter((d) => d.status !== 'rejected').slice(-5),
      files, pendingOps: pendingOps.slice(0, 15), nextAction, assumptions: items.assumptions.slice(-5),
    };
    if (persist) writeJsonAtomicFile(path.join(missionDir(projectRoot, missionId), 'working.json'), working);
    return working;
  } catch { return null; }
}
