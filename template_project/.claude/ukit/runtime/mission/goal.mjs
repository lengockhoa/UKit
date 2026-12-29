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
import { classifyHeavy, fileConflict } from './schedule.mjs';
import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { appendEvent, appendEvents, appendEventsLocked, drainSpool, readEventsOfKinds, readEventsTail, readKeyedEvents, readActive, missionDir, writeJsonAtomicFile, withMissionLock } from './store.mjs';
import { listPrompts, acceptedRevision, masterMoved } from './journal.mjs';
import { startJob, endJob, standingOwnerStop, readPlan } from './plan.mjs';
import { redactText } from './redact.mjs';
import { startSpan } from '../hook-span.mjs';
import { classifyCapacityFailure, classifyRouteFailure, observedUnavailable, routeCooldownMs } from './route-fallback.mjs';
import { hostProbe, processIdentity, processLiveness } from './hostproc.mjs';
import { autoDelayStart, autoDelayEnd } from './delay.mjs';
import { candidateOf } from './evidence.mjs';
import { guardController } from './controller.mjs';
import { closedTask, loadGraph, taskRevision as revisionOf } from './graph.mjs';
import { classifyModelTier } from '../../index/tier-lane.mjs';

const clean = (s, n = 200) => redactText(String(s ?? '')).text.replace(/\s+/g, ' ').trim().slice(0, n);
const GOAL_KIND_LIST = ['goal.activate', 'goal.close', 'goal.stop', 'goal.resume', 'dispatch', 'dispatch.end', 'dispatch.async', 'goal.job', 'goal.job.end', 'goal.work'];
const GOAL_KINDS = new RegExp(`^(${GOAL_KIND_LIST.map((k) => k.replace(/\./g, '\\.')).join('|')})$`);
const OUTCOME = { completed: 'success', failed: 'failure', killed: 'cancelled' };
export const MAX_SUBAGENTS = 8;
export const STALE_RUNNING_MS = 6 * 3600 * 1000;
/** orchestration.maxConcurrentSubagents clamped to 1..8 (default 8); handoff.maxParallelAgents never exceeds it. */
export function resolveSubagentCap(config = null) {
  const n = Math.floor(Number(config?.orchestration?.maxConcurrentSubagents));
  return Number.isFinite(n) ? Math.min(MAX_SUBAGENTS, Math.max(1, n)) : MAX_SUBAGENTS;
}
// V5-04 #47: a host adapter that admits fewer concurrent children than the task cap keeps its lower limit
// (orchestration.hostSubagentLimits.{claude|codex|omp}, integer 1..8). Returns the effective cap and which bound controls it.
// `observed` (hostproc.mjs observedHostLimit) is the limit the host itself runs with; it can only lower the cap, never raise it.
export function resolveEffectiveCap(config = null, engine = null, observed = null) {
  const cap = resolveSubagentCap(config);
  const host = ['claude', 'codex', 'omp'].includes(engine) ? engine : null;
  const declared = host ? Math.floor(Number(config?.orchestration?.hostSubagentLimits?.[host])) : NaN;
  const own = host && Number.isInteger(observed?.limit) && observed.limit >= 1 && !observed.queues ? observed.limit : NaN;
  const n = Number.isFinite(declared) && declared >= 1 && !(own < declared) ? declared : own;
  if (Number.isFinite(n) && n >= 1 && n < cap) return { cap: n, bound: `host:${host}` };
  const configured = Number.isFinite(Math.floor(Number(config?.orchestration?.maxConcurrentSubagents)));
  return { cap, bound: configured && cap < MAX_SUBAGENTS ? 'config' : 'max' };
}
// V5-04 #166: below this many MB of available memory only one worker runs at a time (orchestration.criticalFreeMb; 0 = off).
// Same default and probe as the test runner's memory gate.
export function resolveCriticalFreeMb(config = null) {
  const n = config?.orchestration?.criticalFreeMb;
  return Number.isInteger(n) && n >= 0 ? n : 200;
}
export function resolveParallelDefault(config = null) {
  const n = Math.floor(Number(config?.handoff?.maxParallelAgents));
  return Math.min(resolveSubagentCap(config), Number.isFinite(n) && n >= 1 ? n : 2);
}
// V5-04 #105: assignment-packet fields (source anchors, the governing Playbook, the proof the worker must return). hooks.mjs
// derives them from mission state (deriveAssignmentPacket) unless the dispatcher supplies them; absent fields leave no `packet`.
// The launch directory is recorded as `worktree` but is NOT proof that it is the worker's assigned write boundary.
function packetOf(p) {
  if (!p || typeof p !== 'object') return null;
  const anchors = (Array.isArray(p.anchors) ? p.anchors : []).map((a) => clean(a, 160)).filter(Boolean).slice(0, 10);
  const out = { ...(anchors.length ? { anchors } : {}), ...(p.playbook ? { playbook: clean(p.playbook, 60) } : {}), ...(p.proof ? { proof: clean(p.proof, 200) } : {}) };
  return Object.keys(out).length ? out : null;
}
// V5-02 #82/#85/#92/#102/#283/#287: how the goal is carried on this host. Claude Code (`/goal`, transcript goal_status) and
// Codex (app-server thread/goal/*) expose a native Goal; omp's `--goal` is interactive-only and unobservable. The native
// state is READ at activation (native-goal.mjs) — UKit never sets or clears it. Native mode is recorded only when the
// host goal was verified ACTIVE; anything else keeps the UKit continuation (mission events + hooks/CLI) and says why.
export const GOAL_ADAPTER_VERSION = 2;
export const GOAL_LIFECYCLE_LIMITS = ['goal-is-a-mission-event-not-a-host-object', 'native-goal-state-not-probed', 'lifecycle-advances-only-on-hook-or-cli-events'];
// Limits that hold even when a native goal is active: UKit only reads it, and its met/cleared state is not UKit closure.
export const NATIVE_GOAL_LIMITS = ['ukit-never-sets-or-clears-the-native-goal', 'native-met-is-not-ukit-closure', 'native-state-read-at-activation-and-claude-stop'];
const REASON_LIMIT = { 'native-unavailable': 'native-goal-api-unavailable', 'native-unverified': 'native-goal-api-unverified', 'native-goal-not-set': 'no-native-goal-set-by-owner', 'native-state-unknown': 'native-goal-state-unknown' };
const limitsFor = (reason) => reason === 'native-goal-not-probed' ? GOAL_LIFECYCLE_LIMITS
  : [GOAL_LIFECYCLE_LIMITS[0], REASON_LIMIT[reason] || 'native-goal-api-unverified', GOAL_LIFECYCLE_LIMITS[2]];
const compactState = (st) => {
  if (!st || typeof st !== 'object') return null;
  return { status: clean(st.status, 20) || 'unknown', ...(st.condition ? { condition: clean(st.condition, 200) } : {}), ...(st.observedAt ? { observedAt: clean(st.observedAt, 40) } : {}), ...(st.reason ? { reason: clean(st.reason, 120) } : {}) };
};
// `native` = {available, verified, operation, version?, state?}. A `state` (from native-goal.mjs#toNativeSupport) also
// requires the host goal to be active; a native object without `state` is judged on available/verified/operation only.
export function goalSupport(engine = null, native = null) {
  const host = ['claude', 'codex', 'omp'].includes(engine) ? engine : 'unknown';
  const opOk = native && native.available === true && native.verified === true && typeof native.operation === 'string' && native.operation;
  const st = compactState(native?.state);
  const ok = Boolean(opOk && (!st || st.status === 'active'));
  const reason = ok ? null : !native ? 'native-goal-not-probed' : native.available !== true ? 'native-unavailable'
    : !opOk ? (st && st.status === 'unknown' ? 'native-state-unknown' : 'native-unverified')
    : st.status === 'unknown' ? 'native-state-unknown' : 'native-goal-not-set';
  return {
    host, adapterVersion: GOAL_ADAPTER_VERSION,
    mode: ok ? 'native' : 'ukit-continuation',
    operation: ok ? clean(native.operation, 60) : 'dispatchStart',
    ...(native?.operation && !ok ? { probe: clean(native.operation, 60) } : {}),
    ...(native?.version ? { nativeVersion: clean(native.version, 40) } : {}),
    ...(st ? { nativeState: st } : {}),
    continuationOwner: ok ? 'host-native-goal' : 'ukit-executor',
    ...(reason ? { fallbackReason: reason } : {}),
    limits: ok ? NATIVE_GOAL_LIMITS : limitsFor(reason),
  };
}
// V5-04 #247: the host resource state (load, free/total RAM, CPUs) at admission, so an N-way run reports what the machine
// looked like when its peak was reached. A caller (or test) may pass the values; otherwise they are read from the OS.
function resourceState(r) {
  const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null);
  const o = r && typeof r === 'object' ? r : {};
  const caller = ['load1', 'freeMemMb', 'totalMemMb', 'cpus'].every((k) => o[k] != null);
  // `controller-host`: sampled from the machine running the controller/CLI, not measured inside the worker.
  return { load1: num(o.load1 ?? os.loadavg()[0]), freeMemMb: num(o.freeMemMb ?? os.freemem() / 1048576), totalMemMb: num(o.totalMemMb ?? os.totalmem() / 1048576), cpus: num(o.cpus ?? os.cpus().length), ...(caller ? {} : { source: 'controller-host' }) };
}
// `nativeGoal` may be a function: it is called only when a goal is actually activated (one probe per goal, not per dispatch).
const nativeOf = (n) => { if (typeof n !== 'function') return n; try { return n() || null; } catch { return null; } };
const jobIdOf = (toolUseId) => `dispatch-${clean(toolUseId, 60)}`;

// Fold state per session: {goal, dispatches: Map, jobs: Map, work: []}. Pure and incremental: applying events in seq
// order to a state is identical to folding the whole log, which is what the cached fold (goal-fold.json) relies on.
const newState = () => ({ goal: null, dispatches: new Map(), jobs: new Map(), work: [], workTotal: 0 });
const WORK_KEEP = 50;
function applyGoalEvent(st, e) {
  const d = e.data || {};
  if (e.kind === 'goal.activate') { st.goal = { goalId: d.goalId, promptId: d.promptId || null, ts: e.ts, ...(d.support ? { support: d.support } : {}) }; st.dispatches.clear(); st.jobs.clear(); st.work = []; st.workTotal = 0; }
  else if (e.kind === 'goal.close') { st.goal = null; st.dispatches.clear(); st.jobs.clear(); st.work = []; st.workTotal = 0; }
  else if (!st.goal || (d.goalId !== st.goal.goalId && d.goalId !== null)) return; // null: recorded unadmitted, goal not yet visible
  else if (e.kind === 'goal.stop') { st.goal.stopped = { ts: e.ts, checkpoint: d.checkpoint ?? null }; for (const x of st.dispatches.values()) if (x.status === 'running') x.stopRequested = true; for (const x of st.jobs.values()) if (x.status === 'running') x.stopRequested = true; }
  else if (e.kind === 'goal.resume') st.goal.stopped = null;
  else if (e.kind === 'dispatch') st.dispatches.set(d.toolUseId, { ...d, status: 'running', ts: e.ts });
  else if (e.kind === 'dispatch.async') { const x = st.dispatches.get(d.toolUseId); if (x && x.status === 'running') x.background = true; }
  else if (e.kind === 'dispatch.end') {
    const x = st.dispatches.get(d.toolUseId);
    if (x && x.status === 'running') {
      x.status = d.status; x.endedAt = e.ts;
      // V5-05 #453: a refused dispatch keeps WHY it never ran (route-blocked, over-cap, owner-stop, ...), distinct from a failure.
      if (d.reason) x.endReason = d.reason;
      if (d.reconcile) x.reconcile = d.reconcile;
      // V5-05 #67: the effective route is what the host natively reported, not what was requested; a differing class means the host transformed the request.
      if (d.observedModel) { x.observedModel = d.observedModel; if (d.observedTier) { x.effectiveTier = d.observedTier; x.routeTransformed = Boolean(x.tier) && d.observedTier !== x.tier; } }
    }
  }
  else if (e.kind === 'goal.job') st.jobs.set(d.taskId, { ...d, status: 'running', ts: e.ts });
  else if (e.kind === 'goal.job.end') { const x = st.jobs.get(d.taskId); if (x && x.status === 'running') { x.status = d.status; x.endedAt = e.ts; } }
  else if (e.kind === 'goal.work') { st.work.push({ ...d, ts: e.ts }); st.workTotal += 1; if (st.work.length > WORK_KEEP) st.work.shift(); }
}
const toView = (st) => ({ goal: st.goal, dispatches: [...st.dispatches.values()], jobs: [...st.jobs.values()], work: st.work, workTotal: st.workTotal });

function fold(events, sessionKey) {
  const st = newState();
  for (const e of events) if (GOAL_KINDS.test(e.kind) && (sessionKey == null || e.sessionKey === sessionKey)) applyGoalEvent(st, e);
  return toView(st);
}

// Cached fold (goal-fold.json = {v, seq, anchorId, sessions: {sessionKey -> state}}): read only the events after `seq`.
// Valid only when the event at `seq` is still the one the snapshot was built from; anything else rebuilds from the log.
const FOLD_VERSION = 2;
const foldFile = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'goal-fold.json');
const thaw = (o) => ({ goal: o.goal, dispatches: new Map(o.dispatches), jobs: new Map(o.jobs), work: o.work || [], workTotal: o.workTotal || 0 });
const freeze = (st) => ({ goal: st.goal, dispatches: [...st.dispatches], jobs: [...st.jobs], work: st.work, workTotal: st.workTotal });

// persist:false answers without writing the snapshot (read-only callers such as the support digest).
export function foldCached(projectRoot, missionId, sessionKey, { persist = true } = {}) {
  if (sessionKey == null) return fold(readEventsOfKinds(projectRoot, missionId, GOAL_KIND_LIST), null);
  const file = foldFile(projectRoot, missionId);
  let snap = null;
  try { snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ }
  if (!snap || snap.v !== FOLD_VERSION || !Number.isFinite(snap.seq) || typeof snap.sessions !== 'object' || snap.sessions === null) snap = null;
  let tail = readEventsTail(projectRoot, missionId, snap ? snap.seq : 0);
  if (snap && snap.seq > 0 && (tail.anchorSeq !== snap.seq || tail.anchorId !== snap.anchorId)) { snap = null; tail = readEventsTail(projectRoot, missionId, 0); }
  const states = new Map(snap ? Object.entries(snap.sessions).map(([k, v]) => [k, thaw(v)]) : []);
  let seq = snap ? snap.seq : 0; let anchorId = snap ? snap.anchorId : null;
  for (const e of tail.events) {
    if (GOAL_KINDS.test(e.kind) && e.sessionKey != null) {
      let st = states.get(e.sessionKey); if (!st) { st = newState(); states.set(e.sessionKey, st); }
      applyGoalEvent(st, e);
    }
    seq = e.seq; anchorId = e.id;
  }
  if (persist && tail.events.length) {
    try { writeJsonAtomicFile(file, { v: FOLD_VERSION, seq, anchorId, sessions: Object.fromEntries([...states].map(([k, st]) => [k, freeze(st)])) }, { sync: false }); } catch { /* cache is best effort */ }
  }
  return toView(states.get(sessionKey) || newState());
}

