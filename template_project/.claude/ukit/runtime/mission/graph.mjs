// Mission graph, Level B (WP2). Contract, for other workers. Pure in-memory model + event-sourced persistence.
// Nothing here throws to hook callers: mutators return null/false on bad input; load/persist return {ok:false}.
//
//   createGraph(snapshot?) -> graph                       (graph.state is the plain serialisable state)
//   loadGraph({projectRoot, missionId}) -> Promise<graph> (graph.json snapshot + replay of events with seq > lastSeq)
//   persistGraph(graph, {projectRoot, missionId}) -> Promise<{ok, events, spooled}>
//        appends the graph's pending events via store.appendEvent, then writes graph.json (open items only),
//        bindings.json (LRU 2000) and appends newly-closed items to graph-archive.jsonl.
//
// graph methods (all mutations emit events through ONE reducer, so replay == live; ids are stable R-n/T-n/AC-n/W-n):
//   applyPrompt(prompt, {classification?}) -> {relation, reqIds, taskIds, acIds, workstream} | null
//        prompt = {promptId, text, origin?, relation?, extracted?}. origin 'system' -> null (never classified).
//        extends/refines -> RELATES_TO (+MODIFIES for refines, which invalidates the refined target's verified work);
//        supersedes -> old req status 'superseded' (record kept, revisions both kept), SUPERSEDES edge, old open tasks cancelled;
//        defect -> REGRESSES to the target req AND its root feature, verified work of the target is invalidated;
//        ambiguous -> both reqs status 'conflict'; independent ui/test prompts link RELATES_TO to feature reqs they scope.
//        question -> req kind 'question' (no task, never blocks completion).
//   addRequirement({promptId,text,kind,priority,workstream,parent,scope}) / addTask({reqIds,title,workstream,paths,parent,outcome})
//   addAc({taskId,reqId,text}) / addEdge({from,to,type,promptId}) (edges: DEPENDS_ON BLOCKS IMPLEMENTS RELATES_TO MODIFIES SUPERSEDES REGRESSES VERIFIED_BY)
//   setTaskStatus(taskId, status, {owner,paths}) -- 'verified' is REJECTED here; the only road to verified is recordEvidence.
//   recordEvidence(acId, {kind:'receipt'|'test'|'commit'|'review', ref, gitRev?, ts?, missionId?, taskId?, jobId?, worktree?, taskRevision?, files?, candidate?}) -> bool
//     binds mission+task+job+worktree+issued task revision+candidate+file hashes; foreign missionId/taskId rejected
//     (g.lastRejection='foreign-mission'|'foreign-task', persisted as ac.rejected[] with the true origin); same kind+ref twice credits once
//        AC -> verified; task -> verified once all its ACs are verified.
//   readySet() -> task[]   critical path first, topological: pending/ready/invalidated, all DEPENDS_ON deps verified, no BLOCKS from unverified tasks, no blocker.
//   invalidateByPaths(paths) -> taskIds   only verified/done_unverified tasks whose paths overlap are invalidated (their ACs go stale).
//   isComplete() -> {complete, missing:[reqId]}  every active (active|conflict, non-question) requirement has >=1 AC and all ACs verified.
//   bindTaskInstance(taskInstanceId, taskId) / getBinding(id) ; setBlocker(taskId,{code,reason,deniedOps[]}) / clearBlocker(taskId)
//   blockerForInstance(taskInstanceId) -> {taskId, blocker}|null   (a new instance bound to a blocked task inherits it)
//   edges() -> all edges incl. derived IMPLEMENTS (task->req, from task.reqIds) and VERIFIED_BY (task->ac)
//   snapshot() -> {v,rev,lastSeq,counters,reqs,tasks,acs,edges,workstreams} open items only; closedItems() -> archive candidates
//   drainEvents() -> pending events (used by persistGraph)
import { classifyKind, classifyPrompt, extractRequirements, isBareContinuation, isBareGoOn, isRestrictionReq } from './classify.mjs';
import {
  appendEvents, appendJsonlSync, missionDir, readEvents, readEventsTail, readJsonl, readSnapshot, writeJsonAtomicFile, writeSnapshot,
} from './store.mjs';
import { bindFiles, candidateOf, envOf, evidenceStale } from './evidence.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const EDGE_TYPES = ['DEPENDS_ON', 'BLOCKS', 'IMPLEMENTS', 'RELATES_TO', 'MODIFIES', 'SUPERSEDES', 'REGRESSES', 'VERIFIED_BY'];
const SETTABLE = new Set(['pending', 'ready', 'in_progress', 'blocked', 'done_unverified', 'invalidated', 'cancelled']);
const READY_FROM = new Set(['pending', 'ready', 'invalidated']);
const OPEN_STEER = new Set(['pending', 'ready', 'in_progress', 'blocked', 'invalidated']);
const EVIDENCE_KINDS = new Set(['receipt', 'test', 'commit', 'review']);
const BIND_LRU = 2000;
// A superseded or cancelled task leaves the live graph; its last record stays in the archive.
export const closedTask = (projectRoot, missionId, id) => {
  try { return readJsonl(path.join(missionDir(projectRoot, missionId), 'graph-archive')).filter((e) => e.kind === 'tasks' && e.item?.id === id).at(-1)?.item || null; } catch { return null; }
};
// Effective prompt revision of a task (absent = 1, the original). Content identity (id/title/reqIds) never changes.
export const taskRevision = (t) => (Number.isInteger(t?.revision) && t.revision > 0 ? t.revision : 1);
// Evidence minted for an older task revision. A record written before evidence carried a revision has an UNKNOWN one: it only
// counts while the task was never steered (V5-08 #117). -> null | 'revision-changed' | 'revision-unknown'
export const revisionStale = (e, rev) => (Number.isInteger(e?.taskRevision) ? (e.taskRevision < rev ? 'revision-changed' : null) : rev > 1 ? 'revision-unknown' : null);
const STEER_TYPES = new Set(['refines', 'defect', 'supersedes']);
const steerKeyOf = (text) => crypto.createHash('sha1').update(String(text).replace(/\s+/g, ' ').trim().toLowerCase()).digest('hex').slice(0, 16);
const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;
// R8-6: questions and pure prohibitions are restrictions (checkpoint `restrictions`), never work to verify.
// Constraints and prohibitions that carry a positive order stay work (isRestrictionReq).
const isRestriction = (kind, text) => isRestrictionReq(kind, text);
export const isLiveReq = (r) => Boolean(r && (r.status === 'active' || r.status === 'conflict') && !isRestriction(r.kind, r.text));
const live = isLiveReq;

