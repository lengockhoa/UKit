// Mission plan state (durable multi-step continuation). Contract:
//   One canonical representation: typed events appended to <mid>/events.jsonl through store.appendEvent; readPlan() folds
//   them into the plan state. Every human-readable view (restore PLAN section, `ukit mission plan`) is derived from it.
//   A plan exists only when someone calls setPlan — small/read-only tasks never pay for it. Milestone ids/titles are DATA.
//
//   Full contract of every exported call: docs/design/MISSION-PLAN-API.md in the UKit repository.
// No LLM call, no daemon: deadlines are evaluated when the state is read. A job whose deadline passed is reported as
// timed out, never as still running.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync as defaultSpawnSync } from 'node:child_process';
import { appendEvent, readEventsOfKinds, readEventsTail, readKeyedEvents, readActive, readScopeRef, missionDir, writeJsonAtomicFile } from './store.mjs';
import { listPrompts, readPromptText } from './journal.mjs';
import { isPeerMessagePrompt } from '../../index/publication-intent.mjs';
import { bannedEffect, buttonAnswers, commandEffects, EFFECTS, standingEffectBans } from './effect-ban.mjs';
import { asksToHold, bansAllWork, bansShipping, carriesOrder, classifyKind, continuesEarlierWork } from './classify.mjs';
import { controllerStatus, guardController } from './controller.mjs';
import { redactText } from './redact.mjs';
import { ROLES, selectRoleFlow, sanitizeRoleFlow, renderRoleFlow } from './roleflow.mjs';
import { loadGraph, taskRevision } from './graph.mjs';