export const _foldFullForTest = fold;

export function goalStatus(projectRoot, missionId, sessionKey, { persist = true } = {}) {
  try {
    const { goal, dispatches, jobs, work, workTotal } = foldCached(projectRoot, missionId, sessionKey, { persist });
    if (!goal) return null;
    return { goalId: goal.goalId, promptId: goal.promptId, support: goal.support || null, stopped: goal.stopped || null, dispatches, jobs, work, workTotal, openJobs: [...dispatches.filter((x) => x.background && x.status === 'running'), ...jobs.filter((x) => x.status === 'running')] };
  } catch { return null; }
}

// V5-08: every session's own goal (per-session fold), open work first, then newest. A merged fold (sessionKey null) lets a
// later goal.activate in one session hide another session's still-running children; a resuming session must see them all.
export function predecessorGoals(projectRoot, missionId, { exclude = null, persist = true } = {}) {
  try {
    // newest-active session first (reverse event order), then sessions with open work ahead of idle ones (stable sort)
    const keys = [...new Set(readEventsOfKinds(projectRoot, missionId, GOAL_KIND_LIST).map((e) => e.sessionKey).filter((k) => k != null && k !== exclude).reverse())];
    return keys.map((sessionKey) => ({ sessionKey, goal: goalStatus(projectRoot, missionId, sessionKey, { persist }) })).filter((x) => x.goal)
      .sort((a, b) => Number(b.goal.openJobs.length > 0) - Number(a.goal.openJobs.length > 0));
  } catch { return []; }
}

// omp numbers background jobs bg_1, bg_2, ... in each host process: such an id names a job only within its session and launch.
const countedJobId = (tid) => /^bg_\d+$/.test(tid);

// V5-08: a background shell command is goal work. Attaches only to an existing, un-stopped goal (never activates one).
// taskId = the host's background task id (PostToolUse launch ack); its <task-notification> ends it.
// pid = the real OS pid of the launched process (Codex has no host task id): recorded with its start time so a reused pid is never
// mistaken for the job. `proc.status` is 'unknown' when the identity cannot be read (win32, process already gone).
export async function jobStart({ projectRoot, missionId, sessionKey, engine = null, taskId, toolUseId = '', command = '', pid = null, probe, controllerGeneration = null, hostProc = null, now = Date.now() } = {}) {
  try {
    const tid = clean(taskId, 80);
    if (!projectRoot || !missionId || !sessionKey || !tid) return { ok: false, reason: 'invalid' };
    const gate = await guardController({ projectRoot, missionId, sessionKey, generation: controllerGeneration, now });
    if (!gate.ok) return { ok: false, reason: gate.reason, ...(gate.holder ? { holder: gate.holder } : {}) };
    const g = goalStatus(projectRoot, missionId, sessionKey);
    if (!g) return { ok: true, skipped: 'no-goal' };
    if (g.stopped) return { ok: true, skipped: 'goal-stopped' };
    // V5-08: a STOP given in another session of this task also covers this one; its own goal record does not know about it.
    if (standingOwnerStop(listPrompts(projectRoot, missionId))) return { ok: true, skipped: 'owner-stop' };
    const counted = countedJobId(tid);
    if (g.jobs.some((x) => x.taskId === tid && (!counted || (toolUseId ? x.toolUseId === clean(toolUseId, 80) : x.status === 'running')))) return { ok: true, duplicate: true, goalId: g.goalId };
    // A new bg_1 while this session still has one open: the counter restarted with a new host process, so the older job is over.
    if (counted && g.jobs.some((x) => x.taskId === tid && x.status === 'running')) await jobEnd({ projectRoot, missionId, sessionKey, taskId: tid, status: 'failed' });
    const heavy = classifyHeavy(command); const accepted = acceptedRevision(projectRoot, missionId);
    let candidate = ''; try { candidate = readPlan(projectRoot, missionId)?.candidate?.id || ''; } catch { /* no plan */ }
    const ev = await appendEvent(projectRoot, missionId, { kind: 'goal.job', dedupeKey: counted ? `goal.job:${sessionKey}:${tid}:${toolUseId || now}` : `goal.job:${tid}`, sessionKey, engine, data: { goalId: g.goalId, taskId: tid, toolUseId: clean(toolUseId, 80), kind: 'bash', command: clean(command, 160), startedAt: now, ...(candidate ? { candidate: clean(candidate, 80) } : {}), ...(accepted ? { accepted } : {}), ...(heavy ? { heavy } : {}), ...(counted && hostProc?.start ? { hostProc: { pid: hostProc.pid, start: clean(hostProc.start, 40), status: 'verified' } } : {}), ...(pid ? { proc: processIdentity(pid, probe ? { probe } : {}) } : {}) } });
    if (!ev.ok) return { ok: false, reason: ev.reason };
    // V5-08: a concurrent start of the same host task lost the dedupe race; the winner owns the plan job (no second one).
    if (ev.duplicate) return { ok: true, duplicate: true, goalId: g.goalId };
    const planJob = { projectRoot, missionId, jobId: `bash-${tid}`, kind: 'bash', key: tid, hostId: tid, blocks: clean(command, 80), command, owner: g.goalId };
    let j = await startJob(planJob);
    if (counted && (j?.reason === 'duplicate-job-id' || j?.reason === 'already-running')) {
      const own = crypto.createHash('sha1').update(`${sessionKey}\n${toolUseId || now}`).digest('hex').slice(0, 8);
      j = await startJob({ ...planJob, jobId: `bash-${tid}-${own}`, key: own });
    }
    return { ok: true, goalId: g.goalId, jobStarted: Boolean(j?.ok), ...(j?.ok ? {} : { jobReason: j?.reason }) };
  } catch { return { ok: false, reason: 'error' }; }
}

// Liveness of every goal job by its recorded process identity: alive | dead | reused | unknown (no verified pid).
export function jobLiveness({ projectRoot, missionId, sessionKey, probe } = {}) {
  const g = goalStatus(projectRoot, missionId, sessionKey);
  const now = acceptedRevision(projectRoot, missionId);
  return (g?.jobs || []).map((j) => {
    const liveness = j.status === 'running' ? processLiveness(j.proc, probe ? { probe } : {}) : 'ended';
    // V5-09: UKit cannot kill a host process; a job the owner STOP asked to stop whose pid is still alive is reported, never hidden.
    return { taskId: j.taskId, status: j.status, pid: j.proc?.pid ?? null, liveness, stopRequested: j.stopRequested === true, stillAlive: j.stopRequested === true && liveness === 'alive',
      // no start time (an older UKit started it, Windows, a `ps` without one): after a STOP that is said, silence would read as "ended"
      ...(j.stopRequested === true && j.status === 'running' && j.proc?.pid && liveness === 'unknown' ? { mayStillRun: true } : {}), ...(masterMoved(j.accepted, now) ? { masterMoved: { from: j.accepted.master ?? null, to: now?.master ?? null } } : {}) };
  });
}

// V5-08: the jobs of the whole owner task as this session sees them: its own, plus the ones an earlier session left running. A
// resumed session has no goal of its own yet, so its own list alone would hide the job it has to recover.
export function taskJobs({ projectRoot, missionId, sessionKey, probe, ended = false } = {}) {
  const own = jobLiveness({ projectRoot, missionId, sessionKey, probe });
  const left = predecessorGoals(projectRoot, missionId, { exclude: sessionKey }).flatMap((p) => jobLiveness({ projectRoot, missionId, sessionKey: p.sessionKey, probe }).filter((j) => ended || j.status === 'running').map((j) => ({ ...j, session: p.sessionKey })));
  return [...own, ...left];
}

