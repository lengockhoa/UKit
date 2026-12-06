// Main-task Goal (V5-02). One goal per session's current main task, activated automatically at the first agent dispatch.
// Canonical record = mission events.jsonl (kinds goal.activate / goal.close / dispatch / dispatch.end); nothing else is authoritative.
//   dispatchStart({projectRoot, missionId, sessionKey, engine, toolUseId, description, subagentType, model, background, now?})
//       -> {ok, goalId, activated, jobStarted?}   check-and-activate runs under the mission lock, so parallel dispatches share one goal.
//       cap (V5-04): when `cap` is given and the goal already has >= cap running dispatches (a running dispatch older than
//       STALE_RUNNING_MS is not counted), the new one is still recorded but the result carries {overCap:true, running, cap}.
//       lane/effort/requestedTier (V5-05) are stored on the dispatch event as given.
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
const GOAL_KINDS = /^(goal\.activate|goal\.close|goal\.stop|goal\.resume|dispatch|dispatch\.end)$/;
const OUTCOME = { completed: 'success', failed: 'failure', killed: 'cancelled' };
export const MAX_SUBAGENTS = 8;
export const STALE_RUNNING_MS = 6 * 3600 * 1000;
/** orchestration.maxConcurrentSubagents clamped to 1..8 (default 8); handoff.maxParallelAgents never exceeds it. */
export function resolveSubagentCap(config = null) {
  const n = Math.floor(Number(config?.orchestration?.maxConcurrentSubagents));
  return Number.isFinite(n) ? Math.min(MAX_SUBAGENTS, Math.max(1, n)) : MAX_SUBAGENTS;
}
export function resolveParallelDefault(config = null) {
  const n = Math.floor(Number(config?.handoff?.maxParallelAgents));
  return Math.min(resolveSubagentCap(config), Number.isFinite(n) && n >= 1 ? n : 2);
}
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
    else if (e.kind === 'goal.stop') { goal.stopped = { ts: e.ts, checkpoint: d.checkpoint ?? null }; for (const x of dispatches.values()) if (x.status === 'running') x.stopRequested = true; }
    else if (e.kind === 'goal.resume') goal.stopped = null;
    else if (e.kind === 'dispatch') dispatches.set(d.toolUseId, { ...d, status: 'running', ts: e.ts });
    else if (e.kind === 'dispatch.end') { const x = dispatches.get(d.toolUseId); if (x && x.status === 'running') { x.status = d.status; x.endedAt = e.ts; } }
  }
  return { goal, dispatches: [...dispatches.values()], lastCloseTs: 0 };
}

export function goalStatus(projectRoot, missionId, sessionKey) {
  try {
    const { goal, dispatches } = fold(readEvents(projectRoot, missionId), sessionKey);
    if (!goal) return null;
    return { goalId: goal.goalId, promptId: goal.promptId, stopped: goal.stopped || null, dispatches, openJobs: dispatches.filter((x) => x.background && x.status === 'running') };
  } catch { return null; }
}

function originPrompt(projectRoot, missionId, sessionKey, events) {
  let since = 0;
  for (const e of events) if (e.kind === 'goal.close' && e.sessionKey === sessionKey) since = e.ts;
  const p = listPrompts(projectRoot, missionId, { origin: 'user' }).find((x) => x.sessionKey === sessionKey && x.ts > since);
  return p?.promptId || null;
}

export async function dispatchStart({ projectRoot, missionId, sessionKey, engine = null, toolUseId, description = '', subagentType = '', model = '', background = false, cap = null, lane = null, effort = null, requestedTier = null, now = Date.now() } = {}) {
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
      const known = fold(events, sessionKey).dispatches;
      const replay = known.some((x) => x.toolUseId === tid);
      const running = known.filter((x) => x.toolUseId !== tid && x.status === 'running' && now - Number(x.startedAt || x.ts || 0) < STALE_RUNNING_MS).length;
      const extra = { ...(lane ? { lane: clean(lane, 40) } : {}), ...(effort ? { effort: clean(effort, 20) } : {}), ...(requestedTier ? { requestedTier: clean(requestedTier, 20) } : {}) };
      await appendEvent(projectRoot, missionId, { kind: 'dispatch', dedupeKey: `dispatch:${tid}`, sessionKey, engine, data: { goalId: goal.goalId, toolUseId: tid, description: clean(description), subagentType: clean(subagentType, 60), model: clean(model, 60), background: Boolean(background), startedAt: now, ...extra } }, { locked: true });
      out = { ok: true, goalId: goal.goalId, promptId: goal.promptId, activated };
      if (Number.isFinite(cap) && !replay && running >= cap) {
        // The call is denied and never runs: record it, but close it at once so it holds no slot.
        Object.assign(out, { overCap: true, running, cap });
        await appendEvent(projectRoot, missionId, { kind: 'dispatch.end', dedupeKey: `dispatch.end:${tid}`, sessionKey, engine, data: { goalId: goal.goalId, toolUseId: tid, status: 'killed', reason: 'over-cap' } }, { locked: true });
      }
      return out;
    });
    if (!r.ok || !out) return { ok: false, reason: r.reason || 'lock' };
    // startJob only sees STOP through an existing plan; check the journal directly so a plan-less mission also refuses.
    if (out.overCap) { out.jobStarted = false; out.jobReason = 'over-cap'; }
    else if (background && standingOwnerStop(listPrompts(projectRoot, missionId))) { out.jobStarted = false; out.jobReason = 'owner-stop'; }
    else if (background) {
      const j = await startJob({ projectRoot, missionId, jobId: jobIdOf(tid), kind: 'dispatch', key: tid, hostId: tid, blocks: clean(description, 80), owner: out.goalId });
      out.jobStarted = Boolean(j?.ok); if (!j?.ok) out.jobReason = j?.reason;
    }
    return out;
  } catch { return { ok: false, reason: 'error' }; }
}