export const PLAN_VERSION = 1;
export const DEFAULT_MAX_JOB_ATTEMPTS = 2;
export const DEFAULT_JOB_DEADLINE_MS = 30 * 60 * 1000;
const MILESTONE_STATUS = new Set(['pending', 'in_progress', 'partial', 'done', 'unknown', 'blocked']);
const JOB_OUTCOMES = new Set(['success', 'failure', 'timeout', 'cancelled']);
const MUTATION_OUTCOMES = new Set(['success', 'failure', 'absent']);
const DEFAULT_RELEASE_GATES = ['release-verify', 'review'];
const TRACE_RESULTS = new Set(['ok', 'fail']);
const TRACE_CAP = 20;
const PLAN_KIND_LIST = ['plan.set', 'milestone.update', 'candidate.set', 'evidence.add', 'job.start', 'job.end', 'release.record', 'next.set', 'planblocker.set', 'planblocker.clear', 'mutation.intent', 'mutation.receipt', 'job.conflict', 'decision.record', 'plan.suspend', 'expansion.propose', 'expansion.decide', 'evidence.role'];
const clean = (s, n = 300) => redactText(String(s ?? '')).text.replace(/\s+/g, ' ').trim().slice(0, n);
const nonce = () => `${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

// V5-08: opt-in session-controller fence for plan-level writes. Callers that pass `sessionKey` are refused while another
// session holds an active controller lease (or with a superseded `controllerGeneration`); no lease / no sessionKey = unchanged.
async function planFence(a = {}) {
  if (!a?.sessionKey) return null;
  const gate = await guardController({ projectRoot: a.projectRoot, missionId: a.missionId, sessionKey: a.sessionKey, generation: a.controllerGeneration ?? null });
  return gate.ok ? null : { ok: false, reason: gate.reason, controllerHeld: true, ...(gate.holder ? { holder: gate.holder } : {}) };
}

// Written only by an explicit command, never inside a hook deadline: they wait out other sessions' writes instead of
// reporting a failure for a record that is then applied later from the spool.
const COMMAND_KINDS = new Set(['plan.set', 'milestone.update', 'candidate.set', 'mutation.intent', 'mutation.receipt']);
async function emit(projectRoot, missionId, kind, data) {
  if (!projectRoot || !missionId) return { ok: false, reason: 'invalid' };
  const r = await appendEvent(projectRoot, missionId, { kind, dedupeKey: `${kind}:${nonce()}`, data }, COMMAND_KINDS.has(kind) ? { deadlineMs: 5000 } : {});
  return { ok: Boolean(r?.ok), reason: r?.reason };
}

export async function setPlan({ projectRoot, missionId, objective, scope = '', revision, milestones = [], maxJobAttempts, releaseGates, roleSignals, roleFlow, exclusions, effects, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!objective || !Array.isArray(milestones)) return { ok: false, reason: 'invalid' };
  const listed = milestones.filter((m) => m && m.id);
  // Refused, never cut: a plan that silently kept only the first 40 would read `complete` with work left.
  if (listed.length > 40) return { ok: false, reason: 'too-many-milestones (40 at most)' };
  const ms = listed.map((m) => ({
    id: clean(m.id, 40), title: clean(m.title || m.id, 160), acceptance: clean(m.acceptance || '', 400),
    status: MILESTONE_STATUS.has(m.status) ? m.status : 'pending', note: clean(m.note || '', 300),
    ...(Array.isArray(m.after) && m.after.length ? { after: m.after.slice(0, 20).map((x) => clean(x, 40)).filter(Boolean) } : {}),
  }));
  // An update reaches the first milestone of an id only: a second one would stay pending and the plan never completes.
  if (new Set(ms.map((m) => m.id)).size !== ms.length) return { ok: false, reason: 'duplicate-milestone-id' };
  return emit(projectRoot, missionId, 'plan.set', {
    v: PLAN_VERSION, objective: clean(objective, 600), scope: clean(scope, 600),
    revision: Number.isFinite(revision) ? revision : null, milestones: ms,
    maxJobAttempts: Number.isInteger(maxJobAttempts) && maxJobAttempts > 0 ? maxJobAttempts : DEFAULT_MAX_JOB_ATTEMPTS,
    releaseGates: Array.isArray(releaseGates) && releaseGates.length ? releaseGates.slice(0, 8).map((g) => clean(g && typeof g === 'object' ? g.id ?? g.kind ?? g.title : g, 40)).filter(Boolean) : null, // a gate written as {id, title} is known by its id
    roleFlow: roleSignals ? selectRoleFlow(roleSignals) : sanitizeRoleFlow(roleFlow), // V5-05: persisted so restore shows it
    // V5-15:045: what the task must not touch, and the side effects it is authorized to cause (absent = undeclared = no limit).
    ...(Array.isArray(exclusions) ? { exclusions: exclusions.slice(0, 20).map((x) => clean(x, 160)).filter(Boolean) } : {}),
    ...(Array.isArray(effects) ? { effects: effects.slice(0, 12).map((x) => clean(x, 40).toLowerCase()).filter(Boolean) } : {}),
  });
}
export async function updateMilestone({ projectRoot, missionId, id, status, note, evidenceRefs, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !MILESTONE_STATUS.has(status)) return { ok: false, reason: 'invalid' };
  // V5-15: an update the fold would drop (no plan, unknown id, or an expansion the owner has not accepted) is refused with
  // its reason instead of a silent ok, so a result for unadmitted scope is never reported as recorded.
  const mid = clean(id, 40);
  const st = projectRoot && missionId ? readPlan(projectRoot, missionId) : null;
  if (!st) return { ok: false, reason: 'no-plan' };
  if (!st.milestones.some((m) => m.id === mid)) {
    const x = mid.startsWith('x-') ? st.expansions.find((e) => `x-${e.id}` === mid) : null;
    return { ok: false, reason: x ? `unadmitted-expansion (${x.status})` : 'unknown-milestone' };
  }
  return emit(projectRoot, missionId, 'milestone.update', { id: clean(id, 40), status, note: clean(note || '', 300), evidenceRefs: (evidenceRefs || []).slice(0, 8).map((r) => clean(r, 200)) });
}
export async function setCandidate({ projectRoot, missionId, id, version = '', ref = '', sessionKey = null, actor = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id) return { ok: false, reason: 'invalid' };
  // `by` names the session that set the candidate (its evidence owner), like evidence/intent/receipt records.
  return emit(projectRoot, missionId, 'candidate.set', { id: clean(id, 80), version: clean(version, 40), ref: clean(ref, 200), ...byOf(projectRoot, missionId, sessionKey, actor) });
}
export async function addEvidence({ projectRoot, missionId, kind, ref, ok = true, summary = '', command = '', candidate, sessionKey = null, actor = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!kind || !ref) return { ok: false, reason: 'invalid' };
  // V5-08: evidence written by a session keeps its producer (session + controller generation when a lease is held), so
  // results of a prior controller stay distinguishable from the current one's after a takeover.
  const lease = sessionKey ? controllerStatus(projectRoot, missionId) : null;
  const by = sessionKey ? { session: clean(actor || sessionKey, 80), ...(lease?.held && lease.owner === sessionKey ? { generation: lease.generation } : {}) } : null;
  return emit(projectRoot, missionId, 'evidence.add', { kind: clean(kind, 40), ref: clean(ref, 200), ok: ok !== false, summary: clean(summary, 240), ...(command ? { command: clean(command, 160) } : {}), candidate: candidate === undefined ? null : clean(candidate, 80), ...(by ? { by } : {}) });
}
// V5-05 #190: a team role (BA/Tester/Implement/QC) contributes evidence for its own scope. It lands in st.roleEvidence only:
// the plan evidence, milestones, candidate, gates and next action stay the Director's, who adopts a contribution with
// addEvidence after integration. Not fenced by the controller lease, because it changes nothing the lease protects.
export async function addRoleEvidence({ projectRoot, missionId, role, scope = '', kind, ref, ok = true, summary = '', sessionKey = null } = {}) {
  const r = ROLES.find((x) => x.toLowerCase() === String(role || '').toLowerCase());
  if (!r) return { ok: false, reason: `unknown-role (${ROLES.join(', ')})` };
  if (!kind || !ref || !String(scope || '').trim()) return { ok: false, reason: 'role evidence needs kind, ref and --scope' };
  const st = projectRoot && missionId ? readPlan(projectRoot, missionId) : null;
  if (!st) return { ok: false, reason: 'no-plan' };
  return emit(projectRoot, missionId, 'evidence.role', { role: r, scope: clean(scope, 200), kind: clean(kind, 40), ref: clean(ref, 200), ok: ok !== false, summary: clean(summary, 240), candidate: st.candidate?.id || '', ...(sessionKey ? { by: { session: clean(sessionKey, 80) } } : {}) });
}
// V5-09: a STOP stands on the journal whether or not a plan exists (a plan-less mission, e.g. a Codex CLI intent, must refuse too).
const stopStands = (projectRoot, missionId, st, sessionKey) => Boolean(st?.ownerStop || (projectRoot && missionId && standingStopOf(projectRoot, missionId, sessionKey)));
const sameJob = (j, kind, cand, key) => j.kind === kind && j.candidate === cand && (j.key || '') === key;
// Every job id the journal has ever started (job-ids.json = {seq, anchorId, ids}), read forward from the last event seen:
// a new id is found in no segment, so looking for it in the journal meant reading all of it on every start.
function startedJobIds(projectRoot, missionId) {
  const file = path.join(missionDir(projectRoot, missionId), 'job-ids.json');
  let snap = null;
  try { snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  if (!Number.isFinite(snap?.seq) || !Array.isArray(snap.ids)) snap = null;
  let tail = snap ? readEventsTail(projectRoot, missionId, snap.seq) : null;
  if (tail && (tail.anchorSeq !== snap.seq || tail.anchorId !== snap.anchorId)) snap = null;
  // First use (or a journal that no longer holds the anchor): collect the starts alone, anchored at the newest of them.
  const events = snap ? tail.events : readEventsOfKinds(projectRoot, missionId, ['job.start']);
  const ids = new Set(snap?.ids);
  for (const e of events) if (e.kind === 'job.start' && e.data?.jobId) ids.add(e.data.jobId);
  const last = events.at(-1);
  if (last) { try { writeJsonAtomicFile(file, { seq: last.seq, anchorId: last.id, ids: [...ids] }, { sync: false }); } catch { /* cache is best effort */ } }
  return ids;
}
export async function startJob({ projectRoot, missionId, jobId, kind, candidate, key = '', hostId = '', blocks = '', scope = '', deadlineMs = DEFAULT_JOB_DEADLINE_MS, owner = '', command = '', now = Date.now(), sessionKey = null, actor = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!jobId || !kind) return { ok: false, reason: 'invalid' };
  const st = readPlan(projectRoot, missionId, { now });
  if (stopStands(projectRoot, missionId, st, sessionKey)) return { ok: false, reason: 'owner-stop' };
  const cand = candidate === undefined ? (st?.candidate?.id || '') : String(candidate || '');
  const k = clean(key, 60);
  if (st?.jobs.some((j) => j.jobId === jobId)) return { ok: false, reason: 'duplicate-job-id' };
  // V5-02: the folded list keeps the last 40 jobs (none without a plan); the journal still has every start, so a replayed
  // or reused id never reserves a second job whose result would be taken for the first one's.
  if (startedJobIds(projectRoot, missionId).has(clean(jobId, 80))) return { ok: false, reason: 'duplicate-job-id' };
  const prior = st?.jobs.filter((j) => sameJob(j, kind, cand, k)) || [];
  if (prior.some((j) => j.status === 'running')) return { ok: false, reason: 'already-running' };
  if (prior.some((j) => j.derived === 'deadline-passed')) return { ok: false, reason: 'unreconciled-timeout' };
  const attempt = prior.filter((j) => j.status !== 'success').length + 1;
  // V5-07 #151: a job started by a session keeps its producing session and controller generation, so in-flight work stays
  // attributable to the controller that launched it after a takeover or a candidate change.
  const lease = sessionKey ? controllerStatus(projectRoot, missionId) : null;
  const by = sessionKey ? { session: clean(actor || sessionKey, 80), ...(lease?.held && lease.owner === sessionKey ? { generation: lease.generation } : {}) } : null;
  // A job id is started at most once: the start is keyed on the job id so racing replays that all passed the checks above
  // collapse in the store's locked dedupe (one job.start); the losers see duplicate-job-id like a sequential replay would.
  const r0 = await appendEvent(projectRoot, missionId, { kind: 'job.start', dedupeKey: `job.start:${clean(jobId, 80)}`, data: { jobId: clean(jobId, 80), kind: clean(kind, 40), key: k, candidate: cand, hostId: clean(hostId, 80), blocks: clean(blocks, 200), ...(scope ? { scope: clean(scope, 200) } : {}), startedAt: now, deadlineAt: now + Math.max(1000, deadlineMs), owner: clean(owner, 80), ...(command ? { command: clean(command, 160) } : {}), attempt, ...(by ? { by } : {}) } });
  if (r0?.duplicate) return { ok: false, reason: 'duplicate-job-id' };
  const r = { ok: Boolean(r0?.ok), reason: r0?.reason };
  return { ...r, attempt };
}
export async function endJob({ projectRoot, missionId, jobId, outcome, ref = '', reported = '', scope = '', candidate = '', owner = '', command = '', sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!jobId || !JOB_OUTCOMES.has(outcome) || (reported && !JOB_OUTCOMES.has(reported))) return { ok: false, reason: 'invalid' };
  const jid = clean(jobId, 80);
  const evs = readKeyedEvents(projectRoot, missionId, jid, { field: 'jobId', kinds: /^job\.(start|end)$/, open: 'job.start' });
  if (evs.some((e) => e.kind === 'job.end') && !readPlan(projectRoot, missionId)?.jobs.some((x) => x.jobId === jid && x.derived)) {
    // A replayed result never ends a job twice; a replay that DISAGREES with the recorded outcome is reported, not applied.
    const recorded = evs.find((e) => e.kind === 'job.end')?.data?.outcome;
    if (!recorded || recorded === outcome) return { ok: true, duplicate: true };
    // V5-08: the conflicting delivery is kept as provenance on the job (never applied); identical conflicts are recorded once.
    const conflict = { recorded, received: outcome, ref: clean(ref, 200) };
    await appendEvent(projectRoot, missionId, { kind: 'job.conflict', dedupeKey: `job.conflict:${jid}:${outcome}:${conflict.ref}`, data: { jobId: jid, ...conflict } });
    return { ok: true, duplicate: true, conflict };
  }
  // V5-08 #65: a result is never matched to a job unless it was started (the fold ignores an end without a start), and a success must also
  // carry the job's own command and owner (each checked when the result names it), its candidate and its executed scope
  // (checked below). Any mismatch is recorded as a failure with both values, never as success.
  {
    const job = readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === jid);
    const claims = [['owner', owner, job?.owner], ['command', command, job?.command]];
    for (const [field, got, want] of claims) {
      if (outcome === 'success' && got && want && clean(got, field === 'owner' ? 80 : 160) !== want) {
        const mm = { requested: want, executed: clean(got, 160) };
        const r = await emit(projectRoot, missionId, 'job.end', { jobId: jid, outcome: 'failure', ref: clean(ref, 200), [`${field}Mismatch`]: mm });
        return { ...r, outcome: 'failure', [`${field}Mismatch`]: mm };
      }
    }
  }
  // V5-02 #145: a result names the candidate it ran on; one for another candidate than the job was started for is recorded
  // as a failure with both ids (never as success), so it cannot establish anything about the job's candidate.
  const ranOn = clean(candidate, 80);
  if (ranOn) {
    const job = readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === jid);
    if (job && job.candidate && ranOn !== job.candidate && outcome === 'success') {
      const r = await emit(projectRoot, missionId, 'job.end', { jobId: jid, outcome: 'failure', ref: clean(ref, 200), candidateMismatch: { requested: job.candidate, executed: ranOn } });
      return { ...r, outcome: 'failure', candidateMismatch: { requested: job.candidate, executed: ranOn } };
    }
  }
  // V5-08 #103: a success is validated against the requested scope. When the job recorded a requested scope and the result
  // reports a different executed scope, it is recorded as a failure with both scopes (recovery applies), never as success.
  const requested = scope ? readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === jid)?.scope : '';
  const executed = clean(scope, 200);
  if (outcome === 'success' && requested && executed && executed !== requested) {
    const r = await emit(projectRoot, missionId, 'job.end', { jobId: jid, outcome: 'failure', ref: clean(ref, 200), scopeMismatch: { requested, executed }, ...(reported && reported !== 'failure' ? { reported } : {}) });
    return { ...r, outcome: 'failure', scopeMismatch: { requested, executed } };
  }
  // V5-09: `reported` = the genuine result the worker reported when the disposition differs (e.g. completed after STOP -> cancelled).
  // A success that reports no executed scope for a job with a requested scope is kept, but marked unverified.
  const requestedAny = !executed && outcome === 'success' ? readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === jid)?.scope : '';
  return emit(projectRoot, missionId, 'job.end', { jobId: jid, outcome, ref: clean(ref, 200), ...(executed ? { scope: executed } : {}), ...(requestedAny ? { scopeUnverified: true } : {}), ...(reported && reported !== outcome ? { reported } : {}) });
}
export async function recordRelease({ projectRoot, missionId, version, tag = 'latest', gitHead = '', gitTags = [], integrity = '', candidate, verifiedRef = '', consumerRef = '', sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!version) return { ok: false, reason: 'invalid' };
  const st = readPlan(projectRoot, missionId);
  const prev = st?.releases.find((r) => r.version === version && r.tag === tag);
  if (prev && (prev.verifiedRef || !verifiedRef) && (prev.consumerRef || !consumerRef)) return { ok: true, duplicate: true };
  return emit(projectRoot, missionId, 'release.record', { version: clean(version, 40), tag: clean(tag, 20), gitHead: clean(gitHead || prev?.gitHead || '', 64), gitTags: (Array.isArray(gitTags) && gitTags.length ? gitTags : (prev?.gitTags || [])).map((t) => clean(t, 80)).filter(Boolean).slice(0, 8), integrity: clean(integrity || prev?.integrity || '', 120), candidate: candidate === undefined ? (prev?.candidate ?? st?.candidate?.id ?? '') : clean(candidate, 80), verifiedRef: clean(verifiedRef || prev?.verifiedRef || '', 200), consumerRef: clean(consumerRef || prev?.consumerRef || '', 200), ...(prev?.scopeRef ? { scopeRef: prev.scopeRef } : workOrderOf(projectRoot, missionId, sessionKey)) });
}
export async function intendMutation({ projectRoot, missionId, id, action, target = '', head = '', sessionKey = null, actor = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !action) return { ok: false, reason: 'invalid' };
  const st = readPlan(projectRoot, missionId);
  if (stopStands(projectRoot, missionId, st, sessionKey)) return { ok: false, reason: 'owner-stop' };
  const prev = st?.mutations.find((m) => m.id === id);
  if (prev?.status === 'success') return { ok: false, reason: 'already-done' };
  if (prev?.status === 'unknown') return { ok: false, reason: 'unreconciled-intent' };
  // A registry takes a version once: another id does not make the same publish a new effect.
  const same = /\d\.\d/.test(target) && registryPublish(action) && st?.mutations.find((m) => m.id !== id && m.target === clean(target, 200) && registryPublish(m.action) && ['success', 'unknown'].includes(m.status));
  if (same) return { ok: false, reason: same.status === 'success' ? 'already-done' : 'unreconciled-intent', detail: same.id };
  { const scope = effectAuthority(st, action, target); if (!scope.ok) return scope; }
  { const said = bannedEffect(ownerEffectBans(projectRoot, missionId), [effectOf(action)]); if (said) return { ok: false, reason: 'owner-prohibited', effect: said.effect, detail: `${said.promptId}: "${said.text}"` }; }
  // V5-10: the intent is keyed on id+attempt, so racing intents for the same effect collapse in the store's locked dedupe
  // (one intent, never two replays); it names the candidate it was made on and the session/controller that owns it.
  const mid = clean(id, 80);
  const attempt = (Number(prev?.attempt) || (prev ? 1 : 0)) + 1;
  const r = await appendEvent(projectRoot, missionId, { kind: 'mutation.intent', dedupeKey: `mutation.intent:${mid}:${attempt}`, data: { id: mid, action: clean(action, 200), target: clean(target, 200), head: clean(head, 64), attempt, candidate: st?.candidate?.id || '', ...workOrderOf(projectRoot, missionId, sessionKey), ...byOf(projectRoot, missionId, sessionKey, actor) } });
  if (r?.duplicate) return { ok: false, reason: 'unreconciled-intent' };
  return { ok: Boolean(r?.ok), reason: r?.reason, attempt };
}
// V5-10: the requirement and owner prompt an effect was made for (the session's work order in this mission), on the
// record itself, so an artifact, publish or consumer record can be followed back without reading prose.
function workOrderOf(projectRoot, missionId, sessionKey) {
  const s = sessionKey ? readScopeRef(projectRoot, sessionKey) : null;
  return s?.missionId === missionId ? { scopeRef: { promptId: s.promptId, requirements: s.requirements || [], tasks: s.tasks || [] } } : {};
}
// Producer attribution for plan writes made by a session: session + controller generation when it holds the lease.
// `actor` is the host session behind a call that addressed no session (Claude Code exports its id to the shell).
function byOf(projectRoot, missionId, sessionKey, actor = null) {
  if (!sessionKey) return {};
  const lease = controllerStatus(projectRoot, missionId);
  return { by: { session: clean(actor || sessionKey, 80), ...(lease?.held && lease.owner === sessionKey ? { generation: lease.generation } : {}) } };
}
export async function confirmMutation({ projectRoot, missionId, id, outcome, ref = '', sessionKey = null, actor = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !MUTATION_OUTCOMES.has(outcome)) return { ok: false, reason: 'invalid' };
  // A receipt confirms a recorded intent. No intent → explicit error (never a fabricated success event); an
  // identical repeat is idempotent; a conflicting receipt for an already-settled mutation is refused.
  const st = readPlan(projectRoot, missionId);
  const prev = st?.mutations.find((m) => m.id === clean(id, 80));
  if (!prev) return { ok: false, reason: 'unknown-mutation' };
  if (prev.status !== 'unknown') {
    return prev.status === outcome ? { ok: true, duplicate: true } : { ok: false, reason: `already-${prev.status}` };
  }
  // Keyed on id+attempt: of two racing receipts for one intent exactly one is applied; the loser sees the settled status.
  const r = await appendEvent(projectRoot, missionId, { kind: 'mutation.receipt', dedupeKey: `mutation.receipt:${prev.id}:${Number(prev.attempt) || 1}`, data: { id: prev.id, outcome, ref: clean(ref, 200), ...workOrderOf(projectRoot, missionId, sessionKey), ...byOf(projectRoot, missionId, sessionKey, actor) } });
  if (r?.duplicate) {
    const now = readPlan(projectRoot, missionId)?.mutations.find((m) => m.id === prev.id);
    return now?.status === outcome ? { ok: true, duplicate: true } : { ok: false, reason: `already-${now?.status || 'unknown'}` };
  }
  return { ok: Boolean(r?.ok), reason: r?.reason };
}
export async function recordDecision({ projectRoot, missionId, id, decision, scope = '', rejected = false, taskId = '', reqId = '', candidate, files = [], decisionScope = null, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !decision) return { ok: false, reason: 'invalid' };
  // V5-12/V5-04: a decision whose validity depends on the task, requirement and candidate names them.
  const cur = readPlan(projectRoot, missionId);
  const cand = candidate === undefined ? (cur?.candidate?.id || '') : clean(candidate, 80);
  // Owner steering revises the task a decision was made for: the decision records the task revision it was made on
  // (when the task is a real graph entity), so decisionValidity can tell it went stale. Revising a decision rebinds it.
  const prev = (cur?.decisions || []).find((x) => x.id === clean(id, 60));
  const boundTask = taskId || prev?.taskId || '';
  let taskRev = null;
  if (boundTask) { try { const g = await loadGraph({ projectRoot, missionId }); const t = g.state.tasks[boundTask]; if (t) taskRev = taskRevision(t); } catch { /* unbound */ } }
  // The files a change was chosen for: recording it again without naming them reassesses the same ones.
  const over = files.length ? files : (prev?.basis?.files || []).map((f) => f.file);
  // `decisionScope` is the ./decision-scope.mjs module, handed in by the caller: it reads the code index (and so the index settings),
  // which this module must not do itself. Without it named files are refused and an earlier basis is kept as it was.
  if (files.length && !decisionScope) return { ok: false, reason: 'scope-reader-missing' };
  const basis = over.length ? (decisionScope ? await decisionScope.scopeOf({ projectRoot, files: over, plan: cur }) : prev.basis) : null;
  if (basis?.error) return { ok: false, reason: basis.error };
  return emit(projectRoot, missionId, 'decision.record', { id: clean(id, 60), decision: clean(decision, 400), scope: clean(scope, 240), rejected: rejected === true, ...(taskId ? { taskId: clean(taskId, 40) } : {}), ...(reqId ? { reqId: clean(reqId, 40) } : {}), ...(cand ? { candidate: cand } : {}), ...(taskRev ? { taskRev } : {}), ...(basis ? { basis } : {}) });
}
// Validity of every decision against the CURRENT candidate, task revision and requirement (the inputs its validity depends on).
// -> [{id, valid, reasons: ['candidate-changed'|'task-revised'|'task-cancelled'|'requirement-not-live'|'callers-added: ...'|'behavior-added: ...'|'authority-widened: ...']}]
export async function decisionValidity({ projectRoot, missionId, decisionScope = null } = {}) {
  const st = readPlan(projectRoot, missionId);
  if (!st) return [];
  let g = null;
  try { g = await loadGraph({ projectRoot, missionId }); } catch { /* candidate-only */ }
  const cache = {}; const out = [];
  for (const d of st.decisions) {
    const reasons = [];
    if (d.stale) reasons.push('candidate-changed');
    const t = d.taskId ? g?.state.tasks[d.taskId] : null;
    if (t && d.taskRev && taskRevision(t) > d.taskRev) reasons.push('task-revised');
    if (t && t.status === 'cancelled') reasons.push('task-cancelled');
    const r = d.reqId ? g?.state.reqs[d.reqId] : null;
    if (d.reqId && g && Object.keys(g.state.reqs).length && (!r || (r.status !== 'active' && r.status !== 'conflict'))) reasons.push('requirement-not-live');
    if (!d.rejected && decisionScope) reasons.push(...await decisionScope.expansionOf({ projectRoot, decision: d, plan: st, cache }));
    out.push({ id: d.id, valid: reasons.length === 0, reasons });
  }
  return out;
}
const noPlan = (projectRoot, missionId) => { const st = readPlan(projectRoot, missionId); return !st || Boolean(st.implicit); };
export async function grantRelease({ projectRoot, missionId, action = 'publish', version, candidate, by = '', channel = '', sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!version || !action) return { ok: false, reason: 'invalid' };
  if (projectRoot && missionId && noPlan(projectRoot, missionId)) return { ok: false, reason: 'no-plan' }; // a plan-less fold drops it
  // V5-07 #471: a grant may name the intended dist-tag channel ('<action>@<version>#<channel>'); without one it covers 'latest' only.
  const ch = clean(channel, 40);
  // V5-16:469: the exact authority already stands -> reuse it, nothing new is recorded or asked for.
  const st = projectRoot && missionId ? readPlan(projectRoot, missionId) : null;
  const held = releaseAuthority(st, { action, version, channel: ch, ...(candidate === undefined ? {} : { candidate }) });
  if (held.reuse && held.candidate) return { ok: true, reused: true, grant: held.grant };
  return addEvidence({ projectRoot, missionId, sessionKey, kind: 'release-grant', ref: `${clean(action, 40)}@${clean(version, 40)}${ch && ch !== 'latest' ? `#${ch}` : ''}`, summary: by ? `granted by ${by}` : '', candidate });
}
const EXPANSION_DECISIONS = new Set(['accepted', 'declined']);
export async function proposeExpansion({ projectRoot, missionId, id, title, evidence = '', modules = [], value = '', scope = '', sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !title) return { ok: false, reason: 'invalid' };
  if (projectRoot && missionId && noPlan(projectRoot, missionId)) return { ok: false, reason: 'no-plan' };
  return emit(projectRoot, missionId, 'expansion.propose', { id: clean(id, 40), title: clean(title, 160), evidence: clean(evidence, 400), modules: (Array.isArray(modules) ? modules : []).slice(0, 20).map((m) => clean(m, 120)).filter(Boolean), value: clean(value, 240), scope: clean(scope, 240) });
}
export async function decideExpansion({ projectRoot, missionId, id, decision, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !EXPANSION_DECISIONS.has(decision)) return { ok: false, reason: 'invalid' };
  const x = readPlan(projectRoot, missionId)?.expansions.find((e) => e.id === clean(id, 40));
  if (!x) return { ok: false, reason: 'unknown-expansion' };
  if (x.status !== 'proposed') return x.status === decision ? { ok: true, duplicate: true } : { ok: false, reason: `already-${x.status}` };
  return emit(projectRoot, missionId, 'expansion.decide', { id: x.id, decision });
}
export async function suspend({ projectRoot, missionId, reason, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!reason) return { ok: false, reason: 'invalid' };
  return emit(projectRoot, missionId, 'plan.suspend', { reason: clean(reason, 240) });
}
export async function setNext({ projectRoot, missionId, action, verified, result, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!action && !verified) return { ok: false, reason: 'invalid' };
  // A result must be ok|fail and belongs to an executed step: --result without --verified is rejected, never dropped.
  if (result !== undefined && (!TRACE_RESULTS.has(result) || !verified)) return { ok: false, reason: 'invalid-result' };
  return emit(projectRoot, missionId, 'next.set', { action: clean(action || '', 300), verified: verified === undefined ? null : clean(verified, 300), result: verified ? (result || 'ok') : null });
}
export async function setPlanBlocker({ projectRoot, missionId, id, cause, prerequisite, milestone = '', sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id || !cause) return { ok: false, reason: 'invalid' };
  return emit(projectRoot, missionId, 'planblocker.set', { id: clean(id, 40), cause: clean(cause, 240), prerequisite: clean(prerequisite || '', 240), milestone: clean(milestone, 40) });
}
export async function clearPlanBlocker({ projectRoot, missionId, id, sessionKey = null, controllerGeneration = null } = {}) {
  { const fenced = await planFence(arguments[0]); if (fenced) return fenced; }
  if (!id) return { ok: false, reason: 'invalid' };
  return emit(projectRoot, missionId, 'planblocker.clear', { id: clean(id, 40) });
}

// A standing owner STOP is lifted only by a later owner work order. A status question or a pure prohibition
// ("don't publish") after the STOP is not permission to resume (UKit v4 Stop replacement §5).
export function standingOwnerStop(prompts) {
  // V5-08/V5-09: a journal record written before the `origin` field existed is an owner prompt (only `system` is not);
  // an origin-less STOP therefore stands (fail safe) until a later owner work order explicitly releases it.
  const users = (prompts || []).filter((p) => p && (p.origin === 'user' || p.origin == null));
  for (let i = users.length - 1; i >= 0; i -= 1) {
    const p = users[i];
    if (p.ownerStop) return { promptId: p.promptId };
    if (!keepsOwnerStop(p.text)) return null;
  }
  return null;
}
// Prompt text that does NOT lift a standing STOP (question / status query / pure prohibition). An order that also names a
// ban ("Fix src/a.js. Do not publish.") lifts it; the ban itself stays in force through the effect bans.
// V5-09: a bare acknowledgement / short confirmation ("ok", "ừ", "được", "yes", "👍") has no resume verb, so it keeps the STOP.
const ACK_WORDS = new Set(['ok', 'okay', 'oke', 'okie', 'oki', 'k', 'kê', 'ô', 'ừ', 'ừm', 'ừa', 'uh', 'um', 'ờ', 'được', 'đc', 'đúng', 'vâng', 'dạ', 'rồi', 'vậy', 'nhé', 'nha', 'nhỉ', 'yes', 'yeah', 'yep', 'yup', 'sure', 'fine', 'right', 'thanks', 'thank', 'you', 'thx', 'cảm', 'ơn', 'got', 'it', 'understood', 'hiểu', 'biết', 'good', 'great', 'cool', 'nice', 'alright', 'agreed']);
export function isBareAcknowledgement(text) {
  const words = String(text ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  return words.length <= 5 && words.every((w) => ACK_WORDS.has(w));
}
// "Tiếp tục đừng chờ anh.", "Continue, don't stop": the ban is on waiting.
const GO_ON_WITHOUT_WAITING = /^(?:(?:ok|em|cứ|hãy|please)[\s,]+)*(?:tiếp tục|làm tiếp|chạy tiếp|continue|keep going|go on)(?:\s+(?:đi|nhé|làm|em))*[,.]?\s+(?:và\s+|and\s+)?(?:đừng|không(?:\s+(?:cần|được))?|don['’]?t|do not)\s+(?:chờ|đợi|dừng|ngừng|nghỉ|stop|wait)(?:\s+(?:anh|chị|tôi|mình|lại|nữa|nhé|for me|now|again))*[.!\s]*$/iu;
// A STOP is lifted by the owner's own words. A host or hook message, a peer agent's message and text that is only a
// quote or a code block carry none, however much they say "continue".
function carriesNoOwnerWords(text) {
  if (/^(?:Stop hook feedback:|UKit completion gate:|\[ukit-(?:stop|completion|shell)[-\w]*\])/i.test(text) || isPeerMessagePrompt(text)) return true;
  const own = text.replace(/<(system-reminder|task-notification)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^[ \t]*>.*$/gm, ' ').trim();
  return /^<(?:system-reminder|task-notification)\b/i.test(own) || /^(?:"[^"]*"|“[^”]*”|`[^`]*`|'[^']*'|)[\s.!]*$/.test(own);
}
export function keepsOwnerStop(prompt) {
  const text = String(prompt ?? '').normalize('NFC').replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(); // long blank runs make the patterns slow
  if (text && carriesNoOwnerWords(text)) return true;
  if (GO_ON_WITHOUT_WAITING.test(text)) return false;
  if (isBareAcknowledgement(text) || asksToHold(text)) return true;
  const k = classifyKind(text);
  return k === 'question' || ((k === 'prohibition' || bansAllWork(text) || bansShipping(text)) && !carriesOrder(text));
}
const sessionOf = (p) => String(p?.sessionKey ?? '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
// Sessions share the project's mission. New work ordered in another session is that session's own: it does not wake the
// session the owner stopped. An order given here, or "continue" given anywhere, does.
const wakes = (p, key) => !keepsOwnerStop(p.text) && (!p.sessionKey || sessionOf(p) === key || continuesEarlierWork(p.text));
function stoppedHere(prompts, key) {
  const users = prompts.filter((p) => p.origin === 'user');
  const stop = users.findLastIndex((p) => p.ownerStop && sessionOf(p) === key);
  return stop >= 0 && !users.slice(stop + 1).some((p) => wakes(p, key));
}
// The STOP that holds one named caller: the mission-wide one, its own, or, for a caller with no prompt here, any session's.
export function stopHolding(prompts, sessionKey) {
  const wide = standingOwnerStop(prompts);
  if (wide || sessionKey == null) return wide;
  const users = prompts.filter((p) => p.origin === 'user'); const key = sessionOf({ sessionKey });
  const keys = users.some((p) => sessionOf(p) === key) ? [key] : [...new Set(users.filter((p) => p.ownerStop).map(sessionOf))];
  const held = keys.find((k) => stoppedHere(prompts, k));
  return held === undefined ? null : { promptId: users.findLast((p) => p.ownerStop && sessionOf(p) === held).promptId };
}
// Journal view for the PreToolUse gate: does this session (or its parent) hold a standing STOP? Sync, fail-open.
export function missionOwnerStopFor(projectRoot, sessionIds = []) {
  try {
    const active = readActive(projectRoot);
    for (const raw of sessionIds) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const key = raw.trim().replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
      const mid = active?.sessions?.[key]?.missionId;
      if (mid && (lastOwnerStop(projectRoot, mid) || stoppedHere(listPrompts(projectRoot, mid), key))) return true;
    }
  } catch { /* fail-open */ }
  return false;
}
// True only when this session's journal holds the STOP and, after both it and `ts`, an owner order that lifts it.
export function ownerResumedAfter(projectRoot, sessionId, ts) {
  const key = sessionOf({ sessionKey: sessionId });
  const mid = readActive(projectRoot)?.sessions?.[key]?.missionId;
  const at = +new Date(ts);
  if (!mid || !Number.isFinite(at)) return false;
  const users = listPrompts(projectRoot, mid).filter((p) => p.origin === 'user');
  const stop = users.findLastIndex((p) => p.ownerStop);
  return stop >= 0 && users.slice(stop + 1).some((p) => +new Date(p.ts) > at && wakes(p, key));
}
// The standing STOP with the session and engine it was given in (a refusal in another session names its owner).
export function standingStopOf(projectRoot, missionId, sessionKey = null) {
  try {
    const all = listPrompts(projectRoot, missionId);
    const s = stopHolding(all, sessionKey);
    const p = s && all.find((x) => x.promptId === s.promptId);
    return p ? { promptId: p.promptId, sessionKey: p.sessionKey || null, engine: p.engine || null, ts: p.ts ?? null } : null;
  } catch { return null; }
}
function lastOwnerStop(projectRoot, missionId) {
  try { return standingOwnerStop(listPrompts(projectRoot, missionId)); } catch { return null; }
}

