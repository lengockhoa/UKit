#!/usr/bin/env node
// Repo-only observation harness, scenario family S30 "goal" (V5-02: activate one Goal automatically at first dispatch).
//
// Packs the CURRENT candidate (npm pack into a temp dir; or --tarball), installs it globally into an isolated npm prefix
// with an isolated HOME, runs `ukit install` in disposable git projects, then drives the goal-admission surface through
// (a) the exact hook commands registered in the installed .claude/settings.json (UserPromptSubmit / PreToolUse /
// PostToolUse / SessionStart / Stop payloads piped to them: mode "replay") and (b) the installed `ukit mission` CLI
// (the Codex path: mode "cli"). Every assertion reads the installed project's own mission store
// (.ukit/storage/mission/<id>/events*.jsonl, journal*.jsonl) or CLI output; nothing is computed by the harness.
// Nothing here is a live host turn: no model ran, no host enforced a hook decision.
//
// Output: a redacted record { kind: 'ukit-v5-02-goal-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each proved item.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-02.json)
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redact, redactDeep } from './v5-director-playbook-live.mjs';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
export const KIND = 'ukit-v5-02-goal-installed';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  password: ['Hunter2', 'GoalPw77'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'GOALKEY0123456789ab'].join(''),
  homeName: ['planted', 'goalname'].join(''),
};

// ---------------------------------------------------------------- pure helpers (unit-tested)
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** Which of `needles` (name -> string) occur in any of `files` (name -> text)? Returns [{file, needle}], empty when clean. */
export function scanForLeaks(files, needles) {
  const hits = [];
  for (const [file, text] of Object.entries(files)) for (const [name, n] of Object.entries(needles)) if (n && String(text).includes(n)) hits.push({ file, needle: name });
  return hits;
}

/** Ids of the requirements of a ledger that are not `done`, as 3-digit strings. */
export function openIdsOf(ledger) {
  return (ledger?.requirements || []).filter((r) => r.status !== 'done').map((r) => String(r.id));
}

/** The permissionDecisionReason of the first hook result that denied, else null. Non-JSON stdout is ignored. */
export function denyOf(results) {
  for (const r of results || []) {
    let o = null; try { o = JSON.parse(String(r.stdout || '').trim() || 'null'); } catch { o = null; }
    const h = o?.hookSpecificOutput;
    if (h?.permissionDecision === 'deny') return String(h.permissionDecisionReason || 'deny');
    if (o?.decision === 'block' && r.event === 'PreToolUse') return String(o.reason || 'block');
  }
  return null;
}

