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
import { loadGraph } from './graph.mjs';
import { listPrompts, masterBindings } from './journal.mjs';
import { latestCheckpoint, buildBuckets } from './checkpoint.mjs';
import { redactText } from './redact.mjs';
import { maintainMissionLocked, missionDir, readActive, reservedSafe, updateActive } from './store.mjs';
import { activeTaskOf, buildWorkingMemory, readMemoryItems } from './working.mjs';
import { nextStep, publishDecision, readPlan, renderPlan, standingOwnerStop, stopHolding } from './plan.mjs';
import { goalStatus, jobLiveness, predecessorGoals, renderGoal, staleDispatches } from './goal.mjs';
import { controllerStatus } from './controller.mjs';
import { languageState, renderLanguageLine } from './language.mjs';
import { listMaterials } from './materials.mjs';
import { foldIntent, otherSessionReqs } from './classify.mjs';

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

// The restrictions a shortened list leaves out, as "R-13..R-20, R-24": whole ids within the limit, the rest counted.
const HIDDEN_LINE_CHARS = 600;
function hiddenRestrictions(restrictionIds, shown) {
  const out = restrictionIds.filter((id) => !shown.includes(id)).map((id) => Number(id.slice(2))).sort((a, b) => a - b);
  if (!out.length) return '';
  const ranges = [];
  for (const n of out) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else ranges.push([n, n]);
  }
  let line = 'RESTRICTIONS NOT SHOWN, read before acting (ukit mission detail <R-id>): ';
  let left = out.length;
  for (const [a, b] of ranges) {
    const part = `${left === out.length ? '' : ', '}${a === b ? `R-${a}` : `R-${a}..R-${b}`}`;
    if (line.length + part.length > HIDDEN_LINE_CHARS - 40) break;
    line += part;
    left -= b - a + 1;
  }
  return left ? `${line}, and ${left} more not named here` : line;
}

// Text over the cap: the next step and the recall line stay, restrictions are listed first, the requirement header counts what
// is really there and the restrictions left out are named.
function fitRestore({ L, maxChars, block, tail, reqs, total, restrictionIds }) {
  const end = L.splice(L.length - tail).join('\n');
  const before = L.slice(0, block.at);
  const after = L.slice(block.at + block.size);
  const restricts = (r) => r.kind === 'prohibition' || r.kind === 'constraint';
  const ordered = [...reqs.filter(restricts), ...reqs.filter((r) => !restricts(r))];
  const header = (n) => `ACTIVE REQUIREMENTS (${total}${n < total ? `, showing ${n}; the full text: ukit mission raw ${reqs.at(-1).promptId}` : ''}):`;
  const hidden = (shown) => hiddenRestrictions(restrictionIds, shown);
  const room = maxChars - redactText(end).text.length - 1;
  const lines = [];
  const shown = [];
  const section = () => (reqs.length ? [header(shown.length), ...lines, hidden(shown)] : [hidden(shown)]).filter(Boolean).join('\n');
  const need = section().length;
  let head = redactText(before.join('\n')).text;
  if (head.length + need + 1 > room) {
    // A cut head keeps a standing owner STOP whole and first; with almost no room it is the only thing left.
    const isStop = (l) => l.startsWith('- owner STOP in ');
    const stop = redactText(before.filter(isStop).join('\n')).text;
    const other = redactText(before.filter((l) => !isStop(l)).join('\n')).text;
    if (stop && stop.length + need + 3 > room) return `${stop}\n${redactText(end).text}`.slice(0, maxChars);
    head = stop
      ? `${stop}\n${other.slice(0, Math.max(0, room - need - stop.length - 3))}…`
      : `${other.slice(0, Math.max(0, room - need - 2))}…`;
  }
  for (const r of ordered) {
    lines.push(`- ${r.id} (${r.promptId}) [${r.status}] ${clip(r.text, 140)}`);
    shown.push(r.id);
    if (redactText(`${head}\n${section()}`).text.length > room) { lines.pop(); shown.pop(); break; }
  }
  let body = redactText([head, section()].filter(Boolean).join('\n')).text;
  // Whole lines only, the open-task list first: a line cut in the middle ("- pending, worded as t…") says nothing.
  const rest = after.map((l) => redactText(l).text);
  const first = (l) => l.startsWith('PENDING (') || l.startsWith('- pending, worded as');
  const keep = new Set();
  let left = room - body.length;
  for (const pass of [true, false]) {
    rest.forEach((l, i) => { if (first(l) === pass && !keep.has(i) && l.length + 1 <= left) { keep.add(i); left -= l.length + 1; } });
  }
  const kept = rest.filter((_, i) => keep.has(i));
  const more = `… ${rest.length - kept.length} more line(s): ukit mission status`;
  if (kept.length < rest.length && more.length + 1 <= left) kept.push(more);
  if (kept.length) body += `\n${kept.join('\n')}`;
  return `${body}\n${redactText(end).text}`.slice(0, maxChars);
}