/** Effects (commit/push/tag/publish) the owner's own prompts still forbid in this mission: effect-ban.mjs. Fail-open. */
export function ownerEffectBans(projectRoot, missionId) {
  try {
    const said = listPrompts(projectRoot, missionId).map((p) => (p.truncated ? { ...p, text: readPromptText(projectRoot, missionId, p).text } : p));
    const answers = savedAnswers(projectRoot, missionId);
    return standingEffectBans(answers.length ? [...said, ...answers].sort((a, b) => +new Date(a.ts ?? 0) - +new Date(b.ts ?? 0)) : said);
  } catch { return {}; }
}
// What the owner answered with the host's question buttons since a prohibition. The hooks see the transcript, `mission guard`
// and `plan intent` do not: the answers are kept with the mission so that all of them give the same answer.
const answersFile = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'owner-answers.json');
function savedAnswers(projectRoot, missionId) {
  try { const list = JSON.parse(fs.readFileSync(answersFile(projectRoot, missionId), 'utf8')); return Array.isArray(list) ? list.filter((x) => x && typeof x.text === 'string') : []; } catch { return []; }
}
function saveAnswers(projectRoot, missionId, transcriptPath, since, keep = () => true) {
  const have = savedAnswers(projectRoot, missionId);
  const seen = new Set(have.map((x) => `${x.ts}|${x.text}|${x.asked}`));
  const more = buttonAnswers(fileTail(transcriptPath), since).map((x) => ({ ...x, promptId: 'question', text: clean(x.text) })).filter((x) => keep(x) && !seen.has(`${x.ts}|${x.text}|${x.asked}`));
  if (more.length) writeJsonAtomicFile(answersFile(projectRoot, missionId), [...have, ...more].slice(-50), { sync: false });
}
/**
 * Before a shell command runs (owner-stop-gate.mjs, omp bridge): the reason it may not, or null. Only a command that would
 * commit, push, tag or publish, or asks `ukit mission` whether it may, reads the journal; the transcript is read for
 * answers given with the question buttons. Fail-open.
 */
