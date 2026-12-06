// Main-task Goal (V5-02). One goal per session's current main task, activated automatically at the first agent dispatch.
// Canonical record = mission events.jsonl (kinds goal.activate / goal.close / dispatch / dispatch.end); nothing else is authoritative.
//   dispatchStart({projectRoot, missionId, sessionKey, engine, toolUseId, description, subagentType, model, background, now?})
//       -> {ok, goalId, activated, jobStarted?}   check-and-activate runs under the mission lock, so parallel dispatches share one goal.
//   dispatchEnd({projectRoot, missionId, toolUseId, status, sessionKey?, source?, force?})  status: completed|failed|killed
//       a foreground PostToolUse ends the dispatch; a background launch ack (PostToolUse) does not -- only a task-notification
//       (force:true) does, and it also ends the matching plan job.
//   closeGoal({projectRoot, missionId, sessionKey, reason})  the next dispatch after a close opens a new goal.
//   goalStatus(projectRoot, missionId, sessionKey) -> {goalId, promptId, dispatches[], openJobs[]} | null
import crypto from 'node:crypto';
import { appendEvent, readEvents, withMissionLock } from './store.mjs';
import { listPrompts } from './journal.mjs';
import { startJob, endJob, standingOwnerStop } from './plan.mjs';
import { redactText } from './redact.mjs';

const clean = (s, n = 200) => redactText(String(s ?? '')).text.replace(/\s+/g, ' ').trim().slice(0, n);
const GOAL_KINDS = /^(goal\.activate|goal\.close|dispatch|dispatch\.end)$/;
const OUTCOME = { completed: 'success', failed: 'failure', killed: 'cancelled' };
const jobIdOf = (toolUseId) => `dispatch-${clean(toolUseId, 60)}`;

function fold(events, sessionKey) {
  let goal = null;
  const dispatches = new Map();
  for (const e of events) {
    if (!GOAL_KINDS.test(e.kind) || (sessionKey != null && e.sessionKey !== sessionKey)) continue;
    const d = e.data || {};
    if (e.kind === 'goal.activate') { goal = { goalId: d.goalId, promptId: d.promptId || null, ts: e.ts }; dispatches.clear(); }
    else if (e.kind === 'goal.close') { goal = null; dispatches.clear(); }
    else if (!goal || d.goalId !== goal.goalId) continue;
    else if (e.kind === 'dispatch') dispatches.set(d.toolUseId, { ...d, status: 'running', ts: e.ts });
    else if (e.kind === 'dispatch.end') { const x = dispatches.get(d.toolUseId); if (x && x.status === 'running') { x.status = d.status; x.endedAt = e.ts; } }
  }
  return { goal, dispatches: [...dispatches.values()], lastCloseTs: 0 };
}

export function goalStatus(projectRoot, missionId, sessionKey) {
  try {
    const { goal, dispatches } = fold(readEvents(projectRoot, missionId), sessionKey);
    if (!goal) return null;
    return { goalId: goal.goalId, promptId: goal.promptId, dispatches, openJobs: dispatches.filter((x) => x.background && x.status === 'running') };
  } catch { return null; }
}

function originPrompt(projectRoot, missionId, sessionKey, events) {
  let since = 0;
  for (const e of events) if (e.kind === 'goal.close' && e.sessionKey === sessionKey) since = e.ts;
  const p = listPrompts(projectRoot, missionId, { origin: 'user' }).find((x) => x.sessionKey === sessionKey && x.ts > since);
  return p?.promptId || null;
}

