// Mission drift detectors (WP2), graph-only. Contract:
//   detectDrift(graph, {checkpoint?, writtenPaths?, newPromptSinceVerify?, now?, staleMs?}) -> finding[]
//        finding = {code, severity:'warn'|'info', ref, detail}; never throws (returns [] on error).
//   codes: req-without-task, orphan-task, duplicate-task, stale-done-unverified, stale-ac,
//          req-missing-from-checkpoint, write-to-verified-paths, priority-inversion
//   checkpoint = {activeReqIds:[...]}; writtenPaths = paths written this turn (no new prompt => drift);
//   graph is the object from graph.mjs createGraph/loadGraph.
import crypto from 'node:crypto';
import { isRestrictionReq } from './classify.mjs';

export const STALE_DONE_MS = 30 * 60 * 1000;
const live = (r) => r && (r.status === 'active' || r.status === 'conflict') && !isRestrictionReq(r.kind, r.text);
const normPath = (p) => String(p).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
const overlap = (a, b) => { const x = normPath(a); const y = normPath(b); return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`); };

export function detectDrift(graph, { checkpoint, writtenPaths = [], newPromptSinceVerify = false, now = Date.now(), staleMs = STALE_DONE_MS } = {}) {
  const out = [];
  try {
    const s = graph.state;
    const add = (code, ref, detail, severity = 'warn') => out.push({ code, severity, ref, detail });
    const tasks = Object.values(s.tasks);

    for (const r of Object.values(s.reqs)) {
      if (live(r) && !graph.tasksForReq(r.id).some((t) => t.status !== 'cancelled')) add('req-without-task', r.id, 'active requirement has no IMPLEMENTS task');
    }
    for (const t of tasks) {
      if (t.status === 'cancelled') continue;
      if (!(t.reqIds || []).some((id) => s.reqs[id])) add('orphan-task', t.id, 'task implements no known requirement');
      if (t.status === 'done_unverified' && now - (t.ts || now) > staleMs) add('stale-done-unverified', t.id, 'done but unverified past threshold');
    }
    const seen = new Map();
    for (const t of tasks) {
      if (t.status === 'cancelled') continue;
      const key = crypto.createHash('sha1').update(`${(t.reqIds || []).join(',')}|${String(t.title).toLowerCase().trim()}`).digest('hex');
      if (seen.has(key)) add('duplicate-task', t.id, `duplicates ${seen.get(key)}`); else seen.set(key, t.id);
    }
    for (const a of Object.values(s.acs)) if (a.status === 'stale') add('stale-ac', a.id, 'acceptance criterion went stale; re-verify');

    if (checkpoint && Array.isArray(checkpoint.activeReqIds)) {
      const have = new Set(checkpoint.activeReqIds);
      for (const r of Object.values(s.reqs)) if (live(r) && !have.has(r.id)) add('req-missing-from-checkpoint', r.id, 'active requirement absent from latest checkpoint', 'info');
    }

    if (!newPromptSinceVerify && writtenPaths.length) {
      for (const t of tasks) {
        if (t.status === 'verified' && (t.paths || []).some((p) => writtenPaths.some((w) => overlap(p, w)))) add('write-to-verified-paths', t.id, 'writes touch verified task paths without a new prompt');
      }
    }

    const rank = (r) => (r?.priority === 'high' ? 1 : 0);
    const ready = graph.readySet();
    const ip = tasks.filter((t) => t.status === 'in_progress');
    for (const cur of ip) {
      const cr = rank(s.reqs[cur.reqIds?.[0]]);
      const higher = ready.find((t) => rank(s.reqs[t.reqIds?.[0]]) > cr);
      if (higher) add('priority-inversion', cur.id, `${higher.id} is higher priority and ready`);
    }
  } catch { return []; }
  return out;
}