export function ownerProhibits(projectRoot, sessionIds, command, { transcriptPath = null } = {}) {
  try {
    const effects = commandEffects(command);
    const about = /\bmission\s+(?:guard|plan\s+intent)\b/.test(command) ? EFFECTS : effects;
    if (!about.length) return null;
    const sessions = readActive(projectRoot)?.sessions;
    for (const raw of sessionIds) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const mid = sessions?.[raw.trim().replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80)]?.missionId;
      if (!mid) continue;
      let bans = ownerEffectBans(projectRoot, mid);
      // An answer may itself be the prohibition ("Commit, but do not push"): those are looked for first.
      if (transcriptPath && !bannedEffect(bans, effects)) { saveAnswers(projectRoot, mid, transcriptPath, 0, (x) => Object.keys(standingEffectBans([x])).length > 0); bans = ownerEffectBans(projectRoot, mid); }
      const since = Math.min(...about.filter((e) => bans[e]).map((e) => +new Date(bans[e].ts ?? 0)));
      if (transcriptPath && Number.isFinite(since)) { saveAnswers(projectRoot, mid, transcriptPath, since); bans = ownerEffectBans(projectRoot, mid); }
      const said = bannedEffect(bans, effects);
      if (said) return `The owner said "${said.text}" (${said.promptId}), so "${said.effect}" may not run until a later owner message asks for it in plain words or says yes to your question about it. Do not retry or work around it: finish the rest and say in the reply that this step waits for the owner.`;
    }
  } catch { /* fail-open */ }
  return null;
}
function fileTail(file, max = 8 * 1024 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, max));
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, size - buf.length));
  } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Bounded expansion list: only undecided/declined entries are evicted (oldest first); an accepted one backs its x-<id> milestone.
const EXPANSION_CAP = 20;
function capExpansions(list) {
  let drop = list.length - EXPANSION_CAP;
  if (drop <= 0) return list;
  return list.filter((x) => (drop > 0 && x.status !== 'accepted' ? (drop -= 1, false) : true));
}
// A plan revision keeps owner-accepted expansion milestones (the owner already widened the scope) unless it restates them.
function keepAccepted(ms, prev) {
  const ids = new Set(ms.map((m) => m.id));
  const kept = (prev?.milestones || []).filter((m) => m.id.startsWith('x-') && !ids.has(m.id) && (prev.expansions || []).some((x) => `x-${x.id}` === m.id && x.status === 'accepted'));
  return [...ms, ...kept];
}

// The evidence list is bounded, but a long run of unrelated results must not push out proof that still counts (V5-14):
// a row goes first when a later row says the same (kind, candidate, outcome - and ref for a grant); only then the oldest.
const EVIDENCE_CAP = 60;
const evidenceKey = (x) => JSON.stringify([x.kind, x.candidate, x.ok, x.kind === 'release-grant' ? x.ref : '']);
function capEvidence(rows) {
  if (rows.length <= EVIDENCE_CAP) return rows;
  const last = new Map(rows.map((x, i) => [evidenceKey(x), i]));
  const drop = rows.findIndex((x, i) => last.get(evidenceKey(x)) !== i);
  return rows.filter((_, i) => i !== Math.max(drop, 0));
}