const normPath = (p) => String(p).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
function pathsOverlap(a, b) {
  const x = normPath(a);
  const y = normPath(b);
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

// Reworded requirement: best run of 1-3 adjacent sentences by normalized token overlap (>= 0.6 of the requirement's tokens). Marked kind:'approx'.
const APPROX_MIN_OVERLAP = 0.6;
const APPROX_MAX_SENTENCES = 3;
// Tokens are stemmed to a 5-char prefix (export/exports/exporting, support/supporting) so inflected rewording still overlaps; deterministic.
const tokensOf = (t) => new Set(String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).map((w) => (w.length > 5 ? w.slice(0, 5) : w)));
export function approxSpan(text, reqText, from = 0) {
  if (typeof text !== 'string' || typeof reqText !== 'string' || !reqText) return undefined;
  const want = tokensOf(reqText);
  if (want.size < 3) return undefined;
  const segs = [];
  const re = /[^.!?\n]+[.!?]*/g; let m;
  re.lastIndex = Math.max(0, from);
  while ((m = re.exec(text))) {
    if (!m[0].trim()) continue;
    segs.push({ start: m.index, end: m.index + m[0].length, have: tokensOf(m[0]) });
  }
  // Windows of 1..APPROX_MAX_SENTENCES adjacent sentences; a longer window must score strictly higher, so a single sentence that wins stays identical.
  let best; let bestScore = 0; let bestN = 0;
  for (let i = 0; i < segs.length; i += 1) {
    const union = new Set();
    for (let n = 0; n < APPROX_MAX_SENTENCES && i + n < segs.length; n += 1) {
      for (const w of segs[i + n].have) union.add(w);
      let hit = 0;
      for (const w of want) if (union.has(w)) hit += 1;
      const score = hit / want.size;
      if (score > bestScore || (score === bestScore && n < bestN)) { bestScore = score; bestN = n; best = { start: segs[i].start, end: segs[i + n].end }; }
    }
  }
  return best && bestScore >= APPROX_MIN_OVERLAP ? { ...best, kind: 'approx' } : undefined;
}

// A requirement names at most this many related requirements. Versions before 5.0.1 linked every candidate to every tie
// (2.6 million links, a graph.json of 189 MB); the surplus of such a store is left out when it is read, so the next write heals it.
const MAX_RELATED = 16;
function relatedLimit() {
  const counts = new Map();
  const roomFor = (edge) => edge?.type !== 'RELATES_TO' || (counts.get(edge.from) ?? 0) < MAX_RELATED;
  const take = (edge) => {
    if (!roomFor(edge)) return false;
    if (edge?.type === 'RELATES_TO') counts.set(edge.from, (counts.get(edge.from) ?? 0) + 1);
    return true;
  };
  return { roomFor, take };
}