// The STOP that still holds the session which asked for this task, if any.
function stopOfTask(g, task, prompts) {
  const asked = new Set((task.reqIds || []).flatMap((id) => [g.state.reqs[id]?.promptId, ...(g.state.reqs[id]?.revisions || []).map((v) => v.promptId)]));
  for (const p of prompts) {
    const stop = p.sessionKey && asked.has(p.promptId) ? stopHolding(prompts, p.sessionKey) : null;
    if (stop) return stop;
  }
  return null;
}

// A task the owner names by its id in this session is this session's too ("Do T-1 now"). While the session has open work of
// its own, or once the owner stopped the task, only an order for it counts, not a mention ("... the way T-1 did", "Why did T-1 stop?").
const ORDERS_TASK = /^(?:(?:please|now|ok|okay|then|so|and|just|also|let s|hay|vay|em|gio|cu) )*(?:do|start|take|continue|resume|finish|complete|implement|fix|work on|pick up|go on|lam|bat dau|tiep tuc|chay|hoan thanh|sua|nhan)(?: (?:with|on|the|task|tiep|not|xong|lai|viec))* t \d/;
const LEAVES_ALONE = /(?:^|\s)(?:dung|cam|khong|never|not|don t|dont|leave|except|skip|ignore|without)(?=\s|$)/;
function withoutNamedTasks(g, foreign, ownPrompts, prompts) {
  if (!foreign.size) return foreign;
  const left = new Set(foreign);
  const busy = Boolean(activeTaskOf(g, foreign));
  for (const p of ownPrompts) {
    for (const clause of String(p.text || '').split(/(?<=[.!?;])\s+|\n+/)) {
      const ids = [...clause.matchAll(/\bT-\d+\b/g)];
      if (!ids.length) continue;
      const fold = (text) => foldIntent(text).replace(/[^a-z0-9]+/g, ' ').trim();
      const order = ORDERS_TASK.test(fold(clause)) && !clause.includes('?');
      for (const { 0: id, index } of ids) {
        const t = g.state.tasks[id];
        if (!t) continue;
        const reqs = (t.reqIds || []).filter((r) => foreign.has(r));
        // Only a "not" in front of the id is about the task: "Do T-1 but do not push" is still an order for it. Later words win.
        if (LEAVES_ALONE.test(fold(clause.slice(0, index)))) { for (const r of reqs) left.add(r); continue; }
        // An order is for the first task it names and those listed with it: "Do T-1 and T-2", not "Do T-2 before T-1".
        if (order ? /T-\d+(?:(?:\s|,|&|and|then|và|rồi)+T-\d+)*$/.exec(clause.slice(0, index) + id)?.index === ids[0].index : !busy && !stopOfTask(g, t, prompts)) for (const r of reqs) left.delete(r);
      }
    }
  }
  return left;
}