export async function dispatchStart({ projectRoot, missionId, sessionKey, engine = null, toolUseId, description = '', subagentType = '', model = '', background = false, now = Date.now() } = {}) {
  try {
    if (!projectRoot || !missionId) return { ok: false, reason: 'invalid' };
    const tid = clean(toolUseId, 80) || `anon-${crypto.createHash('sha1').update(`${description}|${now}|${Math.random()}`).digest('hex').slice(0, 12)}`;
    let out = null;
    const r = await withMissionLock(projectRoot, missionId, async () => {
      const events = readEvents(projectRoot, missionId);
      let { goal } = fold(events, sessionKey);
      let activated = false;
      if (!goal) {
        const promptId = originPrompt(projectRoot, missionId, sessionKey, events);
        const goalId = `G-${crypto.createHash('sha1').update(`${sessionKey}|${promptId}|${now}`).digest('hex').slice(0, 10)}`;
        const ev = await appendEvent(projectRoot, missionId, { kind: 'goal.activate', dedupeKey: `goal:${sessionKey}:${promptId || 'none'}:${events.filter((e) => e.kind === 'goal.close' && e.sessionKey === sessionKey).length}`, sessionKey, engine, data: { goalId, promptId, sessionKey, engine, ts: now } }, { locked: true });
        if (!ev.ok) return { ok: false, reason: ev.reason };
        goal = { goalId, promptId }; activated = !ev.duplicate;
      }
      await appendEvent(projectRoot, missionId, { kind: 'dispatch', dedupeKey: `dispatch:${tid}`, sessionKey, engine, data: { goalId: goal.goalId, toolUseId: tid, description: clean(description), subagentType: clean(subagentType, 60), model: clean(model, 60), background: Boolean(background) } }, { locked: true });
      out = { ok: true, goalId: goal.goalId, promptId: goal.promptId, activated };
      return out;
    });
    if (!r.ok || !out) return { ok: false, reason: r.reason || 'lock' };
    // startJob only sees STOP through an existing plan; check the journal directly so a plan-less mission also refuses.
    if (background && standingOwnerStop(listPrompts(projectRoot, missionId))) { out.jobStarted = false; out.jobReason = 'owner-stop'; }
    else if (background) {
      const j = await startJob({ projectRoot, missionId, jobId: jobIdOf(tid), kind: 'dispatch', key: tid, hostId: tid, blocks: clean(description, 80), owner: out.goalId });
      out.jobStarted = Boolean(j?.ok); if (!j?.ok) out.jobReason = j?.reason;
    }
    return out;
  } catch { return { ok: false, reason: 'error' }; }
}

export async function dispatchEnd({ projectRoot, missionId, toolUseId, status = 'completed', sessionKey = null, force = false } = {}) {
  try {
    const tid = clean(toolUseId, 80);
    if (!projectRoot || !missionId || !tid || !OUTCOME[status]) return { ok: false, reason: 'invalid' };
    const evs = readEvents(projectRoot, missionId).filter((e) => GOAL_KINDS.test(e.kind) && e.data?.toolUseId === tid);
    const disp = evs.find((e) => e.kind === 'dispatch');
    if (!disp) return { ok: false, reason: 'unknown-dispatch' };
    if (disp.data.background && !force) return { ok: true, skipped: 'background-launch-ack' };
    const r = await appendEvent(projectRoot, missionId, { kind: 'dispatch.end', dedupeKey: `dispatch.end:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { goalId: disp.data.goalId, toolUseId: tid, status } });
    if (disp.data.background) await endJob({ projectRoot, missionId, jobId: jobIdOf(tid), outcome: OUTCOME[status], ref: tid });
    return { ok: Boolean(r.ok), duplicate: Boolean(r.duplicate) };
  } catch { return { ok: false, reason: 'error' }; }
}

export async function closeGoal({ projectRoot, missionId, sessionKey, reason = '' } = {}) {
  const g = goalStatus(projectRoot, missionId, sessionKey);
  if (!g) return { ok: true, closed: false };
  const r = await appendEvent(projectRoot, missionId, { kind: 'goal.close', dedupeKey: `goal.close:${g.goalId}`, sessionKey, data: { goalId: g.goalId, reason: clean(reason, 120) } });
  return { ok: Boolean(r.ok), closed: true };
}

export function renderGoal(g) {
  if (!g) return '';
  const run = g.dispatches.filter((d) => d.status === 'running').length;
  return `goal ${g.goalId}${g.promptId ? ` (from ${g.promptId})` : ''}: ${g.dispatches.length} dispatch(es), ${run} running, ${g.openJobs.length} open job(s)`;
}