export function createGraph(snap) {
  const { roomFor, take } = relatedLimit();
  const s = {
    v: 1, rev: 0, lastSeq: 0, lastId: null, counters: { R: 0, T: 0, AC: 0, W: 0, ev: 0 },
    reqs: {}, tasks: {}, acs: {}, edges: [], workstreams: {}, blockers: {},
  };
  if (snap && typeof snap === 'object') {
    Object.assign(s, { rev: snap.rev || 0, lastSeq: snap.lastSeq || 0, lastId: typeof snap.lastId === 'string' ? snap.lastId : null });
    Object.assign(s.counters, snap.counters || {});
    for (const k of ['reqs', 'tasks', 'acs', 'workstreams', 'blockers']) s[k] = { ...(snap[k] || {}) };
    s.edges = Array.isArray(snap.edges) ? snap.edges.filter(take) : [];
    for (const a of Object.values(s.acs)) if (!a.reqId) a.reqId = s.tasks[a.taskId]?.reqIds?.[0];
  }
  const bindings = new Map();
  const edgeKeys = new Set(s.edges.map((e) => `${e.from}|${e.to}|${e.type}`));
  const reqTasks = new Map();
  const pending = [];
  const archived = new Set();

  const indexTask = (t) => { for (const r of t.reqIds || []) { if (!reqTasks.has(r)) reqTasks.set(r, new Set()); reqTasks.get(r).add(t.id); } };
  Object.values(s.tasks).forEach(indexTask);
  const bump = (kind, id) => { const n = num(id); if (n > s.counters[kind]) s.counters[kind] = n; };

  // single reducer: idempotent by id so duplicate/out-of-order replays converge
  function reduce(kind, d) {
    switch (kind) {
      case 'req.add': if (!s.reqs[d.req.id]) { s.reqs[d.req.id] = d.req; bump('R', d.req.id); } break;
      case 'req.update': if (s.reqs[d.id]) Object.assign(s.reqs[d.id], d.patch); break;
      case 'task.add': if (!s.tasks[d.task.id]) { s.tasks[d.task.id] = d.task; bump('T', d.task.id); indexTask(d.task); } break;
      case 'task.update': if (s.tasks[d.id]) Object.assign(s.tasks[d.id], d.patch); break;
      // Steering revision: idempotent by steer key (replays and repeated identical steering never bump twice).
      case 'task.revise': { const t = s.tasks[d.id]; if (!t || (t.steerKeys || []).includes(d.key)) return; t.steerKeys = [...(t.steerKeys || []), d.key].slice(-20); const prev = taskRevision(t); t.revision = prev + 1; t.revisedBy = d.promptId; t.revisionLog = [...(t.revisionLog || []), { revision: prev + 1, predecessor: prev, promptId: d.promptId, ...(Array.isArray(d.reqIds) && d.reqIds.length ? { reqIds: d.reqIds } : {}) }].slice(-20); } break;
      case 'ac.add': if (!s.acs[d.ac.id]) {
        s.acs[d.ac.id] = d.ac; bump('AC', d.ac.id);
        const t = s.tasks[d.ac.taskId];
        if (t && !(t.acIds || (t.acIds = [])).includes(d.ac.id)) t.acIds.push(d.ac.id);
      } break;
      case 'ac.update': if (s.acs[d.id]) {
        const ac = s.acs[d.id];
        if (d.evidence) { ac.evidence = [...(ac.evidence || []), d.evidence]; ac.status = 'verified'; } else Object.assign(ac, d.patch);
      } break;
      // V5-08: a refused receipt association is kept beside the AC with the receipt's true origin (never as evidence).
      case 'ac.reject': if (s.acs[d.id]) { const ac = s.acs[d.id]; ac.rejected = [...(ac.rejected || []), d.rejection].slice(-10); } break;
      case 'edge.add': { const k = `${d.edge.from}|${d.edge.to}|${d.edge.type}`; if (!edgeKeys.has(k) && take(d.edge)) { edgeKeys.add(k); s.edges.push(d.edge); } } break;
      case 'ws.add': if (!s.workstreams[d.ws.id]) { s.workstreams[d.ws.id] = d.ws; bump('W', d.ws.id); } break;
      case 'bind': bindings.delete(d.iid); bindings.set(d.iid, { taskId: d.taskId, reqIds: d.reqIds || [] });
        while (bindings.size > BIND_LRU) bindings.delete(bindings.keys().next().value); break;
      case 'blocker.set': if (s.tasks[d.taskId]) s.blockers[d.taskId] = d.blocker; break;
      case 'blocker.clear': delete s.blockers[d.taskId]; break;
      default: return;
    }
    s.rev += 1;
  }
  // The dedupe key carries a per-graph nonce: counters.ev comes from graph.json only, so two writers that loaded the
  // same snapshot (or one that loaded between another's append and its snapshot write) would mint equal keys and
  // the store would drop the second writer's events as duplicates. Retries of the same drained event keep its key.
  const nonce = crypto.randomBytes(6).toString('hex');
  const emit = (kind, data, fixedKey) => { reduce(kind, data); pending.push({ kind, data, dedupeKey: fixedKey || `${(s.counters.ev += 1)}:${nonce}:${kind}` }); };

  const g = {
    state: s,
    apply: (kind, data) => { try { reduce(kind, data); } catch { /* ignore malformed replay event */ } },
    drainEvents: () => pending.splice(0),

    // R8-7: requirements stored by an older classifier are re-checked against the current one. A live
    // requirement that is now a question/pure prohibition stops counting and its open tasks are
    // cancelled (history kept, nothing deleted). Idempotent (a changed kind is skipped next time); never throws.
    reclassifyLive() {
      let n = 0;
      try {
        for (const r of Object.values(s.reqs)) {
          if (!r || (r.status !== 'active' && r.status !== 'conflict') || isRestriction(r.kind, r.text)) continue;
          const next = classifyKind(r.text);
          if (!isRestriction(next, r.text)) continue;
          emit('req.update', { id: r.id, patch: { kind: next, reclassifiedFrom: r.kind } });
          for (const t of [...(reqTasks.get(r.id) || [])].map((id) => s.tasks[id]).filter(Boolean)) {
            if (t.status !== 'verified' && t.status !== 'cancelled') emit('task.update', { id: t.id, patch: { status: 'cancelled', ts: Date.now() } });
          }
          n += 1;
        }
      } catch { /* best-effort */ }
      return n;
    },

    addWorkstream(title) { const id = `W-${s.counters.W + 1}`; emit('ws.add', { ws: { id, title: String(title).slice(0, 80) } }); return id; },
    addRequirement({ promptId, text, kind = 'feature', priority = 'normal', workstream, parent, scope, span } = {}) {
      try {
        if (!text) return null;
        const id = `R-${s.counters.R + 1}`;
        const req = { id, promptId, text: String(text), kind, status: 'active', ws: workstream, priority, revisions: [{ promptId, text: String(text) }] };
        if (parent) req.parent = parent;
        if (scope) req.scope = scope;
        if (span && Number.isInteger(span.start) && Number.isInteger(span.end)) { req.span = { promptId, start: span.start, end: span.end }; if (span.kind === 'approx') req.span.kind = 'approx'; }
        if (priority === 'normal') delete req.priority;
        emit('req.add', { req });
        return s.reqs[id];
      } catch { return null; }
    },
    addTask({ reqIds = [], title, workstream, paths, parent, outcome, ts, steerKey } = {}) {
      try {
        if (!title) return null;
        const id = `T-${s.counters.T + 1}`;
        const task = { id, reqIds: [...reqIds], title: String(title), status: 'pending', ws: workstream, ts: ts ?? Date.now() };
        if (paths?.length) task.paths = [...new Set(paths)];
        if (parent) task.parent = parent;
        if (outcome) task.outcome = outcome;
        if (steerKey) task.steerKeys = [steerKey];
        emit('task.add', { task });
        return s.tasks[id];
      } catch { return null; }
    },
    addAc({ taskId, reqId, text } = {}) {
      try {
        if (!s.tasks[taskId]) return null;
        const id = `AC-${s.counters.AC + 1}`;
        const ac = { id, taskId, reqId, status: 'unverified' };
        if (text && text !== `Verified: ${s.tasks[taskId].title}`) ac.text = text;
        emit('ac.add', { ac });
        return s.acs[id];
      } catch { return null; }
    },
    addEdge({ from, to, type, promptId } = {}) {
      if (!from || !to || !EDGE_TYPES.includes(type)) return null;
      const edge = { from, to, type };
      if (promptId) edge.promptId = promptId;
      if (edgeKeys.has(`${from}|${to}|${type}`)) return edge;
      if (!roomFor(edge)) return null;
      emit('edge.add', { edge });
      return edge;
    },
    // Owner-visible disposition (V5-10 closure reconcile): a deferred/cancelled requirement needs a reason; tasks of a cancelled one are cancelled too.
    deferRequirement(id, reason) {
      if (!s.reqs[id] || !String(reason || '').trim()) return false;
      emit('req.update', { id, patch: { status: 'deferred', reason: String(reason).slice(0, 200) } }); return true;
    },
    cancelRequirement(id, reason) {
      if (!s.reqs[id] || !String(reason || '').trim()) return false;
      emit('req.update', { id, patch: { status: 'cancelled', reason: String(reason).slice(0, 200) } });
      for (const t of g.tasksForReq(id)) if (t.status !== 'verified' && t.status !== 'cancelled') emit('task.update', { id: t.id, patch: { status: 'cancelled', ts: Date.now() } });
      return true;
    },
    setReqStatus(id, status) { if (!s.reqs[id]) return false; emit('req.update', { id, patch: { status } }); return true; },
    setTaskStatus(taskId, status, { owner, paths } = {}) {
      try {
        const t = s.tasks[taskId];
        if (!t || !SETTABLE.has(status)) return false; // 'verified' only via recordEvidence
        const patch = { status, ts: Date.now() };
        if (owner !== undefined) patch.owner = owner;
        if (paths?.length) patch.paths = [...new Set([...(t.paths || []), ...paths])];
        emit('task.update', { id: taskId, patch });
        return true;
      } catch { return false; }
    },
    recordEvidence(acId, evidence = {}) {
      try {
        const ac = s.acs[acId];
        g.lastRejection = null;
        if (!ac || !EVIDENCE_KINDS.has(evidence.kind) || !evidence.ref) return false;
        // Foreign receipt: evidence minted under another mission never verifies an AC here.
        const ref = String(evidence.ref);
        // V5-08: origin provenance the receipt carries (issuing task, job, worktree). Never defaulted to the AC's own task.
        const origin = {};
        for (const k of ['missionId', 'taskId', 'jobId', 'worktree']) if (evidence[k]) origin[k] = String(evidence[k]).slice(0, 200);
        if (Number.isInteger(evidence.taskRevision) && evidence.taskRevision > 0) origin.taskRevision = evidence.taskRevision;
        const reject = (reason) => {
          g.lastRejection = reason;
          // V5-17/19/03: a diagnostic observation stays linked to the producer that attempted the record.
          emit('ac.reject', { id: acId, rejection: { reason, kind: evidence.kind, ref: ref.slice(0, 200), association: { missionId: g.missionId || null, taskId: ac.taskId }, origin, ...(evidence.producer && typeof evidence.producer === 'object' ? { producer: evidence.producer } : {}), ts: Date.now() } });
          return false;
        };
        if (evidence.missionId && g.missionId && evidence.missionId !== g.missionId) return reject('foreign-mission');
        // A receipt issued for another task (e.g. a similar command run for it) never verifies this AC.
        if (evidence.taskId && evidence.taskId !== ac.taskId) return reject('foreign-task');
        // V5-20: proof stated for another requirement (e.g. the pre-steering one) never verifies this AC's requirement.
        if (evidence.reqId && ac.reqId && evidence.reqId !== ac.reqId) return reject('foreign-requirement');
        // A38: a result recorded as UNKNOWN/unavailable (live run, gateway, ...) is the absence of evidence, never proof.
        if (/^\s*(unknown|unavailable)\s*(:.*)?$/i.test(ref)) { 
          // V5-10: what the missing observation needs stays with the check, so close-check can name it.
          const text = ref.replace(/^\s*\w+\s*:?\s*/, '').trim().slice(0, 200);
          if (text) emit('ac.update', { id: acId, patch: { needs: { text, ts: Date.now() } } });
          g.lastRejection = 'unavailable-evidence'; return false;
        }
        const root = g.projectRoot;
        // Replay: same kind+ref on this AC credits once. Exception: when every earlier record of it is stale only
        // because it came from another environment, the same check re-run here is fresh proof and is recorded
        // (otherwise close-check stays environment-stale forever). After a code/file change a replayed ref is still
        // never reused (V5-10 #289) — that needs a new check.
        const same = (ac.evidence || []).filter((e) => e.kind === evidence.kind && e.ref === ref);
        if (same.length && !(root && same.every((e) => evidenceStale(root, e)?.reason === 'environment-changed'))) {
          // V5-08: the replay is a no-op only while an earlier record of it still verifies this AC for the current
          // candidate and task revision. Once every one went stale (candidate drift, changed file, steering bumped the
          // revision) a bare replay is not proof: it is refused with a reason, while a check executed now
          // (`--run`, exit 0) is fresh proof for the current candidate/revision and is recorded below.
          const curRev = taskRevision(s.tasks[ac.taskId]);
          const live = same.some((e) => !revisionStale(e, curRev) && !(root && evidenceStale(root, e)));
          // The closure audit asks for an unbound receipt to be bound (--files, --job, a recorded run) and verified
          // again: a replay that adds such a binding is new provenance and is recorded, never dropped as a duplicate.
          const binds = evidence.kind === 'receipt' && live && Boolean(
            (evidence.files?.length && !same.some((e) => e.files?.length))
            || (origin.jobId && !same.some((e) => e.jobId === origin.jobId))
            || (origin.worktree && !same.some((e) => e.worktree === origin.worktree))
            || (evidence.runBound?.exitCode === 0 && !same.some((e) => e.runBound)));
          // The same check really executed (`--run`, exit 0) from another known host is distinct provenance: one record per host.
          const engine = evidence.producer?.engine;
          const otherHost = live && evidence.runBound?.via === 'run' && evidence.runBound.exitCode === 0
            && Boolean(engine) && engine !== 'unknown' && !same.some((e) => e.producer?.engine === engine);
          if (ac.status === 'verified' && live && !binds && !otherHost) {
            if (evidence.runBound?.via === 'run') emit('ac.update', { id: acId, patch: {}, rerun: evidence.kind }); // no new proof, but the metrics see the repeated run
            return true;
          }
          if (!binds && (evidence.runBound?.via !== 'run' || evidence.runBound.exitCode !== 0)) return reject('replayed-stale-evidence');
        }
        const mid = evidence.missionId || g.missionId || null;
        const bound = evidence.files && root ? bindFiles(root, evidence.files) : null;
        const rec = { kind: evidence.kind, ref, gitRev: evidence.gitRev || null, ts: evidence.ts || Date.now(), taskId: ac.taskId, taskRevision: origin.taskRevision || taskRevision(s.tasks[ac.taskId]) };
        if (ac.reqId) rec.reqId = ac.reqId; // proof is bound to the requirement it verifies (V5-20)
        if (mid) rec.missionId = mid;
        if (origin.jobId) rec.jobId = origin.jobId;
        if (origin.worktree) rec.worktree = origin.worktree;
        // C7: proof that the test command actually ran (exit code + how it was bound); never taken from a bare ref.
        if (evidence.runBound && Number.isInteger(evidence.runBound.exitCode)) rec.runBound = { exitCode: evidence.runBound.exitCode, via: String(evidence.runBound.via || '').slice(0, 60), ...(evidence.runBound.sha256 ? { sha256: String(evidence.runBound.sha256).slice(0, 64) } : {}), ts: Number(evidence.runBound.ts) || Date.now() };
        const cand = evidence.candidate || (root ? candidateOf(root) : null);
        if (cand) rec.candidate = cand;
        rec.env = evidence.env && typeof evidence.env === 'object' ? evidence.env : envOf();
        // V5-17/19/03/15/06 + V5-14/15/18 retain rows: the record keeps its canonical producer (engine + session
        // digest + controller generation), the session that owns the evidence (12-hex, never the raw key), the
        // command that produced it, its exact resulting status and, when one stands, the owner STOP it was
        // captured under.
        if (evidence.producer && typeof evidence.producer === 'object') {
          rec.producer = evidence.producer;
          if (evidence.producer.session) rec.evidenceOwner = evidence.producer.session;
        }
        if (evidence.folder) rec.folder = String(evidence.folder).slice(0, 300); // closure matches a run typed there
        if (evidence.command) rec.command = String(evidence.command).slice(0, 400);
        if (evidence.status) rec.status = String(evidence.status).slice(0, 40);
        // Where a status UKit did not produce itself was read from (record file + its bytes, or the commit).
        if (evidence.statusSource?.ref) rec.statusSource = { ref: String(evidence.statusSource.ref).slice(0, 200), ...(evidence.statusSource.sha256 ? { sha256: String(evidence.statusSource.sha256).slice(0, 64) } : {}) };
        if (evidence.ownerStop) rec.ownerStop = String(evidence.ownerStop).slice(0, 40);
        if (bound?.files.length) { rec.files = bound.files; rec.hashes = evidence.hashes || bound.hashes; }
        emit('ac.update', { id: acId, evidence: rec });
        const t = s.tasks[ac.taskId];
        if (t && (t.acIds || []).every((id) => s.acs[id]?.status === 'verified')) emit('task.update', { id: t.id, patch: { status: 'verified', ts: Date.now() } });
        return true;
      } catch { return false; }
    },
    invalidateByPaths(paths = []) {
      const hit = [];
      try {
        const list = (Array.isArray(paths) ? paths : [paths]).filter(Boolean);
        if (!list.length) return hit;
        for (const t of Object.values(s.tasks)) {
          if (t.status !== 'verified' && t.status !== 'done_unverified') continue;
          if (!(t.paths || []).some((p) => list.some((q) => pathsOverlap(p, q)))) continue;
          emit('task.update', { id: t.id, patch: { status: 'invalidated', ts: Date.now() } });
          for (const id of t.acIds || []) if (s.acs[id]?.status === 'verified') emit('ac.update', { id, patch: { status: 'stale' } });
          hit.push(t.id);
        }
      } catch { /* fail safe */ }
      return hit;
    },
    readySet() {
      try {
        const blockedBy = new Map();
        const deps = new Map();
        for (const e of g.edges()) {
          if (e.type === 'DEPENDS_ON') (deps.get(e.from) || deps.set(e.from, []).get(e.from)).push(e.to);
          if (e.type === 'BLOCKS') (blockedBy.get(e.to) || blockedBy.set(e.to, []).get(e.to)).push(e.from);
        }
        const done = (id) => s.tasks[id]?.status === 'verified' || s.tasks[id]?.status === 'cancelled' || !s.tasks[id];
        // Critical path first: the ready task with the longest chain of open tasks waiting behind it; ties keep plan order.
        const waiting = new Map();
        const wait = (first, next) => { if (!done(next)) (waiting.get(first) || waiting.set(first, new Set()).get(first)).add(next); };
        for (const [id, list] of deps) for (const d of list) wait(d, id);
        for (const [id, list] of blockedBy) for (const b of list) wait(b, id);
        const memo = new Map();
        const chain = (id) => {
          if (memo.has(id)) return memo.get(id);
          memo.set(id, 0); // a cycle counts as no further chain
          let n = 0;
          for (const next of waiting.get(id) || []) n = Math.max(n, 1 + chain(next));
          memo.set(id, n);
          return n;
        };
        return Object.values(s.tasks).filter((t) => READY_FROM.has(t.status) && !s.blockers[t.id]
          && (deps.get(t.id) || []).every(done) && (blockedBy.get(t.id) || []).every(done))
          .sort((a, b) => chain(b.id) - chain(a.id) || num(a.id) - num(b.id));
      } catch { return []; }
    },
    isComplete() {
      const missing = [];
      for (const r of Object.values(s.reqs)) {
        if (!live(r)) continue;
        const acs = [...(reqTasks.get(r.id) || [])].flatMap((tid) => (s.tasks[tid]?.status === 'cancelled' ? [] : s.tasks[tid]?.acIds || []));
        if (!acs.length || !acs.every((id) => s.acs[id]?.status === 'verified')) missing.push(r.id);
      }
      return { complete: missing.length === 0, missing };
    },
    tasksForReq: (reqId) => [...(reqTasks.get(reqId) || [])].map((id) => s.tasks[id]).filter(Boolean),
    acText: (ac) => ac.text || `Verified: ${s.tasks[ac.taskId]?.title ?? ''}`,
    rootOf(reqId) { let r = s.reqs[reqId]; let n = 0; while (r?.parent && s.reqs[r.parent] && n++ < 50) r = s.reqs[r.parent]; return r?.id; },

    bindTaskInstance(iid, taskId) {
      if (!iid || !s.tasks[taskId]) return false;
      emit('bind', { iid, taskId, reqIds: s.tasks[taskId].reqIds });
      return true;
    },
    getBinding: (iid) => bindings.get(iid) || null,
    exportBindings: () => Object.fromEntries(bindings),
    setBlocker(taskId, { code, reason, deniedOps = [] } = {}) {
      if (!s.tasks[taskId] || !code) return false;
      emit('blocker.set', { taskId, blocker: { code, reason: reason || '', deniedOps: [...deniedOps] } });
      return true;
    },
    clearBlocker(taskId) { if (!s.blockers[taskId]) return false; emit('blocker.clear', { taskId }); return true; },
    blockerForInstance(iid) {
      const b = bindings.get(iid);
      return b && s.blockers[b.taskId] ? { taskId: b.taskId, blocker: s.blockers[b.taskId] } : null;
    },

    edges() {
      const out = [...s.edges];
      for (const t of Object.values(s.tasks)) {
        for (const r of t.reqIds || []) out.push({ from: t.id, to: r, type: 'IMPLEMENTS' });
        for (const a of t.acIds || []) out.push({ from: t.id, to: a, type: 'VERIFIED_BY' });
      }
      return out;
    },

    // The same master file captured again: a requirement whose wording is unchanged keeps its id, tasks and evidence; only
    // new wording becomes a new requirement. One that left the file stays open: only the owner may drop it.
    applyRevision(prompt, known, listed) {
      const byText = new Map(known.map((r) => [steerKeyOf(r.text), r.id]));
      const kept = []; const fresh = [];
      for (const c of listed) { const id = byText.get(steerKeyOf(c.text)); if (id) kept.push(id); else fresh.push(c); }
      const out = fresh.length
        ? g.applyPrompt(prompt, { classification: { relation: { type: 'extends', targets: [known[0].id], score: 1, method: 'master-revision' }, extracted: { requirements: fresh } } })
        : { relation: { type: 'extends', targets: [], score: 1, method: 'master-revision' }, reqIds: [], taskIds: [], acIds: [] };
      const gone = known.filter((r) => live(r) && !kept.includes(r.id)).map((r) => r.id);
      return out && { ...out, masterRevision: { added: out.reqIds, kept, gone } };
    },

    applyPrompt(prompt, { classification, revisionOf = [], otherTask = [], peerPrompts = [] } = {}) {
      try {
        if (!prompt || prompt.origin === 'system' || !prompt.text) return null;
        const reqsNow = Object.values(s.reqs);
        // "tiếp tục" / "go on" with recorded work resumes that work; never a new requirement.
        if (isBareContinuation(prompt.text) && reqsNow.some(live)) return { relation: { type: 'continuation', targets: [] }, reqIds: [], taskIds: [], acIds: [], deduped: true };
        if (revisionOf.length && !classification) {
          const known = reqsNow.filter((r) => revisionOf.includes(r.promptId) && r.status !== 'superseded' && r.status !== 'cancelled');
          const listed = known.length ? extractRequirements(prompt.text).requirements : [];
          if (listed.length) return g.applyRevision(prompt, known, listed);
        }
        const cls = classification || (prompt.relation ? { relation: prompt.relation, extracted: prompt.extracted } : null)
          || classifyPrompt({ text: prompt.text, requirements: reqsNow.filter((r) => !otherTask.includes(r.promptId)), peerPrompts });
        const relation = cls.relation;
        const extracted = cls.extracted || { requirements: [] };
        if (isBareGoOn(prompt.text)) return { relation, reqIds: [], taskIds: [], acIds: [] }; // orders nothing new
        const pid = prompt.promptId;
        const targets = (relation.targets || []).filter((id) => s.reqs[id]);
        const target = targets[0] ? s.reqs[targets[0]] : null;
        const type = relation.type;
        let ws;
        if (target && ['extends', 'refines', 'defect', 'supersedes', 'priority'].includes(type)) ws = target.ws;
        // Steering that changes existing tasks' requirements: the exact same text again for the same task is a no-op.
        const steerKey = targets.length ? steerKeyOf(prompt.text) : null;
        const targetTasks = steerKey ? targets.flatMap((tid) => g.tasksForReq(tid)) : [];
        const steered = STEER_TYPES.has(type) ? targetTasks.filter((t) => t.status !== 'cancelled') : [];
        // Only while the matched work is still open: the same defect text after verification reopens the work.
        // Fix tasks of an earlier identical prompt hang off child requirements of the target: they count too.
        const childTasks = steerKey ? Object.values(s.reqs).filter((r) => r.parent && targets.includes(g.rootOf(r.id)) && !targets.includes(r.id)).flatMap((r) => g.tasksForReq(r.id)) : [];
        if (steerKey && [...targetTasks, ...childTasks].some((t) => OPEN_STEER.has(t.status) && (t.steerKeys || []).includes(steerKey))) {
          return { relation, reqIds: [], taskIds: [], acIds: [], workstream: target?.ws, deduped: true };
        }
        if (!ws) ws = g.addWorkstream((extracted.requirements[0]?.text || prompt.text).slice(0, 60));
        const reqIds = []; const taskIds = []; const acIds = [];
        const cands = extracted.requirements.length ? extracted.requirements : [{ text: prompt.text, kind: 'feature', priority: 'normal', files: [] }];
        // The same request again in its own session while all of its work is open adds nothing; after verification it reopens the work.
        let openKeys; // built once, not once per new requirement
        const openTwin = (c) => (openKeys ||= new Set(reqsNow.filter((r) => live(r) && !r.parent && !otherTask.includes(r.promptId) && g.tasksForReq(r.id).some((t) => OPEN_STEER.has(t.status))).map((r) => steerKeyOf(r.text)))).has(steerKeyOf(c.text));
        if (type !== 'supersedes' && cands.every(openTwin)) return { relation, reqIds: [], taskIds: [], acIds: [], workstream: target?.ws, deduped: true };
        let cursor = 0;
        for (const c of cands) {
          // Source span (char offsets into the stored prompt text) when the sentence is found verbatim after the previous one.
          const at = typeof c.text === 'string' && c.text ? prompt.text.indexOf(c.text, cursor) : -1;
          const span = at >= 0 ? { start: at, end: at + c.text.length } : approxSpan(prompt.text, c.text, cursor);
          if (span && !span.kind) cursor = span.end;
          const kind = type === 'defect' && c.kind === 'feature' ? 'defect' : c.kind;
          const parent = target && ['extends', 'refines', 'defect'].includes(type) ? target.id : undefined;
          const req = g.addRequirement({ promptId: pid, text: c.text, kind, priority: c.priority, workstream: ws, parent, span });
          if (!req) continue;
          reqIds.push(req.id);
          if (c.suggestions?.length && kind !== 'suggestion') emit('req.update', { id: req.id, patch: { suggestions: c.suggestions } });
          if (isRestriction(kind, c.text)) { reduce('req.update', { id: req.id, patch: { status: 'active' } }); continue; }
          // V5-01 (085): explicitly deferred work is recorded as deferred with its own wording as the owner-visible reason.
          if (kind === 'deferred') { g.deferRequirement(req.id, `deferred by the source: ${c.text}`); continue; }
          const task = g.addTask({ reqIds: [req.id], title: c.text, workstream: ws, paths: c.files, steerKey });
          const ac = task && g.addAc({ taskId: task.id, reqId: req.id });
          if (task) taskIds.push(task.id);
          if (ac) acIds.push(ac.id);
          for (const tid of targets) {
            if (type === 'extends' || type === 'priority') g.addEdge({ from: req.id, to: tid, type: 'RELATES_TO', promptId: pid });
            if (type === 'refines') {
              g.addEdge({ from: req.id, to: tid, type: 'RELATES_TO', promptId: pid });
              for (const old of g.tasksForReq(tid)) {
                if (task) g.addEdge({ from: task.id, to: old.id, type: 'MODIFIES', promptId: pid });
                if (old.status === 'verified' || old.status === 'done_unverified') g.invalidateTask(old.id);
              }
            }
            if (type === 'defect') {
              g.addEdge({ from: req.id, to: tid, type: 'REGRESSES', promptId: pid });
              const root = g.rootOf(tid);
              if (root && root !== tid) g.addEdge({ from: req.id, to: root, type: 'REGRESSES', promptId: pid });
              for (const old of [...g.tasksForReq(tid), ...(root && root !== tid ? g.tasksForReq(root) : [])]) {
                if (old.status === 'verified' || old.status === 'done_unverified') g.invalidateTask(old.id);
              }
            }
            if (type === 'supersedes') {
              g.addEdge({ from: req.id, to: tid, type: 'SUPERSEDES', promptId: pid });
              emit('req.update', { id: tid, patch: { status: 'superseded', supersededBy: req.id } });
              for (const old of g.tasksForReq(tid)) {
                if (old.status === 'verified') g.invalidateTask(old.id);
                else emit('task.update', { id: old.id, patch: { status: 'cancelled', ts: Date.now() } });
              }
            }
            if (type === 'ambiguous') {
              g.addEdge({ from: req.id, to: tid, type: 'RELATES_TO', promptId: pid });
              // Idempotent: re-marking an already-conflicted req emitted one event per candidate x target.
              if (s.reqs[tid]?.status !== 'conflict') emit('req.update', { id: tid, patch: { status: 'conflict' } });
              if (s.reqs[req.id]?.status !== 'conflict') emit('req.update', { id: req.id, patch: { status: 'conflict' } });
            }
            if (type === 'independent' && (kind === 'ui' || kind === 'test')) g.addEdge({ from: req.id, to: tid, type: 'RELATES_TO', promptId: pid });
          }
          if (type === 'independent' && task && (kind === 'ui' || kind === 'test')) {
            for (const tid of targets) for (const old of g.tasksForReq(tid)) g.addEdge({ from: task.id, to: old.id, type: 'MODIFIES', promptId: pid });
          }
        }
        // V5-01 (163): each revision records its predecessor, the steering prompt and the exact new requirement(s) it brought.
        for (const t of steered) emit('task.revise', { id: t.id, key: steerKey, promptId: pid, reqIds }, `task.revise:${t.id}:${steerKey}`);
        return { relation, reqIds, taskIds, acIds, workstream: ws };
      } catch { return null; }
    },
    invalidateTask(taskId) {
      const t = s.tasks[taskId];
      if (!t) return false;
      emit('task.update', { id: taskId, patch: { status: 'invalidated', ts: Date.now() } });
      for (const id of t.acIds || []) if (s.acs[id]?.status === 'verified') emit('ac.update', { id, patch: { status: 'stale' } });
      return true;
    },

    closedItems() {
      const reqs = Object.values(s.reqs).filter((r) => r.status === 'superseded' || r.status === 'answered');
      const closedReq = new Set(reqs.map((r) => r.id));
      const tasks = Object.values(s.tasks).filter((t) => t.status === 'cancelled' || (t.reqIds?.length && t.reqIds.every((r) => closedReq.has(r))));
      const closedTask = new Set(tasks.map((t) => t.id));
      const acs = Object.values(s.acs).filter((a) => closedTask.has(a.taskId));
      return { reqs, tasks, acs };
    },
    snapshot() {
      const c = g.closedItems();
      const drop = (list) => new Set(list.map((x) => x.id));
      const dr = drop(c.reqs); const dt = drop(c.tasks); const da = drop(c.acs);
      const pick = (obj, skip) => Object.fromEntries(Object.entries(obj).filter(([k]) => !skip.has(k)));
      return {
        v: 1, rev: s.rev, lastSeq: s.lastSeq, lastId: s.lastId ?? null, counters: s.counters,
        reqs: pick(s.reqs, dr), tasks: pick(s.tasks, dt),
        // ac.reqId is derivable from its task (first reqId) and restored on load; keeps 1000-task snapshots small
        acs: Object.fromEntries(Object.entries(s.acs).filter(([k]) => !da.has(k)).map(([k, a]) => {
          const { reqId, ...rest } = a;
          return [k, reqId && reqId !== s.tasks[a.taskId]?.reqIds?.[0] ? a : rest];
        })),
        edges: s.edges.filter((e) => !dr.has(e.from) && !dr.has(e.to) && !dt.has(e.from) && !dt.has(e.to)),
        workstreams: s.workstreams, blockers: pick(s.blockers, dt),
      };
    },
    _archived: archived,
  };
  return g;
}