/** Concatenated additionalContext of all hook results (UserPromptSubmit / SessionStart). */
export function contextOf(results) {
  const out = [];
  for (const r of results || []) {
    let o = null; try { o = JSON.parse(String(r.stdout || '').trim() || 'null'); } catch { o = null; }
    const c = o?.hookSpecificOutput?.additionalContext;
    if (typeof c === 'string') out.push(c);
    else if (String(r.stdout || '').trim() && !o) out.push(String(r.stdout));
  }
  return out.join('\n');
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S30 check covers the specific subject of this item', checks: [] };
  const list = ids.map((id) => checkById[id] || { id, ok: null, observed: '' });
  const nonEmpty = (c) => c.observed !== undefined && c.observed !== null && String(typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed)).trim() !== '' && JSON.stringify(c.observed) !== '{}';
  const bad = list.find((c) => c.ok !== true) || list.find((c) => !nonEmpty(c));
  if (bad) return { verdict: 'not-proved', why: bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} failed` : `check ${bad.id} had no observed data`, checks: ids };
  return { verdict: 'proved', why: entry.basis || ids.join(', '), checks: ids };
}

/** An id listed in `proved` keeps its explicit basis; every other open id gets the first matching reason, else the default. */
export function buildItems(openIds, itemMap, checkById) {
  return openIds.map((id) => {
    const ent = itemMap.proved[id];
    if (ent) return { item: `V5-02:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `V5-02:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    '047': { checks: ['S30.nested-under-parent'], basis: 'a PreToolUse Agent launch carrying a subagent agent_id in the same session was recorded on the parent\'s existing goal (same goalId, parentAgent set, no second goal.activate); a launch in another session opened its own goal (control)' },
    '280': { checks: ['S30.replay-same-tool-use-id', 'S30.concurrent-first-dispatch'], basis: 'intended counts (1 goal.activate per session, 1 dispatch event per tool_use_id) were compared with the events the installed hooks wrote for a replayed PreToolUse and for two concurrent first dispatches of a fresh session' },
    '308': { checks: ['S30.other-session-new-goal', 'S30.unrelated-goal-preserved'], basis: 'while a distinct task started in another session (new goal, cited by its goal.activate seq), the first session\'s events were unchanged and its next dispatch was admitted on its original goalId (cited by dispatch seq)' },
    '320': { checks: ['S30.unrelated-goal-preserved', 'S30.nested-under-parent'], basis: 'a new host session placed in the same project (session placement) left the existing session\'s goal, dispatches and admission usable; a launch attached to a parent subagent (attached ownership) stayed on the parent goal without disturbing it' },
    '451': { checks: ['S30.stop-fences-new-dispatch', 'S30.stop-survives-session-restart-replay', 'S30.refused-resume-keeps-fence', 'S30.resume-after-release'], basis: 'an owner STOP recorded goal.stop naming the running dispatch and denied new dispatches; the stop and the goal identity survived replayed compact/resume SessionStart hooks and an acknowledgement; a refused resume kept the fence; the recorded resume reopened the same goalId' },
    '095': { checks: ['S30.native-status-cli', 'S30.activation-native-support'], basis: 'the installed CLI reports omp as unobservable and Claude without a transcript as unknown with the exact reason, and each goal.activate records the native support level with a fallbackReason (counterfactual: a transcript with an active native goal yields mode native)' },
    '087': { checks: ['S30.native-met-not-closure'], basis: 'a replayed Claude Stop hook with a native goal judged met or cleared recorded goal.continuation with nativeMetIsNotClosure and left the UKit goal open (no goal.close; close-check not closable); an active native goal recorded owner host-native-goal without that flag (control)' },
    '443': { checks: ['S30.steering-keeps-binding'], basis: 'after a steering prompt the goal stays bound to the original prompt id, and the installed `ukit mission raw` returns both the original and the latest steering text verbatim' },
    '445': { checks: ['S30.source-package-installed-same'], basis: 'goal.mjs, hooks.mjs, controller.mjs, native-goal.mjs, plan.mjs and the mission CLI are byte-identical between the edited source, the packed package and the installed project copy' },
    '251': { checks: ['S30.steering-keeps-binding', 'S30.unrelated-goal-preserved'], basis: 'a new owner prompt (material input to admission) did not re-activate or rebind the session goal, and the next dispatch was admitted on it; another session\'s state stayed untouched' },
  },
  defaultReason: 'no S30 check covers the specific subject of this item (it is a process/conduct/reporting instruction, a generic acceptance wording, or needs a live host turn, another platform, a baseline or an update path this installed replay harness did not produce)',
  reasons: [
    { ids: ['001', '002', '021', '041', '061', '081', '101', '121', '141', '161', '181', '201', '221', '241', '261', '281', '381', '421', '441', '461', '481', '500'], reason: 'section heading / whole-workstream outcome: it bundles live long-request, sol-review and host-turn obligations beyond this replay harness' },
    { ids: ['242', '243', '322', '323', '325', '342', '343', '344', '422'], reason: 'needs a real host run (ordinary long request, installed sol-review, real background job, reconnect) — replayed hook payloads are not that' },
    { ids: ['103'], reason: 'owner (session) and project mismatches were shown to get new goals, but no task-provenance mismatch (a new task after the goal closed in the same session) was driven: goal close was not run' },
    { ids: ['186'], reason: 'the resume was checked against controller authority only; validation against the current scope was not exercised' },
    { ids: ['185'], reason: 'the stop survived replayed compact/resume SessionStart hooks only; a real host compaction, reconnect and native goal change were not performed' },
    { ids: ['140'], reason: 'worker, background test and reviewer launches were replayed as hook payloads; no real background test job or reviewer ran' },
    { ids: ['040', '094', '155', '216', '222', '223', '260', '310', '333', '356', '379', '389', '412', '435', '456', '457', '495'], reason: 'no baseline candidate was measured, so no comparison or improvement is claimed' },
    { ids: ['017', '427'], reason: 'the Vietnamese owner-facing report is produced by the host model, not observed here' },
    { ids: ['288', '289', '290', '291', '292', '293', '294', '295', '296', '297', '298', '299', '300', '489'], reason: 'native goal capability was read from transcript fixtures and CLI only; live Codex app-server and live Claude /goal were not exercised' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null;
const DATA = { checks: {}, order: [], steps: [], measurements: {}, limits: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const cap = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 300) }); return r; };
function check(id, ok, observed, why, mode = 'replay') {
  const cid = `S30.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

const git = (p, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p });
function mkProject(name) {
  const p = path.join(W, name);
  fs.mkdirSync(path.join(p, 'src'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'reports.js'), 'export const rows = [];\n');
  git(p, 'init', '-q'); git(p, 'add', '.'); git(p, 'commit', '-qm', 'init');
  return p;
}
const ukitIn = (proj, args, o = {}) => sh('ukit', args, { cwd: proj, env: baseEnv(), timeout: o.timeout || 120000 });
function installProject(name) {
  const p = mkProject(name);
  const r = step(`ukit install (${name})`, ukitIn(p, ['install']));
  if (r.exit !== 0) throw new Error(`ukit install failed in ${name}: ${cap(r.out, 300)}`);
  return p;
}
/** Hook command groups the installed .claude/settings.json registers for `event` whose matcher accepts `tool`. */
function hookGroups(proj, event, tool) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  return (s?.hooks?.[event] || []).filter((g) => !g.matcher || new RegExp(`^(?:${g.matcher})$`).test(tool || ''));
}
/** Replay a hook payload through the exact commands the installed .claude/settings.json registers for the event. */
function hook(proj, event, tool, payload) {
  const res = [];
  for (const g of hookGroups(proj, event, tool)) {
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...(tool ? { tool_name: tool } : {}), ...payload }), env: baseEnv({ CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      res.push({ event, exit: r.exit, stdout: r.stdout, stderr: r.stderr, ms: r.ms });
    }
  }
  return res;
}
/** Same as hook(), but every command runs asynchronously so several payloads can race. */
function hookAsync(proj, event, tool, payload) {
  const runs = [];
  for (const g of hookGroups(proj, event, tool)) {
    for (const h of g.hooks) {
      runs.push(new Promise((resolve) => {
        const c = spawn('sh', ['-c', h.command], { cwd: proj, timeout: 300000, env: baseEnv({ CLAUDE_PROJECT_DIR: proj }) });
        let out = ''; let err = '';
        c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
        c.on('close', (code) => resolve({ event, exit: code, stdout: out, stderr: err }));
        c.stdin.end(JSON.stringify({ hook_event_name: event, cwd: proj, ...(tool ? { tool_name: tool } : {}), ...payload }));
      }));
    }
  }
  return Promise.all(runs);
}
const prompt = (proj, session, text, extra = {}) => hook(proj, 'UserPromptSubmit', '', { session_id: session, prompt: text, ...extra });
const agentPayload = (session, id, extra = {}) => ({ session_id: session, tool_use_id: id, tool_input: { description: `worker ${id}`, prompt: `Implement part ${id} of the CSV export in src/export-${id}.js and report back.`, subagent_type: 'general-purpose', ...(extra.input || {}) }, ...(extra.payload || {}) });
const agent = (proj, session, id, extra = {}) => hook(proj, 'PreToolUse', 'Agent', agentPayload(session, id, extra));
const agentDone = (proj, session, id) => hook(proj, 'PostToolUse', 'Agent', { session_id: session, tool_use_id: id, tool_input: { description: `worker ${id}` }, tool_response: { content: [{ type: 'text', text: 'done' }] } });

const missionRoot = (p) => path.join(p, '.ukit', 'storage', 'mission');
const activeOf = (p) => readJson(path.join(missionRoot(p), 'active.json'));
const missionIdOf = (p) => activeOf(p)?.activeMissionId || null;
/** Every segment of <base>*.jsonl in the mission directory, de-duplicated by id. */
function readSegments(p, base) {
  const mid = missionIdOf(p);
  if (!mid) return [];
  const dir = path.join(missionRoot(p), mid);
  if (!exists(dir)) return [];
  const names = fs.readdirSync(dir).filter((n) => new RegExp(`^${base}(\\.\\d{4})?\\.jsonl$`).test(n)).sort((a, b) => (a === `${base}.jsonl` ? 1 : b === `${base}.jsonl` ? -1 : a.localeCompare(b)));
  const seen = new Set(); const out = [];
  for (const n of names) for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const k = o.id || o.promptId || line;
    if (seen.has(k)) continue; seen.add(k); out.push(o);
  }
  return out;
}
const events = (p) => readSegments(p, 'events').sort((a, b) => (a.seq || 0) - (b.seq || 0));
const evs = (p, kind, session = null) => events(p).filter((e) => e.kind === kind && (!session || e.sessionKey === session));
const prompts = (p, session) => readSegments(p, 'journal').filter((x) => x.origin === 'user' && (!session || x.sessionKey === session));
const dispatchEv = (p, id) => evs(p, 'dispatch').filter((e) => e.data?.toolUseId === id);
const endEv = (p, id) => evs(p, 'dispatch.end').filter((e) => e.data?.toolUseId === id);
const statusLine = (p, session) => (ukitIn(p, ['mission', 'status', '--session', session]).stdout.split('\n').find((l) => /mission goal /.test(l)) || '').trim();

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const tgzSha = crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64');
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${tgzSha}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version', 'cli');
  const M = 'template_project/.claude/ukit/runtime/mission/';
  const files = [`${M}goal.mjs`, `${M}hooks.mjs`, `${M}controller.mjs`, `${M}native-goal.mjs`, `${M}plan.mjs`, 'src/cli/commands/mission.js'];
  const rows = files.map((rel) => {
    const repoSha = sha256(fs.readFileSync(path.join(REPO, rel)));
    const pkgSha = sha256(fs.readFileSync(path.join(pkgDir, rel)));
    const projRel = rel.startsWith('template_project/') ? rel.replace('template_project/', '') : null;
    const projSha = projRel && exists(path.join(proj, projRel)) ? sha256(fs.readFileSync(path.join(proj, projRel))) : null;
    return { file: rel, sha256: repoSha.slice(0, 16), repoEqualsPackage: repoSha === pkgSha, installedProjectCopyEqualsPackage: projRel ? projSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.repoEqualsPackage && r.installedProjectCopyEqualsPackage !== false), rows, 'edited repo source, the packed package and the installed project copy of the goal runtime are byte-identical', 'cli');
  const settings = readJson(path.join(proj, '.claude', 'settings.json'));
  const cmds = Object.values(settings?.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
  const viaRunner = cmds.filter((c) => c.includes('${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs'));
  const forTool = (ev, t) => hookGroups(proj, ev, t).length;
  const reg = { preToolUseAgent: forTool('PreToolUse', 'Agent'), preToolUseTask: forTool('PreToolUse', 'Task'), postToolUseAgent: forTool('PostToolUse', 'Agent'), userPromptSubmit: forTool('UserPromptSubmit', ''), stop: forTool('Stop', ''), sessionStart: forTool('SessionStart', '') };
  check('hook-entry-points-resolve', cmds.length > 10 && viaRunner.length === cmds.length && Object.values(reg).every((n) => n > 0), { hookCommands: cmds.length, viaInstalledChainRunner: viaRunner.length, groupsMatching: reg }, 'every registered hook command runs the installed hook-chain-runner, and the dispatch tools (Agent, Task) plus prompt/stop/session-start events each have a registered group');
}

/** First dispatch activates exactly one goal bound to the owner prompt; replay and parallel starts add none. */
async function scenarioActivation(P) {
  const S = 'a1';
  hook(P, 'SessionStart', '', { session_id: S, source: 'startup' });
  const original = 'Add a CSV export to the reports page with a header row and cover it with tests.';
  prompt(P, S, original);
  const bash = hook(P, 'PreToolUse', 'Bash', { session_id: S, tool_use_id: 'tu-a1-bash', tool_input: { command: 'ls src' } });
  const actBefore = evs(P, 'goal.activate', S).length;
  const lineBefore = statusLine(P, S);
  check('no-goal-before-dispatch', actBefore === 0 && lineBefore === '' && prompts(P, S).length === 1 && bash.every((r) => r.exit === 0), { userPromptsJournaled: prompts(P, S).length, goalActivateEvents: actBefore, nonDispatchToolPreToolUseExits: bash.map((r) => r.exit), statusGoalLine: lineBefore || '(none)' }, 'an owner prompt and a non-dispatch tool call are journaled but activate no goal: activation waits for the first agent dispatch');
  const t0 = Date.now();
  const first = agent(P, S, 'tu-a1-1');
  DATA.measurements.firstDispatchHookMs = { ms: Date.now() - t0, hooks: first.length, note: 'wall time of all PreToolUse Agent hook commands for the activating dispatch, one run' };
  const act = evs(P, 'goal.activate', S);
  const pr = prompts(P, S)[0];
  const d1 = dispatchEv(P, 'tu-a1-1');
  const line = statusLine(P, S);
  check('first-dispatch-activates-one-goal', act.length === 1 && act[0].data.promptId === pr?.promptId && d1.length === 1 && d1[0].data.goalId === act[0].data.goalId && d1[0].data.host === 'claude' && !denyOf(first) && line.includes(act[0].data.goalId), { goalActivateEvents: act.length, goalId: act[0]?.data.goalId, boundPromptId: act[0]?.data.promptId, firstUserPromptId: pr?.promptId, dispatchGoalId: d1[0]?.data.goalId, dispatchHost: d1[0]?.data.host, dispatchSeq: d1[0]?.seq, activateSeq: act[0]?.seq, denied: denyOf(first), statusGoalLine: line }, 'the first PreToolUse Agent payload writes one goal.activate bound to the session\'s first owner prompt and one dispatch event on that goal, and `ukit mission status` reports it');
  const G = act[0]?.data.goalId;
  const replay = agent(P, S, 'tu-a1-1');
  check('replay-same-tool-use-id', evs(P, 'goal.activate', S).length === 1 && dispatchEv(P, 'tu-a1-1').length === 1 && !denyOf(replay), { intended: { goalActivate: 1, dispatchEventsForId: 1 }, observed: { goalActivate: evs(P, 'goal.activate', S).length, dispatchEventsForId: dispatchEv(P, 'tu-a1-1').length }, replayDenied: denyOf(replay) }, 'a replayed PreToolUse for the same tool_use_id (host retry) neither re-activates nor records a second dispatch');
  // Race: two first dispatches of a fresh session start at the same time.
  const R = 'r1';
  prompt(P, R, 'Write the README section for the CSV export.');
  const [x, y] = await Promise.all([hookAsync(P, 'PreToolUse', 'Agent', agentPayload(R, 'tu-r1-a')), hookAsync(P, 'PreToolUse', 'Agent', agentPayload(R, 'tu-r1-b'))]);
  const ra = evs(P, 'goal.activate', R);
  const rd = evs(P, 'dispatch', R);
  check('concurrent-first-dispatch', ra.length === 1 && rd.length === 2 && rd.every((e) => e.data.goalId === ra[0].data.goalId) && !denyOf(x) && !denyOf(y), { intended: { goalActivate: 1, dispatchEvents: 2, distinctGoalIds: 1 }, observed: { goalActivate: ra.length, dispatchEvents: rd.length, distinctGoalIds: new Set(rd.map((e) => e.data.goalId)).size }, hookExits: [...x, ...y].map((r) => r.exit) }, 'two concurrent first PreToolUse Agent hooks of one session produce exactly one goal.activate and two dispatches on it (activation is check-and-set under the mission lock)');
  return { S, G, original };
}

/** Nested worker launch, background test job and reviewer all attach to the parent goal; return paths settle them. */
function scenarioNested(P, st) {
  const { S, G } = st;
  const before = evs(P, 'goal.activate').length;
  const nested = agent(P, S, 'tu-a1-n1', { payload: { agent_id: 'agent-worker-7' } });
  const n = dispatchEv(P, 'tu-a1-n1')[0];
  const C = 'c-ctrl';
  prompt(P, C, 'Rename the billing helper.');
  agent(P, C, 'tu-c-1');
  const cAct = evs(P, 'goal.activate', C)[0];
  check('nested-under-parent', n?.data.goalId === G && n?.data.parentAgent === 'agent-worker-7' && evs(P, 'goal.activate', S).length === 1 && !denyOf(nested) && cAct && cAct.data.goalId !== G && evs(P, 'goal.activate').length === before + 1, { parentGoalId: G, nestedDispatchGoalId: n?.data.goalId, parentAgent: n?.data.parentAgent, goalActivateInParentSession: evs(P, 'goal.activate', S).length, controlOtherSessionGoalId: cAct?.data.goalId, goalActivateDelta: evs(P, 'goal.activate').length - before }, 'a launch from inside a subagent (agent_id set, same session) joins the parent goal and names its parent; only the unrelated control session opens a new goal');
  const bg = hook(P, 'PostToolUse', 'Bash', { session_id: S, tool_use_id: 'tu-a1-bg', tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bgq1' } });
  const rv = agent(P, S, 'tu-a1-rv', { input: { subagent_type: 'code-reviewer', description: 'review the CSV export diff' } });
  agentDone(P, S, 'tu-a1-1');
  prompt(P, S, '<task-notification> <task-id>bgq1</task-id> <status>completed</status> <summary>tests passed</summary> </task-notification>');
  const job = evs(P, 'goal.job', S).find((e) => e.data.taskId === 'bgq1');
  const jobEnd = evs(P, 'goal.job.end', S).find((e) => e.data.taskId === 'bgq1');
  const rev = dispatchEv(P, 'tu-a1-rv')[0];
  const wEnd = endEv(P, 'tu-a1-1')[0];
  check('assignments-attach-to-goal', job?.data.goalId === G && rev?.data.goalId === G && rev?.data.subagentType === 'code-reviewer' && wEnd?.data.status === 'completed' && jobEnd?.data.status === 'completed' && evs(P, 'goal.activate', S).length === 1 && bg.every((r) => r.exit === 0) && !denyOf(rv), { goalId: G, backgroundJob: { goalId: job?.data.goalId, command: job?.data.command, endStatus: jobEnd?.data.status }, reviewer: { goalId: rev?.data.goalId, subagentType: rev?.data.subagentType }, workerReturn: { status: wEnd?.data.status, goalId: wEnd?.data.goalId }, goalActivateInSession: evs(P, 'goal.activate', S).length }, 'a replayed background test launch, a reviewer dispatch and the worker/job return paths (PostToolUse, task-notification) are all recorded on the one session goal');
}

/** A steering prompt keeps the binding; original and latest steering stay reachable through the installed CLI. */
function scenarioSteering(P, st) {
  const { S, G, original } = st;
  const steering = 'Also add a total row at the bottom of the CSV export.';
  prompt(P, S, steering);
  agent(P, S, 'tu-a1-2');
  const act = evs(P, 'goal.activate', S);
  const d2 = dispatchEv(P, 'tu-a1-2')[0];
  const ps = prompts(P, S).filter((x) => !String(x.text || '').startsWith('<task-notification>'));
  const origId = act[0]?.data.promptId;
  const lastId = ps[ps.length - 1]?.promptId;
  const rawOrig = ukitIn(P, ['mission', 'raw', origId || 'P-0', '--session', S]);
  const rawLast = ukitIn(P, ['mission', 'raw', lastId || 'P-0', '--session', S]);
  check('steering-keeps-binding', act.length === 1 && d2?.data.goalId === G && origId !== lastId && rawOrig.stdout.trim() === original && rawLast.stdout.trim() === steering, { goalActivateInSession: act.length, goalPromptId: origId, latestSteeringPromptId: lastId, nextDispatchGoalId: d2?.data.goalId, rawOriginalMatches: rawOrig.stdout.trim() === original, rawSteeringMatches: rawLast.stdout.trim() === steering, rawExits: [rawOrig.exit, rawLast.exit] }, 'a later owner prompt does not re-activate or rebind the goal; `ukit mission raw` returns the original requirement and the latest steering verbatim', 'replay');
}

/** Another session, another project and a codex CLI session each get their own goal; the first session is unaffected. */
function scenarioIsolation(P, st) {
  const { S, G } = st;
  const aSnap = JSON.stringify(events(P).filter((e) => e.sessionKey === S).map((e) => e.seq));
  const B = 'b1';
  hook(P, 'SessionStart', '', { session_id: B, source: 'startup' });
  prompt(P, B, 'Fix the login redirect loop on the settings page.');
  agent(P, B, 'tu-b1-1');
  const bAct = evs(P, 'goal.activate', B)[0];
  const bPrompt = prompts(P, B)[0];
  check('other-session-new-goal', bAct && bAct.data.goalId !== G && bAct.data.promptId === bPrompt?.promptId && dispatchEv(P, 'tu-b1-1')[0]?.data.goalId === bAct.data.goalId, { firstSessionGoalId: G, otherSessionGoalId: bAct?.data.goalId, otherSessionBoundPromptId: bAct?.data.promptId, otherSessionFirstPromptId: bPrompt?.promptId, otherActivateSeq: bAct?.seq }, 'a distinct task in another session of the same project opens its own goal bound to its own prompt');
  const aSnapAfter = JSON.stringify(events(P).filter((e) => e.sessionKey === S).map((e) => e.seq));
  const again = agent(P, S, 'tu-a1-3');
  const d3 = dispatchEv(P, 'tu-a1-3')[0];
  check('unrelated-goal-preserved', aSnap === aSnapAfter && d3?.data.goalId === G && !denyOf(again) && statusLine(P, S).includes(G) && statusLine(P, B).includes(bAct?.data.goalId), { firstSessionEventsUnchangedDuringOtherTask: aSnap === aSnapAfter, firstSessionNextDispatch: { goalId: d3?.data.goalId, seq: d3?.seq, denied: denyOf(again) }, statusFirst: statusLine(P, S), statusOther: statusLine(P, B) }, 'while the other task started, no event of the first session was written; afterwards the first session dispatches again on its original goal and both goals are reported separately');
  const same = agent(P, S, 'tu-a1-4');
  check('same-session-reuses-goal', dispatchEv(P, 'tu-a1-4')[0]?.data.goalId === G && evs(P, 'goal.activate', S).length === 1 && !denyOf(same), { goalId: G, dispatchGoalId: dispatchEv(P, 'tu-a1-4')[0]?.data.goalId, goalActivateInSession: evs(P, 'goal.activate', S).length }, 'a further dispatch in the same session and project reuses the bound goal');
  const Q = installProject('p-other');
  prompt(Q, S, 'Add a CSV export to the reports page with a header row and cover it with tests.');
  agent(Q, S, 'tu-a1-1');
  const qAct = evs(Q, 'goal.activate', S)[0];
  check('other-project-new-goal', qAct && qAct.data.goalId !== G && missionIdOf(Q) !== missionIdOf(P) && evs(P, 'goal.activate', S).length === 1, { firstProjectMission: missionIdOf(P), otherProjectMission: missionIdOf(Q), firstProjectGoalId: G, otherProjectGoalId: qAct?.data.goalId, sameSessionIdAndToolUseId: true }, 'the same session id, prompt text and tool_use_id in another project get that project\'s own mission and goal; nothing is reused across projects');
  // Codex path (no hooks): capture + dispatch start through the CLI.
  const X = 'x-codex';
  const cap1 = ukitIn(P, ['mission', 'capture', 'Add pagination to the reports API.', '--session', X]);
  const s1 = ukitIn(P, ['mission', 'dispatch', 'start', 'cx1', 'Implement pagination in the reports API', '--session', X]);
  const s2 = ukitIn(P, ['mission', 'dispatch', 'start', 'cx2', 'Write tests for pagination', '--session', X]);
  const s1again = ukitIn(P, ['mission', 'dispatch', 'start', 'cx1', 'Implement pagination in the reports API', '--session', X]);
  const xa = evs(P, 'goal.activate', X);
  check('codex-cli-activation', cap1.exit === 0 && s1.exit === 0 && /goal activated/.test(s1.out) && s2.exit === 0 && !/goal activated/.test(s2.out) && xa.length === 1 && xa[0].data.engine === 'codex' && xa[0].data.goalId !== G && evs(P, 'dispatch', X).length === 2, { captureOutput: cap(cap1.stdout.trim(), 80), firstStart: cap(s1.stdout.trim(), 120), secondStart: cap(s2.stdout.trim(), 120), repeatedStart: { exit: s1again.exit, out: cap(s1again.out.trim(), 120) }, goalActivate: xa.length, engine: xa[0]?.data.engine, dispatchEvents: evs(P, 'dispatch', X).length }, 'on the hookless Codex path the first `ukit mission dispatch start` activates one goal (engine codex) and the second joins it', 'cli');
}

/** Native goal status: CLI per host, support recorded at activation, met/cleared never closes the UKit goal. */
function scenarioNative(P) {
  const tdir = path.join(W, 'transcripts'); fs.mkdirSync(tdir, { recursive: true });
  let tick = 0;
  const line = (o) => `${JSON.stringify({ timestamp: `2026-12-16T10:00:0${tick++}.000Z`, ...o })}\n`;
  const set = path.join(tdir, 'set.jsonl'); fs.writeFileSync(set, line({ type: 'user', message: { role: 'user', content: 'hi' } }) + line({ type: 'system', subtype: 'local_command', commandRun: { command: 'goal' }, content: '<local-command-stdout>Goal set: Ship the CSV export with tests</local-command-stdout>' }));
  const none = path.join(tdir, 'none.jsonl'); fs.writeFileSync(none, line({ type: 'system', subtype: 'local_command', commandRun: { command: 'goal' }, content: '<local-command-stdout>No goal set</local-command-stdout>' }));
  const met = path.join(tdir, 'met.jsonl'); fs.writeFileSync(met, line({ type: 'attachment', attachment: { type: 'goal_status', condition: 'Ship the CSV export with tests', met: true, reason: 'the export exists' } }));
  const cleared = path.join(tdir, 'cleared.jsonl'); fs.writeFileSync(cleared, line({ type: 'attachment', attachment: { type: 'goal_status', condition: 'Ship the CSV export with tests', met: true, sentinel: true } }));
  const active = path.join(tdir, 'active.jsonl'); fs.writeFileSync(active, line({ type: 'attachment', attachment: { type: 'goal_status', condition: 'Ship the CSV export with tests', met: false } }));
  const nat = (args) => { const r = ukitIn(P, ['mission', 'goal', 'native', ...args, '--json']); let j = null; try { j = JSON.parse(r.stdout); } catch { j = null; } return { exit: r.exit, j }; };
  const omp = nat(['--engine', 'omp']);
  const cNo = nat(['--engine', 'claude']);
  const cSet = nat(['--engine', 'claude', '--transcript', set]);
  const cNone = nat(['--engine', 'claude', '--transcript', none]);
  const cdx = nat(['--engine', 'codex']);
  check('native-status-cli', omp.j?.status === 'unobservable' && omp.j?.reason === 'omp-goal-interactive-only-no-readable-state' && cNo.j?.status === 'unknown' && cNo.j?.reason === 'no-transcript-path' && cSet.j?.status === 'active' && cSet.j?.condition === 'Ship the CSV export with tests' && cNone.j?.status === 'none' && cdx.j?.status === 'unknown' && cdx.j?.reason === 'no-thread-id', { omp: { status: omp.j?.status, reason: omp.j?.reason, source: omp.j?.source }, claudeNoTranscript: { status: cNo.j?.status, reason: cNo.j?.reason }, claudeGoalSet: { status: cSet.j?.status, condition: cSet.j?.condition }, claudeNoGoal: { status: cNone.j?.status }, codexNoThread: { status: cdx.j?.status, reason: cdx.j?.reason } }, 'the installed `ukit mission goal native` reports what each host adapter can observe: omp unobservable, Claude without a transcript unknown, Claude with a set goal active, Codex without a thread id unknown — each with its exact reason', 'cli');
  const act = (session, extra, harness = null) => {
    prompt(P, session, 'Profile the reports query and propose an index.', harness ? { ukit_harness: harness } : {});
    agent(P, session, `tu-${session}-1`, { payload: { ...extra, ...(harness ? { ukit_harness: harness } : {}) } });
    return evs(P, 'goal.activate', session)[0]?.data.support || null;
  };
  const sNo = act('n-none', {});
  const sSet = act('n-set', { transcript_path: set });
  const sNotSet = act('n-notset', { transcript_path: none });
  const sOmp = act('n-omp', {}, 'omp');
  check('activation-native-support', sNo?.mode === 'ukit-continuation' && sNo?.fallbackReason === 'native-state-unknown' && sSet?.mode === 'native' && sSet?.continuationOwner === 'host-native-goal' && sNotSet?.mode === 'ukit-continuation' && sNotSet?.fallbackReason === 'native-goal-not-set' && sOmp?.mode === 'ukit-continuation' && sOmp?.fallbackReason === 'native-unavailable' && sOmp?.host === 'omp', { claudeNoTranscript: { mode: sNo?.mode, fallbackReason: sNo?.fallbackReason, limits: sNo?.limits }, claudeNativeGoalSet: { mode: sSet?.mode, continuationOwner: sSet?.continuationOwner, operation: sSet?.operation }, claudeNoNativeGoal: { mode: sNotSet?.mode, fallbackReason: sNotSet?.fallbackReason }, ompFixture: { host: sOmp?.host, mode: sOmp?.mode, fallbackReason: sOmp?.fallbackReason } }, 'each goal.activate records the support level actually observed: UKit continuation with an exact fallback reason when the native goal is unknown, unset or unobservable, native only when a set goal was read (counterfactual)');
  // Stop hook: a native goal judged met / cleared is reported, never treated as UKit closure.
  const N = 'n-set';
  const stop = (tp) => hook(P, 'Stop', '', { session_id: N, transcript_path: tp, stop_hook_active: false, last_assistant_message: 'The CSV export is in place.' });
  stop(met); stop(cleared); stop(active);
  const cont = evs(P, 'goal.continuation', N);
  const byStatus = Object.fromEntries(cont.map((e) => [e.data.native?.status, e.data]));
  const cc = ukitIn(P, ['mission', 'close-check', '--session', N]);
  check('native-met-not-closure', byStatus.met?.nativeMetIsNotClosure === true && byStatus.cleared?.nativeMetIsNotClosure === true && byStatus.active?.owner === 'host-native-goal' && byStatus.active?.nativeMetIsNotClosure === undefined && evs(P, 'goal.close', N).length === 0 && cc.exit !== 0 && statusLine(P, N).includes(evs(P, 'goal.activate', N)[0]?.data.goalId), { continuationEvents: cont.map((e) => ({ native: e.data.native?.status, owner: e.data.owner, nativeMetIsNotClosure: e.data.nativeMetIsNotClosure ?? false })), goalCloseEvents: evs(P, 'goal.close', N).length, closeCheck: { exit: cc.exit, line: cap(cc.stdout.split('\n')[0], 120) }, statusGoalLine: statusLine(P, N) }, 'replayed Stop hooks with a native goal judged met or cleared record nativeMetIsNotClosure and the UKit goal stays open (no goal.close, close-check not closable); an active native goal hands continuation to the host (control)');
}

/** Owner STOP fences new dispatches, survives restart replay, and only a recorded resume under controller authority reopens. */
function scenarioStop() {
  const P = installProject('p-stop');
  const S = 's1';
  prompt(P, S, 'Add a CSV export to the reports page.');
  agent(P, S, 'w1', { input: { run_in_background: true } });
  const G = evs(P, 'goal.activate', S)[0]?.data.goalId;
  const stopOut = contextOf(prompt(P, S, 'stop'));
  const stopEv = evs(P, 'goal.stop', S);
  const w2 = agent(P, S, 'w2');
  check('stop-fences-new-dispatch', /\[owner STOP\]/.test(stopOut) && stopOut.includes('w1') && stopEv.length === 1 && JSON.stringify(stopEv[0]?.data.running) === '["w1"]' && /Owner STOP is in effect/.test(denyOf(w2) || '') && endEv(P, 'w2')[0]?.data.reason === 'owner-stop', { stopContextNamesRunning: stopOut.includes('w1'), stopContextHead: cap(stopOut.split('\n').find((l) => l.includes('[owner STOP]')), 160), goalStopEvents: stopEv.length, runningAtStop: stopEv[0]?.data.running, newDispatchDenied: cap(denyOf(w2), 120), newDispatchEndReason: endEv(P, 'w2')[0]?.data.reason }, 'an owner STOP records one goal.stop naming the running dispatch, and the next PreToolUse Agent is denied and recorded as killed for owner-stop');
  hook(P, 'SessionStart', '', { session_id: S, source: 'compact' });
  hook(P, 'SessionStart', '', { session_id: S, source: 'resume' });
  prompt(P, S, 'ok');
  const w3 = agent(P, S, 'w3');
  const stopAgain = contextOf(prompt(P, S, 'stop'));
  check('stop-survives-session-restart-replay', /Owner STOP is in effect/.test(denyOf(w3) || '') && evs(P, 'goal.resume', S).length === 0 && evs(P, 'goal.stop', S).length === 1 && evs(P, 'goal.activate', S).length === 1 && statusLine(P, S).includes(G), { afterCompactResumeAndAck: { newDispatchDenied: cap(denyOf(w3), 80), goalResumeEvents: evs(P, 'goal.resume', S).length }, duplicateStopAddsNoEvent: evs(P, 'goal.stop', S).length === 1, secondStopContext: cap(stopAgain.split('\n').find((l) => l.includes('STOP')), 100), goalActivateEvents: evs(P, 'goal.activate', S).length, statusGoalLine: statusLine(P, S) }, 'after replayed compact and resume SessionStart hooks and an "ok" acknowledgement the same goal is still stopped and a new dispatch is still denied; a repeated STOP adds no second goal.stop');
  const acq = ukitIn(P, ['mission', 'controller', 'acquire', '--session', 's2']);
  const resume1 = contextOf(prompt(P, S, 'tiếp tục làm CSV export đi'));
  check('resume-refused-under-foreign-lease', acq.exit === 0 && evs(P, 'goal.resume', S).length === 0 && /stopped/.test(JSON.stringify(foldStatus(P, S))), { controllerAcquireBySecondSession: cap(acq.stdout.trim(), 80), goalResumeEvents: evs(P, 'goal.resume', S).length, goalStopped: foldStatus(P, S), resumePromptContext: cap(resume1, 160) }, 'while another session holds the controller lease, an explicit owner resume prompt records no goal.resume and the goal stays stopped');
  const rel = ukitIn(P, ['mission', 'controller', 'release', '--session', 's2']);
  const w4 = agent(P, S, 'w4');
  check('refused-resume-keeps-fence', rel.exit === 0 && /Owner STOP is in effect/.test(denyOf(w4) || '') && endEv(P, 'w4')[0]?.data.reason === 'owner-stop' && evs(P, 'goal.resume', S).length === 0, { controllerRelease: cap(rel.stdout.trim(), 80), dispatchAfterReleaseDenied: cap(denyOf(w4), 80), dispatchEndReason: endEv(P, 'w4')[0]?.data.reason, goalResumeEvents: evs(P, 'goal.resume', S).length }, 'the refused resume lifted the journal STOP but not the goal stop: after the lease is released a new dispatch is still denied until a resume is recorded (regression: before the fix it was admitted)');
  prompt(P, S, 'tiếp tục làm CSV export đi, phần còn lại');
  const res = evs(P, 'goal.resume', S);
  const w5 = agent(P, S, 'w5');
  const d5 = dispatchEv(P, 'w5')[0];
  check('resume-after-release', res.length === 1 && res[0].data.goalId === G && d5?.data.goalId === G && !denyOf(w5) && endEv(P, 'w5').length === 0 && endEv(P, 'w1')[0]?.data.status === 'killed' && evs(P, 'goal.activate', S).length === 1, { goalResume: { count: res.length, goalId: res[0]?.data.goalId, seq: res[0]?.seq }, originalGoalId: G, nextDispatch: { goalId: d5?.data.goalId, denied: denyOf(w5), seq: d5?.seq }, stopRequestedWorkerSettled: endEv(P, 'w1')[0]?.data.status, goalActivateEvents: evs(P, 'goal.activate', S).length }, 'with no foreign lease the owner resume records goal.resume on the original goal, settles the stop-requested worker as killed, and the next dispatch is admitted on the same goalId');
}
/** goal stop/resume state as the installed `ukit mission status` cannot show it: read from the fold snapshot on disk. */
function foldStatus(P, S) {
  const stop = evs(P, 'goal.stop', S).length; const res = evs(P, 'goal.resume', S).length;
  return stop > res ? 'stopped' : 'open';
}

// ---------------------------------------------------------------- record
function parseArgs(argv) {
  const o = { out: null, tarball: null, keep: false, openIds: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--tarball') o.tarball = path.resolve(argv[++i]);
    else if (argv[i] === '--keep') o.keep = true;
    else if (argv[i] === '--open-ids') o.openIds = argv[++i].split(',');
  }
  return o;
}

function buildRecord() {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', 'V5-02.json'));
  const open = OPTS.openIds || openIdsOf(ledger);
  const items = buildItems(open, ITEM_MAP, DATA.checks);
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S30 goal',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { packed: 'npm pack of the working tree', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')) },
    ledger: { row: 'V5-02', openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    measurements: DATA.measurements,
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's30-'));
  W = fs.realpathSync(realRoot);
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE, path.join(HOME, 'Documents')]) fs.mkdirSync(d, { recursive: true });
  const realHomeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
  try {
    if (!OPTS.tarball) {
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', REPO, '--pack-destination', dest, '--silent'], { cwd: dest, env: baseEnv(), timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
    }
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { env: baseEnv(), timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const P = installProject('p-main');
    scenarioProvenance(P);
    const st = await scenarioActivation(P);
    scenarioNested(P, st);
    scenarioSteering(P, st);
    scenarioIsolation(P, st);
    scenarioNative(P);
    scenarioStop();
    // Privacy: a planted secret in an owner prompt never reaches the record, the goal events or the mission CLI output.
    const S = 'priv';
    prompt(P, S, `Rotate the staging credentials, the old password=${NEEDLES.password} and key ${NEEDLES.vendorKey} must go.`);
    agent(P, S, 'tu-priv-1');
    const evText = events(P).map((e) => JSON.stringify(e)).join('\n');
    const st2 = ukitIn(P, ['mission', 'status', '--session', S]);
    const leaks = scanForLeaks({ events: evText, status: st2.out }, NEEDLES);
    check('no-secret-in-goal-events', leaks.length === 0 && evs(P, 'goal.activate', S).length === 1, { leakHits: leaks, goalActivateForSecretPrompt: evs(P, 'goal.activate', S).length, eventsScanned: events(P).length }, 'a prompt carrying a planted password and vendor key activates a goal normally, and neither value appears in any mission event or the status output');
    DATA.limits.push(
      'Every observation is "replay" (hook payload piped to the exact installed hook command) or "cli" (installed `ukit mission`): no live host turn and no model ran, so host enforcement of a deny verdict, real subagent launches, real background jobs and real compaction/reconnect are not observed.',
      'Native goal state comes from hand-written Claude transcript fixtures and the CLI; live Claude `/goal`, live Codex app-server `thread/goal/get` and omp `--goal` were not exercised. The omp activation case is a payload with ukit_harness=omp replayed through the Claude settings, not the omp bridge.',
      'Platform: one macOS run; Linux/Windows and other Node versions were not exercised. No baseline candidate was measured; the one hook timing in measurements is a single run, not a comparison.',
      'Fixed in this cycle: a goal whose resume was refused under a foreign controller lease stayed stopped but admitted new dispatches once the lease was released (the refused resume prompt had lifted the journal STOP). dispatchStart now also fences on the session goal\'s own stopped state; regression test tests/mission/w52StopResume.test.js.',
      'Goal close (`ukit mission close-check --close`) needs a closable requirement graph and was not driven; the after-close path of provenance reuse is covered only by the existing source tests.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord();
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, NEEDLES);
    if (leaked.length) throw new Error(`record would leak a planted value: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-02-goal-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S30 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });
