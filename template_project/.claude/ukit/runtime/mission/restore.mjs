// Mission restoration renderer (WP3). Contract:
//   renderRestore({projectRoot, missionId, sessionKey, git:{head,branch,dirty,remoteHash,repoRoot}, maxChars=6000, now?})
//       -> Promise<{text, hash, deduped, mismatches[]}>
//   Authoritative state (graph + journal + decision events) is read live; the latest checkpoint is used only for the HEAD
//   comparison and the objective. Order: identity -> owner STOP/blockers -> active task + AC -> active reqs (<=12, with
//   prompt ids) -> decisions -> pending/failures -> labelled hypotheses/assumptions -> next action -> recall pointers.
//   Identity mismatch -> text starts with `RECONCILE BEFORE MUTATING: ...`.
//   Same hash as active.json sessions[sessionKey].lastInjectHash -> one-line pointer, deduped:true.
//   Hard cap maxChars (tail is cut first, so the highest-priority sections survive). No secrets: journal text is pre-redacted
//   and every rendered line is redacted again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createGraph, graphOversized, loadGraph } from './graph.mjs';
import { listPrompts, masterBindings } from './journal.mjs';
import { latestCheckpoint, buildBuckets } from './checkpoint.mjs';
import { redactText } from './redact.mjs';
import { maintainMissionLocked, missionDir, readActive, reservedSafe, updateActive } from './store.mjs';
import { activeTaskOf, buildWorkingMemory, readMemoryItems } from './working.mjs';
import { publishDecision, readPlan, renderPlan, standingOwnerStop } from './plan.mjs';
import { goalStatus, jobLiveness, predecessorGoals, renderGoal, staleDispatches } from './goal.mjs';
import { controllerStatus } from './controller.mjs';
import { languageState, renderLanguageLine } from './language.mjs';
import { listMaterials } from './materials.mjs';

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const short = (h) => String(h || '').slice(0, 7);
function activePlaybook(projectRoot, missionId) {
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(missionDir(projectRoot, missionId), 'playbook-active.json'), 'utf8'));
    if (!rec?.id || typeof rec.id !== 'string') return '';
    return `ACTIVE PLAYBOOK ${clip(rec.id, 60)}: keep its numbered steps as todos (skip: <reason> / n/a: <reason>) and end with its Reply contract${typeof rec.file === 'string' && rec.file ? `; re-read ${clip(rec.file, 200)}` : ''}.`;
  } catch { return ''; }
}

function identityMismatches({ active, missionId, sessionKey, git, cp, projectRoot }) {
  const out = [];
  if (active.activeMissionId && active.activeMissionId !== missionId) out.push(`mission differs (active ${active.activeMissionId}, restoring ${missionId})`);
  const sess = active.sessions?.[reservedSafe(sessionKey)];
  if (sess?.missionId && sess.missionId !== missionId) out.push(`session ${sessionKey} is bound to ${sess.missionId}`);
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(String(p)); } };
  const repo = git.repoRoot || null;
  if (active.repoRoot && repo && real(active.repoRoot) !== real(repo)) out.push('repository root differs from mission repository');
  else if (active.repoRoot && !repo && projectRoot && real(active.repoRoot) !== real(projectRoot)) out.push('project root differs from mission repository');
  if (active.remoteHash && git.remoteHash && active.remoteHash !== git.remoteHash) out.push('git remote differs from mission remote');
  if (cp?.git?.branch && git.branch && cp.git.branch !== git.branch) out.push(`branch changed (${cp.git.branch} -> ${git.branch})`);
  if (cp?.git?.head && git.head && cp.git.head !== git.head) out.push(`HEAD moved since checkpoint (${short(cp.git.head)} -> ${short(git.head)})`);
  // V5-09 #243: the recorded controller lease is compared with the restoring session; another live holder owns plan writes.
  try {
    const lease = projectRoot && missionId ? controllerStatus(projectRoot, missionId) : null;
    if (lease?.held && lease.active && lease.owner && lease.owner !== sessionKey) out.push(`controller lease held by ${lease.owner} (generation ${lease.generation}), not by this session`);
  } catch { /* advisory */ }
  return out;
}