// Tail-only read after the snapshot seq: a long mission journal is GBs, and a full readEvents
// on every prompt capture/compact/TodoWrite cost ~10 s to return a handful of events. The tail is
// trusted only when it anchors at the snapshot event (same seq AND same id — a seq regression after lost
// meta.json reuses seqs) and is gap-free; otherwise full read (same result). No recorded id -> full read.
function readEventsSince(projectRoot, missionId, sinceSeq, sinceId) {
  if (sinceSeq > 0 && typeof sinceId === 'string' && sinceId) {
    try {
      const tail = readEventsTail(projectRoot, missionId, sinceSeq);
      if (tail && tail.anchorSeq === sinceSeq && tail.anchorId === sinceId && Array.isArray(tail.events)
        && tail.events.every((e, i) => e.seq === sinceSeq + i + 1)) return tail.events;
    } catch { /* fall through to the full read */ }
  }
  return readEvents(projectRoot, missionId, sinceSeq);
}

// Advance lastSeq/lastId to the newest event seen (the snapshot anchor checked by the next tail read).
function noteLast(g, events) {
  for (const e of events || []) {
    if (Number.isFinite(e?.seq) && e.seq >= g.state.lastSeq) { g.state.lastSeq = e.seq; g.state.lastId = e.id ?? null; }
  }
}

