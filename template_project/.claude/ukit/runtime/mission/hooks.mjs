// Mission hook steps (WP4). Thin glue between host hooks and the mission library; every export is fail-open
// (never throws, returns '' / null on any error) and cheap. Callers: hooks/mission-capture.mjs (UserPromptSubmit,
// PostToolUse todo mirror) and runtime/reinject-context.mjs (PreCompact checkpoint, SessionStart restore).
//   captureStep({projectRoot,payload,config?}) -> Promise<string>   drift line ('' when none/unchanged); NEVER prompt text
//   todoMirrorStep({projectRoot,payload}) -> Promise<{ok,changed}>  TodoWrite/TaskCreate/TaskUpdate -> graph task status
//   playbookStep({projectRoot,payload,playbookId,playbookFile}) -> Promise<string>  V5-06: check previous turn's Reply contract, then record this turn's playbook
//   sessionEndPlaybookStep({projectRoot,payload}) -> Promise<{checked,note?}>  V5-06: SessionEnd/session_stop checks the session's last reply
//   replyCheckStep({projectRoot,payload,replyText}) -> Promise<object|null>  V5-06: hookless (Codex) reply check via the CLI
//   preCompactStep({projectRoot,payload}) -> Promise<string>        <=600-char note for the PreCompact summary instructions
//   sessionRestoreStep({projectRoot,payload,rescue}) -> Promise<string>  mission restore + rescue bundle, <=6000 chars total
// Lock rule: recordPrompt/persistGraph/appendEvent lock internally, so they are NOT wrapped; checkpoint/restore/metrics
// write files unlocked and ARE wrapped in withMissionLock (one lock hold, no nested appendEvent inside).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { getPrompt, listPrompts, readPromptText, recordPrompt } from './journal.mjs';
import { closedTask, loadGraph, mutateGraph, taskRevision } from './graph.mjs';
import { appendEvent, readEventsOfKinds, readKeyedEvents, readActive, ensureMission, missionDir, withMissionLock, reservedSafe, writeScopeRef } from './store.mjs';
import { writeCheckpoint, latestCheckpoint } from './checkpoint.mjs';
import { detectDrift } from './drift.mjs';
import { activeTaskOf, buildWorkingMemory } from './working.mjs';
import { classifyHeavy, resolveHeavyCap, declaredFiles, isReadOnlyBrief, withoutWriteBan } from './schedule.mjs';
import { readClaudeNativeGoal, ompNativeGoal, toNativeSupport } from './native-goal.mjs';
import { agentHostProcess, observedHostLimit } from './hostproc.mjs';
import { recordWorkerReview } from './review-log.mjs';
import { goalStatus, reconcileNote, dispatchStart, dispatchEnd, dispatchAsync, settleEndedHosts, resolveEffectiveCap, resolveCriticalFreeMb, stopGoal, resumeGoal, jobStart, jobEnd } from './goal.mjs';
import { keepsOwnerStop, readPlan, standingOwnerStop } from './plan.mjs';
import { resolveWorkerRoute, resolveDirectorBinding, planModelApplication, planEffortApplication, dispatchConfigProblems, observedUnavailable, routeCooldownMs, nextRouteCondition } from './route-fallback.mjs';
import { renderRestore } from './restore.mjs';
import { recordCompaction, recordInjection } from './metrics.mjs';
import { redactText } from './redact.mjs';
import { addEvidence } from './plan.mjs';
import { recordSessionBase, claimWorktree, worktreeAddPath, isolatedWorktreeOf, namedWorktreeOf } from './worktree-binding.mjs';
import { parseOmpTaskPayload } from './omp-task-shape.mjs';
import { launchedJobs } from '../owner-stop-cancel.mjs';
import { parseReplyContract, checkReply, lastAssistantText } from '../playbook-reply.mjs';
import { extractRequirements, isBareGoOn, otherSessionReqs, isRestrictionReq as isRestriction, isTurnLimit, stopLimits } from './classify.mjs';
import { bareAnswerOf } from '../pending-confirmation.mjs';
import { askedEffects, isBareYes } from './effect-ban.mjs';
import { detectMaterials, refreshMaterials } from './materials.mjs';
import { FINAL, bindDelivery, detectLanguage, getNormalized, isShortPrompt, languageInstruction } from './language.mjs';