// Jobs the owner STOP asked to end that still run, or may still run because their process cannot be identified.
const stoppedJobLines = (jobs) => jobs.filter((x) => x.stillAlive || x.mayStillRun).slice(0, 5).map((j) => (j.stillAlive
  ? `- STILL ALIVE after owner STOP: job ${j.taskId} pid ${j.pid} — kill it (UKit cannot) then \`ukit mission job end ${j.taskId} killed\``
  : `- MAY STILL RUN after owner STOP: job ${j.taskId} pid ${j.pid} (UKit cannot tell whether that pid is still this job) — check what it is; if it is the job, kill it, then \`ukit mission job end ${j.taskId} killed\``));

// What a restore can still say when graph.json is too large to read in time: the last checkpoint and the ledger. Older runtimes
// capped the checkpoint's lists without keeping their length (40 tasks, 20 restrictions), so a full list reads "or more".
function oversizedLines({ cp, prompts, plan, nextAction }) {
  const L = [];
  const count = (list, cap) => `${list.length}${list.length >= cap ? ' or more' : ''}`;
  const open = cp?.pending || [];
  const active = open.find((t) => t.id === cp?.activeTaskId);
  const ids = cp?.activeReqIds || [];
  const reqCount = cp?.activeReqCount ?? count(ids, 60);
  L.push(`TASK GRAPH NOT READ (graph.json too large to read in time; a later prompt, maybe not the next one, rewrites it small). Tasks below are ${cp ? `from checkpoint #${cp.seq}` : 'unknown: no checkpoint'}; later owner prompts override them`);
  // Next step and open work lead, so a small size cap still keeps them.
  // With a plan only the plan's own step counts: the checkpoint's may be older than a milestone that is done since.
  if (!plan) L.push(`NEXT: ${clip(nextAction, 200)}${cp ? ` (as of checkpoint #${cp.seq}; check it is not already done)` : ''}`);
  if (active) L.push(`ACTIVE TASK ${active.id} [${active.status}]: ${clip(active.title, 160)}`);
  if (open.length) L.push(`PENDING (${count(open, 40)} open tasks${cp.activeTaskId ? `, active ${cp.activeTaskId}` : ''}):`);
  const rest = open.filter((t) => t !== active);
  for (const t of rest.slice(0, 10)) L.push(`- ${t.id} ${t.status}: ${clip(t.title, 100)}`);
  if (rest.length > 10) L.push(`- +${rest.length - 10} more (use recall)`);
  if (cp) L.push(`NOT INCLUDED, read before relying on them: texts of ${reqCount} active requirements (ukit mission detail <R-id>${ids.length ? `; ${ids.slice(0, 12).join(' ')}${ids.length > 12 ? ` +${ids.length - 12} more` : ''}` : ''}) and the acceptance criteria${cp.activeTaskId ? ` of the active task (ukit mission detail ${cp.activeTaskId})` : ''}`);
  const asked = prompts.filter((p) => p.origin === 'user');
  if (asked.length) L.push(`LATEST OWNER REQUESTS${asked.length > 5 ? ` (last 5 of ${asked.length}; earlier: ukit mission raw <P-id>)` : ''}:`);
  for (const p of asked.slice(-5)) L.push(`- ${p.promptId}: ${clip(p.text, 240)}`);
  const limits = cp?.restrictions || [];
  if (limits.length) L.push(`RESTRICTIONS (${count(limits, 20)}${limits.length > 12 ? ', showing 12; the others: ukit mission recall "<query>"' : ''}):`);
  for (const r of limits.slice(0, 12)) L.push(`RESTRICTION ${r.id} (${r.promptId}): ${clip(r.text, 140)}`);
  return L;
}

export async function renderRestore({ projectRoot, missionId, sessionKey = 'default', git = {}, maxChars = 6000 } = {}) {
  try {
    maintainMissionLocked(projectRoot, missionId); // stat-only unless a pre-cap segment is oversized
    const big = graphOversized(projectRoot, missionId); // then the graph is not read: it cannot be parsed in time
    const g = big ? createGraph() : await loadGraph({ projectRoot, missionId });
    const active = readActive(projectRoot);
    const cp = latestCheckpoint(projectRoot, missionId);
    const prompts = listPrompts(projectRoot, missionId);
    const items = readMemoryItems(projectRoot, missionId);
    const b = buildBuckets(g, items, prompts);
    if (big && cp?.stop) b.stop = cp.stop;
    const working = big ? { nextAction: cp?.nextAction || 'continue the latest owner request below' } : await buildWorkingMemory({ projectRoot, missionId, graph: g, items });
    const mism = identityMismatches({ active, missionId, sessionKey, git: git || {}, cp, projectRoot });
    const L = [];
    if (mism.length) L.push(`RECONCILE BEFORE MUTATING: ${mism.join('; ')}. Re-verify state (git status, task ownership) before any write.`);
    L.push(`[mission ${missionId}] objective ${b.objective.promptId || '?'}: ${clip(b.objective.text, 240)}`);
    L.push(`repo ${git.branch || cp?.git?.branch || '?'}@${short(git.head || cp?.git?.head) || '?'}${git.dirty ? ' dirty' : ''} | checkpoint ${cp ? `#${cp.seq} (${cp.trigger})` : 'none'} | graph rev ${big ? cp?.graphRev ?? '?' : g.state.rev}`);
    // V5-01: the exact recovery condition of a material graph failure is named, never silently absorbed.
    if (g.recovery) L.push(`RECOVERY ${g.recovery.condition}: ${g.recovery.file} unreadable; task graph ${g.recovery.fallback} (${g.recovery.events ?? 0} journal event(s) replayed); the next graph write rewrites it`);

    const standingStop = standingOwnerStop(prompts);
    if (standingStop || b.stop.blockers.length) {
      L.push('OWNER STOP / BLOCKERS (context refresh does not re-authorize):');
      if (standingStop) L.push(`- owner STOP in ${standingStop.promptId}: wait for a new owner prompt`);
      for (const bl of b.stop.blockers.slice(0, 8)) L.push(`- ${bl.taskId} blocked [${bl.code}]: ${clip(bl.reason, 120)}`);
      if (big && b.stop.blockers.length > 8) L.push(`- +${b.stop.blockers.length - 8} more blocked (ukit mission status)`);
    }

    // Durable plan (only when one was set): derived from plan events; precedes task detail so it survives the cap.
    const plan = readPlan(projectRoot, missionId);
    if (plan) L.push(renderPlan(plan, 900));
    // Open work and limits go here, ahead of the long goal section the size cap may cut; every list says what it leaves out.
    if (big) L.push(...oversizedLines({ cp, prompts, plan, nextAction: working.nextAction }));
    // V5-09 #225: only a GENUINE outstanding approval is listed - a release-grant still missing for the current candidate's version.
    // A granted one is consumed, one bound to a superseded candidate is re-asked once for the new candidate, a stopped or already
    // published version needs none. The grant is never inferred or self-issued here.
    try {
      const ver = plan?.candidate?.version;
      const pd = ver ? publishDecision(plan, { version: ver }) : null;
      if (pd && pd.decision === 'not-eligible' && pd.missing.includes('release-grant')) {
        L.push(`APPROVALS awaiting the owner (candidate ${clip(plan.candidate.id, 24)}): release-grant for publish@${clip(ver, 40)} - ask once, never self-grant`);
      }
    } catch { /* advisory */ }

    // Session Goal (V5-02): identity, stop state and open jobs survive a new session.
    // A new session (resume after exit/compaction under a different session id) has no goal of its own yet: show the
    // mission's goal from the predecessor session(s) so its children are not silently lost (A02).
    // Each predecessor session's goal is folded on its own (a merged fold lets one session's later goal hide another's
    // still-running children); open work first. Liveness is read under the session that launched the job.
    const own = goalStatus(projectRoot, missionId, sessionKey);
    const preds = own ? [] : predecessorGoals(projectRoot, missionId, { exclude: sessionKey });
    const goal = own || preds[0]?.goal || null;
    const goalSession = own ? sessionKey : preds[0]?.sessionKey;
    if (goal) {
      L.push(`${renderGoal(goal)}${goal.stopped ? ' [STOPPED]' : ''}${own ? '' : ' [from a previous session]'}`);
      const stale = staleDispatches(g, goal.dispatches);
      const staleIds = new Set(stale.map((d) => d.toolUseId));
      for (const d of stale.slice(0, 5)) L.push(`- STALE dispatch ${d.toolUseId}: launched under ${d.taskId} r${d.launchedRevision}, task now r${d.currentRevision} (worker saw older requirements)`);
      if (goal.stopped) for (const j of stoppedJobLines(jobLiveness({ projectRoot, missionId, sessionKey: goalSession }))) L.push(j);
      for (const j of goal.openJobs.slice(0, 5)) L.push(`- open job ${j.taskId || j.toolUseId}${j.description ? `: ${clip(j.description, 60)}` : ''}`);
      // V5-01 A02/A03: every child dispatch (not only background ones) with its state and next action, so a new session
      // can tell which workers are live, which finished and what to do with each. Running first, then the newest ended.
      const kids = [...goal.dispatches.filter((d) => d.status === 'running'), ...goal.dispatches.filter((d) => d.status !== 'running').reverse()];
      const nextOf = (d) => (d.status === 'running' ? (d.stopRequested ? 'stop requested: confirm it ended' : 'await its result (do not relaunch)')
        : d.status === 'completed' ? 'integrate and verify its result' : d.status === 'failed' ? 'diagnose; retry or escalate once' : 'decide whether to relaunch');
      if (kids.length) L.push(`CHILDREN (${kids.length}):`);
      for (const d of kids.slice(0, 8)) L.push(`- ${d.toolUseId} [${d.status}${d.background ? ', background' : ''}]${d.taskId ? ` ${d.taskId} r${d.taskRevision ?? 1}` : ''}${staleIds.has(d.toolUseId) ? ' STALE' : ''}${d.reconcile?.length ? ` RECONCILE (${d.reconcile.map((m) => `${m.what} was ${m.launched}, now ${m.current}`).join('; ')})` : ''}${d.description ? `: ${clip(d.description, 60)}` : ''} -> ${nextOf(d)}`);
      if (kids.length > 8) L.push(`- +${kids.length - 8} more dispatches (ukit mission status)`);
    }
    for (const p of preds.slice(1).filter((x) => x.goal.openJobs.length).slice(0, 3)) {
      L.push(`${renderGoal(p.goal)}${p.goal.stopped ? ' [STOPPED]' : ''} [from a previous session]`);
      if (p.goal.stopped) for (const j of stoppedJobLines(jobLiveness({ projectRoot, missionId, sessionKey: p.sessionKey }))) L.push(j);
      for (const d of p.goal.dispatches.filter((x) => x.status === 'running').slice(0, 5)) L.push(`- ${d.toolUseId} [running${d.background ? ', background' : ''}]${d.description ? `: ${clip(d.description, 60)}` : ''} -> ${d.stopRequested ? 'stop requested: confirm it ended' : 'await its result (do not relaunch)'}`);
    }

    // V5-06: the playbook the router injected for this mission (playbook-active.json) is named after compaction, because the
    // injected <ukit-playbook> block does not survive a summary and a continuation prompt does not re-inject the body.
    const pb = activePlaybook(projectRoot, missionId);
    if (pb) L.push(pb);

    const task = big ? null : activeTaskOf(g);
    if (task) {
      L.push(`ACTIVE TASK ${task.id} [${task.status}]: ${clip(task.title, 160)}${task.paths?.length ? ` (paths: ${task.paths.slice(0, 5).join(', ')})` : ''}`);
      for (const ac of working?.ac || []) L.push(`- ${ac.id} ${ac.status}: ${clip(ac.text, 140)}`);
    }

    const reqs = b.activeReqIds.slice(0, 12).map((id) => g.state.reqs[id]).filter(Boolean);
    if (reqs.length) {
      const total = b.activeReqCount ?? b.activeReqIds.length; // the id list is capped; a long master has more (V5-01)
      L.push(`ACTIVE REQUIREMENTS (${total}${total > 12 ? `, showing 12; the full text: ukit mission raw ${reqs.at(-1).promptId}` : ''}):`);
      for (const r of reqs) L.push(`- ${r.id} (${r.promptId}) [${r.status}] ${clip(r.text, 140)}`);
    }
    const sup = Object.values(g.state.reqs).filter((r) => r.status === 'superseded').slice(0, 5);
    for (const r of sup) L.push(`- ${r.id} superseded by ${r.supersededBy} (history kept)`);

    if (items.decisions.length) {
      L.push('DECISIONS:');
      for (const d of items.decisions.slice(-8)) L.push(`- ${d.id} [${d.status || 'accepted'}] ${clip(d.text, 140)}`);
    }
    const pend = b.pending.filter((t) => t.id !== task?.id).slice(0, 10);
    if (!big && (pend.length || b.failures.length)) {
      L.push(`PENDING (${b.pending.length} open tasks)${b.failures.length ? ' / FAILURES' : ''}:`);
      for (const t of pend) L.push(`- ${t.id} ${t.status}: ${clip(t.title, 100)}`);
      if (b.pending.length > pend.length + (task ? 1 : 0)) L.push(`- +${b.pending.length - pend.length - (task ? 1 : 0)} more (use recall)`);
      for (const f of b.failures.slice(-5)) L.push(`- FAILURE ${f.id}: ${clip(f.text, 120)}`);
    } else if (big && b.failures.length) {
      L.push(`FAILURES (${b.failures.length}${b.failures.length > 5 ? ', showing the last 5' : ''}):`);
      for (const f of b.failures.slice(-5)) L.push(`- FAILURE ${f.id}: ${clip(f.text, 120)}`);
    }
    // V5-01 (183/303): required material still missing keeps its source prompt, so a new session knows the exact dependency.
    for (const m of masterBindings(projectRoot, missionId, prompts).slice(-3)) L.push(`MASTER ${m.file} (${m.promptId}, sha256 ${m.sha256.slice(0, 12)}): ${m.state === 'bound' ? 'unchanged since capture' : m.state === 'changed' ? `CHANGED since capture; admit it first: ukit mission capture --master ${m.file}` : `file is gone; the admitted text is kept (ukit mission raw ${m.promptId})`}`);
    for (const m of listMaterials(projectRoot, missionId).filter((x) => x.status === 'missing').slice(0, 5)) L.push(`MISSING MATERIAL ${m.ref} (referenced by ${m.promptId}): place it in the project root; the next capture ingests it into this task`);
    for (const h of b.hypotheses.slice(-5)) L.push(`HYPOTHESIS (unverified${h.source ? `, source ${clip(h.source, 80)}` : ''}) ${h.id}: ${clip(h.text, 140)}`);
    for (const a of b.assumptions.slice(-5)) L.push(`ASSUMPTION (needs validation) ${a.id}: ${clip(a.text, 140)}`);
    // V5-20: the language path (binding, per-prompt direct/normalized/pending, call count) is derived from disk, so a
    // reconnect or a post-compaction session keeps the same selection and never re-translates a normalized prompt.
    try { const ll = renderLanguageLine(languageState({ projectRoot, missionId, prompts })); if (ll) L.push(ll); } catch { /* advisory */ }
    if (!plan && !big) L.push(`NEXT: ${clip(working?.nextAction, 200)}`);
    L.push(`Recall: ukit mission recall "<query>" | detail <R-/T-/D- id> | raw <P- id> (earliest prompt ${prompts[0]?.promptId || 'P-1'} stays recoverable)`);

    let text = redactText(L.join('\n')).text;
    if (text.length > maxChars) text = `${text.slice(0, Math.max(0, maxChars - 1))}…`;
    const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
    const sess = active.sessions?.[reservedSafe(sessionKey)];
    if (sess?.lastInjectHash === hash) {
      // G22: the pointer may land in a fresh context window (same-id resume, compact without a new checkpoint), so it
      // still names a standing owner STOP and the durable plan's next step — the two facts a new window must not lose.
      const keep = [standingStop ? `owner STOP in ${standingStop.promptId}: wait for a new owner prompt` : '',
        plan ? L.flatMap((l) => l.split('\n')).find((l) => l.startsWith('- next (')) || '' : '', pb ? pb.replace(/; re-read .*$/, '') : '']
        .filter(Boolean).map((x) => clip(x.replace(/^- /, ''), 220)).join('; ');
      return { text: `[mission ${missionId}] context unchanged since last restore (${hash})${keep ? `; ${keep}` : ''}; recall: ukit mission recall "<query>"`, hash, deduped: true, mismatches: mism };
    }
    try {
      // re-read under the store's lock: other sessions bind themselves while this restore is being built
      updateActive(projectRoot, (now) => { now.sessions[reservedSafe(sessionKey)] = { ...(now.sessions[reservedSafe(sessionKey)] || { missionId }), lastInjectHash: hash, lastInjectAt: Date.now() }; });
    } catch { /* dedupe is best effort */ }
    return { text, hash, deduped: false, mismatches: mism };
  } catch (e) {
    return { text: `[mission ${missionId}] restore unavailable (${String(e?.message || e).slice(0, 80)}); read .ukit/storage/mission`, hash: null, deduped: false, mismatches: [] };
  }
}