// Older runtimes linked requirements without a cap and left a graph.json of up to ~190 MB, which takes several times a hook's
// deadline to parse, so it was never read and never rewritten. Nearly all of it is surplus RELATES_TO links: above this size
// they are cut from the text before parsing, by the same first-MAX_RELATED-per-requirement rule createGraph applies.
export const OVERSIZED_GRAPH_BYTES = 4 * 1024 * 1024;
// Matched by the native regex and copied in runs: a replace callback or a walk in JS over 3 million links costs several times
// as much. A quote inside a JSON string is escaped, so only edge objects match; a link of another shape stays for createGraph.
const RELATED_LINK = /\{"from":"([\w-]+)","to":"[\w-]+","type":"RELATES_TO"(?:,"promptId":(?:"[\w-]*"|null))?\},?/g;
function cutSurplusLinks(text) {
  const link = new RegExp(RELATED_LINK);
  const seen = new Map();
  const out = [];
  let kept = 0;
  for (let m = link.exec(text); m; m = link.exec(text)) {
    const n = seen.get(m[1]) ?? 0;
    if (n < MAX_RELATED) { seen.set(m[1], n + 1); continue; }
    if (m.index > kept) out.push(text.slice(kept, m.index));
    kept = link.lastIndex;
  }
  out.push(text.slice(kept));
  return out.join('').replace(',],"workstreams":', '],"workstreams":');
}
function readWithoutSurplusLinks(projectRoot, missionId) {
  try {
    const file = path.join(missionDir(projectRoot, missionId), 'graph.json');
    return fs.statSync(file).size > OVERSIZED_GRAPH_BYTES ? JSON.parse(cutSurplusLinks(fs.readFileSync(file, 'utf8'))) : null;
  } catch { return null; } // read as it is
}