// Raw (time-independent, serializable) fold step: applies events in seq order to `st` (null = no plan yet) and returns it.
// Pure and incremental: applying events to a state equals folding the whole log (the cached plan fold relies on this).
function applyPlanEvents(st, events) {
  for (const e of events) {
    const d = e?.data || {};
    if (e.kind === 'plan.set') {
      const prev = st;
      st = {
        v: PLAN_VERSION, objective: d.objective, scope: d.scope, revision: d.revision ?? ((prev?.revision || 0) + 1),
        milestones: keepAccepted((d.milestones || []).map((m) => ({ ...m, evidenceRefs: [] })), prev), maxJobAttempts: d.maxJobAttempts || DEFAULT_MAX_JOB_ATTEMPTS,
        releaseGates: d.releaseGates || prev?.releaseGates || DEFAULT_RELEASE_GATES, mutations: prev?.mutations || [], decisions: prev?.decisions || {}, suspended: null, roleFlow: d.roleFlow || prev?.roleFlow || null,
        exclusions: d.exclusions || prev?.exclusions || [], effects: d.effects || prev?.effects || null,
        candidate: prev?.candidate || null, candidates: prev?.candidates || [], evidence: prev?.evidence || [], jobs: prev?.jobs || [],
        releases: prev?.releases || [], expansions: prev?.expansions || [], roleEvidence: prev?.roleEvidence || [], next: prev?.next || null, lastVerified: prev?.lastVerified || null, trace: prev?.trace || [], blockers: prev?.blockers || {}, updatedAt: e.ts,
      };
      continue;
    }
    // V5-08: a side effect begun before any plan was set still has to be reconciled after a crash: it opens an implicit plan without milestones, which sets no release gates and admits no scope.
    if (!st && e.kind === 'mutation.intent') st = { v: PLAN_VERSION, implicit: true, objective: 'side effects of this task', scope: '', revision: 0, milestones: [], maxJobAttempts: DEFAULT_MAX_JOB_ATTEMPTS, releaseGates: DEFAULT_RELEASE_GATES, mutations: [], decisions: {}, suspended: null, roleFlow: null, candidate: null, candidates: [], evidence: [], jobs: [], releases: [], expansions: [], next: null, lastVerified: null, trace: [], blockers: {}, updatedAt: e.ts };
    if (!st) continue;
    // A role contribution is folded on its own list and touches no Director-owned field (not even suspended/updatedAt).
    if (e.kind === 'evidence.role') { st.roleEvidence = [...(st.roleEvidence || []), { ...d, ts: e.ts }].slice(-20); continue; }
    st.updatedAt = e.ts;
    if (!st.expansions) st.expansions = []; // fold snapshots written before 5.2.14
    if (!st.trace) st.trace = []; // fold snapshots written before 5.2.33
    st.suspended = e.kind === 'plan.suspend' ? { reason: d.reason, ts: e.ts } : null;
    switch (e.kind) {
      case 'milestone.update': {
        const m = st.milestones.find((x) => x.id === d.id);
        if (m) { m.status = d.status; if (d.note) m.note = d.note; m.evidenceRefs = [...m.evidenceRefs, ...(d.evidenceRefs || [])].slice(-8); m.updatedAt = e.ts; }
        break;
      }
      case 'candidate.set':
        if (st.candidate?.id !== d.id) { if (st.candidate) st.candidates = [...st.candidates, st.candidate].slice(-8); st.candidate = { id: d.id, version: d.version, ref: d.ref, ts: e.ts }; }
        // V5-14: the same candidate given another version (or ref) is corrected in place, so a grant for the old version stops matching.
        else if ((d.version && d.version !== st.candidate.version) || (d.ref && d.ref !== st.candidate.ref)) st.candidate = { ...st.candidate, version: d.version || st.candidate.version, ref: d.ref || st.candidate.ref };
        break;
      case 'evidence.add':
        st.evidence = capEvidence([...st.evidence, { kind: d.kind, ref: d.ref, ok: d.ok, summary: d.summary, ...(d.command ? { command: d.command } : {}), candidate: d.candidate === null ? (st.candidate?.id || '') : d.candidate, ...(d.by ? { by: d.by } : {}), ts: e.ts }]);
        break;
      case 'job.start': st.jobs = [...st.jobs, { ...d, status: 'running' }].slice(-40); break;
      case 'job.end': { const j = st.jobs.find((x) => x.jobId === d.jobId); if (j && j.status === 'running') { j.status = d.outcome; j.ref = d.ref; j.endedAt = e.ts; if (d.reported) j.reported = d.reported; if (d.scope) j.executedScope = d.scope; if (d.scopeMismatch) j.scopeMismatch = d.scopeMismatch; if (d.scopeUnverified) j.executedScope = 'unknown'; if (d.candidateMismatch) j.candidateMismatch = d.candidateMismatch; if (d.ownerMismatch) j.ownerMismatch = d.ownerMismatch; if (d.commandMismatch) j.commandMismatch = d.commandMismatch; } break; }
      case 'job.conflict': { const j = st.jobs.find((x) => x.jobId === d.jobId); if (j) j.conflicts = [...(j.conflicts || []), { recorded: d.recorded, received: d.received, ref: d.ref || '', ts: e.ts }].slice(-5); break; }
      case 'release.record': {
        const i = st.releases.findIndex((r) => r.version === d.version && r.tag === d.tag);
        if (i < 0) st.releases = [...st.releases, { ...d, ts: e.ts }].slice(-20);
        else {
          const o = st.releases[i]; const newV = d.verifiedRef && !o.verifiedRef; const newC = d.consumerRef && !o.consumerRef;
          if (newV || newC) st.releases[i] = { ...o, ...d, verifiedRef: o.verifiedRef || d.verifiedRef || '', consumerRef: o.consumerRef || d.consumerRef || '', ts: o.ts, ...(newV ? { verifiedAt: e.ts } : {}) };
        }
        break;
      }
      case 'mutation.intent': {
        const rest = st.mutations.filter((m) => m.id !== d.id);
        st.mutations = [...rest, { id: d.id, action: d.action, target: d.target, head: d.head || '', status: 'unknown', ts: e.ts, ...(d.attempt ? { attempt: d.attempt } : {}), ...(d.candidate ? { candidate: d.candidate } : {}), ...(d.scopeRef ? { scopeRef: d.scopeRef } : {}), ...(d.by ? { by: d.by } : {}) }].slice(-40);
        break;
      }
      case 'mutation.receipt': {
        const m = st.mutations.find((x) => x.id === d.id);
        if (m && m.status === 'unknown') { m.status = d.outcome; m.ref = d.ref; m.endedAt = e.ts; if (d.by) m.receiptBy = d.by; if (d.scopeRef) m.receiptScopeRef = d.scopeRef; }
        break;
      }
      case 'decision.record': {
        // V5-07 #98: changing an existing decision keeps its requirement, task and scope references unless new ones are given.
        const p = st.decisions[d.id];
        const taskId = d.taskId || p?.taskId; const reqId = d.reqId || p?.reqId;
        st.decisions = { ...st.decisions, [d.id]: { id: d.id, decision: d.decision, scope: d.scope || p?.scope || '', rejected: d.rejected, ...(taskId ? { taskId } : {}), ...(reqId ? { reqId } : {}), ...(d.candidate ? { candidate: d.candidate } : {}), ...(d.taskRev ? { taskRev: d.taskRev } : {}), ...(d.basis ? { basis: d.basis } : {}), ...(p ? { revisedFrom: p.decision } : {}), ts: e.ts } };
        break;
      }
      case 'next.set':
        // Trace (G22-H019): the Next recorded before this event -> the action reported as executed -> its result.
        // Events written before 5.2.33 carry no result: shown as 'unknown', never assumed 'ok'.
        // A recorded Next is linked at most once: linking marks it consumed (st.next stays for resume); later steps
        // without a new Next are traced honestly as having no recorded next. A new Next starts unconsumed.
        if (d.verified) {
          const link = st.next && !st.next.linked ? st.next : null;
          if (link) st.next = { ...st.next, linked: true };
          st.trace = [...st.trace, { next: link?.action || '', nextAt: link?.ts ?? null, executed: d.verified, result: d.result || 'unknown', at: e.ts, seq: e.seq ?? null }].slice(-TRACE_CAP);
          st.lastVerified = { action: d.verified, ts: e.ts };
        }
        if (d.action) st.next = { action: d.action, ts: e.ts };
        break;
      case 'planblocker.set': st.blockers = { ...st.blockers, [d.id]: { id: d.id, cause: d.cause, prerequisite: d.prerequisite, milestone: d.milestone || '', ts: e.ts } }; break;
      case 'expansion.propose':
        if (!st.expansions.some((x) => x.id === d.id)) st.expansions = capExpansions([...st.expansions, { ...d, status: 'proposed', ts: e.ts }]);
        break;
      case 'expansion.decide': {
        const x = st.expansions.find((y) => y.id === d.id);
        if (x && x.status === 'proposed') {
          x.status = d.decision; x.decidedAt = e.ts;
          if (d.decision === 'accepted' && !st.milestones.some((m) => m.id === `x-${x.id}`)) st.milestones = [...st.milestones, { id: `x-${x.id}`, title: x.title, acceptance: x.value || '', status: 'pending', note: 'owner-accepted expansion', evidenceRefs: [] }];
        }
        break;
      }
      case 'planblocker.clear': { const b = { ...st.blockers }; delete b[d.id]; st.blockers = b; break; }
      default: break;
    }
  }
  return st;
}

// Read-time view of a raw state: never mutates `raw` (so a cached state is reusable). Candidate binding and deadlines
// are derived here, never stored.
function finalizePlan(raw, now) {
  if (!raw) return null;
  const st = { ...raw };
  const cur = st.candidate?.id || '';
  st.evidence = st.evidence.map((x) => ({ ...x, stale: Boolean(x.candidate) && x.candidate !== cur }));
  st.roleEvidence = (st.roleEvidence || []).map((x) => ({ ...x, stale: Boolean(x.candidate) && x.candidate !== cur }));
  st.jobs = st.jobs.map((j) => {
    const stale = Boolean(j.candidate) && j.candidate !== cur;
    if (j.status === 'running' && Number.isFinite(j.deadlineAt) && now > j.deadlineAt) return { ...j, status: 'timeout', derived: 'deadline-passed', stale };
    return { ...j, stale };
  });
  st.blockers = Object.values(st.blockers);
  st.expansions = st.expansions || [];
  st.decisions = Object.values(st.decisions).map((x) => (x.candidate ? { ...x, stale: x.candidate !== cur } : x));
  st.complete = st.milestones.length > 0 && st.milestones.every((m) => m.status === 'done');
  return st;
}

export function foldPlan(events, { now = Date.now() } = {}) {
  return finalizePlan(applyPlanEvents(null, events), now);
}

// Cached raw fold (plan-fold.json = {v, seq, anchorId, state}): only events after `seq` are read (bounded tail read).
// Valid only when the event at `seq` is still the one the snapshot was built from; anything doubtful rebuilds from the
// log. Written without the mission lock (atomic tmp+rename): a racing writer can only leave an older, still-valid snapshot.
const PLAN_FOLD_VERSION = 3; // 2: st.trace (cold rebuild so older snapshots gain the full trace) · 3: capEvidence keeps gate proof
const PLAN_KINDS = new Set(PLAN_KIND_LIST);
const RECEIPT_TAIL_MAX = 64;
const planFoldFile = (projectRoot, missionId) => path.join(missionDir(projectRoot, missionId), 'plan-fold.json');

// Segment list identity (names + sizes of rotated segments): a rotation during an unlocked read changes it.
function segmentSig(projectRoot, missionId) {
  try {
    const dir = missionDir(projectRoot, missionId);
    return fs.readdirSync(dir).filter((n) => /^events\.\d{4}\.jsonl$/.test(n)).sort().map((n) => `${n}:${fs.statSync(path.join(dir, n)).size}`).join('|');
  } catch { return null; }
}

// Event seqs are allocated consecutively (meta.seq + 1 per appended event), so a gap in the tail means a segment was
// missed (e.g. rotated between listing and reading). Dedupe in readEventsTail is per read; plan events carry unique
// ids, so this matches the old whole-log dedupe.
function contiguousAfter(events, fromSeq) {
  const seqs = events.map((e) => e.seq).sort((a, b) => a - b);
  for (let i = 0; i < seqs.length; i += 1) if (seqs[i] !== fromSeq + 1 + i) return false;
  return true;
}

function rawPlanCached(projectRoot, missionId, { persist = true } = {}) {
  const file = planFoldFile(projectRoot, missionId);
  let snap = null;
  try { snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ }
  if (!snap || snap.v !== PLAN_FOLD_VERSION || !Number.isFinite(snap.seq) || snap.seq <= 0 || typeof snap.anchorId !== 'string'
    || !('state' in snap) || (snap.state !== null && (typeof snap.state !== 'object' || !Array.isArray(snap.state.milestones)))) snap = null;
  const sigBefore = segmentSig(projectRoot, missionId);
  let st = null; let seq = 0; let anchorId = null; let events; let trusted = false;
  const tail = snap ? readEventsTail(projectRoot, missionId, snap.seq) : null;
  if (tail && tail.anchorSeq === snap.seq && tail.anchorId === snap.anchorId && contiguousAfter(tail.events, snap.seq)) {
    st = snap.state; seq = snap.seq; anchorId = snap.anchorId; trusted = true;
    events = tail.events.filter((e) => PLAN_KINDS.has(e.kind));
    // Nothing new for the plan: no event at all, or only CLI audit receipts (`cli.command`, never a plan kind) within a
    // bounded tail -> the stored fold is reused as is (not rewritten). Any other event, or a longer receipt tail, advances it.
    if (!events.length && tail.events.length <= RECEIPT_TAIL_MAX && tail.events.every((e) => e.kind === 'cli.command')) return st;
    if (tail.events.length) { const last = tail.events.reduce((a, b) => (b.seq > a.seq ? b : a)); seq = last.seq; anchorId = last.id; }
  } else {
    // Cold rebuild: pin the newest event first so the snapshot is consistent with the fold even under concurrent appends.
    const top = readEventsTail(projectRoot, missionId, Number.MAX_SAFE_INTEGER);
    seq = top.anchorSeq ?? 0; anchorId = top.anchorId;
    events = readEventsOfKinds(projectRoot, missionId, PLAN_KIND_LIST).filter((e) => e.seq <= seq);
  }
  st = applyPlanEvents(st, events);
  // Persist only when no segment rotated during the read (otherwise a missed segment could be cached forever).
  const sigAfter = segmentSig(projectRoot, missionId);
  if (seq > 0 && typeof anchorId === 'string' && sigBefore !== null && sigBefore === sigAfter) {
    if (persist) try { writeJsonAtomicFile(file, { v: PLAN_FOLD_VERSION, seq, anchorId, state: st }, { sync: false }); } catch { /* cache is best effort */ }
  } else if (trusted && sigBefore !== sigAfter) {
    // The warm read raced a rotation: answer from a full fold instead of a possibly incomplete tail.
    return applyPlanEvents(null, readEventsOfKinds(projectRoot, missionId, PLAN_KIND_LIST));
  }
  return st;
}

export const _planFoldFile = planFoldFile;

export function readPlan(projectRoot, missionId, { now = Date.now(), persist = true } = {}) {
  try {
    const st = finalizePlan(rawPlanCached(projectRoot, missionId, { persist }), now);
    if (!st) return null;
    st.ownerStop = lastOwnerStop(projectRoot, missionId);
    return st;
  } catch { return null; }
}