// `full`: the caller knows the earlier copy left the model's context (compaction), so "unchanged" would be a pointer to nothing.
// `readOnly`: the caller does not hold the mission lock, so nothing is written.
// `thread`: the host conversation when it is known apart from the session key (every Codex conversation shares one key); a
// new conversation has not seen the earlier copy.
export async function renderRestore({ projectRoot, missionId, sessionKey = 'default', git = {}, maxChars = 6000, full = false, readOnly = false, thread = null } = {}) {
  try {
    if (!readOnly) maintainMissionLocked(projectRoot, missionId); // stat-only unless a pre-cap segment is oversized
    const g = await loadGraph({ projectRoot, missionId });
    const active = readActive(projectRoot);
    const cp = latestCheckpoint(projectRoot, missionId);
    const prompts = listPrompts(projectRoot, missionId);
    const items = readMemoryItems(projectRoot, missionId);
    const b = buildBuckets(g, items, prompts);
    // Sessions share one mission: the task named here is this session's own, as for the workers it starts (hooks.mjs).
    const { foreign: others, ownPrompts } = otherSessionReqs({ prompts: prompts.filter((p) => p.origin === 'user'), reqs: g.state.reqs, sid: String(sessionKey).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) });
    const foreign = withoutNamedTasks(g, others, ownPrompts, prompts);
    const task = activeTaskOf(g, foreign);
    // With no open task of its own the session may still be the earlier one under a new id, which no host proves: the open
    // task is named, but not handed over. Work the owner stopped says so, also to a session the owner has not written to yet.
    const elsewhere = !task && foreign.size ? activeTaskOf(g) : null;
    const heldBy = elsewhere || (task && !ownPrompts.length && !standingOwnerStop(prompts)) ? stopOfTask(g, elsewhere || task, prompts) : null;
    const held = heldBy ? `stopped by the owner in ${heldBy.promptId}` : '';
    const openElsewhere = elsewhere ? `No open task of this session. Open from an earlier or other session: ${elsewhere.id} ${clip(elsewhere.title, 70)}${held ? `, ${held}` : ''}; take it only if the owner means it` : '';
    const working = await buildWorkingMemory({ projectRoot, missionId, graph: g, items, foreign, persist: !readOnly });
    const mism = identityMismatches({ active, missionId, sessionKey, git: git || {}, cp, projectRoot });
    const L = [];
    if (mism.length) L.push(`RECONCILE BEFORE MUTATING: ${mism.join('; ')}. Re-verify state (git status, task ownership) before any write.`);
    L.push(`[mission ${missionId}] objective ${b.objective.promptId || '?'}: ${clip(b.objective.text, 240)}`);
    L.push(`repo ${git.branch || cp?.git?.branch || '?'}@${short(git.head || cp?.git?.head) || '?'}${git.dirty ? ' dirty' : ''} | checkpoint ${cp ? `#${cp.seq} (${cp.trigger})` : 'none'} | graph rev ${g.state.rev}`);
    // V5-01: the exact recovery condition of a material graph failure is named, never silently absorbed.
    if (g.recovery) L.push(`RECOVERY ${g.recovery.condition}: ${g.recovery.file} unreadable; task graph ${g.recovery.fallback} (${g.recovery.events ?? 0} journal event(s) replayed); the next graph write rewrites it`);

    // New work given in another session does not lift the STOP this session received: the edit gate still holds it here.
    // A session the owner has not written to yet is held only by a STOP that stands for the whole mission.
    const standingStop = ownPrompts.length ? stopHolding(prompts, sessionKey) : standingOwnerStop(prompts);
    const stopLine = standingStop ? `owner STOP in ${standingStop.promptId}: wait for a new owner prompt${standingOwnerStop(prompts) ? '' : ' (newer work given in another session does not lift it here)'}` : '';
    if (standingStop || b.stop.blockers.length) {
      L.push('OWNER STOP / BLOCKERS (context refresh does not re-authorize):');
      if (standingStop) L.push(`- ${stopLine}`);
      for (const bl of b.stop.blockers.slice(0, 8)) L.push(`- ${bl.taskId} blocked [${bl.code}]: ${clip(bl.reason, 120)}`);
    }

    // Durable plan (only when one was set): derived from plan events; precedes task detail so it survives the cap.
    const plan = readPlan(projectRoot, missionId);
    if (plan) L.push(renderPlan(plan, 900));
    // A plan replaces NEXT only when it names a next step: an implicit plan (opened by a side-effect intent, no
    // milestones) with its side effects reconciled has none, and the mission's own next action still applies.
    const planLeads = Boolean(plan) && nextStep(plan).kind !== 'none';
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

    if (openElsewhere && planLeads) L.push(openElsewhere); // a plan replaces NEXT
    if (task) {
      L.push(`ACTIVE TASK ${task.id} [${task.status}]${held ? ` (${held})` : ''}: ${clip(task.title, 160)}${task.paths?.length ? ` (paths: ${task.paths.slice(0, 5).join(', ')})` : ''}`);
      for (const ac of working?.ac || []) L.push(`- ${ac.id} ${ac.status}: ${clip(ac.text, 140)}`);
    }

    const reqs = b.activeReqIds.slice(0, 12).map((id) => g.state.reqs[id]).filter(Boolean);
    const block = { at: L.length, size: 0 };
    if (reqs.length) {
      const total = b.activeReqCount ?? b.activeReqIds.length; // the id list is capped; a long master has more (V5-01)
      L.push(`ACTIVE REQUIREMENTS (${total}${total > 12 ? `, showing 12; the full text: ukit mission raw ${reqs.at(-1).promptId}` : ''}):`);
      for (const r of reqs) L.push(`- ${r.id} (${r.promptId}) [${r.status}] ${clip(r.text, 140)}`);
    }
    // Only what still binds: a superseded, cancelled or deferred restriction is not one to read before acting.
    const restrictionIds = Object.values(g.state.reqs).filter((r) => (r.kind === 'prohibition' || r.kind === 'constraint') && (r.status === 'active' || r.status === 'conflict')).map((r) => r.id);
    const notShown = hiddenRestrictions(restrictionIds, reqs.map((r) => r.id));
    if (notShown) L.push(notShown);
    block.size = L.length - block.at;
    const sup = Object.values(g.state.reqs).filter((r) => r.status === 'superseded').slice(0, 5);
    for (const r of sup) L.push(`- ${r.id} superseded by ${r.supersededBy} (history kept)`);

    if (items.decisions.length) {
      L.push('DECISIONS:');
      for (const d of items.decisions.slice(-8)) L.push(`- ${d.id} [${d.status || 'accepted'}] ${clip(d.text, 140)}`);
    }
    const pend = b.pending.filter((t) => t.id !== task?.id).slice(0, 10);
    if (pend.length || b.failures.length) {
      L.push(`PENDING (${b.pending.length} open tasks)${b.failures.length ? ' / FAILURES' : ''}:`);
      // A task made from a requirement listed above carries its words; naming the pair says it without printing them again.
      const twin = new Map(pend.filter((t) => t.status === 'pending')
        .map((t) => [t, reqs.find((r) => r.text === t.title || (t.title.length >= 100 && r.text.startsWith(t.title)))]).filter(([, r]) => r));
      const pairs = [...twin].map(([t, r]) => `${t.id} = ${r.id}`);
      if (twin.size > 3) L.push(`- pending, worded as the requirement: ${pairs.slice(0, 30).join(', ')}${pairs.length > 30 ? `, +${pairs.length - 30} more (ukit mission status)` : ''}`);
      for (const t of pend) if (twin.size < 4 || !twin.has(t)) L.push(`- ${t.id} ${t.status}: ${clip(t.title, 100)}`);
      if (b.pending.length > pend.length + (task ? 1 : 0)) L.push(`- +${b.pending.length - pend.length - (task ? 1 : 0)} more (use recall)`);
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
    const halt = held || (standingStop ? `owner STOP in ${standingStop.promptId}` : '');
    if (!planLeads) L.push(`NEXT: ${openElsewhere || `${clip(working?.nextAction, 200)}${halt ? ` (${halt}; wait for the owner)` : ''}`}`);
    L.push(`Recall: ukit mission recall "<query>" | detail <R-/T-/D- id> | raw <P- id> (earliest prompt ${prompts[0]?.promptId || 'P-1'} stays recoverable)`);

    let text = redactText(L.join('\n')).text;
    if (text.length > maxChars) {
      text = fitRestore({ L, maxChars, block, tail: !planLeads ? 2 : 1, reqs, total: b.activeReqCount ?? b.activeReqIds.length, restrictionIds });
    }
    const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
    const sess = active.sessions?.[reservedSafe(sessionKey)];
    if (!full && sess?.lastInjectHash === hash && (!thread || sess.lastInjectThread === thread)) {
      // G22: the pointer may land in a fresh context window (same-id resume), so it
      // still names a standing owner STOP, the task, its restrictions and the durable plan's next step — what a new window must not lose.
      const bans = restrictionIds.slice(-5).map((id) => `${id} ${clip(g.state.reqs[id].text, 100)}`);
      const keep = [stopLine, task ? `task ${task.id}${held ? ` (${held})` : ''}: ${clip(task.title, 160)}` : openElsewhere ? openElsewhere.replace('; take', ', take') : b.objective.text && !foreign.size ? `task: ${clip(b.objective.text, 160)}` : '',
        ...bans.map((ban) => `restriction ${ban}`), restrictionIds.length > bans.length ? `+${restrictionIds.length - bans.length} more restrictions (ukit mission status)` : '',
        plan ? L.flatMap((l) => l.split('\n')).find((l) => l.startsWith('- next (')) || '' : '', pb ? pb.replace(/; re-read .*$/, '') : '']
        .filter(Boolean).map((x) => clip(x.replace(/^- /, ''), 220)).join('; ');
      return { text: `[mission ${missionId}] context unchanged since last restore (${hash})${keep ? `; ${keep}` : ''}; recall: ukit mission recall "<query>"`, hash, deduped: true, mismatches: mism };
    }
    if (!readOnly) try {
      // re-read under the store's lock: other sessions bind themselves while this restore is being built
      updateActive(projectRoot, (now) => { now.sessions[reservedSafe(sessionKey)] = { ...(now.sessions[reservedSafe(sessionKey)] || { missionId }), lastInjectHash: hash, lastInjectAt: Date.now(), ...(thread ? { lastInjectThread: thread } : {}) }; }, { optional: true });
    } catch { /* dedupe is best effort */ }
    return { text, hash, deduped: false, mismatches: mism };
  } catch (e) {
    return { text: `[mission ${missionId}] restore unavailable (${String(e?.message || e).slice(0, 80)}); read .ukit/storage/mission`, hash: null, deduped: false, mismatches: [] };
  }
}