export async function loadGraph({ projectRoot, missionId } = {}) {
  try {
    let snap = readWithoutSurplusLinks(projectRoot, missionId) || readSnapshot(projectRoot, missionId);
    // V5-01: a graph.json that exists but cannot be read (torn/corrupt write) is a material failure. Fallback: the whole
    // event log is replayed (the snapshot is only a cache) and the exact condition is kept on g.recovery for callers.
    let recovery = null;
    if (!snap || typeof snap !== 'object' || Array.isArray(snap)) {
      const file = path.join(missionDir(projectRoot, missionId), 'graph.json');
      if (fs.existsSync(file)) recovery = { condition: 'graph-snapshot-unreadable', file: 'graph.json', fallback: 'rebuilt-from-events' };
      snap = null;
    }
    const g = createGraph(snap);
    g.missionId = missionId || null; g.projectRoot = projectRoot || null;
    if (recovery) g.recovery = recovery;
    try {
      const b = JSON.parse(fs.readFileSync(path.join(missionDir(projectRoot, missionId), 'bindings.json'), 'utf8'));
      for (const [iid, v] of Object.entries(b)) g.apply('bind', { iid, taskId: v.taskId, reqIds: v.reqIds });
    } catch { /* no bindings yet */ }
    const events = readEventsSince(projectRoot, missionId, g.state.lastSeq, g.state.lastId);
    for (const e of events) if (e.kind !== 'prompt' && e.data) { g.apply(e.kind, e.data); g.state.lastSeq = Math.max(g.state.lastSeq, e.seq); }
    noteLast(g, events);
    if (recovery) recovery.events = events.filter((e) => e.kind !== 'prompt').length;
    g.reclassifyLive();
    return g;
  } catch { return createGraph(); }
}

