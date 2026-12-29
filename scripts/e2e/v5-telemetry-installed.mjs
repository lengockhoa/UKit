#!/usr/bin/env node
// Repo-only observation harness, scenario family S26 "telemetry lifecycle" (V5-19: make telemetry useful for real
// lifecycle diagnosis).
//
// Packs the CURRENT candidate (npm pack into a temp dir; or --tarball), installs it globally into an isolated npm prefix
// with an isolated HOME, runs `ukit install` in disposable git projects, replays real hook payloads through the exact
// commands of the installed .claude/settings.json and drives the installed `ukit telemetry` / `ukit mission` CLIs.
// Every observation is labelled "replay" (hook payload piped to the installed hook command, no model) or "cli".
// Nothing here is a live host turn: no claim of host-enforced behaviour is made.
//
// Output: a redacted record { kind: 'ukit-v5-19-telemetry-installed', checks[], items[] ... }. An item is `proved`
// only when every check mapped to it holds with non-empty observed data; the map (ITEM_MAP) states the basis for each.
//
// Flags: --out <json>, --tarball <tgz>, --baseline <tgz> (pre-fix candidate for the before/after comparison), --keep,
//        --open-ids <a,b,c> (default: every non-done requirement of docs/release/v5-trace/V5-19.json)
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
export const KIND = 'ukit-v5-19-telemetry-installed';
// Planted values: assembled at runtime so this file itself carries no literal secret; never written to the record.
export const NEEDLES = {
  password: ['Hunter2', 'PlantedPw99'].join(''),
  homePath: ['/Users/', 'plantedname'].join(''),
  homeName: ['planted', 'name'].join(''),
  torn: ['TORN', 'FRAGMENT', 'Zq81'].join(''),
  vendorKey: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''),
};

// ---------------------------------------------------------------- pure helpers (unit-tested)
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const countBy = (rows, fn) => rows.reduce((m, r) => { const k = fn(r); m[k] = (m[k] || 0) + 1; return m; }, {});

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

/**
 * Verdict for one item from the checks it maps to. A check is { id, ok: true|false|null, observed }.
 * proved only when at least one check is mapped and every mapped check is ok===true with non-empty observed data.
 */
export function verdictFor(entry, checkById) {
  const ids = entry?.checks || [];
  if (!ids.length) return { verdict: 'not-proved', why: entry?.reason || 'no S26 check covers the specific subject of this item', checks: [] };
  const list = ids.map((id) => checkById[id] || { id, ok: null, observed: '' });
  const nonEmpty = (c) => c.observed !== undefined && c.observed !== null && String(typeof c.observed === 'string' ? c.observed : JSON.stringify(c.observed)).trim() !== '' && JSON.stringify(c.observed) !== '{}';
  const bad = list.find((c) => c.ok !== true) || list.find((c) => !nonEmpty(c));
  if (bad) return { verdict: 'not-proved', why: bad.ok === null ? `check ${bad.id} was not run` : bad.ok === false ? `check ${bad.id} failed` : `check ${bad.id} had no observed data`, checks: ids };
  return { verdict: 'proved', why: entry.basis || ids.join(', '), checks: ids };
}

/** Rule: an id listed in `proved` keeps its explicit basis; every other open id gets the first matching reason, else the default. */
export function buildItems(openIds, itemMap, checkById) {
  return openIds.map((id) => {
    const ent = itemMap.proved[id];
    if (ent) return { item: `V5-19:${id}`, ...verdictFor(ent, checkById) };
    const reason = (itemMap.reasons.find((r) => r.ids.includes(id)) || { reason: itemMap.defaultReason }).reason;
    return { item: `V5-19:${id}`, verdict: 'not-proved', why: reason, checks: [] };
  });
}

// ---------------------------------------------------------------- item map
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(3, '0'));
const ids = (...xs) => xs.flatMap((x) => (typeof x === 'string' && x.includes('-') ? range(...x.split('-').map(Number)) : [String(x).padStart(3, '0')]));
export const ITEM_MAP = {
  proved: {
    // Each entry: the S26 checks that must all hold + what the sentence names that they cover.
    '242': { checks: ['S26.stalled-job-diagnosed', 'S26.stalled-job-blocks-retry'], basis: 'a real job with a passed deadline and no end receipt was reproduced in a disposable installed project (state observed through the installed CLI)' },
    '244': { checks: ['S26.baseline-vs-candidate-link'], basis: 'the unfixed baseline tarball shows the exact missing link (dispatch span row without toolUseId, and a completed dispatch counted as a failure); the candidate restores both' },
    '246': { checks: ['S26.identity-chain'], basis: 'a dispatch timeline row was traced to its canonical mission dispatch event through session, mission, goal and toolUseId' },
    '263': { checks: ['S26.identity-chain', 'S26.same-looking-distinct'], basis: 'launch (PreToolUse), operation (dispatch span) and exit (dispatch end) of each dispatch join on toolUseId + goalId + missionId; two same-looking dispatches stay separate' },
    '306': { checks: ['S26.replay-and-foreign-receipt'], basis: 'repeating the same input produced no extra dispatch/end/timeline rows (no artificial progress)' },
    '322': { checks: ['S26.no-data-explicit'], basis: 'no provider usage measure was supplied; usage readiness reports no_data with null totals' },
    '323': { checks: ['S26.no-data-explicit', 'S26.stalled-job-diagnosed'], basis: 'with usage no_data the diagnosis still names the exact stalled job host id and next action' },
    '324': { checks: ['S26.open-dispatch-pending', 'S26.stalled-job-reconciled'], basis: 'a dispatch and a job with no terminal event stayed visible as pending/timeout and were reconciled by a supported end receipt' },
    '382': { checks: ['S26.stop-with-active-dispatch'], basis: 'owner STOP replayed through UserPromptSubmit while a dispatch was running; nextStep became stopped and the guard refused publish' },
    '383': { checks: ['S26.stop-with-active-dispatch'], basis: 'a late legitimate dispatch end arriving after STOP was recorded while the stopped state held' },
    '387': { checks: ['S26.telemetry-does-not-advance'], basis: 'telemetry rows and collect/digest/export under STOP changed neither the next step nor any milestone state' },
    '346': { checks: ['S26.partial-write-no-leak'], basis: 'a torn trailing record holding a secret fragment is counted as partial_tail_bytes and never reaches digest or the support bundle' },
    '387-alt': { checks: [], basis: '' },
  },
  defaultReason: 'no S26 check covers the specific subject of this item (it is a process/conduct instruction, a generic acceptance wording, or needs live host/owner evidence this installed replay harness cannot produce)',
  reasons: [
    { ids: ['262'], reason: 'the item names several assignments with same-looking JOB commands; S26 exercised same-looking dispatches only (not jobs with identical commands)' },
    { ids: ['305'], reason: 'S26 shows a foreign receipt is not accepted, but no surface labels observed-vs-accepted events, so the distinction is not demonstrated' },
    { ids: ['343'], reason: 'rotated logs were not exercised (redaction of normal logs, digest and the support bundle is proved by S26.redaction-all-outputs but the item names rotated logs too)' },
  ],
};
delete ITEM_MAP.proved['387-alt'];

// ---------------------------------------------------------------- run state
let W = null; let HOME = null; let PREFIX = null; let NPM_CACHE = null; let OPTS = null;
const DATA = { checks: {}, order: [], steps: [], measurements: {}, limits: [] };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const jsonl = (p) => readText(p).split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const walk = (dir, out = []) => { if (!exists(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git') walk(f, out); } else if (e.isFile()) out.push(f); } return out; };
const cap = (s, n = 600) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)} ...[+${t.length - n}]` : t; };

function baseEnv(prefix = PREFIX, extra = {}) {
  return { PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, npm_config_prefix: prefix, npm_config_cache: NPM_CACHE, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR || '/tmp', ...extra };
}
const sh = (cmd, args, { cwd, env, input, timeout = 180000 } = {}) => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env: env || baseEnv(), maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
};
const step = (label, r, mode = 'cli') => { DATA.steps.push({ label, mode, exit: r.exit, out: cap(r.out ?? '', 400) }); return r; };
function check(id, ok, observed, why, mode = 'cli') {
  const cid = `S26.${id}`;
  DATA.checks[cid] = { id: cid, ok: ok === null ? null : !!ok, observed, why, mode };
  DATA.order.push(cid);
  return !!ok;
}

function mkProject(name) {
  const p = path.join(W, name);
  fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'a.js'), 'exports.add = (a, b) => a + b;\n');
  const g = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: baseEnv() });
  g('init', '-q'); g('add', 'a.js'); g('commit', '-qm', 'init');
  return p;
}
const ukitIn = (proj, args, o = {}) => sh('ukit', args, { cwd: proj, env: baseEnv(o.prefix || PREFIX), timeout: o.timeout || 120000 });
const mission = (proj, session, args) => ukitIn(proj, ['mission', '--session', session, ...args]);
function installProject(name, prefix = PREFIX) {
  const p = mkProject(name);
  const r = step(`ukit install (${name})`, ukitIn(p, ['install'], { prefix }));
  if (r.exit !== 0) throw new Error(`ukit install failed in ${name}: ${cap(r.out, 300)}`);
  return p;
}

/** Replay a hook payload through the exact commands the installed .claude/settings.json registers for the event. */
function hook(proj, event, tool, payload, { prefix = PREFIX } = {}) {
  const s = readJson(path.join(proj, '.claude', 'settings.json'));
  const res = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...payload }), env: baseEnv(prefix, { CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      let json = null; try { json = JSON.parse(r.stdout); } catch { const f = r.stdout.split('\n').find((l) => l.startsWith('{')); try { json = f ? JSON.parse(f) : null; } catch { json = null; } }
      res.push({ exit: r.exit, ms: r.ms, stdout: r.stdout, stderr: r.stderr, json, decision: json?.hookSpecificOutput?.permissionDecision || json?.decision || null });
    }
  }
  return res;
}
const agentPre = (session, id, desc = 'review the change') => ({ session_id: session, tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'code-reviewer', description: desc, prompt: 'review' } });
const agentPost = (session, id) => ({ ...agentPre(session, id), tool_response: { content: 'ok' } });
const dispatchStart = (proj, session, id, desc) => hook(proj, 'PreToolUse', 'Agent', agentPre(session, id, desc));
const dispatchEndHook = (proj, session, id) => hook(proj, 'PostToolUse', 'Agent', agentPost(session, id));
const prompt = (proj, session, text) => hook(proj, 'UserPromptSubmit', '', { session_id: session, prompt: text });

// store readers
const missionDirs = (proj) => { const d = path.join(proj, '.ukit', 'storage', 'mission'); return exists(d) ? fs.readdirSync(d).filter((x) => x.startsWith('M-')).map((x) => path.join(d, x)) : []; };
const missionEvents = (proj) => missionDirs(proj).flatMap((d) => jsonl(path.join(d, 'events.jsonl')).map((e) => ({ ...e, _dir: path.basename(d) })));
const latencyRows = (proj, session) => jsonl(path.join(proj, '.ukit', 'storage', 'cache', 'hook-latency', `${session}.jsonl`));
const workRows = (proj, session) => latencyRows(proj, session).filter((r) => String(r.hook || '').startsWith('dispatch:'));
const timeline = (proj, session) => { const r = ukitIn(proj, ['telemetry', 'timeline', '--session', session, '--json', '--limit', '50']); try { return { r, j: JSON.parse(r.stdout) }; } catch { return { r, j: null }; } };
const planJson = (proj, session) => { const r = mission(proj, session, ['plan', 'json']); try { return JSON.parse(r.stdout); } catch { return null; } };
const nextKind = (proj, session) => planJson(proj, session)?.nextStep?.kind ?? null;
const supportDir = () => path.join(HOME, 'Documents', 'UKit Support');

// ---------------------------------------------------------------- scenarios
function scenarioProvenance(proj) {
  const pkgDir = path.join(PREFIX, 'lib', 'node_modules', PKG);
  const pkg = readJson(path.join(pkgDir, 'package.json'));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const which = sh('sh', ['-c', 'command -v ukit'], { cwd: proj });
  const ver = ukitIn(proj, ['--version']);
  const tgzSha = crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64');
  const inPrefix = which.stdout.trim().startsWith(PREFIX);
  check('candidate-resolved', pkg?.version === repoPkg?.version && inPrefix && ver.stdout.includes(repoPkg.version), { installedVersion: pkg?.version, repoVersion: repoPkg?.version, ukitResolvesInsideIsolatedPrefix: inPrefix, cliVersionOutput: cap(ver.stdout.trim(), 60), tarballIntegrity: `sha512-${tgzSha}` }, 'the installed ukit binary resolves inside the isolated prefix and reports the candidate version of the packed tarball');
  const files = ['template_project/.claude/ukit/runtime/hook-span.mjs', 'template_project/.claude/ukit/runtime/mission/goal.mjs', 'template_project/.claude/ukit/runtime/hook-telemetry.mjs', 'src/core/observability/support/timeline.js'];
  const rows = files.map((rel) => {
    const repoSha = sha256(fs.readFileSync(path.join(REPO, rel)));
    const pkgSha = sha256(fs.readFileSync(path.join(pkgDir, rel)));
    const projRel = rel.startsWith('template_project/') ? rel.replace('template_project/', '') : null;
    const projSha = projRel && exists(path.join(proj, projRel)) ? sha256(fs.readFileSync(path.join(proj, projRel))) : null;
    return { file: rel, repoEqualsPackage: repoSha === pkgSha, installedProjectCopyEqualsPackage: projRel ? projSha === pkgSha : 'n/a (CLI-side file, runs from the package)' };
  });
  check('source-package-installed-same', rows.every((r) => r.repoEqualsPackage && r.installedProjectCopyEqualsPackage !== false), rows, 'edited repo source, the packed package and the installed project copies of the telemetry owners are byte-identical');
  const settings = readJson(path.join(proj, '.claude', 'settings.json'));
  const cmds = Object.values(settings?.hooks || {}).flat().flatMap((g) => g.hooks.map((h) => h.command));
  const viaRunner = cmds.filter((c) => c.includes('${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs'));
  check('hook-entry-points-resolve', cmds.length > 10 && viaRunner.length === cmds.length, { hookCommands: cmds.length, viaInstalledChainRunner: viaRunner.length }, 'every registered hook command runs the installed hook-chain-runner under ${CLAUDE_PROJECT_DIR}/.claude/ukit', 'cli');
}

function scenarioChain() {
  const S = 'sess-chain';
  const proj = installProject('p-chain');
  hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' });
  prompt(proj, S, 'review the stalled job in a.js');
  // 5 dispatches: tu-1..tu-5; tu-2/tu-3 are same-looking (same type and brief); tu-4 is ended failed through the CLI path.
  const injected = ['tu-1', 'tu-2', 'tu-3', 'tu-4', 'tu-5'];
  for (const id of injected) dispatchStart(proj, S, id, id === 'tu-2' || id === 'tu-3' ? 'same brief' : `brief ${id}`);
  for (const id of ['tu-1', 'tu-2', 'tu-3', 'tu-5']) dispatchEndHook(proj, S, id);
  step('mission dispatch end tu-4 failed', mission(proj, S, ['dispatch', 'end', 'tu-4', 'failed']));
  const ev = missionEvents(proj);
  const goal = ev.find((e) => e.kind === 'goal.activate');
  const disp = ev.filter((e) => e.kind === 'dispatch');
  const ends = ev.filter((e) => e.kind === 'dispatch.end');
  const rows = workRows(proj, S);
  const d1 = disp.find((e) => e.data.toolUseId === 'tu-1');
  const r1 = rows.find((r) => r.toolUseId === 'tu-1');
  const preRow = latencyRows(proj, S).find((r) => r.hookEvent === 'PreToolUse' && r.toolUseId === 'tu-1' && r.hook === 'hook-chain-runner');
  const promptEv = ev.find((e) => e.kind === 'prompt');
  const chain = { session: S, promptSessionKey: promptEv?.sessionKey, mission: d1?._dir, goalActivate: goal?.data?.goalId, dispatchGoal: d1?.data?.goalId, dispatchSession: d1?.sessionKey, spanRowGoal: r1?.goalId, spanRowMission: r1?.missionId, spanRowToolUseId: r1?.toolUseId, launchRowMission: preRow?.missionId, launchRowToolUseId: preRow?.toolUseId };
  const chainOk = chain.promptSessionKey === S && chain.dispatchSession === S && chain.goalActivate && chain.dispatchGoal === chain.goalActivate && chain.spanRowGoal === chain.goalActivate && chain.spanRowMission === chain.mission && chain.spanRowToolUseId === 'tu-1' && chain.launchRowMission === chain.mission && chain.launchRowToolUseId === 'tu-1' && /^M-/.test(chain.mission) && /^G-/.test(chain.goalActivate);
  check('identity-chain', chainOk, chain, 'session -> mission -> goal -> dispatch toolUseId are the same values in the journal event, the PreToolUse launch row and the dispatch span row', 'replay');
  const byId = Object.fromEntries(rows.map((r) => [r.toolUseId, r]));
  const same = { tu2: byId['tu-2']?.outcome, tu3: byId['tu-3']?.outcome, tu2Span: byId['tu-2']?.spanId, tu3Span: byId['tu-3']?.spanId, tu4: byId['tu-4']?.outcome, sameDescription: disp.filter((e) => ['tu-2', 'tu-3'].includes(e.data.toolUseId)).map((e) => e.data.description) };
  check('same-looking-distinct', same.tu2 === 'completed' && same.tu3 === 'completed' && same.tu2Span && same.tu3Span && same.tu2Span !== same.tu3Span && same.tu4 === 'failed' && same.sameDescription.length === 2 && same.sameDescription[0] === same.sameDescription[1], same, 'two dispatches with identical type and brief keep their own toolUseId, span id and outcome; the failed one is not merged with them', 'replay');
  const tl = timeline(proj, S).j;
  const workHooks = (tl?.traces || []).flatMap((t) => t.hooks).filter((h) => h.work);
  const counts = { injectedDispatches: injected.length, dispatchEvents: disp.length, endEvents: ends.length, spanRows: rows.length, timelineWorkRows: workHooks.length, outcomes: countBy(rows, (r) => r.outcome) };
  check('counts-equal-injected', counts.dispatchEvents === 5 && counts.endEvents === 5 && counts.spanRows === 5 && counts.timelineWorkRows === 5 && counts.outcomes.completed === 4 && counts.outcomes.failed === 1, counts, 'journal dispatch events, end events, span rows and timeline work rows each equal the 5 injected dispatches, with the 4+1 outcome split');
  const dispTrace = (tl?.traces || []).find((t) => t.goalId === chain.goalActivate);
  check('failure-count-exact', dispTrace?.summary?.failures === 1 && JSON.stringify(dispTrace?.summary?.outcomes) === '{"failed":1}', { failures: dispTrace?.summary?.failures, outcomes: dispTrace?.summary?.outcomes, hooks: dispTrace?.summary?.hooks }, 'the timeline counts exactly the one failed dispatch as a failure; the 4 completed dispatches are not failures');

  // replay + foreign receipt
  const before = { ends: ends.length, disp: disp.length, rows: rows.length, events: ev.length };
  dispatchEndHook(proj, S, 'tu-1'); dispatchEndHook(proj, S, 'tu-1'); dispatchEndHook(proj, S, 'tu-ZZ-foreign');
  const ev2 = missionEvents(proj);
  const after = { ends: ev2.filter((e) => e.kind === 'dispatch.end').length, disp: ev2.filter((e) => e.kind === 'dispatch').length, rows: workRows(proj, S).length, events: ev2.length, foreignEvents: ev2.filter((e) => JSON.stringify(e).includes('tu-ZZ-foreign')).length };
  const tl2 = timeline(proj, S).j;
  const tl2Work = (tl2?.traces || []).flatMap((t) => t.hooks).filter((h) => h.work).length;
  check('replay-and-foreign-receipt', after.ends === before.ends && after.disp === before.disp && after.rows === before.rows && after.events === before.events && after.foreignEvents === 0 && tl2Work === 5, { before, after, timelineWorkRowsAfter: tl2Work }, 'two repeated PostToolUse callbacks for tu-1 and one receipt for a never-started id changed no journal event, span row or timeline row', 'replay');

  // open dispatch (missing terminal)
  dispatchStart(proj, S, 'tu-open', 'left open');
  const staleView = (timeline(proj, S).j?.traces || []).find((t) => t.goalId === chain.goalActivate)?.pending?.length ?? null; // snapshot not yet refreshed
  mission(proj, S, ['status']); // mission read refreshes the goal-fold snapshot the timeline reads pending state from
  const tlOpen = timeline(proj, S).j;
  const tr = (tlOpen?.traces || []).find((t) => t.goalId === chain.goalActivate);
  const pending = (tr?.pending || []).map((p) => `${p.kind}:${p.id}`);
  const openWork = workRows(proj, S).length;
  check('open-dispatch-pending', pending.some((p) => p.endsWith('tu-open')) && openWork === 5, { pending, spanRows: openWork, pendingBeforeMissionRead: staleView }, 'after a mission read refreshes the fold snapshot, a started dispatch with no terminal event is listed as pending by its id and no span row (completion) exists for it', 'replay');
  dispatchEndHook(proj, S, 'tu-open');
  const tlClosed = (timeline(proj, S).j?.traces || []).find((t) => t.goalId === chain.goalActivate);
  check('open-dispatch-reconciled', !(tlClosed?.pending || []).some((p) => p.id === 'tu-open') && workRows(proj, S).length === 6 && workRows(proj, S).some((r) => r.toolUseId === 'tu-open' && r.outcome === 'completed'), { pendingAfter: (tlClosed?.pending || []).map((p) => p.id), spanRows: workRows(proj, S).length }, 'the supported end event clears the pending entry and adds exactly one span row', 'replay');
  return { proj, S };
}

function scenarioState() {
  const S = 'sess-state';
  const proj = installProject('p-state');
  hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' });
  prompt(proj, S, 'fix the stalled job in a.js');
  fs.writeFileSync(path.join(W, 'plan.json'), JSON.stringify({ objective: 'ship telemetry', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'docs' }, { id: 'M3', title: 'release' }] }));
  step('plan set', mission(proj, S, ['plan', 'set', path.join(W, 'plan.json')]));
  const ready = planJson(proj, S)?.nextStep;
  check('ready-state', ready?.kind === 'milestone' && ready?.milestone === 'M1', { nextStep: ready }, 'with a plan and nothing pending the next step is the first milestone', 'cli');

  const start = step('plan job start j1', mission(proj, S, ['plan', 'job', 'start', 'j1', 'test', '--host-id', 'bash-77', '--deadline-min', '0.001']));
  const wait = Date.now() + 2500; while (Date.now() < wait) { /* bounded busy wait for the 1s minimum deadline to pass */ }
  const stalled = planJson(proj, S);
  const job = stalled?.jobs?.find((j) => j.jobId === 'j1');
  check('stalled-job-diagnosed', start.exit === 0 && stalled?.nextStep?.kind === 'reconcile-job' && stalled?.nextStep?.job?.hostId === 'bash-77' && job?.status === 'timeout' && job?.derived === 'deadline-passed', { nextStep: stalled?.nextStep, job: { status: job?.status, derived: job?.derived, hostId: job?.hostId } }, 'a job past its deadline with no end receipt is diagnosed as reconcile-job naming its host id (bash-77), not as running or done');
  const show = mission(proj, S, ['plan', 'show']);
  const retry = mission(proj, S, ['plan', 'job', 'start', 'j2', 'test']);
  const jobsAfter = planJson(proj, S)?.jobs?.map((j) => j.jobId);
  check('stalled-job-blocks-retry', /reconcile-job/.test(show.stdout) && /bash-77/.test(show.stdout) && (retry.exit !== 0 || /unreconciled|refus/i.test(retry.out)) && !jobsAfter.includes('j2'), { planShow: cap(show.stdout.trim(), 260), retryExit: retry.exit, retryOut: cap(retry.out.trim(), 160), jobIds: jobsAfter }, 'a new job is refused while the stalled one is unreconciled; the plan view names the host id');
  const rec = mission(proj, S, ['plan', 'reconcile', '--live-jobs', 'none']);
  step('plan job end j1 failure', mission(proj, S, ['plan', 'job', 'end', 'j1', 'failure', 'exit 1']));
  const afterEnd = planJson(proj, S);
  check('stalled-job-reconciled', /j1/.test(rec.out) && afterEnd?.jobs?.find((j) => j.jobId === 'j1')?.status === 'failure' && afterEnd?.nextStep?.kind !== 'reconcile-job', { reconcileOutput: cap(rec.out.trim(), 240), jobStatus: afterEnd?.jobs?.find((j) => j.jobId === 'j1')?.status, nextKind: afterEnd?.nextStep?.kind, strategy: afterEnd?.nextStep?.strategy }, 'plan reconcile names the unreconciled job; ending it with its real outcome settles it and moves the next step on');

  step('plan blocker set', mission(proj, S, ['plan', 'blocker', 'set', 'creds', 'npm token missing', 'owner runs npm login']));
  const blocked = planJson(proj, S)?.nextStep;
  step('plan blocker clear', mission(proj, S, ['plan', 'blocker', 'clear', 'creds']));
  const cleared = planJson(proj, S)?.nextStep;
  const states = { ready: ready?.kind, stalled: stalled?.nextStep?.kind, blocked: blocked?.kind, afterClear: cleared?.kind };
  check('blocked-state-and-resume-trace', blocked?.kind !== 'milestone' && JSON.stringify(blocked).includes('npm token missing') && JSON.stringify(blocked).includes('owner runs npm login') && cleared?.kind !== blocked?.kind, { blocked, afterClear: cleared }, 'a blocker is the next step with its exact cause and prerequisite; clearing that prerequisite is what changes the next step', 'cli');

  // dispatch running, then owner STOP, then late legitimate end, then telemetry commands
  dispatchStart(proj, S, 'tu-run', 'running before stop');
  const stopOut = prompt(proj, S, 'STOP. dừng lại ngay, đừng làm gì thêm');
  const stopped = planJson(proj, S);
  const guard = mission(proj, S, ['guard', 'npm publish']);
  const beforeFold = JSON.stringify({ next: stopped?.nextStep, ms: stopped?.milestones?.map((m) => m.status), stop: stopped?.ownerStop });
  dispatchEndHook(proj, S, 'tu-run');
  const lateEnd = missionEvents(proj).filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'tu-run');
  const afterLate = planJson(proj, S);
  states.stopped = stopped?.nextStep?.kind;
  check('stop-with-active-dispatch', states.stopped === 'stopped' && /owner STOP/.test(String(stopped?.nextStep?.reason)) && guard.exit === 1 && lateEnd.length === 1 && lateEnd[0].data.status === 'completed' && afterLate?.nextStep?.kind === 'stopped' && /owner STOP/i.test(stopOut.map((x) => x.stdout).join('')), { stopHookOutput: cap(stopOut.map((x) => x.stdout).join('').trim(), 160), nextStep: stopped?.nextStep, guardExit: guard.exit, guardOut: cap(guard.out.trim(), 200), lateEndEvents: lateEnd.length, lateEndStatus: lateEnd[0]?.data?.status, nextAfterLateEnd: afterLate?.nextStep?.kind }, 'STOP replayed through UserPromptSubmit with a dispatch running: next step is stopped, publish guard refuses (exit 1), and the late legitimate end is still recorded exactly once while stopped holds', 'replay');
  ukitIn(proj, ['telemetry', 'collect']); ukitIn(proj, ['telemetry', 'digest']); ukitIn(proj, ['telemetry', 'export-support']); timeline(proj, S);
  const afterTel = planJson(proj, S);
  const afterFold = JSON.stringify({ next: afterTel?.nextStep, ms: afterTel?.milestones?.map((m) => m.status), stop: afterTel?.ownerStop });
  check('telemetry-does-not-advance', afterFold === beforeFold && afterTel?.milestones?.every((m) => m.status === 'pending'), { before: JSON.parse(beforeFold), after: JSON.parse(afterFold) }, 'collect, digest, export-support and timeline ran under STOP: next step, owner stop and every milestone status are unchanged');

  const resumeOut = prompt(proj, S, 'tiếp tục làm milestone M1');
  const resumed = planJson(proj, S);
  states.resumed = resumed?.nextStep?.kind;
  check('resume-after-stop', resumed?.nextStep?.kind !== 'stopped' && !resumed?.ownerStop, { nextStep: resumed?.nextStep, ownerStop: resumed?.ownerStop ?? null, resumeHookExit: resumeOut.map((x) => x.exit) }, 'a new owner prompt after STOP lifts the stopped state: the next step is the settled failed job recovery (retry), not stopped', 'replay');
  const kinds = [ready?.kind, stalled?.nextStep?.kind, blocked?.kind, states.stopped];
  check('four-states-distinct', new Set(kinds).size === 4 && kinds.join() === 'milestone,reconcile-job,blocked,stopped', { kinds }, 'ready (milestone) / stalled (reconcile-job) / blocked / stopped each have their own distinct next-step kind');

  // log line cannot close an obligation
  const typed = mission(proj, S, ['verify', 'AC-1', 'test', 'npm test']);
  const closeCheck = mission(proj, S, ['close-check']);
  const detail = mission(proj, S, ['detail', 'AC-1']);
  check('log-line-cannot-close', /refused: no passing run/.test(typed.out) && closeCheck.exit !== 0 && /not-closable/.test(closeCheck.out) && /unverified/.test(detail.out), { verifyOut: cap(typed.out.trim(), 200), closeCheckExit: closeCheck.exit, closeCheckOut: cap(closeCheck.out.trim(), 200), ac: cap(detail.out.trim(), 120) }, 'a completed-dispatch telemetry row plus a typed test reference cannot verify AC-1: verify is refused, close-check stays not-closable and AC-1 stays unverified');
  return { proj, S };
}

function scenarioReleasePermission() {
  const S = 'sess-rel';
  const proj = installProject('p-rel');
  prompt(proj, S, 'release the package');
  fs.writeFileSync(path.join(W, 'plan-rel.json'), JSON.stringify({ objective: 'release', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-verify', 'release-grant'] }));
  mission(proj, S, ['plan', 'set', path.join(W, 'plan-rel.json')]);
  const g = mission(proj, S, ['guard', 'npm publish']);
  const plan = planJson(proj, S);
  check('missing-release-permission', g.exit === 1 && /grant|gate|release/i.test(g.out) && plan?.releaseGates?.includes('release-grant'), { guardExit: g.exit, guardOut: cap(g.out.trim(), 300), releaseGates: plan?.releaseGates }, 'a release gate that names release-grant and has no grant makes the publish guard refuse (exit 1) with its reason');
}

function scenarioNoData() {
  const proj = installProject('p-nodata');
  const st = ukitIn(proj, ['telemetry', 'status', '--json']);
  const us = ukitIn(proj, ['telemetry', 'usage', '--json']);
  const usText = ukitIn(proj, ['telemetry', 'usage']);
  const tlEmpty = ukitIn(proj, ['telemetry', 'timeline']);
  let stj = null; let usj = null; try { stj = JSON.parse(st.stdout); usj = JSON.parse(us.stdout); } catch { /* checked below */ }
  const usageTotals = usj ? Object.values(usj.aggregate || {}).flatMap((a) => Object.values(a.by_source || {})).map((s) => s.total) : [];
  check('no-data-explicit', usj?.verdict === 'no_data' && usj?.verdict_reason === 'no_usage_records' && usageTotals.length > 0 && usageTotals.every((t) => t === null) && /no_data \(no_usage_records\)/.test(usText.stdout) && /unknown \(0 records\)/.test(usText.stdout), { verdict: usj?.verdict, reason: usj?.verdict_reason, totals: usageTotals, humanLine: (usText.stdout.match(/^Readiness:.*$/m) || [''])[0] }, 'no provider usage was supplied: usage reports no_data/no_usage_records and every total is null/"unknown (0 records)" rather than 0');
  check('empty-store-unknown', stj?.last_flush === null && stj?.support_lag_ms === null && /no hook latency rows found/.test(tlEmpty.stdout), { lastFlush: stj?.last_flush, supportLagMs: stj?.support_lag_ms, timeline: cap(tlEmpty.stdout.trim(), 80) }, 'on a store with no observation, flush time and support lag are null (unknown) and the timeline says no rows were found instead of reporting zero latency');
}

function scenarioPrivacy() {
  const S = 'sess-priv';
  const proj = installProject('p-priv');
  hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' });
  prompt(proj, S, `fix the login bug; password=${NEEDLES.password} lives in ${NEEDLES.homePath}/secret/dir/app.js`);
  dispatchStart(proj, S, 'tu-p1', `review ${NEEDLES.homePath}/secret/dir token=${NEEDLES.password}`);
  dispatchEndHook(proj, S, 'tu-p1');
  dispatchStart(proj, S, 'tu-p2', 'second');
  step('mission dispatch end tu-p2 failed', mission(proj, S, ['dispatch', 'end', 'tu-p2', 'failed']));
  // a vendor-formatted key in a Bash command is blocked by the installed guard and its value is withheld
  const blocked = hook(proj, 'PreToolUse', 'Bash', { session_id: S, tool_name: 'Bash', tool_use_id: 'tb-k', tool_input: { command: `curl -H 'x-api-key: ${NEEDLES.vendorKey}' https://example.test` } });
  const outs = [];
  const run = (args) => { const r = ukitIn(proj, args); outs.push([`ukit ${args.join(' ')}`, r.out]); return r; };
  run(['telemetry', 'collect']);
  const exp = run(['telemetry', 'export-support']);
  run(['telemetry', 'status', '--json']); run(['telemetry', 'timeline', '--session', S, '--json']); run(['telemetry', 'digest']); run(['telemetry', 'digest', '--json']); run(['telemetry', 'usage']);
  const files = {};
  const roots = [path.join(proj, '.ukit', 'storage', 'observability'), path.join(proj, '.ukit', 'storage', 'cache', 'hook-latency'), supportDir()];
  for (const r of roots) for (const f of walk(r)) files[path.relative(W, f)] = readText(f);
  for (const [label, o] of outs) files[`cmd:${label}`] = o;
  files['hook:blocked-bash-output'] = blocked.map((b) => b.stdout + b.stderr).join('');
  const hits = scanForLeaks(files, { password: NEEDLES.password, homePath: NEEDLES.homePath, homeName: NEEDLES.homeName, vendorKey: NEEDLES.vendorKey });
  const journal = missionDirs(proj).map((d) => readText(path.join(d, 'journal.jsonl'))).join('');
  const bundle = fs.readdirSync(supportDir()).filter((x) => x.startsWith('proj-')).map((x) => path.join(supportDir(), x))[0];
  const manifest = bundle ? readJson(path.join(bundle, 'manifest.json')) : null;
  const recs = bundle ? jsonl(path.join(bundle, 'records.jsonl')) : [];
  const rawIds = ['sess-priv', 'tu-p1', 'tu-p2'];
  const bundleText = bundle ? walk(bundle).map((f) => readText(f)).join('\n') : '';
  const rawIdHits = rawIds.filter((x) => bundleText.includes(x));
  const traceIdRaw = /trace-[0-9a-f]{12,}/.test(bundleText);
  const controls = { journalRedactedPassword: journal.includes('password=[REDACTED:'), journalKeptNoPlainPassword: !journal.includes(NEEDLES.password), blockedGuardFired: blocked.some((b) => /BLOCKED \(sensitive data\)/.test(b.stdout + b.stderr)), scannedFiles: Object.keys(files).length, bundleFiles: bundle ? walk(bundle).length : 0, recordsProjected: manifest?.coverage?.records_projected, recordsLines: recs.length, rejectedRecords: manifest?.coverage?.rejected_records, recordsIn: manifest?.coverage?.records_in };
  check('redaction-all-outputs', hits.length === 0 && controls.journalRedactedPassword && controls.blockedGuardFired && controls.recordsProjected > 0 && controls.recordsProjected === controls.recordsLines && rawIdHits.length === 0 && !traceIdRaw, { leakHits: hits, rawIdHits, rawTraceIdInBundle: traceIdRaw, controls }, 'planted password, planted home path and vendor key are absent from every stored telemetry file, every telemetry command output, the blocked-hook output and the support bundle; raw session/tool ids are pseudonymized; controls show the plant reached the system (journal holds the redaction marker, guard fired) and the bundle is non-empty', 'replay');
  const failed = recs.filter((r) => r.payload && (r.payload.outcome === 'failed' || r.semantic_name === 'tool.failed'));
  check('cause-discoverable-after-redaction', failed.length >= 1 && /dispatch:code-reviewer/.test(bundleText) , { failedRecordsInBundle: failed.length, failedOutcomes: failed.map((r) => r.payload.outcome), hookNameInBundle: /dispatch:code-reviewer/.test(bundleText) }, 'FINDING (not an item proof): after redaction does the support bundle still carry the failed dispatch outcome and hook name?', 'finding');
  void exp;

  // partial write: torn trailing record holding a secret fragment
  const seg = path.join(proj, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  const torn = `{"semantic_name":"tool.completed","payload":{"note":"${NEEDLES.torn}${NEEDLES.vendorKey}`;
  const recsBefore = ukitIn(proj, ['telemetry', 'status', '--json']);
  const nBefore = JSON.parse(recsBefore.stdout).segments.records;
  fs.appendFileSync(seg, torn);
  const dg = ukitIn(proj, ['telemetry', 'digest', '--json']);
  const nAfter = JSON.parse(ukitIn(proj, ['telemetry', 'status', '--json']).stdout).segments.records;
  ukitIn(proj, ['telemetry', 'export-support']);
  const dgJ = (() => { try { return JSON.parse(dg.stdout); } catch { return null; } })();
  const files2 = { 'cmd:digest-json': dg.out };
  for (const f of walk(supportDir())) files2[path.relative(W, f)] = readText(f);
  const hits2 = scanForLeaks(files2, { torn: NEEDLES.torn, vendorKey: NEEDLES.vendorKey });
  check('partial-write-no-leak', dgJ?.coverage?.partial_tail_bytes === Buffer.byteLength(torn) && nAfter === nBefore && hits2.length === 0 && Object.keys(files2).length > 3, { partialTailBytes: dgJ?.coverage?.partial_tail_bytes, tornBytes: Buffer.byteLength(torn), recordsBefore: nBefore, recordsAfter: nAfter, leakHits: hits2, scannedFiles: Object.keys(files2).length }, 'a torn trailing record is reported as exactly its byte length in partial_tail_bytes, adds no record, and its secret fragment appears in neither the digest nor any support-bundle file', 'cli');
}

function scenarioSink() {
  const S = 'sess-sink';
  const proj = installProject('p-sink');
  hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' });
  const readPayload = { session_id: S, tool_name: 'Read', tool_use_id: 'tr-1', tool_input: { file_path: path.join(proj, 'a.js') } };
  const latFile = path.join(proj, '.ukit', 'storage', 'cache', 'hook-latency', `${S}.jsonl`);
  const rowsN = () => latencyRows(proj, S).length;
  const n0 = rowsN();
  const control = hook(proj, 'PreToolUse', 'Read', readPayload);
  const perRun = rowsN() - n0;
  const dir = path.dirname(latFile);
  fs.chmodSync(dir, 0o500); fs.chmodSync(latFile, 0o400);
  const n1 = rowsN();
  const during = hook(proj, 'PreToolUse', 'Read', readPayload);
  const n2 = rowsN();
  fs.chmodSync(dir, 0o700); fs.chmodSync(latFile, 0o600);
  const after = hook(proj, 'PreToolUse', 'Read', readPayload);
  const n3 = rowsN();
  const same = (a, b) => a.length === b.length && a.every((x, i) => x.exit === b[i].exit && x.decision === b[i].decision && x.stdout === b[i].stdout);
  check('sink-unavailable-work-correct', perRun > 0 && n2 === n1 && during.every((d) => d.exit === 0) && same(control, during) && n3 - n2 === perRun, { rowsPerRun: perRun, rowsBefore: n1, rowsWhileUnwritable: n2, rowsAfterRestore: n3, hookExitsWhileUnwritable: during.map((d) => d.exit), verdictEqualsControl: same(control, during), verdictEqualsAfterRestore: same(control, after) }, 'with the hook-latency sink unwritable the hook still exits 0 with the byte-identical verdict, no row is fabricated, and after the sink returns exactly one run worth of rows appears (no backfill burst)', 'replay');
  // collect idempotence after recovery (no bulk duplicates)
  ukitIn(proj, ['telemetry', 'collect']);
  const c1 = JSON.parse(ukitIn(proj, ['telemetry', 'status', '--json']).stdout).segments.records;
  const second = ukitIn(proj, ['telemetry', 'collect']);
  const c2 = JSON.parse(ukitIn(proj, ['telemetry', 'status', '--json']).stdout).segments.records;
  check('recovery-no-duplicates', c1 > 0 && c2 === c1, { recordsAfterFirstCollect: c1, recordsAfterSecondCollect: c2, secondCollectTail: cap(second.stdout.trim().split('\n').slice(-3).join(' | '), 200) }, 'a second collect after recovery adds no record: the count stays identical');
}

function scenarioOverhead() {
  const out = {};
  const N = 8;
  for (const stage of ['default', 'off']) {
    const proj = installProject(`p-ovh-${stage}`);
    const cfgPath = path.join(proj, '.ukit', 'storage', 'config.json');
    const cfg = readJson(cfgPath); cfg.observability = { ...(cfg.observability || {}), stage }; fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const S = `sess-ovh-${stage}`;
    hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' });
    const payload = { session_id: S, tool_name: 'Read', tool_use_id: 'tr', tool_input: { file_path: path.join(proj, 'a.js') } };
    const t0 = Date.now();
    const times = Array.from({ length: N }, () => hook(proj, 'PreToolUse', 'Read', payload).reduce((s, h) => s + h.ms, 0));
    const wall = Date.now() - t0;
    ukitIn(proj, ['telemetry', 'collect']);
    const bytes = (d) => walk(d).reduce((s, f) => s + fs.statSync(f).size, 0);
    const st = (() => { try { return JSON.parse(ukitIn(proj, ['telemetry', 'status', '--json']).stdout); } catch { return null; } })();
    out[stage] = { runs: N, hookProcessMsMedian: Math.round(median(times)), hookProcessMsMax: Math.round(Math.max(...times)), throughputRunsPerSec: Number((N / (wall / 1000)).toFixed(2)), hookLatencyBytes: bytes(path.join(proj, '.ukit', 'storage', 'cache', 'hook-latency')), observabilityBytes: bytes(path.join(proj, '.ukit', 'storage', 'observability')), segmentRecords: st?.segments?.records ?? null };
  }
  DATA.measurements.overhead = { workload: `${N} identical PreToolUse/Read hook replays per stage, one process chain per run, same host, same candidate`, ...out, note: 'single-machine wall-clock; informational, not a performance claim; baseline here is telemetry-off, not the previous package version' };
  const on = out.default; const off = out.off;
  check('overhead-measured', on.hookProcessMsMedian > 0 && off.hookProcessMsMedian > 0 && on.runs === off.runs && on.observabilityBytes > 0 && off.observabilityBytes < on.observabilityBytes && on.throughputRunsPerSec > 0, DATA.measurements.overhead, 'startup/process latency, throughput and storage bytes were measured for the same workload with telemetry recording on and off', 'replay');
}

function scenarioBaseline(candProject) {
  const baseTgz = OPTS.baseline;
  if (!baseTgz) { check('baseline-vs-candidate-link', null, '', 'no --baseline tarball supplied'); return; }
  const prefix = path.join(W, 'prefix-base');
  fs.mkdirSync(prefix, { recursive: true });
  const inst = sh('npm', ['install', '-g', '--prefix', prefix, baseTgz, '--no-audit', '--no-fund'], { env: baseEnv(prefix), timeout: 300000 });
  step('npm install -g baseline tarball', inst);
  const proj = installProject('p-base', prefix);
  const S = 'sess-base';
  hook(proj, 'SessionStart', '', { session_id: S, source: 'startup' }, { prefix });
  hook(proj, 'UserPromptSubmit', '', { session_id: S, prompt: 'review the stalled job in a.js' }, { prefix });
  hook(proj, 'PreToolUse', 'Agent', agentPre(S, 'tu-1'), { prefix });
  hook(proj, 'PostToolUse', 'Agent', agentPost(S, 'tu-1'), { prefix });
  const row = workRows(proj, S)[0];
  const tr = sh('ukit', ['telemetry', 'timeline', '--session', S, '--json'], { cwd: proj, env: baseEnv(prefix) });
  let tj = null; try { tj = JSON.parse(tr.stdout); } catch { /* below */ }
  const goalTrace = (tj?.traces || []).find((t) => t.goalId);
  const bpkg = readJson(path.join(prefix, 'lib', 'node_modules', PKG, 'package.json'));
  const baseline = { version: bpkg?.version, spanRowToolUseId: row?.toolUseId ?? null, completedDispatchCountedAsFailures: goalTrace?.summary?.failures, outcome: row?.outcome };
  const cproj = installProject('p-cand-one');
  hook(cproj, 'SessionStart', '', { session_id: S, source: 'startup' });
  hook(cproj, 'UserPromptSubmit', '', { session_id: S, prompt: 'review the stalled job in a.js' });
  hook(cproj, 'PreToolUse', 'Agent', agentPre(S, 'tu-1'));
  hook(cproj, 'PostToolUse', 'Agent', agentPost(S, 'tu-1'));
  const cRow = workRows(cproj, S)[0];
  const cTrace = (timeline(cproj, S).j?.traces || []).find((t) => t.goalId);
  const cand = { version: readJson(path.join(PREFIX, 'lib', 'node_modules', PKG, 'package.json'))?.version, spanRowToolUseId: cRow?.toolUseId ?? null, completedDispatchCountedAsFailures: cTrace?.summary?.failures, outcome: cRow?.outcome };
  check('baseline-vs-candidate-link', baseline.spanRowToolUseId === null && baseline.completedDispatchCountedAsFailures === 1 && baseline.outcome === 'completed' && cand.spanRowToolUseId === 'tu-1' && cand.completedDispatchCountedAsFailures === 0 && cand.outcome === 'completed', { baseline, candidate: cand }, 'identical single completed dispatch: baseline (pre-fix tarball) writes a span row with toolUseId null and counts it as 1 failure; candidate row carries tu-1 and counts 0 failures', 'replay');
}

// ---------------------------------------------------------------- main
function parseArgs(argv) {
  const o = { out: null, tarball: null, baseline: null, keep: false, openIds: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') o.out = argv[++i];
    else if (argv[i] === '--tarball') o.tarball = path.resolve(argv[++i]);
    else if (argv[i] === '--baseline') o.baseline = path.resolve(argv[++i]);
    else if (argv[i] === '--keep') o.keep = true;
    else if (argv[i] === '--open-ids') o.openIds = argv[++i].split(',');
  }
  return o;
}

function buildRecord() {
  const ledger = readJson(path.join(REPO, 'docs', 'release', 'v5-trace', 'V5-19.json'));
  const open = OPTS.openIds || openIdsOf(ledger);
  const items = buildItems(open, ITEM_MAP, DATA.checks);
  const shaOf = Object.fromEntries((ledger?.requirements || []).map((r) => [String(r.id), r.textSha]));
  const repoPkg = readJson(path.join(REPO, 'package.json'));
  const checks = DATA.order.map((id) => DATA.checks[id]);
  return {
    kind: KIND,
    scenarioFamily: 'S26 telemetry lifecycle',
    version: repoPkg.version,
    recordedAt: new Date().toISOString(),
    node: process.version,
    platform: `${os.type()} ${os.arch()}`,
    candidate: { packed: 'npm pack of the working tree', integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.tarball)).digest('base64')}`, installedInto: 'isolated npm prefix + isolated HOME', baselineTarball: OPTS.baseline ? { integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(OPTS.baseline)).digest('base64')}` } : null },
    layout: { isolatedHome: '$W/home', realHomeTouched: false, projects: fs.readdirSync(W).filter((d) => d.startsWith('p-')) },
    ledger: { row: 'V5-19', openRequirements: open.length },
    checks: checks.map((c) => ({ id: c.id, ok: c.ok, mode: c.mode, why: c.why, observed: c.observed })),
    items: items.map((i) => ({ ...i, textSha: shaOf[i.item.split(':')[1]] || null })),
    totals: { proved: items.filter((i) => i.verdict === 'proved').length, notProved: items.filter((i) => i.verdict !== 'proved').length },
    measurements: DATA.measurements,
    limits: DATA.limits,
  };
}

async function main() {
  OPTS = parseArgs(process.argv.slice(2));
  const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's26-'));
  W = fs.realpathSync(realRoot);
  HOME = path.join(W, 'home'); PREFIX = path.join(W, 'prefix'); NPM_CACHE = path.join(W, 'npm-cache');
  for (const d of [HOME, PREFIX, NPM_CACHE, path.join(HOME, 'Documents')]) fs.mkdirSync(d, { recursive: true });
  const realHomeBefore = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
  try {
    if (!OPTS.tarball) {
      const dest = path.join(W, 'pack'); fs.mkdirSync(dest, { recursive: true });
      const r = sh('npm', ['pack', REPO, '--pack-destination', dest, '--silent'], { cwd: dest, env: baseEnv(PREFIX), timeout: 300000 });
      const f = fs.readdirSync(dest).find((x) => x.endsWith('.tgz'));
      if (r.exit !== 0 || !f) throw new Error(`npm pack failed: ${cap(r.out, 300)}`);
      OPTS.tarball = path.join(dest, f);
    }
    const inst = step('npm install -g <candidate tarball>', sh('npm', ['install', '-g', '--prefix', PREFIX, OPTS.tarball, '--no-audit', '--no-fund'], { env: baseEnv(PREFIX), timeout: 300000 }));
    if (inst.exit !== 0) throw new Error(`npm install -g failed: ${cap(inst.out, 300)}`);
    const pChain = scenarioChain();
    scenarioProvenance(pChain.proj);
    const pState = scenarioState();
    void pState;
    scenarioReleasePermission();
    scenarioNoData();
    scenarioPrivacy();
    scenarioSink();
    scenarioOverhead();
    scenarioBaseline({ proj: pChain.proj, S: pChain.S });
    DATA.limits.push(
      'Every observation is "replay" (hook payload piped to the installed hook command) or "cli" (installed CLI): no live host turn, no model, so host-enforced behaviour is not observed.',
      'Hook rows reach the support bundle only through `ukit telemetry collect`; session-boot, memory and retrieval records are rejected by the default-deny support allowlist (reported in the manifest coverage as rejected_records), so the support bundle carries tool/dispatch records, not every stored record.',
      'The measurement baseline is telemetry-off on the same candidate, not the previous package version; numbers are single-machine wall-clock and make no performance claim.',
      'A sink failure is simulated by making the hook-latency directory unwritable; a slow sink, disk-full and rotation under size pressure were not exercised.',
      'Timeline pending/stale entries come from the goal-fold snapshot, which is refreshed by mission reads, not by the dispatch hook itself: immediately after a dispatch start the timeline shows no pending entry until a mission command runs (observed as pendingBeforeMissionRead; not fixed here).',
      'The stalled-job state is a plan job whose 1 s minimum deadline passed in a disposable project; no real hung host process was observed.',
    );
    const realHomeAfter = fs.existsSync(path.join(os.homedir(), '.ukit')) ? fs.statSync(path.join(os.homedir(), '.ukit')).mtimeMs : null;
    const record = buildRecord();
    record.layout.realHomeUkitUntouched = realHomeBefore === realHomeAfter;
    const clean = redactDeep(record, { root: W, realHome: os.homedir() });
    const text = JSON.stringify(clean);
    const leaked = scanForLeaks({ record: text }, NEEDLES);
    if (leaked.length) throw new Error(`record would leak a planted value: ${JSON.stringify(leaked)}`);
    const out = OPTS.out || path.join(REPO, 'docs', 'release', 'evidence', `v5-19-telemetry-installed-${new Date().toISOString().slice(0, 10)}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(clean, null, 2)}\n`);
    const failed = DATA.order.filter((id) => DATA.checks[id].ok !== true && DATA.checks[id].mode !== 'finding');
    console.log(`S26 checks: ${DATA.order.length - failed.length}/${DATA.order.length} passed${failed.length ? `; not passed: ${failed.join(', ')}` : ''}`);
    console.log(`items: proved=${clean.totals.proved} not-proved=${clean.totals.notProved}; wrote ${redact(out, { root: W })}`);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    if (OPTS.keep) console.log(`kept ${redact(W)}`); else fs.rmSync(W, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main().catch((e) => { console.error(redact(String(e?.stack || e), { root: W })); process.exit(2); });