export async function dispatchEnd({ projectRoot, missionId, toolUseId, status = 'completed', sessionKey = null, force = false, observedModel = '' } = {}) {
  try {
    const tid = clean(toolUseId, 80);
    if (!projectRoot || !missionId || !tid || !OUTCOME[status]) return { ok: false, reason: 'invalid' };
    const evs = readEvents(projectRoot, missionId).filter((e) => GOAL_KINDS.test(e.kind) && e.data?.toolUseId === tid);
    const disp = evs.find((e) => e.kind === 'dispatch');
    if (!disp) return { ok: false, reason: 'unknown-dispatch' };
    if (disp.data.background && !force) return { ok: true, skipped: 'background-launch-ack' };
    const r = await appendEvent(projectRoot, missionId, { kind: 'dispatch.end', dedupeKey: `dispatch.end:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { goalId: disp.data.goalId, toolUseId: tid, status, ...(observedModel ? { observedModel: clean(observedModel, 60), requestedModel: disp.data.model || null } : {}) } });
    // A dispatch the owner's STOP asked to stop ends as cancelled even if the host reports it completed.
    const stopAsked = goalStatus(projectRoot, missionId, sessionKey ?? disp.sessionKey)?.dispatches.find((x) => x.toolUseId === tid)?.stopRequested === true;
    if (disp.data.background) await endJob({ projectRoot, missionId, jobId: jobIdOf(tid), outcome: stopAsked ? 'cancelled' : OUTCOME[status], ref: tid });
    return { ok: Boolean(r.ok), duplicate: Boolean(r.duplicate) };
  } catch { return { ok: false, reason: 'error' }; }
}

export async function closeGoal({ projectRoot, missionId, sessionKey, reason = '' } = {}) {
  const g = goalStatus(projectRoot, missionId, sessionKey);
  if (!g) return { ok: true, closed: false };
  const r = await appendEvent(projectRoot, missionId, { kind: 'goal.close', dedupeKey: `goal.close:${g.goalId}`, sessionKey, data: { goalId: g.goalId, reason: clean(reason, 120) } });
  return { ok: Boolean(r.ok), closed: true };
}

// Owner STOP (V5-09): mark the goal stopped and its running dispatches stop-requested. UKit cannot kill host-owned
// subagents; the caller tells the agent which ids to stop. Returns {ok, goalId, running:[{toolUseId,description,background}]}.
export async function stopGoal({ projectRoot, missionId, sessionKey, checkpoint = null } = {}) {
  try {
    const g = goalStatus(projectRoot, missionId, sessionKey);
    if (!g) return { ok: true, goalId: null, running: [] };
    const running = g.dispatches.filter((x) => x.status === 'running').map((x) => ({ toolUseId: x.toolUseId, description: x.description || '', background: Boolean(x.background) }));
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.stop', sessionKey, data: { goalId: g.goalId, checkpoint, running: running.map((x) => x.toolUseId) } });
    return { ok: Boolean(r.ok), goalId: g.goalId, running };
  } catch { return { ok: false, goalId: null, running: [] }; }
}

// Explicit owner resume: dispatches still stop-requested are settled as killed (plan job -> cancelled) and the goal reopens.
export async function resumeGoal({ projectRoot, missionId, sessionKey } = {}) {
  try {
    const g = goalStatus(projectRoot, missionId, sessionKey);
    if (!g?.stopped) return { ok: true, resumed: false };
    for (const x of g.dispatches) if (x.status === 'running' && x.stopRequested) await dispatchEnd({ projectRoot, missionId, toolUseId: x.toolUseId, status: 'killed', sessionKey, force: true });
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.resume', dedupeKey: `goal.resume:${g.goalId}:${g.stopped.ts}`, sessionKey, data: { goalId: g.goalId } });
    return { ok: Boolean(r.ok), resumed: true };
  } catch { return { ok: false, resumed: false }; }
}

export function renderGoal(g) {
  if (!g) return '';
  const run = g.dispatches.filter((d) => d.status === 'running').length;
  return `goal ${g.goalId}${g.promptId ? ` (from ${g.promptId})` : ''}: ${g.dispatches.length} dispatch(es), ${run} running, ${g.openJobs.length} open job(s)`;
}
