// Mission semantic checkpoint (WP3). Contract:
//   writeCheckpoint({projectRoot, missionId, trigger, git, graph?, now?}) -> Promise<checkpoint|null>
//        writes <mid>/checkpoints/<seq>.json atomically (tmp+rename), keeps the last 5, never throws.
//   latestCheckpoint(projectRoot, missionId) -> checkpoint|null
//   Checkpoint {v,seq,ts,graphRev,trigger,objective:{promptId,text},facts[{text,src}],activeReqIds,decisions[{id,text,status}],
//     hypotheses[],assumptions[],pending[],failures[],restrictions[],activeTaskId,nextAction,git:{head,branch,dirty},
//     stop:{ownerStop,blockers[]}}
//   Typed buckets never merge. facts come ONLY from verified ACs that hold ac.evidence; a hypothesis linked to an AC
//   (acId) moves to facts only when that AC has evidence. Planned/unverified work is listed under pending, never as done.
import fs from 'node:fs';
import path from 'node:path';
import { loadGraph } from './graph.mjs';
import { listPrompts } from './journal.mjs';
import { missionDir, readJsonFile, writeJsonAtomicFile } from './store.mjs';
import { activeTaskOf, buildWorkingMemory, readMemoryItems } from './working.mjs';
import { readPlan, nextStep } from './plan.mjs';

export const KEEP_CHECKPOINTS = 5;
const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;
const dirOf = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'checkpoints');

function seqs(projectRoot, mid) {
  try { return fs.readdirSync(dirOf(projectRoot, mid)).filter((f) => /^\d+\.json$/.test(f)).map((f) => num(f)).sort((a, b) => a - b); } catch { return []; }
}

export function latestCheckpoint(projectRoot, missionId) {
  const all = seqs(projectRoot, missionId);
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const c = readJsonFile(path.join(dirOf(projectRoot, missionId), `${all[i]}.json`), null);
    if (c) return c;
  }
  return null;
}

export function buildBuckets(g, items, prompts) {
  const first = prompts.find((p) => p.origin === 'user');
  const facts = [];
  for (const ac of Object.values(g.state.acs)) {
    const ev = ac.status === 'verified' ? (ac.evidence || [])[ac.evidence.length - 1] : null;
    if (ev) facts.push({ text: `${ac.id} verified: ${g.acText(ac)}`.slice(0, 200), src: `${ev.kind}:${ev.ref}` });
  }
  const verifiedAc = (id) => id && g.state.acs[id]?.status === 'verified' && (g.state.acs[id].evidence || []).length > 0;
  const hypotheses = [];
  for (const h of items.hypotheses) {
    if (verifiedAc(h.acId)) { const ev = g.state.acs[h.acId].evidence.slice(-1)[0]; facts.push({ text: h.text, src: `${ev.kind}:${ev.ref}` }); } else hypotheses.push({ id: h.id, text: h.text, ...(h.source ? { source: h.source } : {}) });
  }
  const live = Object.values(g.state.reqs).filter((r) => (r.status === 'active' || r.status === 'conflict') && r.kind !== 'question');
  const pending = Object.values(g.state.tasks).filter((t) => !['verified', 'cancelled'].includes(t.status))
    .sort((a, b) => num(a.id) - num(b.id)).slice(0, 40).map((t) => ({ id: t.id, status: t.status, title: t.title.slice(0, 100) }));
  const lastUser = [...prompts].reverse().find((p) => p.origin === 'user');
  const restrictions = Object.values(g.state.reqs).filter((r) => (r.kind === 'prohibition' || r.kind === 'constraint') && r.status !== 'superseded')
    .slice(0, 20).map((r) => ({ id: r.id, text: r.text.slice(0, 160), promptId: r.promptId }));
  return {
    objective: first ? { promptId: first.promptId, text: first.text.slice(0, 300) } : { promptId: null, text: '' },
    facts: facts.slice(-40), hypotheses: hypotheses.slice(-20), pending, restrictions,
    activeReqIds: live.map((r) => r.id).slice(0, 60), activeReqCount: live.length,
    decisions: items.decisions.slice(-30).map((d) => ({ id: d.id, text: d.text, status: d.status || 'accepted' })),
    assumptions: items.assumptions.slice(-20).map((a) => ({ id: a.id, text: a.text })),
    failures: items.failures.slice(-20).map((f) => ({ id: f.id, text: f.text })),
    stop: {
      ownerStop: Boolean(lastUser?.ownerStop),
      blockers: Object.entries(g.state.blockers).map(([taskId, b]) => ({ taskId, code: b.code, reason: String(b.reason || '').slice(0, 120) })).slice(0, 20),
    },
  };
}

export async function writeCheckpoint({ projectRoot, missionId, trigger = 'manual', git = {}, graph, now = Date.now() } = {}) {
  try {
    const g = graph || await loadGraph({ projectRoot, missionId });
    const items = readMemoryItems(projectRoot, missionId);
    const b = buildBuckets(g, items, listPrompts(projectRoot, missionId));
    const working = await buildWorkingMemory({ projectRoot, missionId, graph: g, items, now });
    const all = seqs(projectRoot, missionId);
    const seq = (all[all.length - 1] || 0) + 1;
    const cp = {
      v: 1, seq, ts: now, graphRev: g.state.rev, trigger, ...b,
      activeTaskId: activeTaskOf(g)?.id || null, nextAction: working?.nextAction || '',
      git: { head: git.head || null, branch: git.branch || null, dirty: Boolean(git.dirty) },
    };
    const plan = readPlan(projectRoot, missionId, { now });
    if (plan) {
      const n = nextStep(plan);
      cp.plan = {
        revision: plan.revision, complete: plan.complete, candidate: plan.candidate?.id || null,
        milestones: plan.milestones.map((m) => ({ id: m.id, status: m.status })),
        runningJobs: plan.jobs.filter((j) => j.status === 'running').map((j) => j.jobId),
        lastRelease: plan.releases[plan.releases.length - 1]?.version || null, next: n.kind,
      };
      if (n.action) cp.nextAction = n.action;
    }
    writeJsonAtomicFile(path.join(dirOf(projectRoot, missionId), `${seq}.json`), cp);
    for (const old of seqs(projectRoot, missionId).slice(0, -KEEP_CHECKPOINTS)) {
      try { fs.unlinkSync(path.join(dirOf(projectRoot, missionId), `${old}.json`)); } catch { /* */ }
    }
    return cp;
  } catch { return null; }
}