// Bounded recovery for a failed/timed-out job: retry the same kind while attempts < maxJobAttempts, then reassign once
// to another eligible worker, then stop retrying and surface a blocker. Silence never counts as success.
export function jobRecovery(st, job) {
  const failed = st.jobs.filter((j) => sameJob(j, job.kind, job.candidate, job.key || '') && ['failure', 'timeout'].includes(j.status)).length;
  const max = st.maxJobAttempts || DEFAULT_MAX_JOB_ATTEMPTS;
  if (failed < max) return 'retry';
  if (failed === max) return 'reassign';
  return 'escalate';
}

export function nextStep(st) {
  if (!st) return { kind: 'none' };
  if (st.ownerStop) return { kind: 'stopped', reason: `owner STOP in ${st.ownerStop.promptId}; wait for a new owner prompt` };
  // A side effect with an intent but no receipt may have happened: reconcile with the real target before anything else.
  const unknown = st.mutations.filter((m) => m.status === 'unknown');
  if (unknown.length) return { kind: 'reconcile-mutation', mutations: unknown.map((m) => ({ id: m.id, action: m.action, target: m.target })) };
  const global = st.blockers.filter((b) => !b.milestone);
  if (global.length) return { kind: 'blocked', blockers: global };
  const parked = new Set(st.blockers.map((b) => b.milestone).filter(Boolean));
  // A failure that ended before a later post-publish-verified release is superseded: that release met the gates
  // the job blocked. Without this an unbound (candidate '') failure would drive recovery forever.
  const shippedAt = Math.max(0, ...st.releases.filter((r) => r.verifiedRef).map((r) => r.verifiedAt || r.ts || 0));
  const live = st.jobs.filter((j) => !j.stale && !(['failure', 'timeout', 'cancelled'].includes(j.status) && !j.derived && (j.endedAt || 0) < shippedAt));
  const running = live.filter((j) => j.status === 'running');
  if (running.length) {
    const out = { kind: 'await-job', jobs: running.map((j) => ({ jobId: j.jobId, kind: j.kind, hostId: j.hostId || '', blocks: j.blocks || '', deadlineAt: j.deadlineAt })) };
    // V5-03 independent branch: when every running job names the milestone it gates (blocks === milestone id), an open
    // milestone that provably does not depend on a waiting one may proceed while they run. Proof is either declared
    // dependencies (`after`, all done) or plan order (it precedes every waiting milestone). A job without a milestone
    // gate blocks everything.
    const ids = new Set(st.milestones.map((x) => x.id));
    if (running.every((j) => ids.has(j.blocks))) {
      const waiting = new Set(running.map((j) => j.blocks));
      const status = new Map(st.milestones.map((x) => [x.id, x.status]));
      const firstWaiting = Math.min(...st.milestones.map((x, i) => (waiting.has(x.id) ? i : Infinity)));
      const independent = (x, i) => (Array.isArray(x.after) && x.after.length
        ? x.after.every((d) => status.get(d) === 'done')
        : i < firstWaiting);
      const free = st.milestones.filter((x, i) => !parked.has(x.id) && !waiting.has(x.id) && !['done', 'blocked'].includes(x.status) && independent(x, i));
      const r = free.find((x) => x.status === 'in_progress') || free[0];
      if (r) out.ready = { milestone: r.id, action: `${r.status === 'in_progress' ? 'Continue' : 'Start'} ${r.id}: ${r.title}` };
    }
    return out;
  }
  for (const ident of [...new Set(live.map((j) => `${j.kind}\u0000${j.key || ''}`))]) {
    const ofKind = live.filter((j) => `${j.kind}\u0000${j.key || ''}` === ident);
    const last = ofKind[ofKind.length - 1];
    if (last && ['failure', 'timeout'].includes(last.status)) {
      const job = { jobId: last.jobId, kind: last.kind, key: last.key || '', status: last.status };
      // Deadline passed without endJob: the worker may still be alive — reconcile its host id before any retry.
      if (last.derived === 'deadline-passed') return { kind: 'reconcile-job', job: { ...job, hostId: last.hostId || '' } };
      return { kind: 'recover-job', job, strategy: jobRecovery(st, last) };
    }
  }
  if (st.next?.action) return { kind: 'action', action: st.next.action };
  // A milestone declaring `after` is eligible only once every dependency that exists in the plan is done.
  const doneIds = new Set(st.milestones.filter((x) => x.status === 'done').map((x) => x.id));
  const known = new Set(st.milestones.map((x) => x.id));
  const depsMet = (x) => !Array.isArray(x.after) || x.after.every((d) => doneIds.has(d) || !known.has(d));
  const open = st.milestones.filter((x) => !parked.has(x.id) && x.status !== 'blocked' && depsMet(x));
  const m = open.find((x) => x.status === 'in_progress') || open.find((x) => x.status !== 'done');
  if (!m && st.milestones.some((x) => x.status !== 'done')) return { kind: 'blocked', blockers: st.blockers };
  if (m) return { kind: 'milestone', milestone: m.id, action: `${m.status === 'in_progress' ? 'Continue' : 'Start'} ${m.id}: ${m.title}` };
  // An implicit plan (opened only by a side-effect intent) has no milestones of its own: with its side effects
  // reconciled it has no next step, so the mission's own next action applies; it is never "complete".
  if (st.implicit && !st.milestones.length) return { kind: 'none' };
  return { kind: 'complete' };
}