export const COMBINED_RESTORE_CAP = 6000;
const MISSION_RESTORE_CAP = 3500;
const NOTE_CAP = 600;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const rawSessionKeyOf = (payload) => String(payload?.session_id || payload?.sessionId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'default';
// raw key here; active.sessions access escapes exactly once (store.ensureMission, existingMissionId, restore)
const sessionKeyOf = (payload) => rawSessionKeyOf(payload);
async function emitEvent(projectRoot, type, payload) {
  try { await (await import('../rescue/rollover.mjs')).emitRescueEvent(projectRoot, type, payload); } catch { /* observability is best-effort */ }
}
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export function missionEnabled(config) {
  return config?.mission?.enabled !== false;
}

function readConfig(projectRoot) {
  try { return JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

// Route settings a dispatch would have to ignore: an existing but unparseable config.json, or invalid route keys.
function routeConfigProblems(projectRoot, config) {
  if (config) return dispatchConfigProblems(config);
  let raw;
  try { raw = fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8'); } catch { return []; }
  try { JSON.parse(raw.replace(/^\uFEFF/, '')); return []; } catch { return ['.ukit/storage/config.json is not valid JSON']; }
}

function existingMissionId(projectRoot, sessionKey) {
  const active = readActive(projectRoot);
  return active?.sessions?.[reservedSafe(sessionKey)]?.missionId || active?.activeMissionId || null;
}

function gitInfo(projectRoot) {
  // One spawn for both answers: this runs on every checkpoint and restore, inside a hook deadline.
  let head = null; let branch = null;
  try {
    [head, branch] = execFileSync('git', ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD'], { cwd: projectRoot, encoding: 'utf8', timeout: 700, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/);
  } catch { /* no repository, no commit yet, or git too slow */ }
  return { head: head || null, branch: branch || null, dirty: false, repoRoot: projectRoot };
}

async function ownerStopOf(payload, text) {
  if (payload?.ukit_owner_input === 'contains-stop') return true;
  try {
    const mod = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'publication-intent.mjs')).href);
    return mod.classifyOwnerControl(text).kind === 'stop';
  } catch { return false; }
}

const SYSTEM_PROMPT_RE = /^\s*(?:\[SYSTEM NOTIFICATION|<instructions>|<system-reminder>|<task-notification>)/;

function driftSignature(findings) {
  return crypto.createHash('sha1').update(findings.map((f) => `${f.code}:${f.ref}`).sort().join('|')).digest('hex').slice(0, 12);
}

// V5-09: owner STOP -> trusted checkpoint, goal stopped, running dispatches stop-requested and named to the agent.
async function stopStep({ projectRoot, missionId, sessionKey, transcriptPath = null }) {
  let running = [];
  let seq = null;
  try {
    const cp = await withMissionLock(projectRoot, missionId, async () => writeCheckpoint({ projectRoot, missionId, trigger: 'owner-stop', git: gitInfo(projectRoot) }), { deadlineMs: 800 });
    seq = cp.ok ? cp.value?.seq ?? null : null;
  } catch { /* checkpoint is best-effort */ }
  const s = await stopGoal({ projectRoot, missionId, sessionKey, checkpoint: seq });
  running = s.running || [];
  const alive = (s.jobs || []).map((j) => `job ${j.taskId}${j.pid ? ` pid ${j.pid}` : ''}`).join(', ');
  // The host's stop tool takes its own task id, not the tool_use id UKit keys dispatches by.
  const hostIds = new Map([...launchedJobs(transcriptPath)].map(([id, use]) => [use, id]));
  const list = running.map((x) => `${hostIds.get(x.toolUseId) || x.toolUseId}${x.description ? ` (${clip(x.description, 60)})` : ''}`).join(', ');
  return clip(`[owner STOP] state saved${seq ? ` (checkpoint #${seq})` : ''}; no new work starts until the owner explicitly resumes.${running.length ? ` Still running and owned by this task, stop them now with the host's stop tool (Claude: TaskStop by id): ${list} (omp: write proc://<id>/kill).` : ''}${alive ? ` Background shells still running (UKit cannot kill them; stop them the same way; UKit settles a dead job itself, or record it with \`ukit mission job end <id> killed\` after the owner resumes): ${alive}.` : ''}`, 900);
}

// A restriction said in the same message as the STOP still binds the work after the resume: recorded once, no task, no AC.
async function recordStopLimits({ projectRoot, missionId, prompt }) {
  try {
    const whole = readPromptText(projectRoot, missionId, prompt);
    const text = whole.complete ? whole.text : prompt.text;
    const intent = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'publication-intent.mjs')).href);
    const limits = stopLimits(text, (t) => intent.classifyOwnerControl(t).kind === 'stop');
    if (!limits.length) return;
    const key = (t) => String(t).toLowerCase().replace(/[\s.!]+/g, ' ').trim();
    await mutateGraph({ projectRoot, missionId }, (gr) => {
      const have = new Set(Object.values(gr.state.reqs).filter((q) => q.kind === 'prohibition' && q.status === 'active').map((q) => key(q.text)));
      const fresh = limits.filter((q) => !have.has(key(q.text)) && have.add(key(q.text)));
      return fresh.length ? gr.applyPrompt({ ...prompt, text }, { classification: { relation: { type: 'independent', targets: [], score: 1, method: 'owner-stop' }, extracted: { requirements: fresh } } }) : null;
    }, { shouldPersist: Boolean });
  } catch { /* the STOP itself must never fail on this */ }
}

// V5-08 #168: an owner resume is a record of its own: which STOP it lifts, from which session and engine, and the checkout then
// and now. A checkout that differs is returned as a condition to reconcile; nothing is blocked.
async function resumeRecordStep({ projectRoot, missionId, sessionKey, engine, prompt }) {
  try {
    const before = listPrompts(projectRoot, missionId).filter((p) => p.promptId !== prompt.promptId);
    const stop = standingOwnerStop(before);
    if (!stop) return '';
    const by = before.find((p) => p.promptId === stop.promptId);
    const cp = latestCheckpoint(projectRoot, missionId);
    const was = cp?.trigger === 'owner-stop' ? cp.git : null;
    const now = gitInfo(projectRoot);
    const reconcile = ['head', 'branch'].filter((k) => was?.[k] && now?.[k] && was[k] !== now[k]).map((k) => `${k} ${String(was[k]).slice(0, 12)} -> ${String(now[k]).slice(0, 12)}`);
    await appendEvent(projectRoot, missionId, { kind: 'owner.lifted', dedupeKey: `owner.lifted:${prompt.promptId}`, sessionKey, engine, data: { stopPromptId: stop.promptId, stopSession: by?.sessionKey || null, resumePromptId: prompt.promptId, atStop: was ? { head: was.head, branch: was.branch } : null, atResume: { head: now?.head || null, branch: now?.branch || null }, reconcile } });
    return reconcile.length ? `[owner resume] ${stop.promptId} lifted by ${prompt.promptId}, but the checkout changed since the STOP (${reconcile.join('; ')}): reconcile before using results from before it.` : '';
  } catch { return ''; }
}

// V5-01: master file reference (--master <path> | @path) -> text. Confined to the project root (realpath), regular file, <= 4 MB.
export const MASTER_FILE_MAX = 4 * 1024 * 1024;
export function parseMasterRef(args) {
  const a = String(args ?? '');
  const ex = /(?:^|\s)--master(?:=|\s+)("[^"]+"|'[^']+'|\S+)/.exec(a);
  // `explicit`: --master was typed, so an unreadable file is an error. A bare `@word` may just be a package/decorator/handle.
  const m = ex || /(?:^|\s)@("[^"]+"|'[^']+'|[^\s"']+)/.exec(a);
  if (!m) return null;
  return { ref: m[1].replace(/^["']|["']$/g, ''), rest: (a.slice(0, m.index) + ' ' + a.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), explicit: Boolean(ex) };
}
export function readMasterFile(projectRoot, ref) {
  try {
    const root = fs.realpathSync(projectRoot);
    const real = fs.realpathSync(path.resolve(root, String(ref)));
    const rel = path.relative(root, real);
    if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return { ok: false, reason: 'outside-project-root' };
    const st = fs.statSync(real);
    if (!st.isFile()) return { ok: false, reason: 'not-a-file' };
    if (st.size > MASTER_FILE_MAX) return { ok: false, reason: 'too-large' };
    // V5-01 (63): file-backed input keeps its exact bytes (leading/trailing whitespace, CRLF, BOM) so the journal sha
    // matches the file; only the emptiness check looks at trimmed text.
    const text = fs.readFileSync(real, 'utf8');
    return text.trim() ? { ok: true, text, rel } : { ok: false, reason: 'empty' };
  } catch (e) { return { ok: false, reason: e.code || 'unreadable' }; }
}

// V5-05 (277): a revision of an accepted master that arrived (another session, or `mission capture --master`) after this
// session's previous prompt is named once, so a resumed session does not keep working on the rules it read earlier.
function newerMasters(projectRoot, missionId, prompt) {
  if (prompt.masterFile) return '';
  const before = listPrompts(projectRoot, missionId, { origin: 'user' }).filter((p) => p.seq < prompt.seq);
  const last = before.filter((p) => p.sessionKey === prompt.sessionKey && !p.masterFile).at(-1);
  if (!last) return '';
  const out = new Map();
  for (const p of before.filter((x) => x.masterFile)) {
    const known = before.filter((x) => x.masterFile === p.masterFile && x.seq < last.seq).at(-1);
    if (p.seq > last.seq && known && known.textSha256 !== p.textSha256) out.set(p.masterFile, p.promptId);
  }
  return clip([...out].map(([ref, id]) => `[mission] ${ref} has a newer accepted revision (${id}) than the one this session last worked with; read the file again before you use or pass on its rules.`).join('\n'), 600);
}

export async function captureStep({ projectRoot, payload, config } = {}) {
  try {
    const startedAt = Date.now();
    if (!missionEnabled(config ?? readConfig(projectRoot))) return '';
    const text = [payload?.prompt, payload?.user_prompt].find((v) => typeof v === 'string') || '';
    if (!text.trim()) return '';
    // omp opens a session for each worker: its first prompt is the Director's brief, not an owner request (it would add
    // requirements and could lift an owner STOP). The dispatch record already holds it.
    // Claude Code marks a hook call made inside a worker with agent_id.
    if ([true, 'true'].includes(payload?.ukit_subagent_session) || payload?.agent_id) return '';
    const sessionKey = sessionKeyOf(payload);
    const engine = ['omp', 'codex'].includes(payload?.ukit_harness) ? payload.ukit_harness : 'claude';
    const system = payload?.ukit_prompt_origin === 'system' || SYSTEM_PROMPT_RE.test(text);
    const ownerStop = system ? false : await ownerStopOf(payload, text);
    const rawSid = [payload?.session_id, payload?.sessionId].find((v) => typeof v === 'string' && v) || null;
    const landed = system && /<task-notification>/.test(text) ? await notificationStep({ projectRoot, sessionKey, text }) : '';
    const r = await recordPrompt({ projectRoot, sessionKey, sessionId: rawSid, text, origin: system ? 'system' : 'user', engine, ownerStop, masterFile: payload?.ukit_master_file, answers: system || ownerStop ? null : bareAnswerOf({ projectRoot, sessionId: rawSid, reply: text }),
      asked: !system && isBareYes(text) && payload?.transcript_path ? askedEffects(lastAssistantText(payload.transcript_path)) : null });
    if (!r?.ok || system) return landed || '';
    if (isMainCheckout(projectRoot, payload?.cwd)) recordSessionBase(projectRoot, sessionKey); // V5-15 A25 provenance base
    const playbookNote = ownerStop ? '' : await checkPendingPlaybook({ projectRoot, missionId: r.missionId, payload });
    if (ownerStop) {
      // The STOP takes effect first; saving what was said with it may wait for the mission lock.
      const stopped = await stopStep({ projectRoot, missionId: r.missionId, sessionKey, transcriptPath: payload?.transcript_path });
      // Waited for only while the hook deadline allows: a busy lock must not cost the owner the STOP answer.
      let timer;
      await Promise.race([recordStopLimits({ projectRoot, missionId: r.missionId, prompt: r.prompt }),
        new Promise((resolve) => { timer = setTimeout(resolve, Math.max(100, 1650 - (Date.now() - startedAt))); })]);
      clearTimeout(timer);
      return stopped;
    }
    let resumeNote = '';
    if (!keepsOwnerStop(text)) {
      resumeNote = await resumeRecordStep({ projectRoot, missionId: r.missionId, sessionKey, engine, prompt: r.prompt });
      await resumeGoal({ projectRoot, missionId: r.missionId, sessionKey });
    }
    // A bare reply to the question this session was asked settles that question; it is journaled, not new work to verify.
    if (r.prompt.answers) return [resumeNote, playbookNote].filter(Boolean).join('\n');
    // Requirements are extracted from the whole prompt: a long master keeps its tail requirements (V5-01).
    const whole = readPromptText(projectRoot, r.missionId, r.prompt);
    // A later capture of the same master file is a revision of it: its unchanged requirements keep their record and evidence.
    const earlier = r.prompt.masterFile ? listPrompts(projectRoot, r.missionId, { origin: 'user' }).filter((p) => p.masterFile === r.prompt.masterFile && p.promptId !== r.prompt.promptId).map((p) => p.promptId) : [];
    // The same words from another session are that owner task's own request, not a repeat of this one (V5-01 #263).
    const peers = listPrompts(projectRoot, r.missionId, { origin: 'user' }).filter((p) => p.sessionKey !== r.prompt.sessionKey); const peerPrompts = peers.map((p) => p.promptId);
    const otherTask = peers.filter((p) => p.textSha256 === r.prompt.textSha256).map((p) => p.promptId);
    const { graph: g, value: applied } = await mutateGraph({ projectRoot, missionId: r.missionId }, (gr) => gr.applyPrompt(whole.complete ? { ...r.prompt, text: whole.text } : r.prompt, { revisionOf: earlier, otherTask, peerPrompts }));
    const rev = applied?.masterRevision;
    const revLine = rev ? clip(`[mission] ${r.prompt.masterFile} revised: ${rev.added.length} new requirement(s)${rev.added.length ? ` (${rev.added.join(', ')})` : ''}, ${rev.kept.length} unchanged${rev.gone.length ? `; no longer in the file but still open until the owner drops them: ${rev.gone.join(', ')}` : ''}.`, 400) : '';
    const scope = Object.values(g.state.reqs).filter((q) => q.promptId === r.prompt.promptId && q.kind !== 'question').map((q) => q.id); // a plain "continue" keeps the earlier scope
    if (scope.length) writeScopeRef(projectRoot, { missionId: r.missionId, sessionKey, promptId: r.prompt.promptId, requirements: scope, tasks: scope.flatMap((id) => g.tasksForReq(id).map((t) => t.id)) });
    // V5-01: appendix referenced by the master but unreadable now -> recorded on this mission; one that has since appeared joins it.
    try {
      await refreshMaterials({
        projectRoot, missionId: r.missionId, sessionKey, readFile: readMasterFile,
        ingest: async (appText, mat) => {
          const ar = await recordPrompt({ projectRoot, missionId: r.missionId, sessionKey, text: appText, engine });
          if (!ar?.ok) return null;
          const aw = readPromptText(projectRoot, r.missionId, ar.prompt);
          const { value } = await mutateGraph({ projectRoot, missionId: r.missionId }, (gr) => {
            const ap = aw.complete ? { ...ar.prompt, text: aw.text } : ar.prompt;
            // V5-01 304: rejoin the requirement that referenced the appendix (extends -> same workstream, RELATES_TO edge).
            const ofPrompt = Object.values(gr.state.reqs).filter((q) => q.promptId === mat.promptId);
            const base = ofPrompt.filter((q) => q.text.includes(mat.ref));
            const targets = (base.length ? base : ofPrompt.slice(0, 1)).map((q) => q.id);
            const out = gr.applyPrompt(ap, { classification: { relation: { type: targets.length ? 'extends' : 'independent', targets, score: 1, method: 'material' }, extracted: extractRequirements(ap.text) } });
            const reqIds = [...new Set([...(out?.reqIds || []), ...base.map((q) => q.id)])];
            const taskIds = [...new Set([...(out?.taskIds || []), ...base.flatMap((q) => gr.tasksForReq(q.id).map((t) => t.id))])];
            return { reqIds, taskIds };
          });
          return { promptId: ar.prompt.promptId, unlocked: value };
        },
      });
      detectMaterials({ projectRoot, missionId: r.missionId, promptId: r.prompt.promptId, text: whole.complete ? whole.text : r.prompt.text, readFile: readMasterFile });
    } catch { /* advisory */ }
    const findings = detectDrift(g, { checkpoint: latestCheckpoint(projectRoot, r.missionId) }).filter((f) => f.severity === 'warn');
    const sigFile = path.join(missionDir(projectRoot, r.missionId), 'drift-sig.txt');
    let prev = '';
    try { prev = fs.readFileSync(sigFile, 'utf8'); } catch { /* first prompt */ }
    const sig = findings.length ? driftSignature(findings) : '';
    if (sig !== prev) { try { fs.writeFileSync(sigFile, sig); } catch { /* best effort */ } }
    const driftLine = !sig || sig === prev ? '' : clip(`[mission] drift: ${findings[0].code} ${findings[0].ref}${findings.length > 1 ? ` (+${findings.length - 1} more)` : ''} — ukit mission recall`, 160);
    // V5-20: language policy line (English instruction; no LLM call here).
    let lang = '';
    try {
      const b = bindDelivery({ projectRoot, missionId: r.missionId, config: config ?? readConfig(projectRoot) });
      // The report duties are given in full once per context epoch of a hook session; the CLI capture (Codex: no hooks,
      // so no epoch reset at compaction) always gets them in full.
      const sid = payload?.hook_event_name === 'UserPromptSubmit' ? (payload.session_id ?? payload.sessionId) : null;
      const epoch = sid && b.delivery === 'vi' ? await import('../epoch-once.mjs').catch(() => null) : null;
      const again = Boolean(epoch?.wasGiven(projectRoot, sid, 'final-report', FINAL));
      lang = languageInstruction({ lang: r.prompt.lang, cached: Boolean(getNormalized(projectRoot, r.missionId, r.prompt.textSha256)), promptId: r.prompt.promptId, delivery: b.delivery, short: whole.complete && isShortPrompt(whole.text), again, againFile: again ? epoch.givenFile(sid, 'final-report') : '' });
      if (epoch && !again) epoch.markGiven(projectRoot, sid, 'final-report', FINAL);
    } catch { /* advisory */ }
    let newer = '';
    try { newer = newerMasters(projectRoot, r.missionId, r.prompt); } catch { /* advisory */ }
    return [resumeNote, playbookNote, revLine, newer, driftLine, lang].filter(Boolean).join('\n');
  } catch { return ''; }
}

// V5-06: playbook Reply contracts as advisory evidence. The router records the injected playbook id on the mission
// (playbook-active.json + a playbook.injected event); the NEXT prompt compares the previous turn's final assistant
// reply with that playbook's Reply contract, records missing sections as `playbook-reply` evidence, and returns a short
// note. Never blocks a turn (no Stop gate); whichever hook runs first (router or capture) does the check once.
const activeFile = (projectRoot, mid) => path.join(missionDir(projectRoot, mid), 'playbook-active.json');
function readActiveFile(projectRoot, mid) {
  try { return JSON.parse(fs.readFileSync(activeFile(projectRoot, mid), 'utf8')); } catch { return null; }
}
function writeActiveFile(projectRoot, mid, obj) {
  try { fs.mkdirSync(missionDir(projectRoot, mid), { recursive: true }); fs.writeFileSync(activeFile(projectRoot, mid), JSON.stringify(obj)); } catch { /* best effort */ }
}

async function checkPendingPlaybook({ projectRoot, missionId, payload }) {
  const act = readActiveFile(projectRoot, missionId);
  if (!act?.id || act.checked) return '';
  writeActiveFile(projectRoot, missionId, { ...act, checked: true });
  const tp = payload?.transcript_path ?? payload?.transcriptPath;
  const reply = typeof tp === 'string' && tp ? lastAssistantText(tp) : '';
  if (!reply || !act.file) return '';
  let raw;
  try { raw = fs.readFileSync(act.file, 'utf8'); } catch { return ''; }
  const verdict = checkReply(parseReplyContract(raw), reply);
  if (!verdict.checked) return '';
  await addEvidence({
    projectRoot, missionId, sessionKey: sessionKeyOf(payload), kind: 'playbook-reply', ref: act.id, ok: verdict.ok,
    summary: verdict.ok ? 'Reply contract sections present' : `missing: ${verdict.missing.join('; ')}`,
  });
  if (verdict.ok) return '';
  return clip(`[playbook] ${act.id} Reply contract: last reply lacked ${verdict.missing.slice(0, 3).join('; ')}${verdict.missing.length > 3 ? ` (+${verdict.missing.length - 3} more)` : ''} — include it or say n/a.`, 240);
}

// V5-04 (105): the assignment packet is derived from real mission state, not only from what a dispatcher supplies.
// Source anchors = the live requirements of the bound task at its effective revision (incl. steering requirements) as
// `R-n (P-n start-end)`; Playbook = the playbook the router recorded on the mission; required proof = the task's
// acceptance criteria still to be verified. A value the dispatcher supplies explicitly wins over the derived one.
export function deriveAssignmentPacket(projectRoot, missionId, graph, task) {
  try {
    const steerIds = (task?.revisionLog || []).flatMap((e) => (Array.isArray(e?.reqIds) ? e.reqIds : []));
    const ids = [...new Set([...(task?.reqIds || []), ...steerIds])];
    const anchors = ids.map((id) => graph.state.reqs[id]).filter((r) => r && r.status !== 'superseded' && r.status !== 'cancelled')
      .map((r) => `${r.id} (${r.promptId}${r.span && r.span.promptId === r.promptId ? ` ${r.span.start}-${r.span.end}` : ''})`).slice(0, 10);
    const acs = (task?.acIds || []).map((id) => graph.state.acs[id]).filter((a) => a && a.status !== 'verified');
    const proof = acs.length ? `evidence for ${acs.map((a) => `${a.id}${a.text ? ` ${a.text}` : ` ${String(task.title || '').slice(0, 60)}`}`).join('; ')}` : '';
    const act = readActiveFile(projectRoot, missionId);
    return { anchors, playbook: str(act?.id), proof };
  } catch { return null; }
}
function assignmentPacket({ supplied, derived }) {
  const own = Array.isArray(supplied.anchors) ? supplied.anchors.filter((x) => typeof x === 'string') : [];
  return { anchors: own.length ? own : (derived?.anchors || []), playbook: str(supplied.playbook) || derived?.playbook || '', proof: str(supplied.proof) || derived?.proof || '' };
}

// V5-06: the session's LAST reply has no next prompt, so SessionEnd (Claude Code) / session_stop (omp) runs the same
// check once. Never creates a mission, never emits model output, never blocks; a later prompt does not re-check.
export async function sessionEndPlaybookStep({ projectRoot, payload, config } = {}) {
  try {
    // a subagent's stop (omp marks it) must not consume the parent's pending check with the child's text
    if (payload?.ukit_subagent_session === true || payload?.ukit_subagent_session === 'true') return { checked: false };
    if (!missionEnabled(config ?? readConfig(projectRoot))) return { checked: false };
    const missionId = existingMissionId(projectRoot, sessionKeyOf(payload));
    if (!missionId) return { checked: false };
    const note = await checkPendingPlaybook({ projectRoot, missionId, payload });
    return { checked: true, note };
  } catch { return { checked: false }; }
}

// V5-06 (Codex, hookless): `ukit mission reply-check --file <reply.md>` checks a reply text against the active playbook.
// Codex has no router hook either, so `playbookId` + `playbookFile` name the playbook directly; otherwise the mission's
// recorded playbook is used. Evidence is recorded only when a mission exists.
export async function replyCheckStep({ projectRoot, payload, replyText, playbookId = null, playbookFile = null, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return null;
    const missionId = existingMissionId(projectRoot, sessionKeyOf(payload));
    const rec = missionId ? readActiveFile(projectRoot, missionId) : null;
    const act = playbookId && playbookFile ? { id: String(playbookId), file: playbookFile, ts: Date.now() } : rec;
    if (!act?.id || !act.file) return { playbook: null };
    let raw;
    try { raw = fs.readFileSync(act.file, 'utf8'); } catch { return { playbook: act.id, checked: false }; }
    const verdict = checkReply(parseReplyContract(raw), String(replyText ?? ''));
    if (!verdict.checked) return { playbook: act.id, checked: false, ...(verdict.reason ? { reason: verdict.reason } : {}) };
    if (missionId) {
      if (rec?.id === act.id) writeActiveFile(projectRoot, missionId, { ...rec, checked: true });
      await addEvidence({
        projectRoot, missionId, sessionKey: sessionKeyOf(payload), kind: 'playbook-reply', ref: act.id, ok: verdict.ok,
        summary: verdict.ok ? 'Reply contract sections present' : `missing: ${verdict.missing.join('; ')}`,
      });
    }
    return { playbook: act.id, checked: true, ok: verdict.ok, missing: verdict.missing };
  } catch { return null; }
}

export async function playbookStep({ projectRoot, payload, playbookId = null, playbookFile = null, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return '';
    const sessionKey = sessionKeyOf(payload);
    const missionId = existingMissionId(projectRoot, sessionKey) || ensureMission({ projectRoot, sessionKey })?.missionId;
    if (!missionId) return '';
    const note = await checkPendingPlaybook({ projectRoot, missionId, payload });
    if (playbookId && !playbookFile) { // continuation turn: body not re-injected; keep the playbook and re-arm its check
      const cur = readActiveFile(projectRoot, missionId);
      if (cur?.id === playbookId) writeActiveFile(projectRoot, missionId, { ...cur, checked: false });
      return note;
    }
    const prev = readActiveFile(projectRoot, missionId);
    writeActiveFile(projectRoot, missionId, playbookId ? { id: String(playbookId), file: playbookFile || null, ts: Date.now(), checked: false } : { id: null, ts: Date.now(), checked: true });
    if (playbookId && prev?.id !== playbookId) {
      // V5-03/10/20: the injection keeps its owner (session + engine) and its resulting status in the existing journal.
      const engine = ['omp', 'codex'].includes(payload?.ukit_harness) ? payload.ukit_harness : 'claude';
      await appendEvent(projectRoot, missionId, { kind: 'playbook.injected', dedupeKey: `playbook:${Date.now()}:${playbookId}`, sessionKey, engine, data: { playbookId: clip(playbookId, 60), status: 'injected',...(prev?.id ? { replaced: clip(prev.id, 60) } : {}) } });
    }
    return note;
  } catch { return ''; }
}

const str = (v) => (typeof v === 'string' ? v : '');
const DISPATCH_TOOLS = new Set(['Agent', 'Task']);

// V5-02: an agent dispatch activates (or joins) the session's main-task goal; its result/notification ends it.
const TIER_RANK = { lite: 1, code: 2, smart: 3 };

// Failure key of an assignment: the first file path or `symbol` it names, else its normalized opening. Same key = same target.
export function assignmentKey(text) {
  const t = String(text || '');
  const target = /`([A-Za-z_$][\w$.]{2,60})`/.exec(t)?.[1] || /(?:^|[\s("'])((?:[\w.-]+\/)*[\w.-]+\.(?:m?[jt]sx?|json|md|py|rs|go|java|css|html))(?=$|[\s)"',:;.])/i.exec(t)?.[1];
  return crypto.createHash('sha1').update((target || t.toLowerCase().replace(/\s+/g, ' ').slice(0, 120)).toLowerCase()).digest('hex').slice(0, 12);
}

// A fix worker that returned normally has still failed while the check that ran after it fails. Counted: ended workers that
// wrote one of these files, when a check failed after the worker ended and the same command has not passed since.
export function failedFixAttempts(dispatches, files, checks) {
  const own = new Set(files || []);
  const last = new Map();
  for (const c of [...checks].sort((a, b) => a.ts - b.ts)) if (c.command) last.set(c.command, c);
  const open = [...last.values()].filter((c) => !c.ok);
  const tried = open.length && own.size ? (dispatches || []).filter((d) => d.status === 'completed' && (d.files || []).some((f) => own.has(f)) && open.some((c) => c.ts >= d.endedAt)) : [];
  return { count: tried.length, check: tried.length ? open.at(-1).command : '' };
}
async function recordedChecks(projectRoot, missionId, payload) {
  const out = [];
  try { for (const e of readEventsOfKinds(projectRoot, missionId, ['verify.run'])) out.push({ ts: e.ts, command: str(e.data?.command), ok: e.data?.status === 'passed' }); } catch { /* none readable */ }
  try {
    const { readExecutionLedger } = await import(pathToFileURL(path.join(HERE, '..', 'execution-ledger.mjs')).href);
    for (const r of (await readExecutionLedger(projectRoot, payload))?.receipts || []) if (r?.kind === 'verification' && r.command && r.exitStatusUnproven !== true) out.push({ ts: Number(r.ts) || 0, command: str(r.command), ok: r.success === true });
  } catch { /* none readable */ }
  return out;
}

// V5-05: lane for ONE assignment, from the existing router + contract map (no new classifier). Fail-open: null.
// failures = earlier dispatches of this goal that failed on the same target (host failure, or the check after them still fails); at orchestration.escalation.debugLoopThreshold the
// tier rises exactly one rung (cap smart) via the router's own computeEscalation, with the recorded reason.
async function assignmentLane(projectRoot, text, requestedModel, config, failures = 0, subagentType = '', check = '') {
  const l = await baseAssignmentLane(projectRoot, text, requestedModel, config, subagentType);
  if (!l || !failures) return l;
  try {
    const { computeEscalation } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'route-task.mjs')).href);
    const e = computeEscalation({ modelTier: l.tier, repeatCount: failures, config, targetFile: null });
    if (e && e.escalatedTier !== l.tier) return { ...l, tier: e.escalatedTier, escalatedFrom: l.tier, effort: e.escalatedTier === 'smart' ? 'high' : l.effort, reason: `escalated: ${e.escalationReason.replace(/ file=null$/, '')} failed=${failures}${check ? ` check=${check.replace(/\s+/g, ' ').slice(0, 40)}` : ''}${l.reason ? `; ${l.reason}` : ''}` };
  } catch { /* keep the base lane */ }
  return l;
}
// V5-03 #500: the fix-loop decision persisted on this session's route state (routeSummary.escalatedLane, set by
// applyFixLoopEscalation after a lane-deepening decision) reaches the real dispatch of the LOOPING work. Applied only
// when: the escalation stage is canary/default (shadow/off never change an action); the route state is this session's
// own committed record; the escalation lease is active (attempts left, TTL not passed); the dispatch's own base lane is
// the lane that escalated (lease.baseLane) — an unrelated dispatch (review, read-only, another lane) keeps its lane;
// the escalated lane is a known contract lane (never 'blocked'). The tier never drops. Fail-open: base lane.
const NEVER_DEEPEN = new Set(['review-release', 'informational']);
async function applyRouteEscalation(projectRoot, payload, config, l) {
  try {
    if (!l?.lane || NEVER_DEEPEN.has(l.lane)) return l;
    const { resolveRouteStage } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'route-resolver.mjs')).href);
    if (!['canary', 'default'].includes(resolveRouteStage(config, 'escalation'))) return l;
    const sessionId = payload?.session_id || payload?.sessionId;
    if (!sessionId) return l;
    const { readRouteState } = await import(pathToFileURL(path.join(HERE, '..', 'execution-ledger.mjs')).href);
    const state = await readRouteState(projectRoot, payload);
    if (!state || state.routePublicationIncomplete) return l;
    if (String(state.sessionId || state.session_id || '') !== String(sessionId)) return l;
    const rs = state.routeSummary || {};
    const lane = rs.escalatedLane;
    const lease = rs.escalationLease;
    const { isEscalationLeaseActive } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'fix-loop-escalation.mjs')).href);
    if (!isEscalationLeaseActive(lease)) return l;
    const baseLane = lease.baseLane || rs.executionMode;
    if (baseLane !== l.lane || (lease.toLane && lease.toLane !== lane)) return l;
    const { MODEL_TIER_BY_CONTRACT } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'execution-contracts.mjs')).href);
    const laneTier = typeof lane === 'string' ? MODEL_TIER_BY_CONTRACT[lane] : null;
    if (!laneTier || lane === l.lane) return l;
    const tier = (TIER_RANK[laneTier] || 0) > (TIER_RANK[l.tier] || 0) ? laneTier : l.tier;
    const why = String(rs.escalateReason || 'fix-loop: lane deepened');
    // escalatedFrom keeps its tier meaning; the lane change is named first in the (120-char) reason.
    return { ...l, lane, tier, ...(tier !== l.tier ? { escalatedFrom: l.tier } : {}), reason: `lane ${l.lane}->${lane} ${why}${l.reason ? `; ${l.reason}` : ''}` };
  } catch { return l; }
}
// V5-05 (144/363): deterministic text cues. An assignment whose own text says the target is ambiguous
// (or asks for an architecture/design decision) needs Tier 3 judgment; a defect that spans modules is
// concrete complexity evidence; both raise effort to High, only ambiguity also raises the tier. Narrow phrases only.
const AMBIGUITY_CUE_RE = /\b(?:ambiguous|ambiguity|underspecified|unclear\s+(?:which|what|whether|how|requirements?|scope)|not\s+(?:sure|clear)\s+(?:which|what|whether|how)|several\s+(?:possible\s+)?interpretations|read\s+(?:in\s+)?(?:more\s+than\s+one|two|several|different)\s+ways?|(?:which|plausible|possible|competing)\s+(?:readings?|interpretations?)|architecture\s+(?:decision|trade-?off|choice))\b/i;
// A brief that hands over a settled decision is not ambiguous, even when it quotes the text that was.
const SETTLED_CUE_RE = /\b(?:already\s+(?:decided|settled)|do\s+not\s+(?:reopen|re-open|revisit)|don'?t\s+(?:reopen|re-open|revisit))\b/i;
const DESIGN_DECISION_RE = /\b(?:decide|choose|recommend|weigh|judge)\b[^.\n]*\b(?:architecture|design|trade-?offs?)\b/i;
const CROSS_MODULE_CUE_RE = /\b(?:cross-?module|across\s+(?:\d+|two|three|several|multiple|many)?\s*modules|spans?\s+(?:\d+|two|three|several|multiple)\s+modules|between\s+(?:the\s+)?\w[\w./-]*\s+and\s+(?:the\s+)?\w[\w./-]*\s+modules)\b/i;
export function assignmentDepthCues(text) {
  const t = String(text || '');
  return { ambiguity: AMBIGUITY_CUE_RE.test(t) && !SETTLED_CUE_RE.test(t), crossModule: CROSS_MODULE_CUE_RE.test(t) };
}
const WRITE_LANES = new Set(['tiny-fix', 'local-fix', 'local-build', 'shared-edit']);
// The role bounds the lane: a reviewer reviews, an implementer builds or fixes, a debugger looks for a cause, a
// small-chores worker does chores and the
// read-only explorer never writes, whatever error, fix or build words the brief quotes. Only the lane moves; risk and
// depth still set tier and effort.
// Codex has no agent field: its dispatch note opens with the role ("feature-implementer: Fix add()").
function namedRole(text) { return /^\s*(code-reviewer|feature-implementer|bug-debugger|ukit-small-task-maintainer|Explore)\s*:/.exec(text)?.[1] || ''; }
function roleLane(subagentType, mode, text) {
  if (subagentType === 'code-reviewer') return 'review-release';
  if (subagentType === 'feature-implementer' && ['find-cause', 'local-fix', 'informational'].includes(mode)) {
    // Failure words alone ("the run fails while siblings are absent") make a fix only when the router already read one.
    const fix = mode === 'local-fix' ? /\b(?:fix(?:es|ed|ing)?|repair\w*|bugs?|fails|failing|failed|broken|regressions?)\b/i : /\b(?:fix(?:es|ed|ing)?|repair\w*|bugs?)\b/i;
    return fix.test(text) ? 'local-fix' : 'local-build';
  }
  if (subagentType === 'bug-debugger' && mode === 'informational') return 'find-cause';
  // "Audit which entries are done" sent to the small-chores worker is a chore, not a code review or a root-cause hunt.
  if (subagentType === 'ukit-small-task-maintainer' && ['review-release', 'find-cause'].includes(mode)) return isReadOnlyBrief(text) ? 'informational' : 'tiny-fix';
  if (subagentType === 'Explore' && WRITE_LANES.has(mode)) return 'map-impact';
  return mode;
}
// "Do not diagnose bugs" excludes that work; the words name what the worker leaves alone, not what it is for.
const NOT_DIAGNOSE_RE = /\b(?:do\s+not|don['’]t|never|without)\s+(?:diagnos\w*|debug\w*|troubleshoot\w*|investigat\w*)\b[^.;:\n]*/gi;
// Where the project lies says nothing about the work: a checkout under /work/build or a worktree named fix-login is no build or fix order.
// Paths inside the project keep their relative part; other machine directories (no file extension)
// are left out. A URL path such as /api/auth/login is not a machine directory and stays.
const ABS_DIR_RE = /(^|[\s`'"(=:])(?:[A-Za-z]:[\\/]|\/(?:Users|home|Volumes|tmp|private|var|opt|srv|mnt|media|root|workspaces?)\/)[^\s`'"()<>,;]*/g;
function withoutLocation(text, projectRoot) {
  const roots = [projectRoot]; try { roots.push(fs.realpathSync(projectRoot)); } catch { /* keep the given one */ }
  let s = text; for (const r of roots) if (r && r.length > 1) s = s.split(`${r}/`).join('').split(`${r}\\`).join('');
  return s.replace(ABS_DIR_RE, (m, lead) => (/\.[A-Za-z][A-Za-z0-9]{0,9}(?::\d+)?[.:]?$/.test(m) ? m : lead));
}
// A PLAIN git-sync chore: every word of the brief is git-sync vocabulary (add/stage/commit/push/pull/fetch/sync/upload, a
// branch/remote/tag name, filler). Quoted strings and a "message ..." clause are commit text and are not judged. Any other word
// (fix, edit, release, publish, force, reset, amend, ...) keeps the normal lane: this only lowers the tier of a pure chore.
const GIT_CHORE_VERB_RE = /\b(?:commit|push|pull|fetch|sync|upload|stage)\b/;
const GIT_CHORE_BAN_RE = /\b(?:force|reset|hard|amend|rewrite|publish|release|npm|deploy|bump|squash|delete|remove|revert|cherry|filter)\b|--force|--hard|--delete|--mirror|\s-[fdn]\b|\s\+\w|(?:^|\s):[^\s]/;
const GIT_CHORE_WORDS = new Set('git a an the all any current latest local staged unstaged pending my our changes work files everything and then to from on onto of with clear short descriptive commit message push pull fetch sync stage add upload origin upstream remote main master branch tag tags it them please in repo repository github up also after this that just once done now rebase'.split(' '));
// The dispatch text is "<description>\n<prompt>": the free-form description is only checked for edit/risk words, the prompt is checked in full.
const GIT_CHORE_EDIT_RE = /\b(?:fix\w*|edit\w*|implement\w*|refactor\w*|chang\w*|updat\w*|writ\w*|creat\w*|build\w*|debug\w*|resolv\w*|test\w*|repair\w*|migrat\w*|install\w*)\b/;
function plainGitWords(raw) {
  const low = str(raw).toLowerCase();
  // Judge the ban before the message clause is dropped: an unpunctuated "message wip force push" must not hide "force".
  if (GIT_CHORE_BAN_RE.test(low.replace(/(["'`]).*?\1/g, ' '))) return null;
  const t = low.replace(/(["'`]).*?\1/g, ' ').replace(/\bmessage\b[^,;.\n]*?(?=,|;|\.|\n|\band\b|\bthen\b|$)/g, ' message ');
  if (t.length > 400 || GIT_CHORE_BAN_RE.test(t)) return null;
  return t;
}
const DESTRUCTIVE_GIT_RE = /\bforce[- ]push|--force|\breset\s+--hard|\bpush\s+-f\b|\bamend\b|\bfilter-branch\b|--delete|\bbranch\s+-d\b|\bpush\b[^\n]*\s-d\b|\bpush\b[^\n]*\s:[^\s]|--no-verify|\bcommit\b[^\n]*\s-n\b|\brebase\b[^\n]*\s-i\b/i;
export function isPlainGitChore(text) {
  const whole = str(text); const nl = whole.indexOf('\n');
  const strict = (raw) => { const t = plainGitWords(raw); return t !== null && GIT_CHORE_VERB_RE.test(t) && t.split(/[\s,;:.!?]+/).filter(Boolean).every((w) => GIT_CHORE_WORDS.has(w) || /^-[amu]$|^--all$/.test(w)); };
  if (strict(whole)) return true;
  if (nl < 0) return false;
  const head = plainGitWords(whole.slice(0, nl));
  return head !== null && !GIT_CHORE_EDIT_RE.test(head) && strict(whole.slice(nl + 1));
}
// LIGHT tasks (owner goal: little-thinking work goes to Haiku, implementation to Sonnet). A strict WHITELIST that fails closed: a
// code-tier task must never land on lite, a light task landing on code is fine. The WHOLE text (description and every prompt line)
// must carry no action/edit/diagnosis/judgment word, no risky target and no destructive git, and the prompt must be ONE sentence
// matching an anchored light pattern (read/report verb + narrow object grammar, run-and-report of a fixed script name, or a
// mechanical single-spot edit), optionally followed by trivial "Report back." lines. Returns 'informational' | 'tiny-fix' | ''.
const LIGHT_HEAVY_RE = /\b(?:implement\w*|fix\w*|correct\w*|chang(?:e|es|ed|ing)|revert\w*|undo\w*|prun\w*|consolidat\w*|strip\w*|skip\w*|merg\w*|put|replac\w*|delet\w*|remov\w*|renam\w*|refactor\w*|rewr\w*|writ\w*|edit\w*|publish\w*|releas\w*|tag\w*|deploy\w*|migrat\w*|seed\w*|reset\w*|drop\w*|why|caus\w*|debug\w*|diagnos\w*|investigat\w*|analy[sz]\w*|explain\w*|tell|decid\w*|decision|review\w*|verdict|design\w*|mak(?:e|es|ing)|pass(?:es|ing)?|handl\w*|add\w*|updat\w*|set(?:s|ting)?|creat\w*|patch\w*|repair\w*|resolv\w*|commit\w*|push\w*|install\w*|approv\w*|recommend\w*|judg\w*|compar\w*|optimi[sz]\w*|root|wire\w*|append\w*|prepend\w*|insert\w*|mov\w*|copy|extract\w*|clean\w*|purg\w*|trim\w*|truncat\w*|wip\w*|erase\w*|discard\w*|clear\w*|overwrit\w*|modif\w*|alter\w*|adjust\w*|tweak\w*|rework\w*|upgrad\w*|downgrad\w*|convert\w*|generat\w*|apply|applied|enabl\w*|disabl\w*|toggl\w*|ignor\w*|exclud\w*|accordingly|instead|should|must|need\w*|kill\w*|stop\w*|restart\w*|launch\w*|execut\w*|stash\w*|rebas\w*|checkout|stream\w*|build\w*\s+(?:a|an|the)\b|then|so|because|if|unless|otherwise|while|until|after|before)\b/i;
const LIGHT_RISK_RE = /\bgit\b|\bprod(?:uction)?\b|\bstaging\b|(?:^|[\s/`'"])\.env\b|\b(?:secrets?|credentials?|passwords?|tokens?|api[- ]?keys?|database|db|sudo|rm|curl|wget|ssh|docker|kubectl|terraform|chmod|chown|kill|truncate|unlink)\b|--force|--hard|\s-rf?\b/i;
// Phrases whose action word is the whole point of a light edit; masked before the heavy-word check (their own pattern then decides).
const LIGHT_MASK_RES = [
  /\bfix\s+(?:the\s+)?(?:typos?|spelling(?:\s+mistakes?)?)\b/gi,
  /\b(?:change|rename)\s+(?:the\s+)?(?:[\w-]+\s+)?(?:label|text|caption|wording)\b/gi,
  /\b(?:bump|update|change|set)\s+the\s+version\b/gi,
  /\badd\s+an?\s+(?:changelog|worklog)\s+(?:entry|note)\b/gi,
  /\b(?:update|append\s+to|add\s+to)\s+(?:the\s+)?(?:docs\/)?(?:worklog|changelog|status)(?:\.md)?\s+with\b/gi,
  /\bof\s+(?:today['’]s|the|this)\s+(?:changes|work|session)\b/gi,
];
const LF = String.raw`[\w@./-]+\.[A-Za-z][A-Za-z0-9]{0,5}`;
const LD = String.raw`[\w@.-]+(?:/[\w@.-]*)+`;
const LPATH = `(?:${LF}|${LD})`;
const LQ = String.raw`(?:'[^'\n]{1,60}'|"[^"\n]{1,60}")`;
const LVER = String.raw`\d+\.\d+\.\d+`;
const LREADW = String.raw`(?:files?|tests?|TODOs?|FIXMEs?|comments?|callers?|usages?|references?|definitions?|errors?|warnings?|failures?|output|lines?|README(?:\.md)?|docs?|logs?|scripts?|directories|folders|imports?|exports?|results?|names?)`;
const LNP = String.raw`(?:(?:the|all|any|my|this|its|their|each|last|first|\d+)\s+)*(?:[a-z][\w-]*\s+){0,2}?${LREADW}`;
const LITEM = `(?:${LNP}|${LPATH}|${LQ})`;
const LLIST = String.raw`${LITEM}(?:(?:,\s*|,?\s+and\s+)${LITEM})*`;
const LPLACE = String.raw`(?:the\s+)?(?:repo(?:sitory)?|project|workspace|${LPATH})`;
const LREPORT = String.raw`(?:,?\s+and\s+(?:report|list|summari[sz]e|show|count|paste)(?:\s+(?:the|any|all|each|its|their))?(?:\s+(?:output|results?|errors?|failures|warnings?|file:line|files?|lines?|names?|callers|usages|matches))?)?`;
const LTAILN = String.raw`(?:\s+in\s+\d+\s+(?:bullets?|lines?|sentences?))?`;
const LRUN_SCRIPT = String.raw`(?:yarn|npm|pnpm)(?:\s+run)?\s+(?:lint|format|test|tests|typecheck|build)`;
const LRUN_REPORT = String.raw`\s+and\s+(?:report|paste|show|summari[sz]e)(?:\s+(?:the|any|all))?(?:\s+(?:output|results?|errors?|failures|warnings?|file:line))?`;
const LIGHT_READ_RES = [
  new RegExp(String.raw`^(?:please\s+)?(?:summari[sz]e|list|read|show|count|locate|find|collect|gather|grep|inventory|report)\s+${LLIST}(?:\s+(?:in|under|of|from)\s+${LPLACE})?${LTAILN}${LREPORT}$`, 'i'),
  new RegExp(String.raw`^(?:please\s+)?(?:search|grep)\s+(?:${LPLACE}\s+)?for\s+${LLIST}(?:\s+(?:in|under|of|from)\s+${LPLACE})?${LTAILN}${LREPORT}$`, 'i'),
  new RegExp(String.raw`^(?:please\s+)?find\s+where\s+[\w.$]+\s+is\s+(?:defined|used|called|declared|imported)(?:\s+(?:in|under)\s+${LPLACE})?${LREPORT}$`, 'i'),
  /^(?:please\s+)?check\s+the\s+status\s+of\s+(?:CI|the\s+(?:build|pipeline))(?:,?\s+and\s+report(?:\s+the\s+(?:status|result))?)?$/i,
  new RegExp(String.raw`^(?:please\s+)?run\s+${LRUN_SCRIPT}${LRUN_REPORT}$`, 'i'),
  new RegExp(String.raw`^(?:please\s+)?run\s+eslint\s+on\s+${LF}${LRUN_REPORT}$`, 'i'),
];
const LIGHT_EDIT_RES = [
  new RegExp(String.raw`^fix\s+(?:the\s+)?(?:typos?|spelling(?:\s+mistakes?)?)(?:\s+${LQ}(?:\s+to\s+${LQ})?)?\s+in\s+${LF}$`, 'i'),
  new RegExp(String.raw`^(?:change|rename)\s+the\s+(?:[\w-]+\s+)?(?:label|text|caption|wording)(?:\s+(?:text|label))?(?:\s+${LQ})?(?:\s+from\s+(?:${LQ}|\w+))?\s+to\s+(?:${LQ}|\w+)(?:\s+in\s+${LF})?$`, 'i'),
  new RegExp(String.raw`^(?:bump|update|change|set)\s+the\s+version(?:\s+number)?(?:\s+in\s+${LF})?(?:\s+from\s+${LVER})?\s+to\s+${LVER}(?:\s+in\s+${LF})?$`, 'i'),
  /^add\s+an?\s+(?:CHANGELOG|WORKLOG)\s+(?:entry|note)(?:\s+for\s+(?:the\s+)?(?:new\s+)?(?:--?[\w-]+|[\w-]+)(?:\s+(?:flag|option|command|feature|release))?)?$/i,
  /^(?:update|append\s+to|add\s+to)\s+(?:the\s+)?(?:docs\/)?(?:WORKLOG|CHANGELOG|STATUS)(?:\.md)?\s+with\s+an?\s+(?:summary|note|list)\s+of\s+(?:today['’]s|the|this)\s+(?:changes|work|session)$/i,
  new RegExp(String.raw`^run\s+prettier\s+on\s+${LF}$`, 'i'),
];
const LIGHT_TRIVIAL_RE = /^(?:please\s+)?(?:report\s+back|thanks?|thank\s+you)[.!]?$/i;
// Edit/action verbs only (no diagnosis/judgment words): a router-"informational" brief that is not explicitly read-only and carries one
// of these may be an edit the router misread, so it stays on the code tier instead of lite (fail closed).
const LIGHT_EDIT_VERB_RE = /\b(?:implement\w*|fix\w*|correct\w*|chang(?:e|es|ed|ing)|revert\w*|undo\w*|prun\w*|consolidat\w*|strip\w*|skip\w*|merg\w*|put|replac\w*|delet\w*|remov\w*|renam\w*|refactor\w*|rewr\w*|writ\w*|edit\w*|publish\w*|releas\w*|deploy\w*|migrat\w*|seed\w*|reset\w*|drop\w*|handl\w*|add|adds|added|adding|updat\w*|set|sets|setting|creat\w*|patch\w*|repair\w*|resolv\w*|commit\w*|push\w*|install\w*|wire\w*|append\w*|insert\w*|mov(?:e|es|ed|ing)|copy|extract\w*|clean\w*|purg\w*|trim\w*|truncat\w*|erase\w*|discard\w*|clear\w*|overwrit\w*|modif\w*|alter\w*|adjust\w*|tweak\w*|rework\w*|upgrad\w*|convert\w*|generat\w*|appl(?:y|ied|ies)|enabl\w*|disabl\w*|ignor\w*|exclud\w*|kill\w*|restart\w*|launch\w*|stash\w*|rebas\w*|inlin\w*|optimi[sz]\w*|mak(?:e|es|ing)|bump\w*|tag|tagged|stream\w*)\b/i;
export function editVerbIn(text) { return LIGHT_EDIT_VERB_RE.test(str(text).replace(/(["'`])[^\n]*?\1/g, ' ')); }
export function lightTaskLane(text) {
  const whole = str(text); const nl = whole.indexOf('\n');
  const desc = nl < 0 ? '' : whole.slice(0, nl);
  const lines = (nl < 0 ? whole : whole.slice(nl + 1)).split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 3 || whole.length > 600) return '';
  // Judge the whole text: description and every prompt line, with quoted strings (data) and the allowed edit phrases masked.
  let judged = `${desc}\n${lines.join('\n')}`.replace(/(["'`])[^\n]*?\1/g, ' ');
  for (const re of LIGHT_MASK_RES) judged = judged.replace(re, ' ');
  if (LIGHT_HEAVY_RE.test(judged) || LIGHT_RISK_RE.test(whole) || DESTRUCTIVE_GIT_RE.test(whole)) return '';
  if (lines.slice(1).some((l) => !LIGHT_TRIVIAL_RE.test(l))) return '';
  const main = lines[0].replace(/[.!]$/, '');
  if (main.length > 300) return '';
  if (LIGHT_READ_RES.some((re) => re.test(main))) return 'informational';
  if (LIGHT_EDIT_RES.some((re) => re.test(main))) return 'tiny-fix';
  return '';
}
// Deep-thinking / high-focus work stays on Opus (owner rule: unsure between code and smart -> smart). Narrow, named cues;
// a plain "fix the crash in src/x.js and add a test" or "make the failing test pass" carries none of them.
// Shared by the `investigation` cue and the ban-list guard (LIVE_DX) so they cannot drift: a diagnosis verb plus a named problem.
const DX_VERB = String.raw`investigat\w*|diagnos\w*|analy[sz]\w*|debug\w*|troubleshoot\w*|điều\s+tra|dieu\s+tra`;
const DX_NOUN = String.raw`crash\w*|errors?|bugs?|failures?|fail(?:s|ing)|leaks?|slow\w*|hang\w*|time-?outs?|50[0-9]s?|regressions?|flaky|outages?|lỗi|sự\s+cố|treo|chậm`;
const DX_L = String.raw`(?<![\p{L}\p{N}_])`; const DX_R = String.raw`(?![\p{L}\p{N}_])`;
const WEAK_CUE_PROBLEM_RE = new RegExp(String.raw`${DX_L}(?:${DX_NOUN}|wrong|broken|incorrect|racy|hỏng|sai)${DX_R}`, 'iu');
const DEEP_CUES = [
  ['root cause', /(?<!\b(?:confirmed|known|identified|diagnosed|established)\s+)\broot[- ]?cause\b|\bwhy\s+(?:does|do|did|is|are|was|were|would|keeps?|won['’]?t|doesn['’]?t|isn['’]?t)\b/i],
  ['concurrency', /\b(?:intermittent\w*|flak(?:y|iness)|race\s+conditions?|data\s+races?|deadlocks?|livelocks?|concurren(?:t|cy)|thread[- ]safe\w*)\b/i],
  ['memory/performance', /\b(?:memory\s+leaks?|leak(?:s|ing)?\s+memory|memory\s+(?:usage\s+)?(?:keeps?\s+)?grow\w*|performance\s+(?:regression|degradation)|(?:slowdown|regression)\s+in\s+performance)\b/i],
  ['data integrity', /\bdata\s+(?:corruption|loss)\b|\bcorrupt(?:s|ed|ion)\b/i],
  ['architecture', /\b(?:architecture|architectural|trade-?offs?|strategy|design\s+(?:the|a|an)\b|plan\s+the\s+(?:approach|rollout|migration)|plan\s+(?:a|the)\s+\w+\s+migration)/i],
  ['security', /\b(?:security\s+(?:analysis|audit|review|assessment)|threat\s+model\w*|vulnerabilit\w*)\b/i],
  ['migration design', /\bmigration\s+(?:design|plan|strategy)\b|\bplan\b[^.\n]*\bmigration\b/i],
  // Judgment / open-ended diagnosis (owner rule: unsure between code and smart -> smart). Word-bounded; edit briefs rarely carry these.
  ['evaluation', /\b(?:evaluat(?:e|es|ing|ion)|assess\w*|propos(?:e|es|ing)|weigh(?:\s+(?:up|in))?|should\s+(?:we|i)|best\s+(?:way|approach|practice)|better\s+(?:for|than)|pick\s+the\s+best|fits?\s+best|compare\b[^.\n]*\bpick\s+one|or\s+\w+\s+(?:is\s+)?better|how\s+(?:should|would|do)\s+(?:we|i)\s+(?:structure|design|architect|organi[sz]e|shard|model|split))\b/i],
  ['diagnosis', /\b(?:bottlenecks?|slow(?:ness|er|down)?|mismatch(?:es|ed)?(?!\w*\()|intermittent\w*|sometimes(?!-)|occasional(?:ly)?|randomly|at\s+random|random\s+(?:failures?|errors?|crash\w*|logouts?)|what(?:['’]s|\s+is|\s+was)\s+(?:causing|behind|going\s+on)|figure\s+out\s+(?:what|why)|work\s+out\s+why|understand\s+why|no\s+idea\s+why|keeps?\s+coming\s+back|root\s+of|(?:find|track\s+down)\s+the\s+source|source\s+of\s+the\s+(?:bug|error|problem|issue|failure|leak|slowness|crash)|off\s+by\s+(?:a\s+few|\d+)|don['’]t\s+add\s+up|(?:requests?|queries|calls?|jobs?)\s+time\s+out|hangs?|think\s+through|tell\s+me\s+why)\b|^\s*(?:debug|diagnose|troubleshoot)\b/im],
  // Open-ended "investigate / look into / find out" is deep only when it names a problem ("investigate how X is used" stays routine).
  ['investigation', new RegExp(String.raw`(?=[^]*${DX_L}(?:${DX_NOUN}|why|wrong|broken|hỏng)${DX_R})[^]*${DX_L}(?:${DX_VERB}|look\s+into|find\s+out|figure\s+out)${DX_R}`, 'iu')],
  // JS \b is ASCII-only, so Vietnamese uses explicit letter lookarounds.
  ['vi', /(?<![\p{L}\p{N}_])(?:nguyên\s+nhân|tại\s+sao|vì\s+sao|thiết\s+kế|kiến\s+trúc|ngẫu\s+nhiên|thỉnh\s+thoảng|đôi\s+khi|chậm|đánh\s+giá|có\s+nên|(?:lập\s+)?kế\s+hoạch|nguyen\s+nhan|tai\s+sao|vi\s+sao|thiet\s+ke|kien\s+truc|ngau\s+nhien|danh\s+gia|co\s+nen|(?:lap\s+)?ke\s+hoach)(?![\p{L}\p{N}_])/iu],
  // Weak cues last: a bare "why" / "whether" ("one line why", "check whether X holds") is a read in an explicit read-only brief; only that brief may ignore them (see baseAssignmentLane).
  ['why', /\bwhy\b/i],
  ['whether', /\bwhether\b/i],
];
// A ban is not a cue: "Do not change files, run tests, or propose fixes." carries no deep work.
// A later list item that investigates a named problem ("or investigate the crash") is a live instruction, not part of the ban; "fixes" is not a problem noun.
const LIVE_DX = String.raw`(?!(?:${DX_VERB})\s+(?:\w+\s+){0,3}?${DX_L}(?:${DX_NOUN})${DX_R})`;
const BAN_VERB = String.raw`(?:change|touch|edit|modify|write|run|delete|remove|fix|implement|propos\w*|evaluat\w*|assess\w*|investigat\w*|diagnos\w*|debug\w*|troubleshoot\w*|design\w*|analy[sz]e|decide|make)\b`;
// A ban item never reaches a diagnosis object (why / what's causing / root cause): that part is a real instruction and keeps its cue.
const BAN_ITEM = String.raw`(?:(?!(?<![\p{L}\p{N}_])(?:why|what['’]?s\s+causing|root\s+cause|vì\s+sao|tại\s+sao|nguyên\s+nhân)(?![\p{L}\p{N}_]))[^.;:,\n—–])*?(?=\s+(?:but|just|instead|yet|then|and|rather)\b|\s-\s|[.;:,\n—–]|$)`;
// The span ends at a comma/dash/colon or a turn word (but, just, instead...), but a list of banned verbs closed by or/nor ("change files, run tests, or propose fixes") stays one ban; a comma clause without it ends the ban.
const NEGATED_DEEP_RE = new RegExp(String.raw`\b(?:do\s+not|don['’]t|never|without)\s+${BAN_VERB}${BAN_ITEM}(?:(?:,\s*${LIVE_DX}${BAN_VERB}${BAN_ITEM})*,?\s*(?:or|nor)\s+${LIVE_DX}${BAN_VERB}${BAN_ITEM})?`, 'giu');
export function deepThinkingCue(text) {
  const t = str(text).replace(NOT_DIAGNOSE_RE, ' ').replace(NEGATED_DEEP_RE, ' ');
  const hit = DEEP_CUES.find(([, re]) => re.test(t));
  return hit ? hit[0] : '';
}
async function baseAssignmentLane(projectRoot, text, requestedModel, config, subagentType = '') {
  try {
    if (!text) return null;
    const { routeTask } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'route-task.mjs')).href);
    const { resolveModelTier } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'execution-contracts.mjs')).href);
    const { classifyModelTier } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'tier-lane.mjs')).href);
    const cache = { read: () => null, write: () => false };
    const r = await routeTask({ rootDir: projectRoot, promptText: withoutLocation(text, projectRoot).replace(NOT_DIAGNOSE_RE, ' ').slice(0, 1500), modeOnly: true }, { deadlineMs: 1200, cache });
    if (!r?.routeSummary?.executionMode) return null;
    const mode = roleLane(subagentType, r.routeSummary.executionMode, text);
    // The router omits riskFloor on degraded paths (no index yet) — derive it from the same rule on this text.
    // A read-only brief is judged without its own ban: "do not delete any file" is not a destructive action.
    const banned = isReadOnlyBrief(text);
    let riskFloor = banned ? null : r?.routeSummary?.riskFloor;
    if (!riskFloor) {
      const { deriveRiskFloor, resolveRouteStage } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'route-resolver.mjs')).href);
      // Same inputs the full router passes when a risk stage is on (it then supplies the active skill ids).
      const stageOn = ['rigor', 'fastPath', 'escalation'].some((k) => resolveRouteStage(config, k) !== 'off');
      riskFloor = deriveRiskFloor({ promptText: (banned ? withoutWriteBan(text) : text).slice(0, 1500), executionMode: mode, ...(stageOn ? { activeSkillIds: r.routeSummary.activeSkillIds || [] } : {}) });
    }
    const requestedTier = classifyModelTier(requestedModel, config);
    // Assignment policy (V5-05): bounded reads/evidence → lite; high-risk floor (security, schema, shared impact)
    // → smart + High effort with the risk codes as the reason; everything else follows the contract map.
    // Only text-borne risk escalates; `shared-impact` alone follows from the mode and stays on the contract tier.
    const textRisk = (riskFloor?.codes || []).filter((c) => c !== 'shared-impact');
    if (riskFloor?.floor === 'high-risk' && textRisk.length) {
      return { lane: mode, tier: 'smart', effort: 'high', reason: `high-risk: ${textRisk.join(',')}`, requestedTier };
    }
    // Deep thinking / high focus stays on Opus; when unsure whether work is routine, it is not.
    let deep = deepThinkingCue(text);
    // A read-only audit may ask "why/whether" without a diagnosis; a named failure or problem keeps it deep. Never lite either way.
    // The role lane survives the ban unless it writes: a debugger keeps find-cause, a write lane becomes a read (same rule as below).
    if ((deep === 'whether' || deep === 'why') && banned && !WEAK_CUE_PROBLEM_RE.test(text)) {
      return { lane: WRITE_LANES.has(mode) ? 'informational' : mode, tier: 'code', effort: 'medium', reason: 'read-only: weak deep cue', requestedTier };
    }
    if (deep) return { lane: mode, tier: 'smart', effort: 'high', reason: `deep: ${deep}`, requestedTier };
    // A plain git-sync chore (after the risk check, which keeps precedence) is a lite chore, not a code lane.
    if (isPlainGitChore(text)) return { lane: 'tiny-fix', tier: 'lite', effort: 'low', reason: 'git chore', requestedTier };
    // A light read/report or mechanical single-spot edit is a lite chore (after the risk check, which keeps precedence).
    if (!subagentType || subagentType === 'general-purpose') {
      const light = lightTaskLane(text);
      if (light) return { lane: light, tier: 'lite', effort: light === 'tiny-fix' ? 'medium' : 'low', reason: 'light task', requestedTier };
    }
    // A destructive git order (force push, reset --hard, amend) is never a light read, whatever the router made of its wording.
    if (mode === 'informational' && !banned && DESTRUCTIVE_GIT_RE.test(text)) return { lane: 'shared-edit', tier: 'code', effort: 'medium', reason: 'destructive git', requestedTier };
    // A design decision is judgment even when nothing is edited: it is not a light read.
    if (mode === 'informational' && DESIGN_DECISION_RE.test(text)) return { lane: mode, tier: 'smart', effort: 'high', reason: 'design decision', requestedTier };
    const cues = assignmentDepthCues(text);
    // A brief that forbids every write is a read, whatever build or fix words it quotes; a real ambiguity keeps its depth.
    // A router-informational brief that is not explicitly read-only but carries an edit verb may be a misread edit: code, never lite.
    // Fail closed: lite only for an explicit read-only brief (a light task returned above); any other informational brief is code.
    if (mode === 'informational' && !banned) return { lane: 'local-fix', tier: 'code', effort: 'medium', reason: 'not provably read-only', requestedTier };
    if (mode === 'informational' || (banned && !cues.ambiguity && WRITE_LANES.has(mode))) return { lane: 'informational', tier: 'lite', effort: 'medium', reason: 'read-only', requestedTier };
    const { tier: baseTier, effort } = resolveModelTier({ executionMode: mode, riskFloor, complexityEvidence: cues.crossModule });
    if (!baseTier) return null;
    const tier = cues.ambiguity || cues.crossModule ? 'smart' : baseTier;
    // Uncertain evidence is a stated reason for High, like risk and complexity.
    const why = [cues.ambiguity ? 'ambiguity' : '', cues.crossModule ? 'cross-module' : ''].filter(Boolean).join(',');
    return { lane: mode, tier, effort: cues.ambiguity || cues.crossModule ? 'high' : effort, ...(why ? { reason: `depth: ${why}` } : {}), requestedTier };
  } catch { return null; }
}

// V5-02/04/05: an agent dispatch activates (or joins) the session's main-task goal, is counted against the
// concurrent-subagent cap, and records its own lane. Returns {ok, ..., verdict?} where verdict is a PreToolUse
// {deny reason | advisory} the hook may emit; a result/notification ends the dispatch.
// Claude Code acks an asynchronously launched agent with {isAsync:true,status:'async_launched'} (or the text
// "Async agent launched"); that ack is a launch, not a result, so it must not free the slot.
function isAsyncLaunch(r) {
  if (!r) return false;
  if (typeof r === 'object' && !Array.isArray(r) && (r.isAsync === true || r.status === 'async_launched')) return true;
  const text = typeof r === 'string' ? r : Array.isArray(r) ? r.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('\n') : typeof r?.content === 'string' ? r.content : Array.isArray(r?.content) ? r.content.map((x) => x?.text || '').join('\n') : '';
  return /^\s*Async agent launched/.test(text);
}

// V5-01 (145/146): bounded excerpts of the task's requirements (exact text + source span), never the whole master,
// and the supported resolver for additional context. Live requirements only; at most 6 x 300 chars.
export function taskExcerpts(graph, task) {
  // V5-01 (168/172): a steered task carries the steering requirements of its revision log too, so a worker launched
  // at the current revision sees the effective requirement text, not only the pre-steering original.
  const steerIds = (task?.revisionLog || []).flatMap((e) => (Array.isArray(e?.reqIds) ? e.reqIds : []));
  const ids = [...new Set([...(task?.reqIds || []), ...steerIds])];
  const reqs = ids.map((id) => graph.state.reqs[id]).filter((r) => r && r.status !== 'superseded' && r.status !== 'cancelled').slice(0, 6);
  if (!reqs.length) return '';
  const lines = reqs.map((r) => `- ${r.id} (${r.promptId}${r.span && r.span.promptId === r.promptId ? ` ${r.span.start}-${r.span.end}` : ''}): ${String(r.text).replace(/\s+/g, ' ').slice(0, 300)}`);
  return `[mission] ${task.id} r${taskRevision(task)} applicable requirement excerpts (exact source text):\n${lines.join('\n')}\nMore context: \`ukit mission detail <R-n|P-n>\`; the full original stays in the mission journal.`;
}

// V5-20 (123): the English working representation of the task's requirements. When the owner prompt a requirement came from
// has a stored normalization, the English lines paired with the source block that covers the requirement span are carried
// next to the exact original excerpt. Nothing is added for an English prompt (no representation exists) or an unpaired block.
export function englishExcerpts(projectRoot, missionId, graph, task) {
  try {
    const reqs = (task?.reqIds || []).map((id) => graph.state.reqs[id]).filter((r) => r && r.status !== 'superseded' && r.status !== 'cancelled' && r.span && r.span.promptId === r.promptId).slice(0, 6);
    const lines = [];
    for (const r of reqs) {
      const p = getPrompt(projectRoot, missionId, r.promptId);
      const rec = p && p.lang === 'vi' ? getNormalized(projectRoot, missionId, p.textSha256) : null;
      const m = rec?.mapping?.find((x) => x.en && x.srcSpan && x.srcSpan.start <= r.span.start && r.span.end <= x.srcSpan.end);
      if (!m) continue;
      const en = String(rec.english).replace(/\r\n?/g, '\n').split('\n').slice(m.en[0] - 1, m.en[1]).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!en) continue;
      lines.push(`- ${r.id} (${r.promptId} English): ${en}`);
      // V5-20 fidelity: a block whose English lost an exact literal or a force marker (negation, mandatory, condition,
      // optional) is not served as equivalent — the worker is told what was lost and that the original excerpt wins.
      const lost = [m.missing?.length ? `literal(s) ${m.missing.slice(0, 6).join(', ')}` : '', m.forceLost?.length ? `force ${m.forceLost.join(', ')}` : ''].filter(Boolean);
      if (lost.length) lines.push(`  ! ${r.id} English view lost ${lost.join('; ')} — the original excerpt above wins`);
    }
    return lines.length ? `[language] ${task.id} English working representation of the same requirement(s):\n${lines.join('\n')}` : '';
  } catch { return ''; }
}

// `sessionKey` keeps the advisory to the dispatching owner task's own prompts when other tasks share the mission.
export function englishBriefAdvisory(projectRoot, missionId, sessionKey = null) {
  // A bare "go on" carries no requirement: a session that only continued the task is sent to the task's own prompts.
  const all = listPrompts(projectRoot, missionId, { origin: 'user' }).filter((p) => p.lang === 'vi' && !isBareGoOn(p.text));
  const own = all.filter((p) => sessionKey == null || !p.sessionKey || p.sessionKey === sessionKey);
  const vi = (own.length || listPrompts(projectRoot, missionId, { origin: 'user' }).some((p) => p.sessionKey === sessionKey && !isBareGoOn(p.text)) ? own : all).slice(-3);
  const cached = vi.filter((p) => getNormalized(projectRoot, missionId, p.textSha256));
  const base = '[language] This subagent brief is Vietnamese; write assignment briefs in English (final owner report stays Vietnamese).';
  if (cached.length) return `${base} Use the cached English representation of ${cached.map((p) => p.promptId).join(', ')}: ${cached.map((p) => path.join(missionDir(projectRoot, missionId), 'normalized', `${p.textSha256}.json`)).join(', ')} (field "english").`;
  if (vi.length) return `${base} No English note is stored for ${vi.at(-1).promptId}: read the original Vietnamese requirement directly (do not translate it first) and brief from it in English.`;
  return base;
}

// Text of a failed dispatch result (host error field / tool response) for capacity classification.
function failureText(payload, r, max = 4000) {
  const parts = [payload?.error, payload?.error_message, typeof r === 'string' ? r : null, r?.error, r?.message, r?.result];
  if (Array.isArray(r?.content)) for (const c of r.content) parts.push(c?.text);
  else if (typeof r?.content === 'string') parts.push(r.content);
  return parts.filter((x) => typeof x === 'string').join('\n').slice(0, max);
}

// V5-02 #082/#102: the host's native Goal state is read before the goal is attached (lazily: only on activation).
// Claude: the session transcript; omp: unobservable (recorded as such); Codex: the CLI pre-probes the app-server and
// passes the adapter state as `ukit_native_goal` (no hook process can query it without a thread id).
function nativeGoalProbe(engine, payload) {
  if (engine === 'claude') {
    const t = payload?.transcript_path ?? payload?.transcriptPath;
    return () => toNativeSupport(readClaudeNativeGoal(t));
  }
  if (engine === 'omp') return () => toNativeSupport(ompNativeGoal());
  const pre = payload?.ukit_native_goal;
  return pre && typeof pre === 'object' && pre.host === 'codex' ? () => toNativeSupport(pre) : null;
}

// Claude Code writes its version on each transcript line; the hook payload has none. Only a top-level `version` of a parsed line
// counts, never text a tool printed. Unreadable -> '' (the caller then treats the host as unverified).
export function claudeHostVersion(payload) {
  const file = payload?.transcript_path ?? payload?.transcriptPath;
  if (typeof file !== 'string' || !file) return '';
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, 256 * 1024));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    for (const line of buf.toString('utf8').split('\n').reverse()) {
      if (!line.includes('"version"')) continue;
      try { const v = JSON.parse(line)?.version; if (typeof v === 'string' && v) return v; } catch { /* cut line */ }
    }
  } catch { /* unreadable */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
  return '';
}

// Managed-policy settings locations (Claude Code); highest-precedence layer, never writable by the project.
export function managedSettingsFiles(platform = process.platform) {
  if (platform === 'darwin') return ['/Library/Application Support/ClaudeCode/managed-settings.json'];
  if (platform === 'win32') return [path.join(process.env.ProgramData || 'C:\\ProgramData', 'ClaudeCode', 'managed-settings.json'), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')];
  return ['/etc/claude-code/managed-settings.json'];
}

// Which Agent/Task permission rule an `allow` + updatedInput would bypass, across every settings layer
// (managed policy, project, local, user): 'deny' wins over 'ask'; null when no layer has one.
// A layer that exists but cannot be read or parsed fails closed as 'deny' (its rules are unknown).
function agentPermissionRule(projectRoot, managed = managedSettingsFiles()) {
  const files = [...managed, path.join(projectRoot, '.claude', 'settings.json'), path.join(projectRoot, '.claude', 'settings.local.json'), path.join(os.homedir(), '.claude', 'settings.json')];
  const hit = (rules) => Array.isArray(rules) && rules.some((r) => /^(Agent|Task)(\(|$)/.test(String(r).trim()));
  let found = null;
  for (const f of files) {
    let perms;
    try {
      if (!fs.existsSync(f)) continue;
      perms = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))?.permissions ?? {};
    } catch { return 'deny'; }
    if (hit(perms.deny)) return 'deny';
    if (hit(perms.ask)) found = 'ask';
  }
  return found;
}

// Where the model of this dispatch really comes from, so a recorded tier is never read as the model that ran:
// 'ukit:<alias>' (applied to the call), 'caller', 'agent-file:<tier>' or 'host-default' (a built-in agent, or a host without agent files).
async function modelOrigin({ projectRoot, engine, agent, explicit, plan, config }) {
  if (plan?.applied === 'applied-host-input') return `ukit:${plan.model}`;
  if (explicit) return 'caller';
  const dir = engine === 'omp' ? '.omp' : engine === 'claude' ? '.claude' : null;
  if (!dir || !/^[\w-]+$/.test(agent || '')) return 'host-default';
  try {
    const head = fs.readFileSync(path.join(projectRoot, dir, 'agents', `${agent}.md`), 'utf8').split(/^---\s*$/m)[1] || '';
    const model = (head.match(/^model:\s*["']?([^"'\s#]+)/m) || [])[1];
    if (!model || model === 'inherit') return 'host-default';
    const { classifyModelTier } = await import(pathToFileURL(path.join(HERE, '..', '..', 'index', 'tier-lane.mjs')).href);
    return `agent-file:${classifyModelTier(model, config) || model}`;
  } catch { return 'host-default'; }
}
// Does a dispatch of this agent type run on the session's model? Built-in general-purpose/claude (or no type) inherit unless a
// project agent file of that name pins a model; a project agent file with no/`inherit` model inherits too. fork, Explore, Plan,
// claude-code-guide, statusline-setup and plugin `ns:name` types are never bound (they are not in the set and have no project file).
// Only project `.claude/agents` files are consulted: a user-level agent (~/.claude/agents) without a model is not bound (fail-safe).
const INHERIT_BUILTIN = new Set(['', 'general-purpose', 'claude']);
// Lookup is by file name (`.claude/agents/<type>.md`); an agent whose frontmatter `name:` differs from its file name is not resolved.
export function agentInheritsModel(projectRoot, agent) {
  const a = str(agent);
  if (a && !/^[\w-]+$/.test(a)) return false;
  let head = null;
  if (a) { try { head = fs.readFileSync(path.join(projectRoot, '.claude', 'agents', `${a}.md`), 'utf8').split(/^---\s*$/m)[1] || ''; } catch { head = null; } }
  if (head === null) return INHERIT_BUILTIN.has(a);
  const model = (head.match(/^model:\s*["']?([^"'\s#]+)/m) || [])[1];
  return !model || model === 'inherit';
}
async function availableMemory() {
  try { return (await import('../../index/test-batches.mjs')).availableMemoryMb(); } catch { return null; }
}
const standingBlockers = (projectRoot, missionId) => { try { return Object.values(readPlan(projectRoot, missionId)?.blockers || {}); } catch { return []; } };
// Is the named assignment still required, and may it start? One line per open point (advisory: the controller decides).
// Its own line for a task this mission does not have: such a dispatch is recorded without a task, never under another one.
export function assignmentNotes(graph, askedId, planBlockers = [], closed = null) {
  const id = str(askedId); if (!id) return [];
  const { tasks, reqs, blockers } = graph.state; const t = tasks[id] || closed;
  if (!t) return [`[mission] ASSIGNMENT ${id.slice(0, 40)} is not a task of this mission; the dispatch is recorded without a task. Name the right task (\`ukit mission status\`) before using its result.`];
  const out = [];
  const all = (t.reqIds || []).map((r) => reqs[r]).filter(Boolean);
  if (t.status === 'cancelled' || (all.length && all.every((r) => ['superseded', 'cancelled'].includes(r.status)))) out.push(`[mission] ASSIGNMENT ${t.id} is no longer required (${t.status === 'cancelled' ? 'task cancelled' : all.map((r) => `${r.id} ${r.status}`).join(', ')}); confirm the current requirement before starting it.`);
  const first = graph.edges().flatMap((e) => (e.type === 'DEPENDS_ON' && e.from === t.id ? [e.to] : e.type === 'BLOCKS' && e.to === t.id ? [e.from] : []));
  const open = [...new Set(first)].filter((x) => tasks[x] && !['verified', 'cancelled'].includes(tasks[x].status)).map((x) => `${x} (${tasks[x].status})`);
  if (blockers[t.id]) open.unshift(`blocker ${blockers[t.id].code}${blockers[t.id].reason ? `: ${String(blockers[t.id].reason).slice(0, 160)}` : ''}`);
  for (const b of (planBlockers || []).filter((x) => x?.id === t.id)) open.push(`${b.cause}${b.prerequisite ? ` (needs: ${b.prerequisite})` : ''}`);
  if (open.length) out.push(`[mission] ASSIGNMENT ${t.id} has prerequisites that are not settled: ${open.slice(0, 6).join('; ')}. Settle them first, or start only the part that does not need them.`);
  return out;
}

export async function dispatchStep({ projectRoot, payload, config, managedSettings } = {}) {
  try {
    const cfg = config ?? readConfig(projectRoot);
    if (!missionEnabled(cfg) || !DISPATCH_TOOLS.has(payload?.tool_name)) return { ok: true, skipped: true };
    const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
    const sessionKey = sessionKeyOf(payload);
    const missionId = existingMissionId(projectRoot, sessionKey) || ensureMission({ projectRoot, sessionKey })?.missionId;
    if (!missionId) return { ok: false };
    const toolUseId = payload.tool_use_id || payload.toolUseId || '';
    const engine = ['omp', 'codex'].includes(payload.ukit_harness) ? payload.ukit_harness : 'claude';
    // omp `task` carries a batch tasks[]: each assignment is its own dispatch (id = toolUseId:index), laned from its own text.
    const shape = parseOmpTaskPayload(input);
    const batch = shape.kind === 'batch' ? shape.items : null;
    const ids = batch ? batch.map((_, i) => `${toolUseId}:${i}`) : [toolUseId];
    if (payload.hook_event_name === 'PostToolUse' || payload.hook_event_name === 'PostToolUseFailure') {
      const r = payload.tool_response ?? payload.tool_result;
      // A host failure event (or an error result) ends the dispatch as failed: that is the evidence the same-target escalation counts.
      const endStatus = payload.hook_event_name === 'PostToolUseFailure' || r?.is_error === true || r?.status === 'failed' ? 'failed' : 'completed';
      const observedModel = typeof r?.model === 'string' ? r.model : (typeof r?.usage?.model === 'string' ? r.usage.model : '');
      if (!toolUseId) return { ok: false };
      let last = { ok: false }; const notes = [];
      if (isAsyncLaunch(r)) { for (const id of ids) last = await dispatchAsync({ projectRoot, missionId, toolUseId: id, sessionKey }); return last; }
      const resultText = endStatus === 'failed' ? failureText(payload, r) : '';
      for (const id of ids) last = await dispatchEnd({ projectRoot, missionId, toolUseId: id, sessionKey, status: endStatus, observedModel, resultText, cooldownMs: routeCooldownMs(cfg) }).then((x) => { const n = reconcileNote(id, x?.reconcile); if (n) notes.push(n); return x; });
      if (endStatus === 'completed') for (const id of ids) await recordWorkerReview({ projectRoot, missionId, sessionKey, toolUseId: id, text: failureText(payload, r, 60_000) });
      return notes.length ? { ...last, note: notes.join('\n') } : last;
    }
    if (engine === 'claude') await settleEndedWorkers({ projectRoot, missionId, sessionKey, payload });
    // Codex is left out: its worker may be a process of its own that outlives the turn, and it is ended by an explicit command.
    const hostProc = engine === 'codex' ? null : agentHostProcess();
    await settleEndedHosts({ projectRoot, missionId, current: hostProc });
    const hostLimit = observedHostLimit(engine, { projectRoot });
    const { cap, bound: capBound } = resolveEffectiveCap(cfg, engine, hostLimit);
    const parts = shape.items.map((it) => it.raw);
    const started = [];
    const badConfig = routeConfigProblems(projectRoot, cfg);
    let res = null; let advisory = null; let applyInput = null;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const it = shape.items[i];
      const text = it.text;
      // An omp batch states its shared contract once ("Report only, change nothing") beside the tasks: a read-only one bounds each task.
      const shared = batch ? str(input.context) : '';
      const brief = shared && isReadOnlyBrief(`${shared}\n${text}`) ? `${shared}\n${text}` : text;
      const model = it.model || str(input.model);
      const akey = assignmentKey(text);
      const earlier = goalStatus(projectRoot, missionId, sessionKey)?.dispatches || [];
      const dFiles = declaredFiles(batch ? p : input, brief);
      const redo = dFiles.length && earlier.some((d) => d.status === 'completed' && (d.files || []).some((f) => dFiles.includes(f)));
      const unfixed = redo ? failedFixAttempts(earlier, dFiles, await recordedChecks(projectRoot, missionId, payload)) : { count: 0, check: '' };
      const failures = earlier.filter((d) => d.status === 'failed' && d.key === akey).length + unfixed.count;
      let bound = {}; let derived = null;
      try {
        const gr = await loadGraph({ projectRoot, missionId });
        // V5-01: a dispatch over a recovered graph says so (exact condition + fallback), it never binds silently.
        if (gr.recovery && i === 0) {
          const rec = `[mission] RECOVERY ${gr.recovery.condition}: ${gr.recovery.file} unreadable; task binding uses the graph ${gr.recovery.fallback} (${gr.recovery.events ?? 0} journal event(s) replayed)`;
          advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${rec}` : rec };
        }
        // Claude Code's Agent tool has no task field: a brief that starts with `[ukit-task T-n]` names its task instead.
        const askedId = p.task_id || input.task_id || input.ukit_task_id || str(text).match(/^\s*\[ukit-task (T-\d+)\]/m)?.[1];
        const named = gr.state.tasks[askedId];
        for (const n of str(askedId) ? assignmentNotes(gr, askedId, standingBlockers(projectRoot, missionId), named ? null : closedTask(projectRoot, missionId, str(askedId))) : []) advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${n}` : n };
        // Sessions share one mission: an unnamed worker is bound to its own session's work, never to another session's task.
        const t = named || (str(askedId) ? null : activeTaskOf(gr, otherSessionReqs({ prompts: listPrompts(projectRoot, missionId, { origin: 'user' }), reqs: gr.state.reqs, sid: sessionKey }).foreign));
        if (t) { bound = { taskId: t.id, taskRevision: taskRevision(t), taskNamed: Boolean(named) }; derived = deriveAssignmentPacket(projectRoot, missionId, gr, t); }
        // V5-01 (145): a worker bound to an explicit task gets the exact applicable excerpts plus the resolver for more.
        const ex = named ? taskExcerpts(gr, named) : '';
        if (ex) advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${ex}` : ex };
        const enx = named ? englishExcerpts(projectRoot, missionId, gr, named) : '';
        if (enx) advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${enx}` : enx };
      } catch { /* dispatch is recorded without a task binding */ }
      let l = await applyRouteEscalation(projectRoot, payload, cfg, await assignmentLane(projectRoot, brief, model, cfg, failures, it.known ? (it.agent || str(input.subagent_type) || str(input.agent) || namedRole(text)) : '', unfixed.check));
      // V5-05 runtime fallback: worker route only (the Director is never rerouted); provenance goes on the dispatch event.
      let observed = null;
      try { observed = observedUnavailable(readEventsOfKinds(projectRoot, missionId, ['route.unavailable', 'route.available'])); } catch { /* static config only */ }
      const wr = resolveWorkerRoute({ config: cfg, tier: l?.tier, observed });
      let routeFallback = null; let routeBlocked = null; let routeNext = null;
      if (wr.blocked) { routeNext = nextRouteCondition({ config: cfg, blocked: wr, observed }); routeBlocked = { preferred: wr.preferred, reason: wr.reason, ...(routeNext.retryAt ? { retryAt: routeNext.retryAt } : {}) }; }
      else if (wr.substituted) { routeFallback = wr.fallback; l = { ...l, tier: wr.tier, reason: `route-fallback ${wr.fallback.from}->${wr.tier} (${wr.fallback.reason})${l.reason ? `; ${l.reason}` : ''}` }; }
      // C3: an escalated/fallback tier is applied to the host call on Claude Code only; a caller model below the lane tier is recorded as an explicit advisory (see planModelApplication for the contract).
      const fromTier = l?.escalatedFrom || routeFallback?.from || null;
      const agentRule = payload.hook_event_name === 'PreToolUse' ? agentPermissionRule(projectRoot, managedSettings) : 'ask';
      const plan = !wr.blocked && l?.tier ? planModelApplication({ engine, tier: l.tier, fromTier, requestedTier: l.requestedTier, explicitModel: model, permissionMode: str(payload.permission_mode), permissionRule: agentRule, batch: Boolean(batch) || parts.length !== 1, inherits: engine === 'claude' && !model && it.known && agentInheritsModel(projectRoot, str(input.subagent_type) || str(input.agent)), bindInherit: cfg?.orchestration?.bindInheritingDispatch !== false }) : null;
      const effortPlan = wr.blocked ? null : planEffortApplication({ engine, effort: l?.effort, callerEffort: str(p.effort || input.effort), subagentType: str(input.subagent_type), hostVersion: engine === 'claude' && l?.effort === 'high' ? claudeHostVersion(payload) : '', permissionMode: str(payload.permission_mode), permissionRule: agentRule, batch: Boolean(batch) || parts.length !== 1 });
      res = await dispatchStart({ recordIfBusy: payload.hook_event_name === 'PreToolUse', projectRoot, missionId, sessionKey, engine, hostProc, toolUseId: ids[i], description: it.description, subagentType: it.known ? (it.agent || str(input.subagent_type) || str(input.agent)) : 'unknown-shape', model, background: it.background, cap, lane: l?.lane, tier: l?.tier, effort: l?.effort, reason: l?.reason, requestedTier: l?.requestedTier, key: akey, escalatedFrom: l?.escalatedFrom, routeFallback, routeBlocked, heavy: classifyHeavy(text), heavyCap: resolveHeavyCap(cfg), criticalFreeMb: resolveCriticalFreeMb(cfg), memoryProbe: availableMemory, files: dFiles, worktree: launchDir(payload), hostLimit, isolated: isolatedWorktreeOf({ projectRoot, sessionKey, cwd: launchDir(payload) }) || (dFiles.length ? namedWorktreeOf({ projectRoot, sessionKey, text: it.text }) : null), parentAgent: str(payload.agent_id) || null, capBound, userOwnedDirty: userDirtyFiles(projectRoot, dFiles), pathProblems: declaredPathProblems(projectRoot, dFiles), resources: {}, director: resolveDirectorBinding(cfg), modelApplied: plan, effortApplied: effortPlan, modelFrom: await modelOrigin({ projectRoot, engine, agent: it.known ? (it.agent || str(input.subagent_type) || str(input.agent)) : '', explicit: model, plan, config: cfg }), nativeGoal: nativeGoalProbe(engine, payload), invalidConfig: badConfig.length ? badConfig : null, packet: assignmentPacket({ supplied: { anchors: p.ukit_anchors || input.ukit_anchors, playbook: p.ukit_playbook || input.ukit_playbook, proof: p.ukit_proof || input.ukit_proof }, derived }), ...bound });
      if (res?.ok && res.pathProblems?.length) {
        const msg = `[paths] declared write target(s) outside the project or escaping it through a symlink: ${res.pathProblems.map((x) => `${x.file} (${x.problem})`).join(', ')}. They are not owned by this worker's project scope; confirm them with the owner before writing.`;
        advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${msg}` : msg };
      }
      if (res?.controllerHeld) {
        for (const id of started) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: `Another session holds the controller lease for this mission${res.holder ? ` (session ${res.holder.owner}, generation ${res.holder.generation})` : ''}: only it may dispatch. Do not retry; wait for its lease to expire or hand over explicitly.` };
        return res;
      }
      started.push(ids[i]);
      if (plan?.applied === 'applied-host-input') applyInput = { set: { model: plan.model }, bind: plan.bind || null, tier: l.tier, laneReason: l.reason, reason: `UKit applied the ${l.tier}-tier model (${plan.model}) to this dispatch: ${l.reason || 'tier change'}.` };
      if (effortPlan?.applied === 'applied-host-input') applyInput = { set: { ...applyInput?.set, effort: effortPlan.effort }, bind: null, reason: `${applyInput ? `${applyInput.reason} ` : ''}UKit applied high effort to this dispatch: ${l.reason || 'high-effort lane'}.` };
      if (res?.ownerStop) {
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: 'Owner STOP is in effect for this task: no new subagent may start until the owner sends a new request. Do not retry; report the stop and wait.' };
        return res;
      }
      if (res?.invalidConfig) {
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: `Invalid route settings in .ukit/storage/config.json: ${badConfig.slice(0, 3).join('; ')}. No subagent is launched on settings UKit cannot honour. Correct the key(s) (\`ukit doctor\` lists them) or do the work inline.` };
        return res;
      }
      if (res?.routeBlocked) {
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: `No eligible worker route: ${routeBlocked.preferred} tier is ${routeBlocked.reason} and every substitute tier is unavailable or prohibited. Do not retry; run it inline or wait for capacity. ${routeNext.text}` };
        return res;
      }
      if (res?.heavyDenied || res?.fileConflict) {
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: res.heavyDenied
          ? `${res.heavyRunning} heavy job(s) already running (heavyJobCap ${res.heavyCap}${res.owner ? `, owner dispatch ${res.owner}` : ''}); wait for it to finish before starting another full suite/build/release verify, or run it inline later.`
          : `File ${res.file} is being written by running dispatch ${res.owner}; wait for it to finish (edits to one file are serialized) or assign disjoint files.` };
        return res;
      }
      if (res?.memoryPressure) {
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: `Memory is low (${res.availableMb} MB available, limit ${res.criticalFreeMb} MB) and ${res.running} job(s) are running: only one runs at a time until memory recovers. Wait for one to finish, then start this again with a new id, or do it inline. No owner action is needed.` };
        return res;
      }
      if (res?.overCap) {
        const before = Math.max(0, res.running - i);
        for (const id of started.slice(0, -1)) await dispatchEnd({ projectRoot, missionId, toolUseId: id, status: 'killed', sessionKey, force: true });
        res.verdict = { permissionDecision: 'deny', permissionDecisionReason: batch
          ? `${before} subagents already running for this task (cap ${res.cap}); this batch requests ${parts.length}. Wait for some to finish, send fewer assignments, or run inline.`
          : `${res.cap} subagents already running for this task${res.capBound?.startsWith('host:') ? ` (${res.capBound.slice(5)} host limit)` : ''}; wait for one to finish or run it inline.` };
        return res;
      }
      if (!(advisory?.additionalContext || '').includes('[lane]') && l && l.requestedTier && l.tier === 'smart' && TIER_RANK[l.requestedTier] < TIER_RANK.smart) {
        advisory = { additionalContext: `${advisory ? `${advisory.additionalContext}\n` : ''}[lane] this assignment routes to ${l.lane} (${l.tier} tier, effort ${l.effort}) but the subagent model is ${l.requestedTier} tier; use a smart-tier agent (e.g. code-reviewer) for the verdict.` };
      }
    }
    // V5-20: subagent briefs are English. A Vietnamese brief gets an advisory pointing at the cached English
    // representation(s) of the owner's Vietnamese prompts (normalized/<sha>.json), or asks for one normalization first.
    const viBrief = shape.items.some((it) => detectLanguage(it.text).lang === 'vi');
    if (viBrief) {
      const lang = englishBriefAdvisory(projectRoot, missionId, sessionKey);
      advisory = { additionalContext: advisory ? `${advisory.additionalContext}\n${lang}` : lang };
    }
    if (applyInput?.bind === 'inherit' && res && payload.hook_event_name === 'PreToolUse') {
      // Inheriting dispatch: the host honours updatedInput.model alone; no permissionDecision is emitted (no permission is granted to route a model).
      const note = `[lane] UKit bound this dispatch to the ${applyInput.tier} tier (${applyInput.set.model}): ${applyInput.laneReason || 'lane tier'}`;
      res.verdict = { ...(advisory || {}), additionalContext: advisory?.additionalContext ? `${advisory.additionalContext}\n${note}` : note, updatedInput: { ...input, ...applyInput.set } };
      return res;
    }
    if (applyInput && res && payload.hook_event_name === 'PreToolUse') {
      // Claude Code requires permissionDecision alongside updatedInput; 'allow' was gated in planModelApplication (no prompt skipped).
      res.verdict = { ...(advisory || {}), permissionDecision: 'allow', permissionDecisionReason: applyInput.reason, updatedInput: { ...input, ...applyInput.set } };
      return res;
    }
    if (advisory) res.verdict = advisory;
    return res;
  } catch { return { ok: false }; }
}

// V5-06 #301/#317: the scoped guidance a starting worker receives (SubagentStart). A subagent never sees the Director's prompt
// context, so the requirements bound to its dispatch, the active owner restrictions and the governing Playbook are handed over
// here, bounded. The host payload names only the agent type: task-specific guidance needs the running dispatches of that type
// to agree on one explicitly named task (an unnamed dispatch is only assumed to serve the active task), otherwise only the owner's standing limits and constraints (they bind every worker) are handed over.
export const WORKER_GUIDANCE_CAP = 2400;
// The project's own Playbook file outranks the ~/.ukit copy (same order as playbook-registry.mjs).
const playbookPath = (root, id) => (fs.existsSync(path.join(root, '.ukit', 'playbooks', `${id}.md`)) ? `.ukit/playbooks/${id}.md in this project` : `~/.ukit/playbooks/${id}.md`);
export async function workerGuidanceStep({ projectRoot, payload, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return '';
    const sessionKey = sessionKeyOf(payload);
    // Own session only (no fallback to the project's active mission): another session's owner limits never leak into this worker.
    const missionId = readActive(projectRoot)?.sessions?.[reservedSafe(sessionKey)]?.missionId;
    const type = str(payload?.agent_type);
    if (!missionId || !type) return '';
    const live = (goalStatus(projectRoot, missionId, sessionKey)?.dispatches || []).filter((d) => d.status === 'running' && (d.subagentType || 'general-purpose') === type);
    const tasks = new Set(live.map((d) => (d.taskNamed ? d.taskId : '')));
    const d = tasks.size === 1 ? live[live.length - 1] : null;
    const graph = await loadGraph({ projectRoot, missionId });
    const task = d?.taskNamed ? graph.state.tasks[d.taskId] : null;
    const own = new Set(task?.reqIds || []);
    // The mission is shared by every session of the project: "answer only, no subagent" said elsewhere does not bind this worker.
    const foreign = new Set(listPrompts(projectRoot, missionId).filter((p) => p.sessionKey && p.sessionKey !== sessionKey).map((p) => p.promptId));
    const rules = Object.values(graph.state.reqs).filter((r) => r.status === 'active' && !own.has(r.id) && !(foreign.has(r.promptId) && isTurnLimit(r.text)) && (r.kind === 'constraint' || isRestriction(r.kind, r.text))).slice(-4)
      .map((r) => `- ${r.id}: ${String(r.text).replace(/\s+/g, ' ').slice(0, 240)}`);
    if (!task && !rules.length) return '';
    const parts = [task ? taskExcerpts(graph, task) : '', task ? englishExcerpts(projectRoot, missionId, graph, task) : '',
      rules.length ? `[mission] owner limits and constraints in force:\n${rules.join('\n')}` : '',
      // V5-04 #105: the boundary the start was admitted for. The launch directory alone is not proof of an own worktree.
      d?.isolated ? `[mission] own worktree: ${d.isolated}` : '',
      d?.files?.length ? `[mission] write scope: ${d.files.join(', ')}` : '',
      d?.packet?.playbook ? `[mission] governing Playbook: ${d.packet.playbook} (${playbookPath(projectRoot, d.packet.playbook)}); apply its rules to your part only.` : '',
      d?.packet?.proof ? `[mission] return proof: ${d.packet.proof}` : ''].filter(Boolean);
    return parts.length ? redactText(`<ukit-worker-guidance${task ? ` task="${task.id}"` : ''}>\n${parts.join('\n')}`).text.slice(0, WORKER_GUIDANCE_CAP) + '\n</ukit-worker-guidance>' : '';
  } catch { return ''; }
}

// V5-08: a background Bash command is goal work. The PostToolUse launch ack carries the host task id; it attaches to an
// EXISTING goal only (no activation). The task-notification (notificationStep) ends it with the outcome.
function backgroundTaskId(r) {
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    if (typeof r.backgroundTaskId === 'string' && r.backgroundTaskId) return r.backgroundTaskId;
    return backgroundTaskId(r.stdout ?? r.output ?? r.content);
  }
  return typeof r === 'string' ? /^\s*Command running in background with ID: ([A-Za-z0-9_-]+)/.exec(r)?.[1] || null : null;
}
// omp: the Bash tool result carries `details.async = {state, jobId}` (live omp 18.12.6 evidence: state 'running' on the
// launch ack, jobId `bg_N`; execution-ledger.mjs reads the same shape). A later tool result for the same jobId with a
// terminal state is still honoured, but OBSERVED omp 18.20.0 never sends one: the end signal is the `async-result`
// custom message (ompJobNoticeStep; fixture tests/fixtures/omp/async-result-notice.json). Anything else is ignored.
const OMP_END = { completed: 'completed', done: 'completed', success: 'completed', failed: 'failed', error: 'failed', cancelled: 'killed', canceled: 'killed', killed: 'killed', aborted: 'killed', timeout: 'failed' };
// Observed live omp (cycle-91 probe-omp-spawn): an `async: true` bash call (finite, no `name`) answers "Backgrounded as job bg_N".
// Fallback only when details.async is absent; requires the call itself to say async:true and no service `name`.
const OMP_BACKGROUNDED_RE = /Backgrounded as job (bg_\d+)/;
function ompBackgroundedText(payload) {
  const input = payload?.tool_input;
  if (!input || input.async !== true || input.name) return null;
  for (const r of [payload.tool_response, payload.tool_output, payload.tool_result]) {
    const t = typeof r === 'string' ? r : [r?.output, r?.stdout, ...(Array.isArray(r?.content) ? r.content.map((c) => c?.text) : [])].find((v) => typeof v === 'string' && OMP_BACKGROUNDED_RE.test(v));
    const m = typeof t === 'string' ? OMP_BACKGROUNDED_RE.exec(t) : null;
    if (m) return { jobId: m[1], state: 'running' };
  }
  return null;
}
export function ompAsyncInfo(payload) {
  for (const r of [payload?.tool_response, payload?.tool_output, payload?.tool_result]) {
    for (const a of [r?.async, r?.details?.async]) {
      if (a && typeof a === 'object' && typeof a.jobId === 'string' && a.jobId && typeof a.state === 'string') return { jobId: a.jobId, state: a.state.toLowerCase() };
    }
  }
  return ompBackgroundedText(payload);
}
export function isBackgroundBashResult(payload) {
  if (payload?.tool_name !== 'Bash') return false;
  const a = ompAsyncInfo(payload);
  // omp reports a failed/cancelled background job as PostToolUseFailure: only its terminal async state counts.
  if (payload.hook_event_name === 'PostToolUseFailure') return Boolean(a && OMP_END[a.state]);
  if (payload.hook_event_name !== 'PostToolUse') return false;
  if (payload.tool_input?.run_in_background === true) return true;
  return Boolean(a && (a.state === 'running' || OMP_END[a.state]));
}
// V5-04 #124: before a write-capable dispatch, declared write targets that already carry uncommitted user edits (modified or
// untracked in the project checkout) are listed on the dispatch record. Read-only `git status`; [] when git is unavailable.
// V5-04 (124): declared write targets that leave the project (absolute/`..` path, or a symlink resolving outside) are flagged on the
// dispatch record and surfaced as an advisory; they are never silently dropped. Pure path check, no git needed.
function realOrNearest(p) {
  let cur = p; let tail = '';
  for (let i = 0; i < 64; i++) {
    try { return tail ? path.join(fs.realpathSync(cur), tail) : fs.realpathSync(cur); } catch { /* absent: climb */ }
    const parent = path.dirname(cur);
    if (parent === cur) return p;
    tail = tail ? path.join(path.basename(cur), tail) : path.basename(cur);
    cur = parent;
  }
  return p;
}
export function declaredPathProblems(projectRoot, files) {
  if (!Array.isArray(files) || !files.length) return [];
  let root; try { root = fs.realpathSync(projectRoot); } catch { return []; }
  const out = [];
  for (const f of files) {
    if (typeof f !== 'string' || !f) continue;
    const abs = path.isAbsolute(f) ? path.normalize(f) : path.resolve(root, f);
    // Judge on real paths: realpath of the target, else of its nearest existing ancestor + the absent tail. A symlinked alias of the
    // project root (macOS /var -> /private/var) therefore is not "outside"; a symlink that really leaves the project still is.
    const real = realOrNearest(abs);
    const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
    const inside = (p) => { const r = path.relative(fold(root), fold(p)); return r === '' || (r !== '..' && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r)); };
    if (!inside(abs) && !(path.isAbsolute(f) && inside(real))) out.push({ file: f, problem: 'outside-project' });
    else if (!inside(real)) out.push({ file: f, problem: 'symlink-escape' });
  }
  return out.slice(0, 20);
}

export function userDirtyFiles(projectRoot, files) {
  if (!Array.isArray(files) || !files.length) return [];
  const git = (args) => execFileSync('git', ['-C', projectRoot, ...args], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    // porcelain paths are repo-root relative: normalize declared files (absolute or projectRoot-relative) to that form.
    const top = fs.realpathSync(git(['rev-parse', '--show-toplevel']).trim());
    const root = fs.realpathSync(projectRoot);
    const map = new Map();
    for (const f of files) {
      if (typeof f !== 'string' || !f) continue;
      const abs = path.isAbsolute(f) ? f : path.resolve(root, f);
      let real = abs;
      try { real = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs)); } catch { /* keep as given */ }
      const rel = path.relative(top, real).split(path.sep).join('/');
      if (rel && rel !== '..' && !rel.startsWith('../') && !path.isAbsolute(rel)) map.set(rel, f); // '..foo' is a project file
    }
    if (!map.size) return [];
    const out = git(['status', '--porcelain', '-z', '--', ...[...map.keys()].map((r) => `:(top,literal)${r}`)]);
    const toks = out.split('\0');
    const hit = [];
    for (let i = 0; i < toks.length; i++) {
      const e = toks[i];
      if (e.length <= 3) continue;
      if (/[RC]/.test(e.slice(0, 2))) i++; // rename/copy: the next NUL token is the original path
      const rel = e.slice(3);
      if (map.has(rel)) hit.push(map.get(rel));
    }
    return hit;
  } catch { return []; }
}
// V5-04 #63: the directory a worker is launched from (host cwd, else process cwd as on Codex), realpath-resolved.
function launchDir(payload) {
  try { return fs.realpathSync(typeof payload?.cwd === 'string' && path.isAbsolute(payload.cwd) ? payload.cwd : process.cwd()); } catch { return null; }
}
// V5-15 (A25): true when the session cwd is the project root itself (absent cwd = process cwd, the Codex case).
function isMainCheckout(projectRoot, cwd) {
  try {
    const here = fs.realpathSync(typeof cwd === 'string' && path.isAbsolute(cwd) ? cwd : process.cwd());
    return here === fs.realpathSync(projectRoot);
  } catch { return false; }
}

// PostToolUse(Bash `git worktree add`): write the creation claim for the session that ran it.
export function worktreeClaimStep({ projectRoot, payload, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return null;
    const cwd = typeof payload?.cwd === 'string' && path.isAbsolute(payload.cwd) ? payload.cwd : process.cwd();
    const target = worktreeAddPath(payload?.tool_input?.command, cwd);
    if (!target) return null;
    const sessionKey = sessionKeyOf(payload);
    return claimWorktree({ projectRoot, sessionKey, missionId: existingMissionId(projectRoot, sessionKey), worktree: target });
  } catch { return null; }
}

// The omp process this hook runs under; `given` is what a caller (or a test) already knows.
const ompHost = (given) => (given !== undefined ? given : agentHostProcess());
export async function bashJobStep({ projectRoot, payload, config, hostProc } = {}) {
  try {
    if (!isBackgroundBashResult(payload)) return { ok: true, skipped: true };
    if (!missionEnabled(config ?? readConfig(projectRoot))) return { ok: true, skipped: true };
    const omp = ompAsyncInfo(payload);
    const sessionKey = sessionKeyOf(payload);
    if (omp && OMP_END[omp.state]) {
      const missionId = existingMissionId(projectRoot, sessionKey);
      if (!missionId) return { ok: true, skipped: 'no-mission' };
      return await jobEnd({ projectRoot, missionId, sessionKey, taskId: omp.jobId, status: OMP_END[omp.state], hostNotice: true, hostProc: ompHost(hostProc) });
    }
    const taskId = (omp?.state === 'running' ? omp.jobId : null) || backgroundTaskId(payload.tool_response ?? payload.tool_result);
    if (!taskId) return { ok: true, skipped: 'no-task-id' };
    const missionId = existingMissionId(projectRoot, sessionKey);
    if (!missionId) return { ok: true, skipped: 'no-mission' };
    const engine = ['omp', 'codex'].includes(payload.ukit_harness) ? payload.ukit_harness : 'claude';
    return await jobStart({ projectRoot, missionId, sessionKey, engine, taskId, toolUseId: payload.tool_use_id || payload.toolUseId || '', command: payload.tool_input?.command || '', hostProc: engine === 'omp' ? ompHost(hostProc) : null });
  } catch { return { ok: false }; }
}
// V5-08 (observed live, omp 18.20.0): a background job's completion reaches extensions only as a `message_end` event whose
// message is `{role:'custom', customType:'async-result', details:{jobs:[{jobId, type, status, label, durationMs}]}}` — no
// tool_result fires. The omp bridge forwards `details.jobs` as `payload.ukit_omp_jobs`; each terminal bash job ends here.
export function ompNoticeJobs(payload) {
  const jobs = Array.isArray(payload?.ukit_omp_jobs) ? payload.ukit_omp_jobs.slice(0, 32) : [];
  return jobs.filter((j) => j && typeof j.jobId === 'string' && j.jobId && (j.type === undefined || j.type === 'bash')
    && typeof j.status === 'string' && OMP_END[j.status.toLowerCase()])
    .map((j) => ({ jobId: j.jobId, status: OMP_END[j.status.toLowerCase()] }));
}
export async function ompJobNoticeStep({ projectRoot, payload, config, hostProc } = {}) {
  try {
    const jobs = ompNoticeJobs(payload);
    if (!jobs.length) return { ok: true, skipped: 'no-terminal-job' };
    if (!missionEnabled(config ?? readConfig(projectRoot))) return { ok: true, skipped: true };
    const sessionKey = sessionKeyOf(payload);
    const missionId = existingMissionId(projectRoot, sessionKey);
    if (!missionId) return { ok: true, skipped: 'no-mission' };
    const results = [];
    const current = ompHost(hostProc);
    for (const j of jobs) results.push(await jobEnd({ projectRoot, missionId, sessionKey, taskId: j.jobId, status: j.status, hostNotice: true, hostProc: current }));
    return { ok: results.every((r) => r?.ok !== false), results };
  } catch { return { ok: false }; }
}

// Approval wait (V5-19/A31). ASSUMPTION: Claude Code's Notification payload shape is not evidenced in this repo; a permission prompt is
// recognised by `notification_type === 'permission_prompt'` OR a `message` matching /permission/i. A marker file lets other hook
// events bail cheaply (no mission import) when no approval wait is open for the session.
export const approvalMarker = (projectRoot, sessionKey) => path.join(projectRoot, '.ukit', 'storage', 'mission-approval', `${sessionKey}.open`);
export const hasApprovalMarker = (projectRoot, payload) => { try { return fs.existsSync(approvalMarker(projectRoot, sessionKeyOf(payload))); } catch { return false; } };
export async function approvalDelayStep({ projectRoot, payload, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return { ok: true };
    const sessionKey = sessionKeyOf(payload);
    const isPrompt = payload?.notification_type === 'permission_prompt' || /permission/i.test(String(payload?.message || ''));
    if (payload?.hook_event_name === 'Notification') {
      if (!isPrompt) return { ok: true, skipped: 'not-permission' };
      const missionId = existingMissionId(projectRoot, sessionKey);
      if (!missionId) return { ok: true, skipped: 'no-mission' };
      const { autoDelayStart } = await import('./delay.mjs');
      const r = await autoDelayStart({ projectRoot, missionId, toolUseId: sessionKey, reason: payload?.message || 'permission prompt', kind: 'approval' });
      const m = approvalMarker(projectRoot, sessionKey);
      fs.mkdirSync(path.dirname(m), { recursive: true }); fs.writeFileSync(m, missionId);
      return r;
    }
    const m = approvalMarker(projectRoot, sessionKey);
    if (!fs.existsSync(m)) return { ok: true, skipped: 'none-open' };
    const missionId = fs.readFileSync(m, 'utf8').trim() || existingMissionId(projectRoot, sessionKey);
    fs.rmSync(m, { force: true });
    if (!missionId) return { ok: true };
    const { autoDelayEnd } = await import('./delay.mjs');
    return await autoDelayEnd({ projectRoot, missionId, kind: 'approval', toolUseId: sessionKey });
  } catch { return { ok: false }; }
}

// Claude Code queues a worker's end notice in the session transcript the moment the worker ends, but delivers it only when the
// Director's turn has room. Until then the worker would keep a slot (and its files) it no longer uses, so the ends already
// queued are settled before a new worker is admitted. Only host-written queue records of this session count: a worker's text
// or a tool result quoting a notice is never at that place. The later delivery of the same notice is then a duplicate.
async function settleEndedWorkers({ projectRoot, missionId, sessionKey, payload }) {
  try {
    const transcriptPath = str(payload?.transcript_path);
    if (!transcriptPath) return;
    const g = goalStatus(projectRoot, missionId, sessionKey);
    const open = new Set([...(g?.dispatches || []).filter((d) => d.status === 'running' && d.background).map((d) => d.toolUseId), ...(g?.jobs || []).filter((j) => j.status === 'running').map((j) => j.taskId)]);
    if (!open.size) return;
    const { scanTranscriptTail } = await import('../transcript-tail.mjs');
    const { entries } = await scanTranscriptTail(transcriptPath, { signal: AbortSignal.timeout(800) });
    const notices = entries.filter((e) => e?.type === 'queue-operation' && e.operation === 'enqueue' && String(e.sessionId || '') === String(payload.session_id || '')
      && typeof e.content === 'string' && e.content.startsWith('<task-notification>') && [...open].some((id) => e.content.includes(`>${id}<`)));
    // One notice per record: anything after its first closing tag is the worker's own text.
    if (notices.length) await notificationStep({ projectRoot, sessionKey, text: notices.map((e) => `${e.content.split('<result>')[0].replace('</task-notification>', '')}</task-notification>`).join('\n') });
  } catch { /* the delivered notice still settles it */ }
}

async function notificationStep({ projectRoot, sessionKey, text }) {
  const notes = []; const noted = (id, x) => { const n = reconcileNote(id, x?.reconcile); if (n) notes.push(n); return x; };
  try {
    const missionId = existingMissionId(projectRoot, sessionKey);
    if (!missionId) return '';
    for (const b of text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
      const toolUseId = b[1].match(/<tool-use-id>([^<>]+)<\/tool-use-id>/)?.[1]?.trim();
      const status = b[1].match(/<status>(completed|failed|killed|stopped)<\/status>/)?.[1]?.replace('stopped', 'killed');
      const taskId = b[1].match(/<task-id>([^<>]+)<\/task-id>/)?.[1]?.trim();
      if (toolUseId && status === 'completed') await recordWorkerReview({ projectRoot, missionId, sessionKey, toolUseId, text: b[1] });
      if (toolUseId && status) {
        const r = noted(toolUseId, await dispatchEnd({ projectRoot, missionId, toolUseId, status, sessionKey, force: true }));
        if (r?.reason === 'unknown-dispatch' || r?.reason === 'foreign-dispatch') { // omp batch: ids are toolUseId:index (a bare id may belong to another session)
          const ids = new Set(readKeyedEvents(projectRoot, missionId, `${toolUseId}:`, { prefix: true, kinds: /^dispatch$/ }).map((e) => e.data.toolUseId));
          for (const id of ids) noted(id, await dispatchEnd({ projectRoot, missionId, toolUseId: id, status, sessionKey, force: true }));
        }
      }
      if (taskId && status) await jobEnd({ projectRoot, missionId, sessionKey, taskId, status });
    }
  } catch { /* advisory */ }
  return notes.join('\n');
}

// Claude Code sends no <task-notification> for a background shell the agent itself stops, so the TaskStop result is the only
// evidence that the job ended: without it a job stopped on the owner's STOP stays open and blocks the close for good.
export async function taskStopStep({ projectRoot, payload, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot)) || payload?.tool_name !== 'TaskStop' || payload.hook_event_name !== 'PostToolUse') return { ok: true, skipped: true };
    const r = payload.tool_response ?? payload.tool_result;
    if (r?.is_error === true || r?.isError === true) return { ok: true, skipped: 'stop-failed' };
    const sessionKey = sessionKeyOf(payload);
    const missionId = existingMissionId(projectRoot, sessionKey);
    const taskId = str(r?.task_id) || str(payload.tool_input?.task_id) || str(payload.tool_input?.shell_id);
    if (!missionId || !taskId) return { ok: true, skipped: 'no-target' };
    return await jobEnd({ projectRoot, missionId, sessionKey, taskId, status: 'killed' });
  } catch { return { ok: false }; }
}

const TODO_STATUS = { pending: 'pending', in_progress: 'in_progress', completed: 'done_unverified', deleted: 'cancelled', cancelled: 'cancelled' };
// Hosts number their tasks per session and the mission is shared by every session, so the key names the session.
const sessionlessIid = (key) => `task:${crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 16)}`; // the key before that
const iidOf = (kind, sessionKey, key) => `${kind}:${crypto.createHash('sha1').update(`${sessionKey}\n${key}`).digest('hex').slice(0, 16)}`;

function responseText(payload) {
  const r = payload?.tool_response ?? payload?.tool_result ?? payload?.tool_output;
  if (typeof r === 'string') return r;
  try { return JSON.stringify(r ?? ''); } catch { return ''; }
}

export async function todoMirrorStep({ projectRoot, payload, config } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return { ok: true, changed: false };
    const tool = payload?.tool_name;
    const input = payload?.tool_input || {};
    const sessionKey = sessionKeyOf(payload);
    const mid = existingMissionId(projectRoot, sessionKey) || ensureMission({ projectRoot, sessionKey })?.missionId;
    if (!mid) return { ok: false, changed: false };
    let changed = false;
    await mutateGraph({ projectRoot, missionId: mid }, (g) => {
    changed = false;
    const reqs = Object.values(g.state.reqs).filter((r) => r.status === 'active' && r.kind !== 'question');
    const anchor = reqs[reqs.length - 1] || null; // newest live requirement owns mirrored todos
    const sync = (iid, rawTitle, rawStatus) => {
      // A todo title is host/model text and is persisted (events.jsonl, graph.json, checkpoints) like a prompt:
      // redact it the same way the requirement text is, before it is stored or compared.
      const title = rawTitle ? clip(redactText(String(rawTitle)).text, 200) : rawTitle;
      let taskId = g.getBinding(iid)?.taskId;
      if (!taskId || !g.state.tasks[taskId]) {
        const dup = Object.values(g.state.tasks).find((t) => t.status !== 'cancelled' && title && t.title === title);
        if (dup) taskId = dup.id;
        else if (title && anchor) {
          const t = g.addTask({ reqIds: [anchor.id], title, workstream: anchor.ws });
          if (t) { g.addAc({ taskId: t.id, reqId: anchor.id }); taskId = t.id; }
        }
        if (taskId) g.bindTaskInstance(iid, taskId);
      }
      const cur = taskId && g.state.tasks[taskId];
      // null = the update names no status: the task keeps the one it has.
      const status = rawStatus === null && cur ? cur.status : TODO_STATUS[String(rawStatus || 'pending').toLowerCase()] || 'pending';
      if (cur && cur.status !== status && cur.status !== 'verified' && g.setTaskStatus(taskId, status)) changed = true;
      else if (cur && !changed) changed = true; // task created/bound
      return cur ? taskId : null;
    };
    // An update of a task created before keys named the session finds it under the old key. The old key says nothing about
    // the owner, so it is followed only when every prompt of the mission up to that binding is this session's.
    const adopt = (k) => {
      const iid = iidOf('task', sessionKey, k); if (g.getBinding(iid)) return;
      const old = sessionlessIid(k); const taskId = g.getBinding(old)?.taskId; if (!taskId || !g.state.tasks[taskId]) return;
      const boundAt = Math.max(0, ...readEventsOfKinds(projectRoot, mid, ['bind']).filter((e) => e.data?.iid === old).map((e) => Number(e.ts) || 0)) || Infinity;
      const earlier = listPrompts(projectRoot, mid).filter((p) => !(Number(p.ts) > boundAt));
      if (earlier.length && earlier.every((p) => p.sessionKey === sessionKey)) g.bindTaskInstance(iid, taskId);
    };
    if (tool === 'TodoWrite') {
      for (const t of (Array.isArray(input.todos) ? input.todos : []).slice(0, 100)) sync(iidOf('todo', sessionKey, t.id || t.content), t.content || t.subject, t.status);
    } else if (tool === 'TaskCreate') {
      const idMatch = /"id"\s*:\s*"?(\w+)"?|#(\d+)/.exec(responseText(payload));
      const key = idMatch ? (idMatch[1] || idMatch[2]) : input.subject;
      sync(iidOf('task', sessionKey, key), input.subject || input.title, input.status || 'pending');
    } else if (tool === 'TaskUpdate') {
      const key = input.taskId ?? input.id;
      for (const k of [key, input.addBlockedBy, input.addBlocks].flat().slice(0, 100)) if (k !== undefined && k !== null) adopt(k);
      const id = key !== undefined ? sync(iidOf('task', sessionKey, key), input.subject || input.title || null, input.status ?? null) : null;
      const other = (k) => g.getBinding(iidOf('task', sessionKey, k))?.taskId;
      const list = (v) => (Array.isArray(v) ? v.slice(0, 50) : []);
      if (id) {
        for (const k of list(input.addBlockedBy)) if (other(k) && other(k) !== id) g.addEdge({ from: id, to: other(k), type: 'DEPENDS_ON' });
        for (const k of list(input.addBlocks)) if (other(k) && other(k) !== id) g.addEdge({ from: other(k), to: id, type: 'DEPENDS_ON' });
      }
    }
    }, { shouldPersist: () => changed });
    return { ok: true, changed };
  } catch { return { ok: false, changed: false }; }
}

// An event is written for observability only: a stalled volume must not keep the text from the session.
const EVENT_WAIT_MS = 200;
async function emitEvents(projectRoot, events) {
  let timer;
  const all = (async () => { for (const [type, payload] of events) await emitEvent(projectRoot, type, payload); })();
  await Promise.race([all, new Promise((resolve) => { timer = setTimeout(resolve, EVENT_WAIT_MS); })]);
  clearTimeout(timer);
}

// `onReady(text)` (here and in the restore): called with the text as soon as it exists, before anything else is written.
export async function preCompactStep({ projectRoot, payload, config, onReady } = {}) {
  try {
    if (!missionEnabled(config ?? readConfig(projectRoot))) return '';
    const sessionKey = sessionKeyOf(payload);
    const mid = existingMissionId(projectRoot, sessionKey);
    if (!mid) return '';
    const git = gitInfo(projectRoot);
    const r = await withMissionLock(projectRoot, mid, async () => {
      const g = await loadGraph({ projectRoot, missionId: mid });
      const prev = latestCheckpoint(projectRoot, mid);
      const cp = await writeCheckpoint({ projectRoot, missionId: mid, trigger: 'pre-compact', git, graph: g });
      const findings = detectDrift(g, { checkpoint: prev || cp });
      await buildWorkingMemory({ projectRoot, missionId: mid, graph: g });
      recordCompaction({ projectRoot, missionId: mid });
      return { cp, findings };
    }, { deadlineMs: 800 });
    if (!r.ok || !r.value?.cp) return '';
    const { cp, findings } = r.value;
    const warn = findings.filter((f) => f.severity === 'warn');
    const note = `[mission ${mid}] checkpoint #${cp.seq} saved. In the summary keep: objective, active requirement ids (R-*), pending work separate from done, hypotheses marked unverified, owner STOP/blockers.${warn.length ? ` Drift: ${warn.slice(0, 3).map((f) => `${f.code} ${f.ref}`).join(', ')}.` : ''}`;
    const text = redactText(note).text.slice(0, NOTE_CAP);
    onReady?.(text);
    await emitEvents(projectRoot, [
      ['CONTEXT_PRESSURE_DETECTED', { missionId: mid, trigger: String(payload?.trigger || 'pre-compact').slice(0, 20) }],
      ['CHECKPOINT_SAVED', { missionId: mid, seq: cp.seq }],
      ['COMPACT_STARTED', { missionId: mid, trigger: String(payload?.trigger || '').slice(0, 20) }],
    ]);
    return text;
  } catch { return ''; }
}

/** The mission text with what the rescue bundle adds: lines the mission already states are dropped, the rest fills the cap. */
export function joinRescue(mission, rescue) {
  const rescueText = String(rescue || '');
  if (!mission) return rescueText.slice(0, COMBINED_RESTORE_CAP);
  const seen = new Set(mission.split('\n').map((l) => l.trim()).filter(Boolean));
  const rescueUnique = rescueText.split('\n').filter((l) => !l.trim() || !seen.has(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const room = COMBINED_RESTORE_CAP - mission.length - 1;
  return (rescueUnique && room > 200 ? `${mission}\n${rescueUnique.slice(0, room)}` : mission).slice(0, COMBINED_RESTORE_CAP);
}

// `room`: what the host still shows of this hook's output; the mission is fitted to it, not cut at its end.
export async function sessionRestoreStep({ projectRoot, payload, rescue = '', config, onReady, room = COMBINED_RESTORE_CAP } = {}) {
  try {
    let mission = '';
    if (missionEnabled(config ?? readConfig(projectRoot))) {
      const sessionKey = sessionKeyOf(payload);
      const mid = existingMissionId(projectRoot, sessionKey);
      if (mid) {
        const git = gitInfo(projectRoot);
        const compacted = payload?.source === 'compact';
        const ended = compacted ? [] : await settleEndedHosts({ projectRoot, missionId: mid });
        const render = { projectRoot, missionId: mid, sessionKey, git, maxChars: Math.min(MISSION_RESTORE_CAP, room), full: compacted };
        let r = await withMissionLock(projectRoot, mid, async () => {
          const out = await renderRestore(render);
          onReady?.(out.text);
          recordInjection(out.text.length, { projectRoot, missionId: mid, hash: out.hash, deduped: out.deduped });
          return out;
        }, { deadlineMs: 800 });
        // Another process holds the mission: the files are replaced atomically, so the task can still be read and told.
        if (!r.ok) r = { ok: true, value: await renderRestore({ ...render, readOnly: true }) };
        if (r.value?.text) {
          mission = r.value.text;
          if (ended.length) mission = `${`[mission] host ended: ${ended.length} worker(s) stopped with the earlier host process and will not report; slot and files are free again. Check what is on disk, then redo what is missing: ${ended.slice(0, 4).map((d) => `${d.toolUseId} ${clip(d.description, 60)}${d.files.length ? ` (${d.files.slice(0, 3).join(', ')})` : ''}`).join('; ')}`.slice(0, 600)}\n${mission}`;
          onReady?.(mission);
          await emitEvents(projectRoot, [['SESSION_RESTORED', { missionId: mid, chars: mission.length, deduped: r.value.deduped === true }]]);
        }
      }
    }
    return joinRescue(mission, rescue);
  } catch { return String(rescue || '').slice(0, COMBINED_RESTORE_CAP); }
}