// Event kinds the reducer folds into graph state (keep in sync with reduce() above).
export const GRAPH_EVENT_KINDS = new Set(['req.add', 'req.update', 'task.add', 'task.update', 'ac.add', 'ac.update', 'ac.reject',
  'edge.add', 'ws.add', 'bind', 'blocker.set', 'blocker.clear']);

export async function persistGraph(graph, { projectRoot, missionId, expectGraphSeq } = {}) {
  try {
    let events = 0; let spooled = 0;
    const since = graph.state.lastSeq; const sinceId = graph.state.lastId;
    const r = await appendEvents(projectRoot, missionId, graph.drainEvents().map((ev) => ({ kind: ev.kind, dedupeKey: ev.dedupeKey, data: ev.data })),
      Number.isFinite(expectGraphSeq) ? { expectGraphSeq, conflictKinds: GRAPH_EVENT_KINDS } : {});
    if (r.conflict) return { ok: false, conflict: true, events: 0, spooled: 0 };
    for (const e of r.events) events += 1;
    spooled += r.spooled || 0;
    // Nothing reached the journal: a snapshot would hold events that are not in it (the drain may number them differently or
    // drop them), and the next load would build on that. The drained entries reach the graph from the journal.
    if (!r.ok) return { ok: spooled > 0, events: 0, spooled };
    // Without expectGraphSeq another session may have written graph events since this graph was loaded. Saving this view
    // as the snapshot would move the anchor past them and lose them for good: snapshot the journal's own order instead.
    let view = graph;
    if (!Number.isFinite(expectGraphSeq) && r.events.length) {
      const ours = new Set(r.events.map((e) => e.id));
      if (readEventsSince(projectRoot, missionId, since, sinceId).some((e) => GRAPH_EVENT_KINDS.has(e.kind) && !ours.has(e.id))) view = await loadGraph({ projectRoot, missionId });
    }
    if (view === graph) noteLast(graph, r.events);
    const closed = graph.closedItems();
    const base = path.join(missionDir(projectRoot, missionId), 'graph-archive');
    for (const kind of ['reqs', 'tasks', 'acs']) {
      for (const item of closed[kind]) {
        if (graph._archived.has(item.id)) continue;
        graph._archived.add(item.id);
        appendJsonlSync(base, { kind, item });
      }
    }
    writeSnapshot(projectRoot, missionId, view.snapshot());
    // Atomic (tmp + rename): another session loads this file unlocked, and a half-written copy reads as "no bindings" -
    // its next save would then write that empty set back. The binds it holds are not replayed from the journal.
    writeJsonAtomicFile(path.join(missionDir(projectRoot, missionId), 'bindings.json'), view.exportBindings());
    return { ok: true, events, spooled };
  } catch (e) { return { ok: false, error: String(e?.message || e) }; }
}

// Optimistic load -> mutate -> persist. A foreign graph event since load means our minted ids may collide: reload and
// redo fn (so fn must be safe to re-run). Every round lets at least one writer through, so `attempts` covers that many
// writers at once; after it fall back to the unconditional persist (fail-open).
export async function mutateGraph({ projectRoot, missionId } = {}, fn, { attempts = 10, shouldPersist } = {}) {
  let g = null; let value; let p = null;
  for (let i = 1; i <= attempts; i += 1) {
    g = await loadGraph({ projectRoot, missionId });
    const seq = g.state.lastSeq;
    value = await fn(g);
    if (shouldPersist && !shouldPersist(value, g)) return { ok: true, value, graph: g, persisted: null };
    const last = i >= attempts;
    p = await persistGraph(g, last ? { projectRoot, missionId } : { projectRoot, missionId, expectGraphSeq: seq });
    if (last && i > 1) p = { ...p, forced: true }; // unconditional after repeated conflicts: a colliding id may be dropped
    if (!p.conflict) break;
    if (i > 1) await new Promise((r) => { setTimeout(r, 2 + Math.random() * 6 * i); });
  }
  return { ok: Boolean(p?.ok), value, graph: g, persisted: p };
}