// A grant ref '<action>@<version>' covers the latest channel; '<action>@<version>#<channel>' covers exactly that channel.
const grantRef = (version, channel, action = 'publish') => `${clean(action, 40)}@${clean(version, 40)}${channel && channel !== 'latest' ? `#${clean(channel, 40)}` : ''}`;
function parseGrant(x) {
  const m = /^([^@]*)@([^#]*)(?:#(.*))?$/.exec(String(x.ref || ''));
  return m ? { action: m[1], version: m[2], channel: m[3] || 'latest', candidate: x.candidate || '' } : null;
}
// V5-16:469 / V5-01:469: the one place that decides whether a recorded release authority covers a request. It is reused
// only when action, version, candidate and channel ALL match; otherwise `differs` names what the closest grant is bound to
// instead. A failed (revoked) record of the same scope that is newer than the grant withdraws it.
export function releaseAuthority(st, { action = 'publish', version, candidate, channel = 'latest' } = {}) {
  const want = { action: clean(action, 40), version: clean(version, 40), candidate: clean(candidate ?? st?.candidate?.id ?? '', 80), channel: clean(channel, 40) || 'latest' };
  let best = null; let revoked = false;
  for (const x of [...(st?.evidence || [])].reverse()) {
    if (x.kind !== 'release-grant') continue;
    const g = parseGrant(x);
    if (!g) continue;
    const differs = ['action', 'version', 'candidate', 'channel'].filter((k) => g[k] !== want[k]);
    if (!x.ok) { if (!differs.length && !best?.reuse) revoked = true; continue; }
    if (!differs.length && !revoked) return { reuse: true, ...want, grant: x, differs: [] };
    if (differs.length && (!best || differs.length < best.differs.length)) best = { grant: x, differs };
  }
  return { reuse: false, ...want, grant: best?.grant || null, differs: revoked ? ['revoked'] : best?.differs || ['none-recorded'] };
}

// V5-15:045 / :035: a plan that declares exclusions or effects binds the side effects recorded or guarded under it. The
// effect is the git verb or 'publish' when the action is such a command, else the action's first word.
export function effectOf(action) {
  const text = String(action ?? '');
  const hit = SIDE_EFFECT.map(([re, kind]) => [re.exec(text), kind]).find(([m]) => m);
  return hit ? (hit[1] === 'git' ? hit[0][1] : 'publish') : clean(text, 200).split(/[\s@:]/)[0].toLowerCase();
}
export function effectAuthority(st, action, target = '') {
  const effect = effectOf(action);
  const to = clean(target, 200);
  const hit = (st?.exclusions || []).find((x) => x.toLowerCase() === effect || (to && (to === x || to.startsWith(x.endsWith('/') ? x : `${x}/`))));
  if (hit) return { ok: false, reason: 'excluded', effect, detail: hit };
  if (st?.effects && !st.effects.includes(effect)) return { ok: false, reason: 'effect-not-authorized', effect, detail: st.effects.join(', ') || 'none' };
  return { ok: true, effect };
}

/** An action that puts a package on the registry. A rehearsal, a GitHub release or a site takes no version there. */
function registryPublish(action) {
  // One command may hold the rehearsal and the real thing: "npm publish --dry-run && npm publish".
  return String(action ?? '').split(/&&|\|\||[;\n]/).some((text) => effectOf(text) === 'publish' && !/\bdry[- ]?run\b(?!=false)|\brehears/i.test(text)
    && (SIDE_EFFECT[1][0].test(text) || (/^\s*publish\b/i.test(text) && !/\b(?:github|gh|site|website|pages|docs|blog|docker|image|container|notes)\b/i.test(text))));
}
/** A successful publish receipt for this version, unless a publish of the same version to another target is under way. */
function receiptPublished(st, version) {
  const pub = (st.mutations || []).filter((m) => registryPublish(m.action) && (m.action + " " + m.target).split(/[\s@]+/).some((w) => w.replace(/^v(?=\d)/, '') === version));
  return pub.some((m) => m.status === 'success') && !pub.some((m) => m.status === 'unknown');
}

export function publishDecision(st, { version, registryVersion, requiredEvidence, channel = 'latest' } = {}) {
  if (!st || !version) return { decision: 'not-eligible', missing: ['plan'] };
  const rel = st.releases.find((r) => r.version === version);
  // Never republish. "Served by the registry" is not "the served artifact is the qualified candidate": that needs a
  // post-publish verification ref on the release record.
  if (rel?.verifiedRef) return { decision: 'already-published', missing: [] };
  if (rel || registryVersion === version || receiptPublished(st, version)) return { decision: 'published-unverified', missing: ['post-publish-verify'] };
  if (st.ownerStop) return { decision: 'stopped', missing: [] };
  requiredEvidence = requiredEvidence || st.releaseGates || DEFAULT_RELEASE_GATES;
  const cur = st.candidate?.id || '';
  // A release grant authorizes one action on one version of one candidate (V5-14): releaseAuthority.
  const missing = requiredEvidence.filter((k) => (k === 'release-grant'
    ? !releaseAuthority(st, { version, channel }).reuse
    : !latestEvidence(st, k)?.ok)); // the newest result for this candidate decides
  if (!cur) missing.unshift('candidate');
  return { decision: missing.length ? 'not-eligible' : 'eligible', missing };
}

const latestEvidence = (st, kind) => st.evidence.findLast((x) => x.kind === kind && !x.stale && x.candidate === (st.candidate?.id || ''));

// V5-14: why a new owner decision/grant is necessary - one line per missing gate, naming evidence that exists but is bound
// to a superseded candidate (or a grant for another version), so the owner is asked once for exactly what changed.
export function explainMissing(st, { version, requiredEvidence, channel = 'latest' } = {}) {
  const pd = publishDecision(st, { version, requiredEvidence, channel });
  const want = grantRef(version, channel);
  if (pd.decision !== 'not-eligible' || !st) return [];
  const cur = st.candidate?.id || '';
  return pd.missing.map((k) => {
    const old = st.evidence.filter((x) => x.kind === k && x.ok && x.stale);
    const other = k === 'release-grant' ? st.evidence.filter((x) => x.kind === k && x.ok && !x.stale && x.candidate === cur && x.ref !== want) : [];
    if (k !== 'release-grant' && latestEvidence(st, k)?.ok === false) return `${k}: the latest result on this candidate failed`;
    if (old.length) return `${k}: bound to superseded candidate ${String(old[old.length - 1].candidate).slice(0, 24)}, current is ${cur.slice(0, 24) || 'none'}`;
    if (other.length) return `${k}: granted for ${other[other.length - 1].ref}, not ${want}`;
    return `${k}: none recorded`;
  });
}

/** V5-09: the lines a refused publish prints - each unmet gate, why its proof does not count, and the session that produced that proof. */
export function explainRefusal(st, command, missing = [], configChannel = null) {
  const ch = publishChannel(String(command ?? ''), configChannel);
  return explainMissing(st, { version: st?.candidate?.version, channel: ch.ok ? ch.channel : 'latest' }).filter((w) => missing.some((k) => w.startsWith(`${k}:`))).map((w) => {
    const by = st.evidence.filter((x) => x.kind === w.slice(0, w.indexOf(':')) && x.by?.session).at(-1)?.by.session;
    return by ? `${w} (last recorded by session ${by})` : w;
  });
}

// V5-09 Codex (no PreToolUse hook): may this shell command run now? Side-effect commands (git commit/push/tag, npm/yarn/pnpm publish)
// are refused while an owner STOP stands, and a publish also while the plan's release gates are unmet. Pure; fail-open on non-matches.
const SIDE_EFFECT = [[/\bgit(?:\s+(?:-[Cc]\s+\S+|-\S+))*\s+(commit|push|tag)\b/, 'git'], [/\b(?:npm|yarn|pnpm)\s+(?:-\S+\s+(?:[^-\s;&|]\S*\s+)?)*publish\b/, 'publish']]; // flags may take a value (pnpm --filter pkg publish)
// The dist-tag a publish command targets. An explicit literal `--tag x` wins (npm/yarn/pnpm flags override config);
// otherwise the caller-supplied configured default (package.json publishConfig.tag / npm_config_tag), else 'latest'.
// Anything the string cannot settle fails closed: shell expansion, an env override inside the command, a missing or
// non-literal tag value, conflicting tags, or a configured default the caller could not read (configChannel === false).
const TAG_VALUE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const OTHER_PKG_FLAG = /^(?:-w|--workspace|--workspaces|-ws|--prefix|-C|--dir|--filter|-F|--cwd|--recursive|-r)(?:=|$)/;
const VALUE_FLAGS = /^(?:--otp|--access|--registry|--tag|--provenance-file|--userconfig|--globalconfig|--cache|--loglevel|--auth-type)$/;
function publishTargetsOtherPackage(text) {
  const re = /\b(?:npm|yarn|pnpm)\b([^;&|]*?)\bpublish\b([^;&|]*)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (/(?:^|[\s;&|(])(?:cd|pushd)\s+\S/.test(text.slice(0, m.index))) return 'cwd change';
    const pre = m[1].trim().split(/\s+/).filter(Boolean);
    const post = m[2].trim().split(/\s+/).filter(Boolean);
    const flag = [...pre, ...post].find((a) => OTHER_PKG_FLAG.test(a));
    if (flag) return flag.split('=')[0];
    for (let i = 0; i < post.length; i++) {
      const a = post[i];
      if (VALUE_FLAGS.test(a)) { i++; continue; }
      if (a.startsWith('-')) continue;
      if (a === '.' || a === './') continue; // the project root itself
      return `target ${a.slice(0, 40)}`;
    }
  }
  return null;
}
export function publishChannel(command, configChannel = null) {
  const text = String(command ?? '');
  if (/[$`]/.test(text)) return { ok: false, detail: 'shell expansion' };
  if (/(?:^|[\s;&|])npm_config_tag=/i.test(text)) return { ok: false, detail: 'npm_config_tag set in the command' };
  // A command-level config file or inline npm config override can carry its own tag (V5 review): unsettled without a literal tag.
  const cfgOverride = /(?:^|[\s;&|(])(?:--userconfig|--globalconfig)(?:=|\s|$)|(?:^|[\s;&|(])npm_config_\w*=/i.test(text);
  const tags = [];
  const re = /(?:^|\s)--tag(?:=|\s+|$)(\S*)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const v = m[1].replace(/^(['"])(.*)\1$/, '$2');
    if (!TAG_VALUE.test(v)) return { ok: false, detail: `non-literal --tag value ${JSON.stringify(m[1]).slice(0, 40)}` };
    tags.push(v);
  }
  if (new Set(tags).size > 1) return { ok: false, detail: `conflicting --tag values ${tags.join(', ')}` };
  if (tags.length) return { ok: true, channel: tags[0], source: 'command' };
  if (cfgOverride) return { ok: false, detail: 'command overrides the npm config (userconfig/globalconfig/npm_config_*); pass a literal --tag' };
  // Without a literal tag the configured default is the project root's; a publish aimed at another package or folder
  // (positional dir/tarball, workspace, prefix, cwd change) carries its own publishConfig/.npmrc, so it cannot be settled.
  const other = publishTargetsOtherPackage(text);
  if (other) return { ok: false, detail: `publish targets another package (${other}); pass a literal --tag` };
  if (configChannel === false) return { ok: false, detail: 'configured default tag unreadable' };
  if (configChannel) return TAG_VALUE.test(configChannel) ? { ok: true, channel: configChannel, source: 'config' } : { ok: false, detail: 'configured default tag is not literal' };
  return { ok: true, channel: 'latest', source: 'default' };
}
export function guardCommand(command, { st = null, stop = false, configChannel = null, bans = null } = {}) {
  const text = String(command ?? '');
  const effects = commandEffects(text); // the word-level reading: quoted paths, option values, `gh release create`
  const hit = SIDE_EFFECT.find(([re]) => re.test(text))
    ?? (!effects.length ? undefined : [null, effects.includes('publish') && !/\bgh\b/.test(text) ? 'publish' : 'git']);
  const said = bannedEffect(bans, effects);
  const prohibited = said && { allowed: false, kind: hit?.[1] ?? 'git', reason: 'owner-prohibited', effect: said.effect, promptId: said.promptId, detail: said.text };
  if (!hit) return prohibited || { allowed: true, kind: null };
  if (stop || st?.ownerStop) return { allowed: false, kind: hit[1], reason: 'owner-stop' };
  { // every side effect in a compound command is checked against the plan's own exclusions and authorized effects
    const seen = SIDE_EFFECT.flatMap(([re, kind]) => [...text.matchAll(new RegExp(re.source, 'g'))].map((m) => [kind, kind === 'git' ? `git ${m[1]}` : 'npm publish']));
    for (const e of effects) if (e !== 'publish') seen.push(['git', `git ${e}`]); // the ones the pattern cannot see
    for (const [kind, action] of seen) {
      const scope = effectAuthority(st, action);
      if (!scope.ok) return { allowed: false, kind, reason: scope.reason, effect: scope.effect, detail: scope.detail };
    }
  }
  if (prohibited) return prohibited;
  if (hit[1] === 'publish') {
    const ch = publishChannel(text, configChannel);
    if (st && !st.implicit) {
      // Channel-independent gates are reported first so their diagnostics never hide behind a channel question.
      const pd = publishDecision(st, { version: st.candidate?.version, channel: ch.ok ? ch.channel : 'latest' });
      const other = pd.missing.filter((k) => k !== 'release-grant');
      if (other.length || (ch.ok && pd.decision !== 'eligible')) return { allowed: false, kind: 'publish', reason: 'release-gate', decision: pd.decision, missing: ch.ok ? pd.missing : other };
    }
    if (!ch.ok) return { allowed: false, kind: 'publish', reason: 'channel-unverified', detail: ch.detail };
  }
  return { allowed: true, kind: hit[1] };
}

// ---------------------------------------------------------------------------
// Destination-state probes (V5-01/02:452 cure): reconcile must consult the ACTUAL host or
// destination state before advising a repeat of an uncertain operation — an intent without a
// receipt is reconciled against the real target, not just reported. The default probes are the
// real consults (git destination through the git binary — local, no network; npm registry
// destination through `npm view`); both accept an injectable spawnSync so a caller or test can
// point them at a fixture. destinationFromProject binds them to a real checkout for the CLI
// call site (`ukit mission plan reconcile`), which passes the bound destination on every run.
// ---------------------------------------------------------------------------
export function probeGitDestination(tag, { cwd = process.cwd(), spawnSync = defaultSpawnSync } = {}) {
  const name = String(tag ?? '').trim().replace(/^refs\/tags\//, '');
  if (!name || /\s/.test(name) || name.startsWith('-')) return { consulted: false, why: 'not a literal tag ref' };
  const r = spawnSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${name}`], { cwd, encoding: 'utf8', timeout: 15_000 });
  if (r.error) return { consulted: false, why: r.error.message };
  const out = String(r.stdout || '').trim();
  if (r.status === 0 && out) return { consulted: true, exists: true, detail: `refs/tags/${name} -> ${out.slice(0, 12)}` };
  if (/not a git repository/i.test(String(r.stderr || ''))) return { consulted: false, why: 'not a git repository' };
  return { consulted: true, exists: false, detail: `refs/tags/${name} not found at the git destination` };
}

/** The same question asked of the remote. Unreachable or missing remotes are unknown, never "absent". */
export function probeGitRemoteDestination(tag, { cwd = process.cwd(), remote = 'origin', spawnSync = defaultSpawnSync } = {}) {
  const name = String(tag ?? '').trim().replace(/^refs\/tags\//, '');
  if (!/^[\w][\w./+-]*$/.test(name)) return { consulted: false, why: 'not a literal tag ref' };
  const r = spawnSync('git', ['ls-remote', '--tags', remote, `refs/tags/${name}`], { cwd, encoding: 'utf8', timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (r.error || r.status !== 0) return { consulted: false, why: `remote ${remote} state unknown (${r.error?.code ?? r.error?.message ?? `git exit ${r.status}`})` };
  const sha = String(r.stdout || '').split('\n').map((l) => l.split('\t')).find((x) => x[1] === `refs/tags/${name}`)?.[0];
  return sha ? { consulted: true, exists: true, detail: `${remote} has refs/tags/${name} -> ${sha.slice(0, 12)}` } : { consulted: true, exists: false, detail: `${remote} has no refs/tags/${name}` };
}

export function probeRegistryDestination(spec, { spawnSync = defaultSpawnSync, timeout = 60_000, platform = process.platform, env = process.env } = {}) {
  const s = String(spec ?? '').trim();
  // Only package-spec characters: on Windows npm is npm.cmd, which has to run through cmd.exe (as in src/core/npmCommand.js).
  if (!/^[A-Za-z0-9@._/+~-]+$/.test(s)) return { consulted: false, why: 'not a literal package spec' };
  const opts = { encoding: 'utf8', timeout, windowsHide: true };
  const r = platform === 'win32'
    ? spawnSync(env.ComSpec || env.COMSPEC || 'cmd.exe', ['/d', '/s', '/c', `npm view ${s} version`], { ...opts, windowsVerbatimArguments: true })
    : spawnSync('npm', ['view', s, 'version'], opts);
  if (r.error) return { consulted: false, why: r.error.message };
  const out = String(r.stdout || '').trim();
  if (r.status === 0 && out) return { consulted: true, exists: true, detail: `registry serves ${s} @ ${out.split('\n')[0].trim()}` };
  // Absent only when the registry itself says so (npm E404, or a clean exit with no such version). Offline, auth,
  // timeout and 5xx failures leave the state UNKNOWN: reading them as absent would advise republishing a live version.
  const err = String(r.stderr || '');
  if (r.status === 0 || /\bE404\b/.test(err)) return { consulted: true, exists: false, detail: `registry does not serve ${s}` };
  const code = /\bcode\s+([A-Z][A-Z0-9_]+)/.exec(err)?.[1];
  return { consulted: false, why: `registry state unknown (${code || (r.signal ? `npm killed by ${r.signal}` : `npm exit ${r.status}`)})` };
}

/** Bind the real probes to one checkout: cwd for git, the package name for registry specs. `registry` may be
 * passed false to ship only the (network-free) git consult. */
export function destinationFromProject(projectRoot, { registry = true } = {}) {
  const root = path.resolve(projectRoot || process.cwd());
  let packageName = null;
  try {
    packageName = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''))?.name ?? null;
  } catch { /* no readable package.json: registry specs cannot be formed */ }
  return {
    cwd: root,
    packageName,
    git: probeGitDestination,
    gitRemote: probeGitRemoteDestination,
    registry: registry ? probeRegistryDestination : null,
  };
}

// Which destination consult answers one uncertain mutation: a literal tag ref is probed on the
// git destination; a publish is probed on the registry destination (spec = packageName@version,
// both known). Anything else is not consultable and keeps the legacy reconcile text.
function destinationConsult(m, destination, version) {
  if (!destination) return null;
  const text = `${m.action ?? ''} ${m.target ?? ''}`;
  // A removal succeeds when the target is ABSENT: the presence probes below would read it backwards.
  if (/\b(?:delete|remove|unpublish|deprecate|retract)\b|(?:^|\s)(?:-d|--delete)(?=\s|$)/i.test(text)) return null;
  const tag = /(?:\bgit\s+tag|(?<![\w-])tag)\s+(\S+)/i.exec(text)?.[1]; // not `--tag next` / `dist-tag add`
  // A pushed tag lives on the remote: a local tag proves only that it was created here, never that the push happened.
  if (tag) return (/\bpush/i.test(text) ? destination.gitRemote : destination.git)?.(tag, { cwd: destination.cwd });
  if (/publish/i.test(text)) {
    if (!destination.registry || !destination.packageName) return null;
    // The intent's own version wins over the one being reconciled now: 5.0.1 served says nothing about publishing 5.0.0.
    const semver = String.raw`\d+\.\d+\.\d+(?:-[\w.-]+)?`;
    const named = new RegExp(String.raw`(?:^|\s)((?:@[\w.-]+/)?[\w.-]+)@(${semver})(?=\s|$)`).exec(text);
    if (named) return destination.registry(`${named[1]}@${named[2]}`);
    const v = new RegExp(String.raw`(?:^|[\s=])v?(${semver})(?=\s|$)`).exec(text)?.[1] ?? version;
    return v ? destination.registry(`${destination.packageName}@${v}`) : null;
  }
  return null;
}

export function reconcile(st, { candidate, registryVersion, version, liveJobIds, head, destination } = {}) {
  const mismatches = [];
  const actions = [];
  if (!st) return { mismatches, actions };
  // One reconcile asks the registry once per spec; nothing is kept for the next run.
  if (destination?.registry) {
    const ask = destination.registry;
    const seen = new Map();
    destination = { ...destination, registry: (spec) => { if (!seen.has(spec)) seen.set(spec, ask(spec)); return seen.get(spec); } };
  }
  // The registry destination state: the caller may bring it (--registry-version); otherwise it is
  // CONSULTED (npm view) when a destination with a package name is bound — the release-record
  // reconciliation below then follows what the registry actually serves, in both directions.
  let registryServes = null;
  let registryLacks = null;
  if (version && registryVersion === undefined && destination?.registry && destination?.packageName) {
    const p = destination.registry(`${destination.packageName}@${version}`);
    if (p?.consulted) {
      if (p.exists) registryServes = version;
      else registryLacks = version;
    }
  } else if (version && registryVersion !== undefined) {
    if (registryVersion === version) registryServes = version;
    else registryLacks = version;
  }
  if (candidate && st.candidate?.id && candidate !== st.candidate.id) {
    mismatches.push(`candidate changed (${st.candidate.id.slice(0, 12)} -> ${String(candidate).slice(0, 12)})`);
    actions.push('ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale; rerun required verification/review');
  }
  if (registryServes === version && version && !st.releases.some((r) => r.version === version)) {
    mismatches.push(`registry already serves ${version} but the plan has no release record`);
    actions.push(`ukit mission plan release ${version} --verified-ref <post-publish evidence> after post-publish verification; never republish`);
  }
  if (registryLacks === version && version && st.releases.some((r) => r.version === version)) {
    mismatches.push(`plan records release ${version} but the consulted registry does not serve it`);
    actions.push(`the destination lacks the release — re-verify before any republish; correct or retire the release record`);
  }
  if (Array.isArray(liveJobIds)) {
    for (const j of st.jobs.filter((x) => (x.status === 'running' || x.derived === 'deadline-passed') && !liveJobIds.includes(x.hostId || x.jobId) && !liveJobIds.includes(x.jobId))) {
      mismatches.push(`job ${j.jobId} (${j.kind}) recorded running but not live in this host`);
      actions.push(`ukit mission plan job end ${j.jobId} failure (suspended) or read its output, then follow bounded recovery`);
    }
  }
  for (const m of st.mutations.filter((x) => x.status === 'unknown')) {
    const moved = head && m.head && head !== m.head;
    const superseded = m.candidate && st.candidate?.id && m.candidate !== st.candidate.id;
    // V5-01/02:452 — consult the ACTUAL destination for the uncertain effect before advising a repeat.
    const probe = destinationConsult(m, destination, version);
    const at = probe?.consulted
      ? (probe.exists
        ? `; destination consulted: it SHOWS the effect (${probe.detail})`
        : `; destination consulted: it does NOT show the effect (${probe.detail})`)
      : '';
    mismatches.push(`mutation ${m.id} (${m.action}) has an intent but no receipt${moved ? `; HEAD moved since the intent (${m.head.slice(0, 8)} -> ${String(head).slice(0, 8)}): it probably happened` : ''}${superseded ? `; intent made on superseded candidate ${m.candidate.slice(0, 16)} (current ${st.candidate.id.slice(0, 16)}): reassess before relying on it` : ''}${at}`);
    actions.push(
      probe?.consulted
        ? (probe.exists
          ? `check ${m.target || 'the target'} for ${m.action}; the destination already carries the effect — run ukit mission plan receipt ${m.id} success; never replay blindly`
          : `check ${m.target || 'the target'} for ${m.action}; the destination lacks the effect — run ukit mission plan receipt ${m.id} absent, then a retry may run after this reconcile; never replay blindly`)
        : `check ${m.target || 'the target'} for ${m.action}; run ukit mission plan receipt ${m.id} success|absent — never replay blindly`);
  }
  return { mismatches, actions };
}

/** Full Next -> executed action -> result trace (oldest first), one line per step. '' when no plan or no trace. */
export function renderTrace(st) {
  if (!st?.trace?.length) return '';
  return redactText(st.trace.map((x, i) => `${i + 1}. [${x.result}] next: ${x.next || '(none recorded)'} -> executed: ${x.executed}${x.at ? ` @ ${new Date(x.at).toISOString()}` : ''}`).join('\n')).text;
}

export function renderPlan(st, maxChars = 900) {
  if (!st) return '';
  const L = [];
  const done = st.milestones.filter((m) => m.status === 'done').length;
  L.push(`PLAN r${st.revision ?? '?'}: ${st.objective.slice(0, 160)} — milestones ${done}/${st.milestones.length} done${st.complete ? ' (complete)' : ' (parent active)'}`);
  if (st.milestones.length) L.push(`- ${st.milestones.map((m) => `${m.id}:${m.status}`).join(' ')}`.slice(0, 260));
  const rfl = renderRoleFlow(st.roleFlow);
  if (rfl) L.push(rfl);
  if (st.exclusions?.length || st.effects) L.push(`- scope: excluded ${st.exclusions?.join(', ') || 'none'}; authorized effects ${st.effects ? st.effects.join(', ') || 'none' : 'undeclared'}`.slice(0, 260));
  const re = (st.roleEvidence || []).slice(-3);
  if (re.length) L.push(`- role evidence (scoped; Director adopts): ${re.map((x) => `${x.role} ${x.ok ? 'ok' : 'FAILED'} ${x.kind} ${x.ref.slice(0, 40)} [${x.scope.slice(0, 40)}]${x.stale ? ' (older candidate)' : ''}`).join('; ')}`.slice(0, 300));
  if (st.candidate) L.push(`- candidate ${st.candidate.id.slice(0, 16)}${st.candidate.version ? ` (${st.candidate.version})` : ''}`);
  const rel = st.releases[st.releases.length - 1];
  if (rel) L.push(`- last release ${rel.version}@${rel.tag}${rel.gitHead ? ` ${rel.gitHead.slice(0, 8)}` : ''}${rel.gitTags?.length ? ` [${rel.gitTags.join(', ')}]` : ''}${rel.verifiedRef ? ' (post-publish verified)' : ' (post-publish UNVERIFIED)'} — intermediate unless all milestones are done`);
  for (const d of st.decisions.slice(-3)) L.push(`- decision ${d.id}${d.rejected ? ' (rejected)' : ''}${d.stale ? ` (made on superseded candidate ${d.candidate.slice(0, 16)}; reassess)` : ''}: ${d.decision.slice(0, 100)}${d.scope ? ` [scope: ${d.scope.slice(0, 60)}]` : ''}`);
  if (st.suspended) {
    const unsure = st.jobs.some((j) => j.status === 'running' || j.derived === 'deadline-passed');
    L.push(`- SUSPENDED: ${st.suspended.reason.slice(0, 140)} — ${unsure ? 'a recorded job may still be alive (reconcile its host id)' : 'nothing is running'}; resumes at the next host invocation`);
  }
  for (const j of st.jobs.filter((x) => x.status === 'running' || (!x.stale && ['failure', 'timeout'].includes(x.status))).slice(-3)) L.push(`- job ${j.jobId} ${j.kind} ${j.status}${j.derived ? ` (${j.derived})` : ''}${j.scopeMismatch ? ` (executed scope ${j.scopeMismatch.executed.slice(0, 40)} != requested ${j.scopeMismatch.requested.slice(0, 40)})` : ''}${j.blocks ? ` blocks: ${j.blocks.slice(0, 60)}` : ''}`);
  // V5-09 #324: an external wait that parks one milestone stays visible next to the local work that proceeds.
  const parkedBlockers = st.blockers.filter((b) => b.milestone);
  // Skip only the blockers the `next (blocked)` line already names (all parked ones when every milestone is parked);
  // a global blocker does not hide a parked external wait.
  const ns = nextStep(st);
  const named = new Set(ns.kind === 'blocked' ? ns.blockers.map((b) => b.id) : []);
  const unnamed = parkedBlockers.filter((b) => !named.has(b.id));
  if (unnamed.length) L.push(`- waiting (external, parks only its milestone): ${unnamed.map((b) => `${b.milestone}: ${b.cause}${b.prerequisite ? ` (needs ${b.prerequisite})` : ''}`).join('; ')}`.slice(0, 300));
  const optional = st.expansions.filter((x) => x.status === 'proposed');
  if (optional.length) L.push(`- optional expansion awaiting owner decision (does not hold this scope open): ${optional.map((x) => `${x.id} ${x.title.slice(0, 60)}`).join('; ')}`.slice(0, 260));
  const tr = st.trace?.[st.trace.length - 1];
  if (tr) L.push(`- last step: ${tr.next ? `next "${tr.next.slice(0, 70)}"` : '(no recorded next)'} -> executed "${tr.executed.slice(0, 70)}" -> ${tr.result}`);
  else if (st.lastVerified) L.push(`- last verified: ${st.lastVerified.action.slice(0, 140)}`);
  const n = nextStep(st);
  const nx = n.kind === 'action' || n.kind === 'milestone' ? n.action
    : n.kind === 'await-job' ? `await ${n.jobs.map((j) => j.jobId).join(', ')} (host notification), then validate result${n.ready ? `; meanwhile ${n.ready.action}` : ''}`
      : n.kind === 'recover-job' ? `${n.strategy} ${n.job.kind} (${n.job.jobId} ${n.job.status})`
        : n.kind === 'reconcile-job' ? `check host task ${n.job.hostId || n.job.jobId} (${n.job.kind}) before any retry; then ukit mission plan job end <id> <its real outcome>`
        : n.kind === 'reconcile-mutation' ? `reconcile ${n.mutations.map((m) => `${m.id} (${m.action})`).join(', ')} against the real target; never replay`
        : n.kind === 'blocked' ? `blocked: ${n.blockers.map((b) => `${b.id} needs ${b.prerequisite || b.cause}`).join('; ') || st.milestones.filter((m) => m.status !== 'done').map((m) => (m.status === 'blocked' ? `${m.id} is marked blocked${m.note ? ` (${m.note})` : ''}` : `${m.id} waits on ${(m.after || []).join(', ')}`)).join('; ')}`
          : n.kind === 'stopped' ? n.reason : n.kind;
  if (n.kind !== 'none') L.push(`- next (${n.kind}): ${String(nx).slice(0, 200)}`);
  const text = redactText(L.join('\n')).text;
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}