// Settle running jobs whose process is provably gone (dead, or the pid now belongs to another process) as failed. UNKNOWN is left running.
export async function reconcileJobs({ projectRoot, missionId, sessionKey, probe } = {}) {
  const out = [];
  for (const j of taskJobs({ projectRoot, missionId, sessionKey, probe })) {
    if (j.liveness === 'dead' || j.liveness === 'reused') { const r = await jobEnd({ projectRoot, missionId, sessionKey, taskId: j.taskId, status: 'failed' }); out.push({ ...j, settled: Boolean(r.ok) }); } else out.push({ ...j, settled: false });
  }
  return out;
}

// The host process that launched this job no longer runs that session: it is gone, or it is the very process the notice comes
// from (omp numbers jobs per process, so a new session id in that process inherits them). Unproven = still live.
function jobSessionLeft(goal, job, current, probe) {
  const proc = job.hostProc || goal.dispatches.filter((d) => d.hostProc).at(-1)?.hostProc;
  if (!proc?.start) return false;
  if (current?.start && proc.pid === current.pid && proc.start === current.start) return true;
  return ['dead', 'reused'].includes(processLiveness(proc, probe ? { probe } : { probe: hostProbe }));
}

// hostNotice: for a counted id, a session that has prompts of its own speaks only of its own job, unless it never launched that
// id and exactly one session that is over still has it open (a resumed omp session under a new id).
export async function jobEnd({ projectRoot, missionId, sessionKey, taskId, status = 'completed', hostNotice = false, hostProc = null, probe } = {}) {
  try {
    const tid = clean(taskId, 80);
    if (!projectRoot || !missionId || !sessionKey || !tid || !OUTCOME[status]) return { ok: false, reason: 'invalid' };
    let owner = sessionKey;
    let g = goalStatus(projectRoot, missionId, owner);
    let job = g?.jobs.find((x) => x.taskId === tid);
    const sibling = !job && hostNotice && countedJobId(tid) && listPrompts(projectRoot, missionId).some((p) => p.sessionKey === sessionKey);
    if (sibling) {
      const left = predecessorGoals(projectRoot, missionId, { exclude: sessionKey }).filter((p) => p.goal.jobs.some((x) => x.taskId === tid && x.status === 'running' && jobSessionLeft(p.goal, x, hostProc, probe)));
      if (left.length === 1) { owner = left[0].sessionKey; g = left[0].goal; job = g.jobs.find((x) => x.taskId === tid); }
    } else if (!job) {
      // V5-08 #275: after a resume under a new session id the host still delivers the end of a job the previous session
      // launched (restore lists it as an open job). Such host task ids are mission-unique (goal.job dedupe), so the end is
      // attributed to the launching session's goal instead of being dropped and leaving the job running forever.
      const launch = readEventsOfKinds(projectRoot, missionId, ['goal.job']).filter((e) => e.data?.taskId === tid).at(-1);
      if (launch?.sessionKey && launch.sessionKey !== sessionKey) {
        owner = launch.sessionKey;
        g = goalStatus(projectRoot, missionId, owner);
        job = g?.jobs.find((x) => x.taskId === tid);
      }
    }
    if (!job) return { ok: true, skipped: 'unknown-job' };
    if (job.status !== 'running') return { ok: true, duplicate: true };
    const outcome = job.stopRequested ? 'cancelled' : OUTCOME[status];
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.job.end', dedupeKey: countedJobId(tid) ? `goal.job.end:${owner}:${tid}:${job.toolUseId || job.startedAt}` : `goal.job.end:${tid}`, sessionKey: owner, data: { goalId: g.goalId, taskId: tid, status, ...(masterMoved(job.accepted, acceptedRevision(projectRoot, missionId)) ? { masterMoved: true } : {}), ...(owner !== sessionKey ? { endedBy: clean(sessionKey, 80) } : {}) } });
    const planJobId = countedJobId(tid) ? readEventsOfKinds(projectRoot, missionId, ['job.start']).filter((e) => e.data?.hostId === tid && e.data?.owner === g.goalId).at(-1)?.data.jobId : null;
    await endJob({ projectRoot, missionId, jobId: planJobId || `bash-${tid}`, outcome, ref: tid, ...(job.stopRequested ? { reported: OUTCOME[status] } : {}) });
    return { ok: Boolean(r.ok), duplicate: Boolean(r.duplicate) };
  } catch { return { ok: false, reason: 'error' }; }
}

// V5-02: a Sol call (advise/plan/final) is goal work. Best effort; attaches only to an existing goal of this session.
export async function recordGoalWork({ projectRoot, sessionKey, work = {} } = {}) {
  try {
    const key = String(sessionKey || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    if (!projectRoot || !key) return { ok: false, reason: 'invalid' };
    const active = readActive(projectRoot);
    const missionId = active?.sessions?.[key]?.missionId || active?.activeMissionId;
    if (!missionId) return { ok: true, skipped: 'no-mission' };
    const g = goalStatus(projectRoot, missionId, key);
    if (!g) return { ok: true, skipped: 'no-goal' };
    const counts = work.counts && typeof work.counts === 'object' ? Object.fromEntries(Object.entries(work.counts).slice(0, 8).map(([k, v]) => [clean(k, 20), Number(v) || 0])) : {};
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.work', dedupeKey: `goal.work:${clean(work.ref, 80) || `${work.kind}:${work.stage}:${Date.now()}:${Math.random()}`}`, sessionKey: key, data: { goalId: g.goalId, kind: clean(work.kind, 20) || 'work', stage: clean(work.stage, 30), outcome: clean(work.outcome, 40), counts, ...(clean(work.ref, 80) ? { ref: clean(work.ref, 80) } : {}) } });
    return { ok: Boolean(r.ok), goalId: g.goalId };
  } catch { return { ok: false, reason: 'error' }; }
}

function originPrompt(projectRoot, missionId, sessionKey, events) {
  let since = 0;
  for (const e of events) if (e.kind === 'goal.close' && e.sessionKey === sessionKey) since = e.ts;
  const p = listPrompts(projectRoot, missionId, { origin: 'user' }).find((x) => x.sessionKey === sessionKey && x.ts > since);
  return p?.promptId || null;
}

export async function dispatchStart({ projectRoot, missionId, sessionKey, engine = null, hostProc = null, toolUseId, description = '', subagentType = '', model = '', background = false, cap = null, lane = null, tier = null, effort = null, reason = null, requestedTier = null, key = null, escalatedFrom = null, taskId = null, taskRevision = null, taskNamed = false, routeFallback = null, routeBlocked = null, heavy = null, heavyCap = null, files = null, controllerGeneration = null, worktree = null, isolated = null, parentAgent = null, capBound = null, packet = null, userOwnedDirty = null, pathProblems = null, nativeGoal = null, resources = null, director = null, modelApplied = null, effortApplied = null, modelFrom = null, invalidConfig = null, criticalFreeMb = null, memoryProbe = null, hostLimit = null, recordIfBusy = false, now = Date.now() } = {}) {
  try {
    if (!projectRoot || !missionId) return { ok: false, reason: 'invalid' };
    // Session-level controller lease (opt-in via `ukit mission controller acquire`): only the lease holder may dispatch.
    const gate = await guardController({ projectRoot, missionId, sessionKey, generation: controllerGeneration, now });
    if (!gate.ok) return { ok: false, reason: gate.reason, controllerHeld: true, ...(gate.holder ? { holder: gate.holder } : {}) };
    // V5-04: the slot record names the controller generation that admitted it, the plan candidate it works on, the host
    // engine that launched it, the worktree (working directory) it was launched from and, for a nested launch, its parent agent.
    const generation = gate.enforced === false ? null : (Number.isInteger(gate.generation) ? gate.generation : null);
    let candidate = '';
    try { candidate = readPlan(projectRoot, missionId)?.candidate?.id || ''; } catch { /* no plan */ }
    const reviewOf = subagentType === 'code-reviewer' ? candidateOf(projectRoot) : null; // the exact state this reviewer is asked about
    const tid = clean(toolUseId, 80) || `anon-${crypto.createHash('sha1').update(`${description}|${now}|${Math.random()}`).digest('hex').slice(0, 12)}`;
    // The one place that appends a dispatch row: the admitted reservation, and the record of a launch that could not be admitted.
    const reserve = (batch, goalId, data) => batch.push({ kind: 'dispatch', dedupeKey: `dispatch:${sessionKey}:${tid}`, sessionKey, engine, data: { goalId, toolUseId: tid, description: clean(description), subagentType: clean(subagentType, 60), model: clean(model, 60), background: Boolean(background), startedAt: now, ...data } });
    // A dispatch.end spooled on a lock timeout must land before the slots are counted, or the finished agent keeps
    // its slot until STALE_RUNNING_MS (live run 2026-12-09: the cap behaved as 7). No-op when nothing is spooled.
    // Short deadline: on a contended lock the hook budget goes to the cap check below; the next start drains.
    await drainSpool(projectRoot, missionId, { deadlineMs: 150 });
    let out = null;
    const r = await withMissionLock(projectRoot, missionId, async () => {
      // Read the standing STOP under the lock so a STOP recorded while we waited for it is honoured.
      const view = foldCached(projectRoot, missionId, sessionKey);
      // A goal still stopped (its resume was refused, e.g. under a foreign controller lease) stays fenced even when a later
      // prompt lifted the journal STOP: only a recorded goal.resume reopens it (V5-02 #386/#451).
      const prompts = listPrompts(projectRoot, missionId); const accepted = acceptedRevision(projectRoot, missionId, prompts);
      const stopNow = Boolean(standingOwnerStop(prompts)) || Boolean(view.goal?.stopped);
      let { goal } = view;
      let activated = false;
      // Every event of this start is decided from the pre-start view, so they land as ONE batch (one fsync + one meta write).
      const batch = [];
      if (!goal) {
        const events = readEventsOfKinds(projectRoot, missionId, ['goal.close']);
        const promptId = originPrompt(projectRoot, missionId, sessionKey, events);
        const goalId = `G-${crypto.createHash('sha1').update(`${sessionKey}|${promptId}|${now}`).digest('hex').slice(0, 10)}`;
        batch.push({ kind: 'goal.activate', dedupeKey: `goal:${sessionKey}:${promptId || 'none'}:${events.filter((e) => e.kind === 'goal.close' && e.sessionKey === sessionKey).length}`, sessionKey, engine, data: { goalId, promptId, sessionKey, engine, ts: now, support: goalSupport(engine, nativeOf(nativeGoal)) } });
        goal = { goalId, promptId }; activated = true;
      }
      const known = view.dispatches;
      const replay = known.some((x) => x.toolUseId === tid);
      const live = known.filter((x) => x.toolUseId !== tid && x.status === 'running' && now - Number(x.startedAt || x.ts || 0) < STALE_RUNNING_MS);
      const running = live.length;
      const fileList = Array.isArray(files) ? files.map((f) => clean(f, 200)).filter(Boolean).slice(0, 20) : [];
      const conflict = !replay ? fileConflict(fileList, live, isolated) : null;
      // V5-04: the primary agent's own heavy background shells (full suite, build, release verify) share the heavy budget.
      const heavyJobs = view.jobs.filter((x) => x.status === 'running' && x.heavy && now - Number(x.startedAt || x.ts || 0) < STALE_RUNNING_MS);
      const heavyRunning = live.filter((x) => x.heavy).length + heavyJobs.length;
      const packetRec = packetOf(packet);
      // V5-04 #166: measured memory pressure narrows admission to one worker at a time. Probed only while other work is live, so a
      // start never waits for memory on an idle mission and an unknown reading never refuses.
      const availableMb = !replay && criticalFreeMb > 0 && memoryProbe && running + heavyJobs.length > 0 ? await memoryProbe() : null;
      const pressure = Number.isFinite(availableMb) && availableMb < criticalFreeMb;
      const extra = { ...(director ? { director: { engine: clean(director.engine, 20), model: director.model ? clean(director.model, 60) : null } } : {}), ...(modelApplied ? { modelApplied: { applied: clean(modelApplied.applied, 30), ...(modelApplied.model ? { model: clean(modelApplied.model, 20) } : {}), ...(modelApplied.why ? { why: clean(modelApplied.why, 60) } : {}), effort: 'not-applicable-on-agent-tool' } } : {}), ...(effortApplied ? { effortApplied: { applied: clean(effortApplied.applied, 30), ...(effortApplied.effort ? { effort: clean(effortApplied.effort, 20) } : {}), ...(effortApplied.why ? { why: clean(effortApplied.why, 60) } : {}) } } : {}), ...(modelFrom ? { modelFrom: clean(modelFrom, 60) } : {}), ...(lane ? { lane: clean(lane, 40) } : {}), ...(tier ? { tier: clean(tier, 20) } : {}), ...(reason ? { laneReason: clean(reason, 120) } : {}), ...(effort ? { effort: clean(effort, 20) } : {}), ...(requestedTier ? { requestedTier: clean(requestedTier, 20) } : {}), ...(key ? { key: clean(key, 40) } : {}), ...(heavy ? { heavy: clean(heavy, 20) } : {}), ...(fileList.length ? { files: fileList } : {}), ...(escalatedFrom ? { escalatedFrom: clean(escalatedFrom, 20) } : {}), ...(taskId && Number.isInteger(taskRevision) ? { taskId: clean(taskId, 20), taskRevision, ...(taskNamed ? { taskNamed: true } : {}) } : {}), ...(packetRec ? { packet: packetRec } : {}), ...(resources ? { resources: resourceState(resources) } : {}), ...(Array.isArray(pathProblems) && pathProblems.length ? { pathProblems: pathProblems.map((x) => ({ file: clean(x.file, 200), problem: clean(x.problem, 30) })).slice(0, 20) } : {}), ...(Array.isArray(userOwnedDirty) && userOwnedDirty.length ? { userOwnedDirty: userOwnedDirty.map((f) => clean(f, 200)).slice(0, 20) } : {}), ...(routeFallback ? { routeFallback: { from: clean(routeFallback.from, 20), to: clean(routeFallback.to, 20), reason: clean(routeFallback.reason, 40) } } : {}), ...(routeBlocked ? { routeBlocked: { preferred: clean(routeBlocked.preferred, 20), reason: clean(routeBlocked.reason, 40), ...(Number.isFinite(routeBlocked.retryAt) ? { retryAt: routeBlocked.retryAt } : {}) } } : {}) };
      reserve(batch, goal.goalId, { ...(Number.isFinite(cap) ? { cap } : {}), ...(Number.isFinite(cap) && capBound ? { capBound: clean(capBound, 20) } : {}), ...(Number.isInteger(hostLimit?.limit) ? { hostLimit: { limit: hostLimit.limit, source: clean(hostLimit.source, 20) } } : {}), ...(Number.isFinite(heavyCap) ? { heavyCap } : {}), ...(generation !== null ? { controllerGeneration: generation } : {}), ...(candidate ? { candidate: clean(candidate, 80) } : {}), ...(reviewOf ? { reviewOf } : {}), ...(accepted ? { accepted } : {}), ...(engine ? { host: clean(engine, 20) } : {}), ...(hostProc?.start ? { hostProc: { pid: hostProc.pid, start: clean(hostProc.start, 40), status: 'verified' } } : {}), ...(isolated ? { isolated: clean(isolated, 240) } : {}), ...(worktree ? { worktree: clean(worktree, 240) } : {}), ...(parentAgent ? { parentAgent: clean(parentAgent, 80) } : {}), ...extra });
      out = { ok: true, goalId: goal.goalId, promptId: goal.promptId, activated, ...(extra.pathProblems ? { pathProblems: extra.pathProblems } : {}) };
      const endEv = (why, more = {}) => ({ kind: 'dispatch.end', dedupeKey: `dispatch.end:${sessionKey}:${tid}`, sessionKey, engine, data: { goalId: goal.goalId, toolUseId: tid, status: 'killed', reason: why, ...(more.owner ? { owner: clean(more.owner, 80) } : {}), ...(more.file ? { file: clean(more.file, 200) } : {}), ...(Number.isFinite(more.availableMb) ? { availableMb: more.availableMb, criticalFreeMb: more.criticalFreeMb } : {}) } });
      if (!replay && stopNow) {
        // V5-09: a standing owner STOP refuses every new start; record it closed so it never holds a slot.
        out.ownerStop = true;
        batch.push(endEv('owner-stop'));
      } else if (invalidConfig && !replay) {
        // V5-05 #321: the route settings cannot be honoured; the refused dispatch is recorded with that reason, never launched on defaults.
        out.invalidConfig = true;
        batch.push(endEv('invalid-config'));
      } else if (routeBlocked && !replay) {
        // V5-05: no eligible worker route; the dispatch is recorded with its reason and closed at once (no silent pick).
        out.routeBlocked = true;
        batch.push(endEv('route-blocked'));
      } else if (heavy && Number.isFinite(heavyCap) && !replay && heavyRunning >= heavyCap) {
        // V5-04: heavy jobs (full suite / release verify / build / bench) are admitted up to orchestration.heavyJobCap at once.
        const owner = live.find((x) => x.heavy)?.toolUseId || (heavyJobs[0] ? `job:${heavyJobs[0].taskId}` : null);
        Object.assign(out, { heavyDenied: true, heavyRunning, heavyCap, owner });
        batch.push(endEv('heavy-cap', { owner }));
      } else if (conflict) {
        // V5-04: one running dispatch owns a file for writing; an overlapping second one is serialized (denied, retry after the owner ends).
        Object.assign(out, { fileConflict: true, owner: conflict.owner, file: conflict.file });
        batch.push(endEv('file-conflict', conflict));
      } else if (Number.isFinite(cap) && !replay && running >= cap) {
        // The call is denied and never runs: record it, but close it at once so it holds no slot.
        Object.assign(out, { overCap: true, running, cap, ...(capBound ? { capBound: clean(capBound, 20) } : {}) });
        batch.push(endEv('over-cap'));
      } else if (pressure) {
        Object.assign(out, { memoryPressure: true, running: running + heavyJobs.length, availableMb, criticalFreeMb });
        batch.push(endEv('memory-pressure', { availableMb, criticalFreeMb }));
      }
      const res = appendEventsLocked(projectRoot, missionId, batch);
      if (activated) { const ev = res[0]; if (!ev.ok) return { ok: false, reason: ev.reason }; activated = !ev.duplicate; out.activated = activated; }
      return out;
    });
    if (!r.ok || !out) {
      const why = r.reason || 'lock';
      if (!recordIfBusy || why !== 'busy') return { ok: false, reason: why };
      // The hook fails open: this launch runs although it was never admitted. Record (or spool) it, so it holds its slot.
      const view = foldCached(projectRoot, missionId, sessionKey, { persist: false });
      // A STOP already on disk still refuses: reading it needs no mission lock.
      if (standingOwnerStop(listPrompts(projectRoot, missionId)) || view.goal?.stopped) return { ok: false, reason: why, ownerStop: true };
      const batch = [];
      if (!view.goal) {
        const closes = readEventsOfKinds(projectRoot, missionId, ['goal.close']);
        const promptId = originPrompt(projectRoot, missionId, sessionKey, closes);
        const goalId = `G-${crypto.createHash('sha1').update(`${sessionKey}|${promptId}|${now}`).digest('hex').slice(0, 10)}`;
        batch.push({ kind: 'goal.activate', dedupeKey: `goal:${sessionKey}:${promptId || 'none'}:${closes.filter((e) => e.sessionKey === sessionKey).length}`, sessionKey, engine, data: { goalId, promptId, sessionKey, engine, ts: now, support: goalSupport(engine, nativeOf(nativeGoal)) } });
      }
      const fileList = Array.isArray(files) ? files.map((f) => clean(f, 200)).filter(Boolean).slice(0, 20) : [];
      reserve(batch, view.goal?.goalId ?? null, { unadmitted: why, ...(engine ? { host: clean(engine, 20) } : {}), ...(lane ? { lane: clean(lane, 40) } : {}), ...(tier ? { tier: clean(tier, 20) } : {}), ...(key ? { key: clean(key, 40) } : {}), ...(heavy ? { heavy: clean(heavy, 20) } : {}), ...(fileList.length ? { files: fileList } : {}), ...(taskId && Number.isInteger(taskRevision) ? { taskId: clean(taskId, 20), taskRevision } : {}), ...(hostProc?.start ? { hostProc: { pid: hostProc.pid, start: clean(hostProc.start, 40), status: 'verified' } } : {}) });
      await appendEvents(projectRoot, missionId, batch, { deadlineMs: 50 });
      return { ok: false, reason: why };
    }
    // startJob only sees STOP through an existing plan; check the journal directly so a plan-less mission also refuses.
    if (out.ownerStop) { out.jobStarted = false; out.jobReason = 'owner-stop'; }
    else if (out.invalidConfig) { out.jobStarted = false; out.jobReason = 'invalid-config'; }
    else if (out.routeBlocked) { out.jobStarted = false; out.jobReason = 'route-blocked'; }
    else if (out.overCap) { out.jobStarted = false; out.jobReason = 'over-cap'; }
    else if (out.heavyDenied) { out.jobStarted = false; out.jobReason = 'heavy-cap'; }
    else if (out.fileConflict) { out.jobStarted = false; out.jobReason = 'file-conflict'; }
    else if (out.memoryPressure) { out.jobStarted = false; out.jobReason = 'memory-pressure'; }
    else if (background) {
      const j = await startJob({ projectRoot, missionId, jobId: jobIdOf(tid), kind: 'dispatch', key: tid, hostId: tid, blocks: clean(description, 80), owner: out.goalId });
      out.jobStarted = Boolean(j?.ok); if (!j?.ok) out.jobReason = j?.reason;
    }
    return out;
  } catch { return { ok: false, reason: 'error' }; }
}

// A host tool-use id is only unique within its own session: another session of the same mission may reuse it. When the caller
// names its session, only that session's events for the id count (a foreign end/async must never touch another session's dispatch).
const ownEvents = (evs, sessionKey) => (sessionKey == null ? evs : evs.filter((e) => e.sessionKey === sessionKey));
// When the session-filtered lookup is empty but the id is open under another session, name that owner instead of "unknown".
const foreignDispatch = (all, sessionKey) => { const d = sessionKey == null ? null : all.find((e) => e.kind === 'dispatch' && e.sessionKey !== sessionKey); return d ? { ok: false, reason: 'foreign-dispatch', ownerSession: d.sessionKey } : { ok: false, reason: 'unknown-dispatch' }; };

// V5-04: the host launched the agent asynchronously (Claude Code `isAsync`/`async_launched` ack) even though the call did
// not ask for run_in_background. The dispatch keeps its slot as background work until its task-notification ends it.
export async function dispatchAsync({ projectRoot, missionId, toolUseId, sessionKey = null } = {}) {
  try {
    const tid = clean(toolUseId, 80);
    if (!projectRoot || !missionId || !tid) return { ok: false, reason: 'invalid' };
    await drainSpool(projectRoot, missionId, { deadlineMs: 1500 }); // a launch recorded while the lock was busy
    const all = readKeyedEvents(projectRoot, missionId, tid, { kinds: GOAL_KINDS, open: 'dispatch' });
    const evs = ownEvents(all, sessionKey);
    const disp = evs.find((e) => e.kind === 'dispatch');
    if (!disp) return foreignDispatch(all, sessionKey);
    if (evs.some((e) => e.kind === 'dispatch.end')) return { ok: true, skipped: 'ended' };
    if (evs.some((e) => e.kind === 'dispatch.async')) return { ok: true, skipped: 'background-launch-ack' };
    const r = await appendEvent(projectRoot, missionId, { kind: 'dispatch.async', dedupeKey: `dispatch.async:${disp.sessionKey}:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { goalId: disp.data.goalId, toolUseId: tid } });
    // Requested as background: its job exists since the start; the ack only turns the reserved slot into confirmed active work.
    if (disp.data.background) return { ok: true, skipped: 'background-launch-ack' };
    const j = await startJob({ projectRoot, missionId, jobId: jobIdOf(tid), kind: 'dispatch', key: tid, hostId: tid, blocks: clean(disp.data.description, 80), owner: disp.data.goalId });
    return { ok: Boolean(r.ok), async: true, jobStarted: Boolean(j?.ok), ...(j?.ok ? {} : { jobReason: j?.reason }) };
  } catch { return { ok: false, reason: 'error' }; }
}

// What the worker was launched for has moved while it ran: its task was revised, withdrawn, or the plan names another candidate.
// Its result is still recorded; the entries tell the controller what to compare before using it.
async function movedSince(projectRoot, missionId, d) {
  const out = [];
  try {
    const now = clean(readPlan(projectRoot, missionId)?.candidate?.id || '', 80);
    if (now !== (d.candidate || '')) out.push({ what: 'candidate', launched: d.candidate || 'not set', current: now || 'none' });
    if (d.taskId && Number.isInteger(d.taskRevision)) {
      const t = (await loadGraph({ projectRoot, missionId })).state.tasks[d.taskId] || closedTask(projectRoot, missionId, d.taskId);
      if (t && (t.status === 'cancelled' || revisionOf(t) !== d.taskRevision)) out.push({ what: d.taskId, launched: `r${d.taskRevision}`, current: t.status === 'cancelled' ? 'cancelled' : `r${revisionOf(t)}` });
    }
  } catch { /* advisory */ }
  return out;
}
export const reconcileNote = (toolUseId, moved) => (moved?.length ? `[mission] RECONCILE before using the result of dispatch ${clean(toolUseId, 80)}: ${moved.map((m) => `${m.what} was ${m.launched}, now ${m.current}`).join('; ')}. Compare it with the current requirement and candidate; redo only what no longer holds.` : '');

export async function dispatchEnd({ projectRoot, missionId, toolUseId, status = 'completed', sessionKey = null, force = false, reason = '', observedModel = '', resultText = '', cooldownMs = null } = {}) {
  try {
    const tid = clean(toolUseId, 80);
    if (!projectRoot || !missionId || !tid || !OUTCOME[status]) return { ok: false, reason: 'invalid' };
    await drainSpool(projectRoot, missionId, { deadlineMs: 1500 }); // a launch recorded while the lock was busy
    const all = readKeyedEvents(projectRoot, missionId, tid, { kinds: GOAL_KINDS, open: 'dispatch' });
    const evs = ownEvents(all, sessionKey);
    const disp = evs.find((e) => e.kind === 'dispatch');
    if (!disp) return foreignDispatch(all, sessionKey);
    const bg = Boolean(disp.data.background) || evs.some((e) => e.kind === 'dispatch.async');
    if (bg && !force) return { ok: true, skipped: 'background-launch-ack' };
    const moved = status === 'completed' ? await movedSince(projectRoot, missionId, disp.data) : [];
    const r = await appendEvent(projectRoot, missionId, { kind: 'dispatch.end', dedupeKey: `dispatch.end:${disp.sessionKey}:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { goalId: disp.data.goalId, toolUseId: tid, status, ...(reason ? { reason: clean(reason, 40) } : {}), ...(masterMoved(disp.data.accepted, acceptedRevision(projectRoot, missionId)) ? { masterMoved: true } : {}), ...(moved.length ? { reconcile: moved } : {}), ...(observedModel ? { observedModel: clean(observedModel, 60), requestedModel: disp.data.model || null, ...(classifyModelTier(observedModel) ? { observedTier: classifyModelTier(observedModel) } : {}) } : {}) } });
    // V5-05 observed availability: a quota/capacity failure marks the tier unavailable for a cooldown; a success on it clears.
    try {
      const tier = clean(disp.data.tier, 20);
      if (r.ok && !r.duplicate && tier) {
        const reason = status === 'failed' ? (classifyCapacityFailure(resultText) || classifyRouteFailure(resultText)) : null;
        if (reason) {
          let ms = cooldownMs;
          if (!(ms > 0)) { try { ms = routeCooldownMs(JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, ''))); } catch { ms = routeCooldownMs(null); } }
          await appendEvent(projectRoot, missionId, { kind: 'route.unavailable', dedupeKey: `route.unavailable:${disp.sessionKey}:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { tier, reason, until: Date.now() + ms, toolUseId: tid } });
        } else if (status === 'completed' && observedUnavailable(readEventsOfKinds(projectRoot, missionId, ['route.unavailable', 'route.available']))[tier]) {
          await appendEvent(projectRoot, missionId, { kind: 'route.available', dedupeKey: `route.available:${disp.sessionKey}:${tid}`, sessionKey: sessionKey ?? disp.sessionKey, engine: disp.engine, data: { tier, toolUseId: tid } });
        }
      }
    } catch { /* availability memory is advisory */ }
    // V5-19: quota/capacity failure opens a delay interval (tier-independent); the next completed dispatch closes it.
    try {
      if (r.ok && !r.duplicate) {
        const dr = status === 'failed' ? classifyCapacityFailure(resultText) : null;
        if (dr) await autoDelayStart({ projectRoot, missionId, toolUseId: tid, reason: dr });
        else if (status === 'completed') await autoDelayEnd({ projectRoot, missionId });
      }
    } catch { /* delay telemetry is advisory */ }
    // A dispatch the owner's STOP asked to stop ends as cancelled even if the host reports it completed.
    const stopAsked = goalStatus(projectRoot, missionId, sessionKey ?? disp.sessionKey)?.dispatches.find((x) => x.toolUseId === tid)?.stopRequested === true;
    // The genuine host result is kept next to the stopped disposition (V5-09): it is evidence, never authority to continue.
    if (bg) await endJob({ projectRoot, missionId, jobId: jobIdOf(tid), outcome: stopAsked ? 'cancelled' : OUTCOME[status], ref: tid, ...(stopAsked ? { reported: OUTCOME[status] } : {}) });
    // V5-19: close the dispatch span (start = the dispatch event's startedAt). Advisory: never changes the result.
    try {
      const sk = sessionKey ?? disp.sessionKey;
      if (r.ok && !r.duplicate && sk != null) {
        const sp = await startSpan(projectRoot, String(sk), `dispatch:${clean(disp.data.subagentType, 40) || 'agent'}`, { startedAt: Number(disp.data.startedAt) || Date.now(), goalId: disp.data.goalId, missionId, event: 'dispatch', tool: 'Agent', toolUseId: disp.data.toolUseId });
        await sp.end(status);
      }
    } catch { /* telemetry is advisory */ }
    return { ok: Boolean(r.ok), duplicate: Boolean(r.duplicate), ...(moved.length && !r.duplicate ? { reconcile: moved } : {}) };
  } catch { return { ok: false, reason: 'error' }; }
}

// V5-04 #202: after a reconnect, a worker whose agent host process is proven gone cannot report any more, so its slot and its files
// are released here. A host that still lives, or whose state cannot be proven, keeps every claim. The mission's STOP is untouched.
export async function settleEndedHosts({ projectRoot, missionId, current = null, probe = hostProbe } = {}) {
  const ended = [];
  try {
    const seen = new Map(current?.start ? [[`${current.pid} ${current.start}`, 'alive']] : []);
    for (const { sessionKey, goal } of predecessorGoals(projectRoot, missionId)) {
      for (const d of goal.dispatches) {
        if (d.status !== 'running' || !d.hostProc) continue;
        const k = `${d.hostProc.pid} ${d.hostProc.start}`;
        if (!seen.has(k)) seen.set(k, processLiveness(d.hostProc, { probe }));
        if (!['dead', 'reused'].includes(seen.get(k))) continue;
        const r = await dispatchEnd({ projectRoot, missionId, toolUseId: d.toolUseId, status: 'killed', sessionKey, force: true, reason: 'host-ended' });
        if (r.ok) ended.push({ toolUseId: d.toolUseId, description: d.description, files: d.files || [] });
      }
    }
  } catch { /* an unsettled worker keeps its claim */ }
  return ended;
}

export async function closeGoal({ projectRoot, missionId, sessionKey, reason = '', controllerGeneration = null } = {}) {
  const gate = await guardController({ projectRoot, missionId, sessionKey, generation: controllerGeneration });
  if (!gate.ok) return { ok: false, closed: false, reason: gate.reason };
  const g = goalStatus(projectRoot, missionId, sessionKey);
  if (!g) {
    // A task that never dispatched a worker has no goal of its own. Its proven closure is still recorded, once, so it counts as completed.
    if (!missionId || reason !== 'closure-verified' || readEventsOfKinds(projectRoot, missionId, ['goal.close']).some((e) => e.data?.reason === reason)) return { ok: true, closed: false };
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.close', dedupeKey: 'goal.close:no-worker', sessionKey, data: { goalId: null, reason } });
    return { ok: Boolean(r.ok), closed: Boolean(r.ok) };
  }
  const r = await appendEvent(projectRoot, missionId, { kind: 'goal.close', dedupeKey: `goal.close:${g.goalId}`, sessionKey, data: { goalId: g.goalId, reason: clean(reason, 120) } });
  return { ok: Boolean(r.ok), closed: true };
}

// Owner STOP (V5-09): mark the goal stopped and its running dispatches stop-requested. UKit cannot kill host-owned
// subagents; the caller tells the agent which ids to stop. Returns {ok, goalId, running:[{toolUseId,description,background}]}.
export async function stopGoal({ projectRoot, missionId, sessionKey, checkpoint = null, probe } = {}) {
  try {
    const g = goalStatus(projectRoot, missionId, sessionKey);
    // V5-08: a STOP given in a resumed session also reaches the job an earlier session left running.
    const settle = async () => {
      const jobs = [];
      for (const j of taskJobs({ projectRoot, missionId, sessionKey, probe })) {
        if (j.status !== 'running') continue;
        if (j.liveness === 'dead' || j.liveness === 'reused') await jobEnd({ projectRoot, missionId, sessionKey, taskId: j.taskId, status: 'killed' });
        else jobs.push({ taskId: j.taskId, pid: j.pid, liveness: j.liveness, ...(j.session ? { session: j.session } : {}) });
      }
      return jobs;
    };
    if (!g) return { ok: true, goalId: null, running: [], jobs: await settle() };
    const running = g.dispatches.filter((x) => x.status === 'running').map((x) => ({ toolUseId: x.toolUseId, description: x.description || '', background: Boolean(x.background) }));
    // A repeated STOP while the goal is already stopped is one effect: no second goal.stop (resume reopens it; a later STOP is new).
    const r = g.stopped ? { ok: true, duplicate: true } : await appendEvent(projectRoot, missionId, { kind: 'goal.stop', sessionKey, data: { goalId: g.goalId, checkpoint, running: running.map((x) => x.toolUseId) } });
    // UKit cannot kill a host process: a job whose pid is provably gone is settled as killed now; one still alive is named so the agent stops it.
    const jobs = await settle();
    return { ok: Boolean(r.ok), goalId: g.goalId, running, jobs };
  } catch { return { ok: false, goalId: null, running: [] }; }
}

// Explicit owner resume: dispatches still stop-requested are settled as killed (plan job -> cancelled) and the goal reopens.
export async function resumeGoal({ projectRoot, missionId, sessionKey, controllerGeneration = null } = {}) {
  try {
    const g = goalStatus(projectRoot, missionId, sessionKey);
    if (!g?.stopped) return { ok: true, resumed: false };
    // V5-02 #386: a resume is a controller transition like close: refused while another session holds the lease or with a
    // superseded generation, so the goal stays stopped and the fence is unchanged.
    const gate = await guardController({ projectRoot, missionId, sessionKey, generation: controllerGeneration });
    if (!gate.ok) return { ok: false, resumed: false, reason: gate.reason };
    for (const x of g.dispatches) if (x.status === 'running' && x.stopRequested) await dispatchEnd({ projectRoot, missionId, toolUseId: x.toolUseId, status: 'killed', sessionKey, force: true });
    const r = await appendEvent(projectRoot, missionId, { kind: 'goal.resume', dedupeKey: `goal.resume:${g.goalId}:${g.stopped.ts}`, sessionKey, data: { goalId: g.goalId } });
    return { ok: Boolean(r.ok), resumed: true };
  } catch { return { ok: false, resumed: false }; }
}

// Running dispatches launched under an older revision of their task than the task's current one (worker saw stale requirements).
export function staleDispatches(graph, dispatches = []) {
  try {
    const tasks = (graph?.state || graph)?.tasks || {};
    return (dispatches || []).filter((d) => d.status === 'running' && d.taskId && Number.isInteger(d.taskRevision)
      && tasks[d.taskId] && d.taskRevision < (Number.isInteger(tasks[d.taskId].revision) && tasks[d.taskId].revision > 0 ? tasks[d.taskId].revision : 1))
      .map((d) => ({ toolUseId: d.toolUseId, taskId: d.taskId, launchedRevision: d.taskRevision, currentRevision: tasks[d.taskId].revision }));
  } catch { return []; }
}

export function renderGoal(g) {
  if (!g) return '';
  const run = g.dispatches.filter((d) => d.status === 'running').length;
  return `goal ${g.goalId}${g.promptId ? ` (from ${g.promptId})` : ''}: ${g.dispatches.length} dispatch(es), ${run} running, ${g.openJobs.length} open job(s)`;
}
