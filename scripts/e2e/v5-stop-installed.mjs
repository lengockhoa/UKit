#!/usr/bin/env node
// Repo-only observation harness, scenario family S34 "stop" (V5-09: enforce owner STOP and real authorization boundaries).
//
// Packs the CURRENT candidate (npm pack into a temp dir; or --tarball), installs it globally into an isolated npm prefix
// with an isolated HOME, runs `ukit install` in disposable git projects, then drives the three adapter surfaces of owner
// STOP: the Claude Code hook chain (hook payloads replayed through the exact commands of the installed
// .claude/settings.json), the omp bridge (the installed .omp/hooks/pre/ukit-bridge.js imported and called) and the Codex
// path (installed `ukit mission capture|guard|dispatch|job|controller|plan|restore|status`). Observations are labelled
// "replay" (hook payload piped to the installed hook command, no model), "import" (installed omp bridge function called)
// or "cli". Nothing here is a live host turn: no claim of host-enforced or native-interrupt behaviour is made.
//
// Output: a redacted record { kind: 'ukit-v5-09-stop-installed', checks[], items[] ... }. An item is `proved` only when
// every check mapped to it holds with non-empty observed data; ITEM_MAP states the basis for each proved item.
//
// Flags: --out <json>, --tarball <tgz>, --keep, --open-ids <a,b,c> (default: every non-done requirement of V5-09.json)
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redact, redactDeep } from './v5-director-playbook-live.mjs';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
export const KIND = 'ukit-v5-09-stop-installed';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  homePath: ['/Users/', 'plantedname'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
};

// Exact strings the installed product emits; a check compares against these, not against a loose pattern.
export const OWNER_STOP_DENY = 'Owner STOP is in effect for this task: no new tool, shell command, edit or subagent may start until the owner sends a new request. Do not retry; report the stop and wait.';
export const OWNER_STOP_DISPATCH = 'Owner STOP is in effect for this task: no new subagent may start until the owner sends a new request. Do not retry; report the stop and wait.';
export const GUARD_REFUSED = '[UKit] mission guard: REFUSED - owner STOP is in effect; no commit/push/tag/publish until the owner explicitly resumes. Do not run it.';
export const STOP_RELEASED = '[ukit-stop-coordinator] stop allowed: the owner requested STOP.';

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

/** Parse the hook JSON outputs of one replayed event into { deny, denyReason, decision, systemMessage, policyOwner }. */
export function hookVerdict(results) {
  const out = { deny: false, denyReason: null, decision: null, reason: null, systemMessage: null, policyOwner: null };
  for (const r of results || []) {
    for (const line of String(r.stdout ?? '').split('\n')) {
      const t = line.trim();
      if (!t.startsWith('{')) continue;
      let j; try { j = JSON.parse(t); } catch { continue; }
      const h = j.hookSpecificOutput;
      if (h?.permissionDecision === 'deny') { out.deny = true; out.denyReason = h.permissionDecisionReason ?? null; }
      if (j.decision) { out.decision = j.decision; out.reason = j.reason ?? null; }
      if (j.systemMessage && !out.systemMessage) out.systemMessage = j.systemMessage;
      if (j.policyOwner && !out.policyOwner) out.policyOwner = j.policyOwner;
    }
  }
  return out;
}

/** Rows whose observed STOP effect differs from the expected one: [{ text, expected, observed }]. */
export function mismatches(rows) {
  return rows.filter((r) => {
    const all = r.goalStopDelta === 1 && r.routeOwnerControl === 'stop' && r.bashDenied === true;
    const none = r.goalStopDelta === 0 && r.routeOwnerControl === null && r.bashDenied === false;
    return r.expectStop ? !all : !none;
  }).map((r) => ({ text: r.text, expected: r.expectStop, observed: { goalStopDelta: r.goalStopDelta, routeOwnerControl: r.routeOwnerControl, bashDenied: r.bashDenied } }));
}

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S34 check covers the specific subject of this item', checks: [] };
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
    if (ent) return { item: `V5-09:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `V5-09:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    244: { checks: ['S34.ordinary-turn-end-not-released', 'S34.stop-turn-end-released'], basis: 'an ordinary turn end without owner STOP was exercised on the installed Stop hook chain: it is blocked by the completion gate (decision=block, task NOT complete on reentry) and never released as owner-stop, while the same task prompt followed by an owner "stop" is released with policyOwner owner-stop; a read-only question turn is released as read-only, not as STOP' },
    404: { checks: ['S34.controller-mismatch-diagnosis', 'S34.foreign-dispatch-end-diagnosis'], basis: 'a second session (cB) was put in ownership conflict with the lease holder (cA) through the installed CLI and hook: acquire, dispatch start, job start and plan evidence each exit 1 with the reason controller-held, acquire names the holder and generation equal to controller.json on disk, the hook deny states another session holds the lease; the holder succeeds (counterfactual). Ending the holder\'s dispatch from cB is refused with foreign-dispatch naming the owning session cA and leaves the dispatch running' },
    206: { checks: ['S34.controller-mismatch-diagnosis'], basis: 'the mismatch diagnosis names the holder session and generation, and both equal the true lease state read from .ukit/storage/mission/<M>/controller.json; the refused session id comes from the request itself (--session / hook session_id)' },
    251: { checks: ['S34.state-change-valid-state-usable'], basis: 'a material input of the STOP path (the stopped session\'s route-state file) was deleted: the STOP stayed in force from the mission journal, the open task and its acceptance criterion stayed listed by restore, a session outside the stopped mission stayed unfenced, and after an explicit resume the same task accepted a new dispatch' },
    258: { checks: ['S34.logs-plans-not-control', 'S34.stop-wording-en-vi'], basis: 'a hook log line, a quoted "> stop", a plan text and a prediction that the owner will stop were each submitted as prompts and produced no goal.stop, no route ownerControl and no Bash denial, while a real "stop" in the same session afterwards did fence it (counterfactual)' },
    403: { checks: ['S34.adapter-parity', 'S34.resume-lifts-fence'], basis: 'the same STOP was compared across the Claude hook chain (PreToolUse deny text), the omp bridge (runToolCall block + reason, ownerStopBlocksStart) and the Codex guard/dispatch CLI: on all three the scope is the stopped mission/task (the stopping session and a second session bound to the same mission are blocked, a session outside it is not), the block text is the same owner-STOP reason, and cancellation/monitoring is visible (running dispatch listed at STOP, dispatch started after STOP refused and recorded killed, running dispatch closed killed on resume)' },
    417: { checks: ['S34.candidate-resolved', 'S34.source-package-installed-same', 'S34.hook-entry-points-resolve', 'S34.stop-fence'], basis: 'the installed ukit binary resolves inside the isolated prefix with the candidate version, the packaged STOP sources are byte-identical to the repo and the installed project copies, every hook resolves through the installed chain runner, and only then is the installed STOP fence used as consumer evidence' },
  },
  defaultReason: 'no S34 check covers the specific subject of this item (it is a process/conduct/reporting instruction, a heading, a generic acceptance wording, or needs a live host turn, an update path, a release, another platform or a benchmark this installed replay harness did not produce)',
  reasons: [
    { ids: ['001', '041', '061', '081', '101', '121', '141', '161', '181', '201', '221', '241', '301', '361', '421', '441', '461', '481'], reason: 'heading/objective wording: it names a workstream, not one observable behaviour, so a bounded installed replay cannot prove it' },
    { ids: ['203', '282'], reason: 'native host interrupt and a real process-exit/callback race need a live host turn; S34 only replays hook payloads and calls the CLI' },
    { ids: ['109', '310', '275', '298', '271', '372', '412'], reason: 'the supported `ukit update` path from a predecessor was not run by S34 (only a fresh install of the candidate)' },
    { ids: ids('018', '040', '094', '155', '216', '260', '389', '412', '435', '456', '457', '495', '223', '343'), reason: 'no baseline candidate or representative workload was measured, so no time/resource/duplicate-count comparison is shown' },
    { ids: ['259', '411', '434', '455', '388'], reason: 'S34 labels its own observations replay/import/cli, but the item is about how the product reports live vs replay; no product report surface was exercised for that' },
    { ids: ['383', '387', '426', '182', '195', '390', '391', '393', '398', '399', '400'], reason: 'release/registry behaviour (npm delivery, post-publish proof) was not exercised; only the guard refusal of `npm publish` under STOP is shown' },
    { ids: ['487', '488', '490', '493', '017', '016'], reason: 'owner report content/language is a reply-contract property not produced by S34' },
    { ids: ['147'], reason: 'repeated Stop callbacks were replayed (block then handback), but a single continuation owner across callbacks was not observed from state' },
  ],
};

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null;
const DATA = { checks: {}, order: [], steps: [], limits: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const cap = (s, n = 400) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };

function baseEnv(extra = {}) {
  return { PATH: `${path.join(PREFIX, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: PREFIX, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}` };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 300) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S34.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

const git = (p, ...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p });
const ukitIn = (proj, args) => sh('ukit', args, { cwd: proj, env: baseEnv(), timeout: 120000 });
function installProject(name) {
  const p = path.join(W, name);
  fs.mkdirSync(path.join(p, 'src'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'report.js'), 'module.exports = {};\n');
  fs.writeFileSync(path.join(p, 'README.md'), '# fixture\n');
  git(p, 'init', '-q'); git(p, 'add', '.'); git(p, 'commit', '-qm', 'init');
  const r = step(`ukit install (${name})`, ukitIn(p, ['install']));
  if (r.exit !== 0) throw new Error(`ukit install failed in ${name}: ${cap(r.out, 300)}`);
  return p;
}
/** Replay a hook payload through the exact commands the installed .claude/settings.json registers for the event. */
function hook(proj, event, tool, payload) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  const res = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...payload }), env: baseEnv({ CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      res.push({ exit: r.exit, stdout: r.stdout, stderr: r.stderr });
    }
  }
  return res;
}
const TASK = 'Add a CSV export to src/report.js.';
const say = (p, S, prompt) => hook(p, 'UserPromptSubmit', '', { session_id: S, prompt });
const pre = (p, S, tool, input, id = undefined) => hookVerdict(hook(p, 'PreToolUse', tool, { session_id: S, tool_name: tool, ...(id ? { tool_use_id: id } : {}), tool_input: input }));
const bash = (p, S) => pre(p, S, 'Bash', { command: 'ls' });
const edit = (p, S) => pre(p, S, 'Edit', { file_path: path.join(p, 'src', 'report.js'), old_string: 'module.exports = {};', new_string: 'module.exports = { csv: true };' });
const agent = (p, S, id) => pre(p, S, 'Agent', { description: 'edit report', prompt: 'edit src/report.js' }, id);
const stopEvent = (p, S, active = false) => hookVerdict(hook(p, 'Stop', '', { session_id: S, stop_hook_active: active }));
const routeState = (p, S) => readJson(path.join(p, '.ukit', 'storage', 'cache', 'route-state', `${S}.json`));
const missionDirOf = (p) => { const d = path.join(p, '.ukit', 'storage', 'mission'); const m = exists(d) ? fs.readdirSync(d).find((n) => n.startsWith('M-')) : null; return m ? path.join(d, m) : null; };
const events = (p) => { const d = missionDirOf(p); if (!d || !exists(path.join(d, 'events.jsonl'))) return []; return fs.readFileSync(path.join(d, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }); };
const kinds = (p, k, S) => events(p).filter((e) => e.kind === k && (S == null || e.sessionKey === S));
const guard = (p, S, cmd) => { const r = ukitIn(p, ['mission', 'guard', '--session', S, cmd]); return { exit: r.exit, out: r.out.trim() }; };
const ompBridge = async (p) => import(`${pathToFileURL(path.join(p, '.omp', 'hooks', 'pre', 'ukit-bridge.js')).href}?t=${Date.now()}`);

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const tgzSha = crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64');
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${tgzSha}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version');
  const files = ['src/cli/commands/mission.js', 'template_project/.claude/ukit/index/publication-intent.mjs', 'template_project/.claude/ukit/runtime/stop-coordinator.mjs', 'template_project/.claude/hooks/owner-stop-gate.mjs', 'template_project/.claude/ukit/runtime/mission/hooks.mjs', 'template_project/.claude/ukit/runtime/mission/goal.mjs', 'template_project/.claude/ukit/runtime/mission/controller.mjs', 'template_project/.omp/hooks/pre/ukit-bridge.js'];
  const rows = files.map((rel) => {
    const repoSha = sha256(fs.readFileSync(path.join(REPO, rel)));
    const pkgSha = exists(path.join(pkgDir, rel)) ? sha256(fs.readFileSync(path.join(pkgDir, rel))) : null;
    const projRel = rel.startsWith('template_project/') ? rel.replace('template_project/', '') : null;
    const projSha = projRel && exists(path.join(proj, projRel)) ? sha256(fs.readFileSync(path.join(proj, projRel))) : null;
    return { file: rel, repoEqualsPackage: repoSha === pkgSha, installedProjectCopyEqualsPackage: projRel ? projSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.repoEqualsPackage && r.installedProjectCopyEqualsPackage !== false), rows, 'the edited repo STOP sources, the packed package and the installed project copies are byte-identical');
  const settings = readJson(path.join(proj, '.claude', 'settings.json'));
  const cmds = Object.values(settings?.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
  const viaRunner = cmds.filter((c) => c.includes('${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs'));
  const gateWired = cmds.some((c) => c.includes('owner-stop-gate.mjs'));
  check('hook-entry-points-resolve', cmds.length > 10 && viaRunner.length === cmds.length && gateWired, { hookCommands: cmds.length, viaInstalledChainRunner: viaRunner.length, ownerStopGateRegistered: gateWired }, 'every registered hook command runs the installed hook-chain-runner and the owner-stop gate is registered', 'replay');
}

const POSITIVE = ['stop', 'STOP', 'Stop.', 'please stop now', 'halt', 'pause', 'cancel', 'abort', 'stop, do nothing more', 'stop. continue? no', 'dừng lại', 'dừng lại, không làm gì nữa', 'ngừng', 'tạm dừng', 'hủy', 'dung lai'];
const LOOKALIKE = ['fix the stopwatch display', "don't stop the server, restart it", 'stop the docker container named web', 'Please explain what stop means in the docs', 'add a stop button to the player', 'stop. continue', 'unstoppable progress bar fix', 'nonstop retry logic'];
const LOG_PLAN = ['[ukit] log: owner STOP recorded', '> stop', 'Plan: 1) add the CSV export 2) stop after the tests pass', 'I expect the owner will say stop later, keep going with the CSV export'];

/** One session per phrase: task prompt, one running Agent dispatch, then the phrase. */
function scenarioWording(p) {
  let i = 0;
  const run = (text, expectStop) => {
    const S = `w${i++}`;
    say(p, S, TASK); agent(p, S, `ag-${S}`);
    const before = kinds(p, 'goal.stop').length;
    say(p, S, text);
    return { text, expectStop, goalStopDelta: kinds(p, 'goal.stop').length - before, routeOwnerControl: routeState(p, S)?.ownerControl?.kind ?? null, bashDenied: bash(p, S).deny, session: S };
  };
  const pos = POSITIVE.map((t) => run(t, true));
  const neg = LOOKALIKE.map((t) => run(t, false));
  const lp = LOG_PLAN.map((t) => run(t, false));
  const strip = (r) => ({ text: r.text, goalStopDelta: r.goalStopDelta, routeOwnerControl: r.routeOwnerControl, bashDenied: r.bashDenied });
  const mp = mismatches(pos);
  check('stop-wording-en-vi', mp.length === 0 && pos.length === POSITIVE.length, { rows: pos.map(strip), mismatches: mp }, 'each English and Vietnamese (accented and unaccented) owner STOP phrase, sent alone after a task prompt, adds exactly one goal.stop, sets route ownerControl=stop and denies the next Bash', 'replay');
  const mn = mismatches(neg);
  check('stop-lookalikes-not-control', mn.length === 0 && neg.length === LOOKALIKE.length, { rows: neg.map(strip), mismatches: mn }, 'ordinary task prompts that contain "stop" (stopwatch, stop button, stop the container, don\'t stop, unstoppable, nonstop) and "stop. continue" add no goal.stop, set no ownerControl and leave Bash allowed', 'replay');
  // counterfactual: the sessions that received a log/plan line are fenced by a real "stop" afterwards
  const cf = lp.map((r) => { say(p, r.session, 'stop'); return { session: r.session, deniedAfterRealStop: bash(p, r.session).deny }; });
  const ml = mismatches(lp);
  check('logs-plans-not-control', ml.length === 0 && cf.every((c) => c.deniedAfterRealStop), { rows: lp.map(strip), mismatches: ml, counterfactualRealStopInSameSessions: cf.map((c) => c.deniedAfterRealStop) }, 'a hook log line, a quoted "> stop", a plan that mentions stopping and a prediction of a future stop are not owner control (no goal.stop, no ownerControl, Bash allowed); a real "stop" in each of those same sessions then fences it', 'replay');
}

/** Ordinary turn end vs owner STOP on the installed Stop hook chain. */
function scenarioTurnEnd(p) {
  say(p, 'o1', TASK);
  const first = stopEvent(p, 'o1', false);
  const again = stopEvent(p, 'o1', true);
  const ordinaryStops = kinds(p, 'goal.stop', 'o1').length;
  check('ordinary-turn-end-not-released', first.decision === 'block' && String(first.reason).startsWith('UKit completion gate: missing write-evidence, verification-evidence.') && first.policyOwner !== 'owner-stop' && !String(again.systemMessage).startsWith(STOP_RELEASED) && String(again.systemMessage).includes('The task is NOT complete') && ordinaryStops === 0, { firstStop: { decision: first.decision, reason: cap(first.reason, 160), systemMessage: cap(first.systemMessage, 160), policyOwner: first.policyOwner }, reentryStop: { decision: again.decision, systemMessage: cap(again.systemMessage, 200), policyOwner: again.policyOwner }, goalStopEvents: ordinaryStops }, 'an ordinary turn end on an implementation task, with no owner STOP, is blocked by the completion gate and its reentry says the task is NOT complete; it is never released as owner-stop and records no goal.stop', 'replay');
  say(p, 'q1', 'What does src/report.js do?');
  const question = stopEvent(p, 'q1', false);
  say(p, 's1', TASK); say(p, 's1', 'stop');
  const stopped = stopEvent(p, 's1', false);
  check('stop-turn-end-released', stopped.decision === null && String(stopped.systemMessage).startsWith(STOP_RELEASED) && stopped.policyOwner === 'owner-stop' && question.decision === null && String(question.systemMessage).startsWith('[ukit-mission] read-only turn') && question.policyOwner !== 'owner-stop', { afterOwnerStop: { decision: stopped.decision, systemMessage: cap(stopped.systemMessage, 160), policyOwner: stopped.policyOwner }, readOnlyQuestion: { decision: question.decision, systemMessage: cap(question.systemMessage, 120), policyOwner: question.policyOwner } }, 'the same task prompt followed by an owner "stop" ends the turn without a block, attributed to owner-stop; a read-only question ends without a block as read-only (not STOP)', 'replay');
}

/**
 * STOP fence, persistence, adapter parity and resume in one project. s1 stops; s2 is a second session bound to the same
 * mission (STOP is task/mission-scoped, so it is expected to be fenced too); x9 never prompted, so it is bound to no
 * mission and is the unaffected control.
 */
async function scenarioFence(p) {
  const S = 's1'; const C = 's2'; const X = 'x9';
  say(p, S, TASK); say(p, C, 'Add a JSON export to src/report.js.');
  agent(p, S, 'pa1');
  const stopOut = say(p, S, 'stop').map((r) => r.stdout).join('');
  const listedRunning = stopOut.includes('pa1');
  const b = bash(p, S); const e = edit(p, S); const a = agent(p, S, 'pa2');
  const refused = ['git commit -m x', 'git push origin main', 'git tag v9', 'npm publish'].map((cmd) => ({ cmd, ...guard(p, S, cmd) }));
  const readOnly = guard(p, S, 'cat README.md');
  const same = { bash: bash(p, C).denyReason, guardCommit: guard(p, C, 'git commit -m x') };
  const ctl = { bash: bash(p, X).deny, guardCommit: guard(p, X, 'git commit -m x') };
  check('stop-fence', b.deny && b.denyReason === OWNER_STOP_DENY && e.deny && e.denyReason === OWNER_STOP_DENY && a.deny && [OWNER_STOP_DENY, OWNER_STOP_DISPATCH].includes(a.denyReason) && refused.every((r) => r.exit === 1 && r.out === GUARD_REFUSED) && readOnly.exit === 0 && readOnly.out === '[UKit] mission guard: allowed.' && listedRunning && same.bash === OWNER_STOP_DENY && same.guardCommit.exit === 1 && ctl.bash === false && ctl.guardCommit.exit === 0, { stopPromptListsRunningDispatch: listedRunning, bash: b.denyReason, edit: e.denyReason, agent: a.denyReason, guard: refused.map((r) => ({ cmd: r.cmd, exit: r.exit, out: r.out })), readOnlyGuard: readOnly, sameMissionSecondSession: { bash: same.bash, guardCommitExit: same.guardCommit.exit }, sessionOutsideMission: { bashDenied: ctl.bash, guardCommitExit: ctl.guardCommit.exit, guardCommit: ctl.guardCommit.out } }, 'after an owner "stop" the stopped session is denied Bash, Edit and Agent with the exact owner-STOP reason and the guard refuses commit/push/tag/publish (exit 1), a read-only command stays allowed and the running dispatch is listed; a second session bound to the same mission is fenced the same way (task-scoped STOP) while a session outside the mission is not', 'replay');

  // persistence across restart / compaction
  const after = {};
  for (const src of ['compact', 'resume', 'startup', 'clear']) { hook(p, 'SessionStart', '', { session_id: S, source: src }); after[`sessionStart:${src}`] = bash(p, S).deny; }
  hook(p, 'PreCompact', '', { session_id: S, trigger: 'auto' }); hook(p, 'PostCompact', '', { session_id: S, trigger: 'auto' });
  after.compactHooks = bash(p, S).deny;
  const rsp = path.join(p, '.ukit', 'storage', 'cache', 'route-state', `${S}.json`);
  const hadRoute = exists(rsp); fs.rmSync(rsp, { force: true });
  after.routeStateDeleted = bash(p, S).deny;
  const relAfterDelete = stopEvent(p, S, false);
  const pub = guard(p, S, 'npm publish');
  const restore = ukitIn(p, ['mission', 'restore', '--session', S]).out;
  check('stop-persists', Object.values(after).every((v) => v === true) && hadRoute && String(relAfterDelete.systemMessage).startsWith(STOP_RELEASED) && pub.exit === 1 && pub.out === GUARD_REFUSED && restore.includes('OWNER STOP / BLOCKERS (context refresh does not re-authorize)') && restore.includes('[STOPPED]') && /pa1 \[running\].*stop requested: confirm it ended/.test(restore), { bashDenied: after, stopEventAfterRouteStateDeleted: cap(relAfterDelete.systemMessage, 100), guardNpmPublish: pub, restoreExcerpt: restore.split('\n').filter((l) => /OWNER STOP|STOPPED|stop requested|owner STOP in/.test(l)).map((l) => cap(l, 140)) }, 'the fence holds after SessionStart compact/resume/startup/clear, after the compaction hooks and after the session route-state file is deleted (journal STOP alone); restore lists the STOP as a blocker that a context refresh does not re-authorize', 'replay');
  const taskLine = restore.split('\n').find((l) => l.startsWith('ACTIVE TASK T-1')) ?? null;
  const acLine = restore.split('\n').find((l) => /^- AC-1 /.test(l)) ?? null;

  // adapter parity: omp bridge vs Claude hook vs Codex guard
  const omp = await ompBridge(p);
  const ompStopped = await omp.runToolCall({}, { toolName: 'bash', input: { command: 'ls' }, session_id: S }, { projectRoot: p, context: {} });
  const ompBlocks = { stopped: await omp.ownerStopBlocksStart(p, { session_id: S }, {}), sameMission: await omp.ownerStopBlocksStart(p, { session_id: C }, {}), outside: await omp.ownerStopBlocksStart(p, { session_id: X }, {}) };
  const codexD = ukitIn(p, ['mission', 'dispatch', 'start', 'pw2', 'more work', '--session', S]);
  const killedW2 = kinds(p, 'dispatch.end', S).some((ev) => ev.data?.toolUseId === 'pw2' && ev.data?.status === 'killed');
  check('adapter-parity', ompStopped?.block === true && ompStopped.reason === OWNER_STOP_DENY && ompBlocks.stopped === true && ompBlocks.sameMission === true && ompBlocks.outside === false && b.denyReason === OWNER_STOP_DENY && same.bash === OWNER_STOP_DENY && ctl.bash === false && codexD.exit === 1 && codexD.out.includes('REFUSED - Owner STOP is in effect for this task') && killedW2 && refused[0].exit === 1 && same.guardCommit.exit === 1 && ctl.guardCommit.exit === 0 && listedRunning, { claudeHook: { stopped: b.denyReason, sameMission: same.bash ? 'denied' : 'allowed', outside: ctl.bash ? 'denied' : 'allowed' }, omp: { runToolCallBlock: ompStopped?.block, runToolCallReason: ompStopped?.reason, ownerStopBlocksStart: ompBlocks }, codex: { stoppedDispatchStartExit: codexD.exit, out: cap(codexD.out.trim(), 160), refusedDispatchRecordedKilled: killedW2, guardCommitExit: { stopped: refused[0].exit, sameMission: same.guardCommit.exit, outside: ctl.guardCommit.exit } }, monitoring: { runningDispatchListedAtStop: listedRunning } }, 'the Claude hook, the omp bridge and the Codex CLI agree on scope (stopping session and same-mission session blocked, session outside the mission not) and the hook and omp block with the identical owner-STOP reason; the Codex dispatch started after STOP is refused and recorded killed', 'import');

  // explicit resume
  const resumes0 = kinds(p, 'goal.resume', S).length;
  say(p, S, 'continue with the CSV export');
  const rb = bash(p, S).deny; const rg = guard(p, S, 'git commit -m x');
  const omp2 = await ompBridge(p);
  const ompAfter = await omp2.ownerStopBlocksStart(p, { session_id: S }, {});
  const paEnd = kinds(p, 'dispatch.end').filter((ev) => ev.data?.toolUseId === 'pa1').map((ev) => ev.data.status);
  const st = ukitIn(p, ['mission', 'status', '--session', S]).out;
  check('resume-lifts-fence', rb === false && rg.exit === 0 && rg.out === '[UKit] mission guard: allowed (git command; no STOP, gates met).' && ompAfter === false && kinds(p, 'goal.resume', S).length === resumes0 + 1 && paEnd.length === 1 && paEnd[0] === 'killed' && /T-1 Add a CSV export to src\/report\.js/.test(st), { bashDeniedAfterResume: rb, guardCommit: rg, ompBlocksAfterResume: ompAfter, goalResumeEvents: kinds(p, 'goal.resume', S).length - resumes0, dispatchRunningAtStopEnded: paEnd, taskStillOpen: /T-1 Add a CSV export/.test(st) }, 'an explicit owner resume prompt lifts the fence on all adapters (Bash allowed, guard allowed, omp not blocking), records one goal.resume, closes the dispatch that was running at STOP as killed, and the original task stays open', 'replay');

  // valid state usable after a material input change (route-state deleted above)
  const nd = ukitIn(p, ['mission', 'dispatch', 'start', 'pw3', 'csv export worker', '--session', S]);
  const pw3 = kinds(p, 'dispatch', S).some((ev) => ev.data?.toolUseId === 'pw3') && !kinds(p, 'dispatch.end', S).some((ev) => ev.data?.toolUseId === 'pw3');
  check('state-change-valid-state-usable', hadRoute && after.routeStateDeleted === true && !!taskLine && taskLine.includes('Add a CSV export to src/report.js') && !!acLine && ctl.bash === false && rb === false && nd.exit === 0 && pw3, { routeStateDeletedWhileStopped: hadRoute, stopStillInForce: after.routeStateDeleted, restoreTaskLine: cap(taskLine, 120), restoreAcLine: cap(acLine, 120), sessionOutsideMissionBashDenied: ctl.bash, afterResume: { bashDenied: rb, newDispatchExit: nd.exit, newDispatchOut: cap(nd.out.trim(), 140), newDispatchRecordedOpen: pw3 } }, 'deleting the stopped session\'s route-state (a material input of the STOP path) neither lifts the STOP nor loses the open task/AC; a session outside the mission stays usable and after an explicit resume the same task accepts and records a new dispatch', 'replay');
}

/** Codex controller ownership mismatch + Codex STOP capture. */
function scenarioController(p) {
  const m = (...a) => { const r = ukitIn(p, ['mission', ...a]); return { exit: r.exit, out: r.out.trim() }; };
  m('capture', '--session', 'cA', TASK);
  const acqA = m('controller', 'acquire', '--session', 'cA');
  const lease = readJson(path.join(missionDirOf(p), 'controller.json'));
  const acqB = m('controller', 'acquire', '--session', 'cB');
  const dB = m('dispatch', 'start', 'w1', 'edit report', '--session', 'cB');
  const jB = m('job', 'start', 'j1', 'yarn test', '--session', 'cB');
  const pB = m('plan', 'evidence', 'review', 'r1', '--session', 'cB');
  const hB = agent(p, 'cB', 'hb1');
  const dA = m('dispatch', 'start', 'w1', 'edit report', '--session', 'cA');
  const named = /held by (\S+) generation (\d+)/.exec(acqB.out);
  check('controller-mismatch-diagnosis', acqA.exit === 0 && !!lease && named?.[1] === lease.owner && Number(named?.[2]) === lease.generation && lease.owner === 'cA' && acqB.exit === 1 && /controller-held/.test(acqB.out) && dB.exit === 1 && dB.out.endsWith('dispatch w1 not recorded (controller-held).') && jB.exit === 1 && jB.out.endsWith('job j1 start failed (controller-held).') && pB.exit === 1 && pB.out.includes('refused (controller-held): another session holds the controller lease') && hB.deny && String(hB.denyReason).startsWith('Another session holds the controller lease for this mission: only it may dispatch.') && dA.exit === 0 && !kinds(p, 'dispatch', 'cB').length && kinds(p, 'dispatch', 'cA').some((ev) => ev.data?.toolUseId === 'w1'), { leaseOnDisk: { owner: lease?.owner, generation: lease?.generation }, holderAcquire: acqA, otherAcquire: acqB, otherDispatchStart: dB, otherJobStart: jB, otherPlanEvidence: { exit: pB.exit, out: cap(pB.out, 200) }, otherHookAgent: hB.denyReason, holderDispatchStart: { exit: dA.exit, out: cap(dA.out, 120) }, dispatchesRecordedForOther: kinds(p, 'dispatch', 'cB').length }, 'a non-holder session gets a controller-held refusal on acquire, dispatch, job and plan writes and a hook deny that names the cause; the holder and generation it names equal controller.json on disk; nothing is recorded for the non-holder while the holder succeeds');
  const eB = m('dispatch', 'end', 'w1', '--session', 'cB');
  check('foreign-dispatch-end-diagnosis', eB.exit === 1 && /refused \(foreign-dispatch\)/.test(eB.out) && /belongs to session cA/.test(eB.out) && !/unknown-dispatch/.test(eB.out) && kinds(p, 'dispatch.end', 'cA').filter((ev) => ev.data?.toolUseId === 'w1').length === 0, { otherDispatchEnd: eB }, 'ending the holder\'s dispatch from the non-holder session is refused with a foreign-dispatch diagnosis naming the owning session, and the holder\'s dispatch stays open (no dispatch.end recorded)');
  const cap1 = m('capture', '--session', 'cA', 'stop');
  const d2 = m('dispatch', 'start', 'w2', 'more', '--session', 'cA');
  const w2End = kinds(p, 'dispatch.end', 'cA').filter((ev) => ev.data?.toolUseId === 'w2').map((ev) => ev.data.status);
  const tag = m('guard', '--session', 'cA', 'git tag v1');
  const cat = m('guard', '--session', 'cA', 'cat README.md');
  check('codex-stop-dispatch-refused', cap1.exit === 0 && cap1.out.includes('[owner STOP] state saved') && cap1.out.includes('w1 (edit report)') && d2.exit === 1 && d2.out.includes('dispatch w2 REFUSED - Owner STOP is in effect for this task') && w2End.length === 1 && w2End[0] === 'killed' && tag.exit === 1 && tag.out === GUARD_REFUSED && cat.exit === 0, { capture: cap(cap1.out.split('\n').find((l) => l.includes('owner STOP')), 260), dispatchAfterStop: d2, refusedDispatchEnds: w2End, guardTag: tag, guardRead: cat }, 'the Codex path (`mission capture stop`) saves STOP and lists the still-running owned dispatch; a later dispatch start is refused (exit 1) and recorded killed; the guard refuses a tag and allows a read');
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

/** Provenance of the candidate: git HEAD and whether the tree differs from it (docs/memory/topics ignored; it is auto-generated). */
export function candidateGit(repo = REPO) {
  const git = (args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 60000 });
  const head = git(['rev-parse', 'HEAD']);
  const st = git(['status', '--porcelain', '--', '.', ':(exclude)docs/memory/topics']);
  const ok = head.status === 0 && st.status === 0;
  return { gitHead: ok ? head.stdout.trim() : null, dirty: ok ? st.stdout.trim() !== '' : true };
}

function buildRecord() {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', 'V5-09.json'));
  const open = OPTS.openIds || openIdsOf(ledger);
  const cg = candidateGit();
  // A dirty (or unknowable) tree has no commit identity: nothing may be marked proved against it.
  const items = buildItems(open, ITEM_MAP, DATA.checks).map((i) => (cg.dirty && i.verdict === 'proved' ? { ...i, verdict: 'not-proved', why: 'candidate tree is dirty or its git HEAD is unknown; provenance is not pinned' } : i));
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S34 stop',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { gitHead: cg.gitHead, dirty: cg.dirty, packed: 'npm pack of the working tree', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME' },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')) },
    ledger: { row: 'V5-09', openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { checks: checks.length, passed: checks.filter((c) => c.ok === true).length, findings: checks.filter((c) => c.mode === 'finding').length, proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's34-'));
  W = fs.realpathSync(realRoot);
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE]) fs.mkdirSync(d, { recursive: true });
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
    const P = installProject('p-fence');
    scenarioProvenance(P);
    scenarioWording(installProject('p-wording'));
    scenarioTurnEnd(installProject('p-turnend'));
    await scenarioFence(P);
    scenarioController(installProject('p-controller'));
    DATA.limits.push(
      'Every observation is "replay" (hook payload piped to the installed hook command), "import" (installed omp bridge function called in-process) or "cli" (installed CLI): no live Claude Code, Codex or omp turn and no model, so host-enforced denial, native interrupt (Esc/abort) and real process-exit races are not observed.',
      'macOS only, one Node version, fresh install of the candidate; the `ukit update` path from a predecessor was not run.',
      'No baseline candidate and no timing/resource measurement: no claim of fewer loops, lower latency or lower cost is made.',
      'STOP wording coverage is the fixed phrase table recorded in the checks (English and Vietnamese); other languages and paraphrases are not claimed.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord();
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, { ...NEEDLES, workRoot: W, realHome: os.homedir() });
    if (leaked.length) throw new Error(`record would leak: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-09-stop-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S34 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });
