import fsp from 'node:fs/promises';
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { installedRoot, typedPath } from '../../core/projectRoot.js';
import { parseHostJson } from '../../core/fileOps.js';

// `ukit mission [status|recall <q>|detail <id>|restore|checkpoint|capture "<prompt>"|normalize --prompt P-n [--file english.md]|plan ...]` - also the Codex path (no hooks).
// Read-only except capture/checkpoint. Output goes through the mission redactor; secrets are never printed.
const PKG_MISSION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../template_project/.claude/ukit/runtime/mission');
const SESSION_KEY = 'codex';

// Codex has no prompt hook: the cached "UKit older than npm" reminder rides on `mission restore`
// (session start). Reads caches only; the npm lookup is a detached child at most once per intervalHours.
async function printUpdateNotice(projectRoot, log = console.log) {
  try {
    const cfg = parseHostJson(await fsp.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').catch(() => '{}'));
    const local = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'update-notice.mjs');
    const file = await fsp.access(local).then(() => local, () => path.join(PKG_MISSION, '..', 'update-notice.mjs'));
    const un = await import(pathToFileURL(file).href);
    const notice = await un.getUpdateNotice({ projectRoot, config: cfg, sessionId: `codex-${new Date().toISOString().slice(0, 10)}` });
    if (notice) log(notice);
  } catch { /* advisory */ }
}

// The package a command typed in `cwd` acts on: the nearest package.json, up to the project root.
function packageDir(cwd, root) {
  let dir = path.resolve(cwd);
  while (dir !== path.resolve(root) && path.dirname(dir) !== dir && !fs.existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
  return dir;
}

async function load(projectRoot, name) {
  for (const dir of [path.join(projectRoot, '.claude', 'ukit', 'runtime', 'mission'), PKG_MISSION]) {
    try {
      await fsp.access(path.join(dir, name));
      return await import(pathToFileURL(path.join(dir, name)).href);
    } catch { /* try next */ }
  }
  return null;
}

// C7: `verify <id> test <ref>` is proof of a RUN, never of a typed string. Accepted only when a passing
// verification receipt for the same command, recorded on the current candidate, sits in a session execution ledger (hook engines), or when
// `--run` executes the command here (Codex has no hooks, hence no ledger).
const normCmd = (c) => String(c ?? '').replace(/\s+/g, ' ').trim();
const RUN_TIMEOUT_MS = () => {
  const n = Number(process.env.UKIT_MISSION_RUN_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 100 ? Math.min(n, 3_600_000) : 600_000;
};

// A ledger receipt proves a run of the CURRENT candidate only: it must carry its own timestamp, be recent
// (default 2 h, UKIT_MISSION_RUN_PROOF_MAX_AGE_MS, capped at 24 h) and postdate the HEAD commit.
const RUN_PROOF_MAX_AGE_MS = () => {
  const n = Number(process.env.UKIT_MISSION_RUN_PROOF_MAX_AGE_MS);
  return Number.isFinite(n) && n >= 1000 ? Math.min(n, 86_400_000) : 7_200_000;
};
function headCommitMs(cwd) {
  try { return Number(execFileSync('git', ['log', '-1', '--format=%ct', 'HEAD'], { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()) * 1000 || 0; } catch { return 0; }
}

// The newest run of a command decides: a pass recorded before a later failure of it proves nothing.
async function findLedgerRunProof(projectRoot, ref, { now = Date.now(), failedAt = 0, seen = null, folder = '' } = {}) {
  let pass = null;
  let passedAt = 0;
  const notBefore = Math.max(now - RUN_PROOF_MAX_AGE_MS(), headCommitMs(projectRoot));
  const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
  let names;
  try { names = (await fsp.readdir(dir)).filter((n) => n.endsWith('.json')); } catch { return null; }
  const dated = [];
  for (const n of names) {
    try { dated.push({ n, t: (await fsp.stat(path.join(dir, n))).mtimeMs }); } catch { /* skip */ }
  }
  dated.sort((a, b) => b.t - a.t);
  const want = normCmd(ref);
  // V5-08 (A17): a background run is received long after it was launched, so its receipt is new while the source it tested may be old.
  // It proves the current candidate only while the tree recorded at its launch is still the current one.
  const led = await load(projectRoot, path.join('..', 'execution-ledger.mjs'));
  // Claude Code and omp attach no exit code to a clean foreground result; the ledger marks it `host-contract` (the host reports a
  // failing command as a failure). That mark counts like exit 0, for the tree it ran on.
  const hostClean = (r) => r.exitProof === 'host-contract' && !Number.isFinite(r.exitCode) && /^(test-verified|check-only)$/.test(String(r.verdict?.kind));
  const testedCurrentTree = (r) => (!r.backgroundCompletion && r.exitProof !== 'host-contract') || (Boolean(r.verdict) && led?.verdictCurrent?.(r.verdict, { cwd: projectRoot }).current === true);
  for (const { n } of dated.slice(0, 20)) {
    try {
      const raw = await fsp.readFile(path.join(dir, n), 'utf8');
      if (raw.length > 8_000_000) continue;
      const ledger = JSON.parse(raw);
      for (const r of ledger.receipts || []) {
        if (r?.kind !== 'verification' || r.exitStatusUnproven || !Number.isFinite(r.ts) || r.ts > now + 60_000
          || normCmd(r.command) !== want) continue;
        if (r.success === false) failedAt = Math.max(failedAt, r.ts);
        // A pass counts only in the folder it ran in; a receipt that names none is a root run.
        else if (r.success === true && (r.folder || '') === folder && r.ts >= notBefore && (r.exitCode === 0 || hostClean(r)) && r.ts > passedAt && testedCurrentTree(r)) {
          passedAt = r.ts;
          pass = { exitCode: 0, source: `ledger:${n.replace(/\.json$/, '').slice(0, 24)}` };
        }
      }
    } catch { /* unreadable ledger: not proof */ }
  }
  if (seen) seen.failedAt = failedAt;
  return passedAt > failedAt ? pass : null;
}

/** When `verify ... --run` last saw this command fail (0 = never). */
function lastFailedRunAt(store, projectRoot, missionId, ref) {
  try {
    const want = normCmd(ref);
    return Math.max(0, ...store.readEvents(projectRoot, missionId)
      .filter((e) => e?.kind === 'verify.run' && e.data?.status === 'failed' && normCmd(e.data.command || e.data.invocation) === want)
      .map((e) => Number(e.ts) || 0));
  } catch { return 0; }
}

// b30 (V5-09:438 / V5-10:415): a journaled verify.run of the same command (or a receipt citing its result sha) is a
// recorded passing run — but only when it was observed on the CURRENT candidate; a run recorded on an older candidate
// never proves the current one.
async function findJournalRunProof(projectRoot, missionId, ref, store, evMod, folder = '') {
  let events;
  try { events = store.readEvents(projectRoot, missionId); } catch { return null; }
  const want = normCmd(ref);
  const cur = evMod?.candidateOf ? evMod.candidateOf(projectRoot) : null;
  for (const e of [...(events || [])].reverse()) {
    const d = e?.data;
    if (e?.kind !== 'verify.run') continue;
    const citesRun = Boolean(d.observed?.sha256 && String(ref).includes(d.observed.sha256));
    if (normCmd(d.command || d.invocation) !== want && !citesRun) continue;
    // The same words typed in another folder are another check.
    if ((d.folder || '') !== folder && !citesRun) continue;
    // fail-closed on candidate scope: a recorded run without a candidate, or on another one, is not current proof
    if (!d.candidate || !cur || d.candidate.head !== cur.head || d.candidate.dirtySha !== cur.dirtySha) continue;
    return d.status === 'passed' ? { sha256: d.observed?.sha256 || null, command: d.command || d.invocation, ts: Number(e.ts) || 0 } : null;
  }
  return null;
}

// V5-10: which requirement a run was made for and what governed it (Playbook, task type, policy).
function workOf(store, projectRoot, missionId, sessionKey) {
  const at = store.readScopeRef?.(projectRoot, sessionKey);
  const governing = store.readGoverning?.(projectRoot, missionId, sessionKey) || {};
  return { ...(at?.missionId === missionId ? { scopeRef: { promptId: at.promptId, requirements: at.requirements, tasks: at.tasks } } : {}), ...(Object.keys(governing).length ? { governing } : {}) };
}

// b30: a receipt ref that names a recorded dispatch/job id cites provenance the mission actually stores.
async function refCitesRecordedWork(projectRoot, missionId, ref, store, planMod) {
  let events = [];
  try { events = store.readEvents(projectRoot, missionId); } catch { return false; }
  if (events.some((e) => e.kind === 'dispatch' && e.data?.toolUseId === ref)) return true;
  try { return (planMod?.readPlan(projectRoot, missionId)?.jobs || []).some((j) => String(j.jobId || '') === ref); } catch { return false; }
}

// b30 (V5-09:438 / V5-10:415): a --job/--worktree origin is provenance only when THIS mission actually recorded it —
// a dispatch/job.start for the id, or a worktree the mission claimed (`ukit mission worktree claim`) / dispatched in.
// A ghost origin warns at the record; the closure audit refuses it either way.
async function originResolves(projectRoot, missionId, origin, store, planMod, wb) {
  const out = { job: false, worktree: false };
  let events = [];
  try { events = store.readEvents(projectRoot, missionId) || []; } catch { /* unrecorded */ }
  if (origin.jobId) {
    let jobs = [];
    try { jobs = planMod?.readPlan(projectRoot, missionId)?.jobs || []; } catch { /* unrecorded */ }
    const jid = String(origin.jobId);
    out.job = events.some((e) => e.kind === 'dispatch' && String(e.data?.toolUseId || '') === jid)
      || events.some((e) => e.kind === 'job.start' && [e.data?.jobId, e.data?.hostId].some((x) => String(x || '') === jid)) // the host's own job id too
      || jobs.some((x) => String(x.jobId || '') === jid);
  }
  if (origin.worktree) {
    const w = String(origin.worktree);
    let claimed = {};
    try { claimed = wb?.claimOwners ? wb.claimOwners(projectRoot) : {}; } catch { /* unclaimed */ }
    out.worktree = Boolean(claimed[w]) || events.some((e) => e.kind === 'dispatch' && String(e.data?.worktree || '') === w);
    if (!out.worktree) {
      try { out.worktree = Boolean(claimed[fs.realpathSync(w)]); } catch { /* not a real path */ }
    }
  }
  return out;
}

// The last line says why a runner stopped, so a long line before it is the one that gives way.
// Where the time went and warnings come after that line but are no reason.
export function shortTail(text, max = 240) {
  const all = String(text).trim().split('\n').map((l) => l.trim());
  const reasons = all.filter((l) => !/^(?:time \d|warn )/.test(l));
  const lines = (reasons.length ? reasons : all).slice(-3);
  let kept = lines.pop().slice(0, max);
  while (lines.length) {
    const line = lines.pop();
    const room = max - kept.length - 3;
    if (line.length > room) return room > 20 ? `${line.slice(0, room - 1)}… | ${kept}` : kept;
    kept = `${line} | ${kept}`;
  }
  return kept;
}
const lastLines = (text) => String(text).trim().split('\n').slice(-3).join(' | ');
// The kept tail must still say what passed and failed when a runner prints notes after its counts.
const FAILED_LINE = /^\s*(?:FAIL(?:ED)?|not ok|[✖×✗])\s+\S/;
// Cargo ends with a doc-test line of "0 passed": a line that counted something is the better witness.
const COUNTS_LINE = /\b\d+ (?:passed|failed)\b|\b(?:passed|failed) \d+/i;
const COUNTED = /\b[1-9]\d* (?:passed|failed)\b|\b(?:passed|failed) [1-9]\d*/i;
export function outputTail(text, max = 240) {
  const tail = lastLines(text);
  const kept = tail.slice(-max);
  if (COUNTED.test(kept)) return kept;
  const lines = String(text).trim().split('\n');
  const counts = (lines.findLast((l) => COUNTED.test(l)) ?? (COUNTS_LINE.test(kept) ? null : lines.findLast((l) => COUNTS_LINE.test(l))))?.trim().slice(0, 90);
  const failed = lines.find((l) => FAILED_LINE.test(l))?.trim().slice(0, 90); // and which one failed
  const head = [counts, failed].filter(Boolean).join(' | ');
  return head ? `${head} | … ${tail.slice(-(max - head.length - 5))}` : kept;
}
function runVerificationCommand(cwd, ref) {
  const startedAt = Date.now();
  const res = spawnSync(ref, { cwd, shell: true, encoding: 'utf8', timeout: RUN_TIMEOUT_MS(), maxBuffer: 16 * 1024 * 1024 });
  const durationMs = Date.now() - startedAt;
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const timedOut = Boolean(res.error && res.error.code === 'ETIMEDOUT');
  const exitCode = typeof res.status === 'number' ? res.status : (timedOut ? 124 : 1);
  return { exitCode, timedOut, startedAt, durationMs, sha: createHash('sha256').update(out).digest('hex').slice(0, 12), tail: shortTail(out), raw: out, output: outputTail(res.stdout || out) };
}

export function printMissionHelp(log = console.log) {
  log('Usage: ukit mission [status|recall <query>|detail <id>|restore|checkpoint|capture "<prompt>"|close-check|plan ...]');
  log('  status      active mission, requirement/task/AC counts, completion');
  log('  recall <q>  search mission memory (progressive disclosure index)');
  log('  detail <id> show one requirement/task/AC/prompt/decision');
  log('  raw <P-n>   print the exact journaled original of one prompt (the restore Recall line names it)');
  log('  results [--json]  every test run, reused result, review and release of the task, grouped by the exact candidate it is about');
  log('  maintain    re-chunk oversized journal/event segments (order and bytes preserved; also runs on restore)');
  log('  restore [--full]  print the verified restoration text (--full after a context reset: never the short "unchanged" pointer)');
  log('  checkpoint  write a semantic checkpoint now');
  log('  capture "<prompt>" | --master <file>  journal a prompt or master file (Codex has no hooks)');
  log('  handoff-context <file>  keep a textual handoff (a summary from another session/tool, file inside the project) as an unverified hypothesis with its source; never evidence');
  log('  metrics [--all] [--json] [--replay] | metrics --compare <a> <b> [--json]  continuation efficiency from the journal: turns to completion, idle gaps after terminal events, duplicate dispatches/verifications');
  log('  reply-check [--playbook <id>] --file <reply.md> | "<text>"  check a final reply against the playbook Reply contract (Codex: no hooks)');
  log('  reply-check --owner-report [--literals a,b] --file <report.md>  check the final owner report: delivery language, sections, exact literals, ledger counts, release claims');
  log('  close-check [--json] [--close]  reconcile the whole master; exit 0 only when closable; --close closes the goal (reason closure-verified) only then');
  log('  verify <AC-n|T-n|all> <receipt|test|commit|review> <ref> [--files a,b] [--job id] [--worktree path]  record evidence that verifies acceptance criteria (the only road to verified; Codex has no hooks)');
  log('  schedule-report [--json] [--evidence]  scheduling/resource evidence: peak concurrency, heavy admissions/denials, file-conflict denials, waits (from the journal)');
  log('  dispatch start <id> "<brief>" [--background] [--task T-n] [--agent t] [--model m] | dispatch end <id> [completed|failed|killed]');
  log('              before/after spawning a subagent (Codex has no hooks): joins/activates the goal, refuses over the subagent cap (exit 1)');
  log('  reconcile-codex [--since <iso>]  record sub-agent dispatches missing from this project\'s Codex session rollouts ($CODEX_HOME or ~/.codex; idempotent)');
  log('  goal native [--engine claude --transcript <session jsonl> | --engine codex [--thread <id>, default $CODEX_THREAD_ID] | --engine omp] [--json] | goal condition [--json]  read-only: the host\'s native Goal state; the compact goal condition the owner can set with /goal (UKit never sets or clears it)');
  log('  guard <command>  Codex: run BEFORE git commit/push/tag or npm publish; exit 1 = refused (owner STOP or release gate unmet)');
  log('  job start <id> "<command>" [--pid N] | job end <id> [completed|failed|killed]  a background shell job of the current goal (Codex); --pid records the OS process + start time');
  log('  job status | job reconcile  liveness by pid+start time (alive|dead|reused|unknown); reconcile settles dead/reused jobs as failed');
  log('  worktree claim <path> | status [--json] | cleanup [--dry-run] [--json]   claim/report this session\'s worktrees; cleanup removes none (reports each claimed worktree as kept: ownership-unproven)');
  log('  controller acquire [--ttl-min N] [--task id] [--project path] [--worktree path] | renew | release | status   session-level controller lease: only the holder may dispatch/close; takeover after expiry bumps the generation');
  log('  delay start <id> <quota|approval|preference|confirmation|provider|worktree|resource|verification|other> [note] | delay end <id> | delay report   record/summarize quota, approval, provider, worktree, resource or verification waits (UNKNOWN when unrecorded)');
  log('  diagnosis failure <id> "<what>" | diagnosis cause <id> "<cause>"   diagnosis time = failure observed to cause recorded');
  log('  plan [show|json]    durable multi-step plan: milestones, candidate, jobs, releases, next action');
  log('  plan set <file.json> | milestone <id> <status> [note] | candidate <id> [version]');
  log('  plan evidence <kind> <ref> [--fail] [--role BA|Tester|Implement|QC --scope "<files/part>"] [summary] | job start <id> <kind> [--key k] [--host-id h] [--blocks "<next>"] [--scope s] [--deadline-min N] | job end <id> <outcome> [ref] [--reported <outcome>] [--scope executed] [--candidate <ran-on>]');
  log('  plan release <version> [tag] [gitHead] [--verified-ref <post-publish evidence>] | next "<action>" [--verified "<done>"] [--result ok|fail] | trace');
  log('  plan intent <id> "<action>" [target] | receipt <id> success|failure|absent [ref] | decision <id> "<text>" [--scope s] [--rejected] [--task T] [--req R] [--files a,b  close-check names what the files gained since: callers, public functions, wider authority]');
  log('  plan grant <version> [--action publish] [--by owner] [--channel next]  V5-14 grant bound to the current candidate and channel (default latest; needed when releaseGates name release-grant)');
  log('  plan authority <version> [--action publish] [--channel latest] [--candidate id]  does a recorded grant cover exactly this request? exit 0 = reuse it, 1 = names what differs');
  log('  plan expansion propose <id> "<title>" [--evidence e] [--modules a,b] [--value v] [--scope s] | expansion accepted|declined <id>');
  log('  plan release-scope <R-n> <publish|prepare|dry-run|owner-publishes|cancelled|none> [--prompt P-n]   (does this requirement owe a publish)');
  log('  plan blocker set <id> "<cause>" "<prerequisite>" [--milestone M] | blocker clear <id> | suspend "<reason>"');
  log('  plan reconcile [--candidate c] [--version v] [--registry-version v] [--live-jobs id1,id2]');
}

function flag(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, v === undefined || v.startsWith('--') ? 1 : 2);
  return v === undefined || v.startsWith('--') ? true : v;
}
// A switch takes no value: the next word stays a positional argument (`--fail changes requested`).
function toggle(args, name) {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
}

function gitHead(cwd) {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}
// The dist-tag a publish without an explicit --tag would use: package.json publishConfig.tag, else npm's effective `tag`
// config (env + every npmrc layer, resolved by npm itself; only that one value is read). Unreadable -> false (fail closed).
async function configuredPublishTag(projectRoot) {
  try {
    const pj = parseHostJson(await fsp.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
    const t = pj?.publishConfig?.tag;
    if (t !== undefined) return typeof t === 'string' && t ? t : false;
  } catch (e) { if (e?.code !== 'ENOENT') return false; }
  try {
    const out = execFileSync('npm', ['config', 'get', 'tag'], { cwd: projectRoot, encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' }).trim();
    return out && out !== 'undefined' ? out : false;
  } catch { return false; }
}
// V5-07 #464: the Git tags pointing at a commit (source provenance of a release); [] outside a git checkout, never invented.
function gitTagsAt(cwd, head) {
  if (!head) return [];
  try { return execFileSync('git', ['tag', '--points-at', head], { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((t) => t.trim()).filter(Boolean); } catch { return []; }
}

// No active mission: a machine reader (`--json`, `plan json`) gets a JSON document it can parse, like close-check's
// `no-mission` report; a person gets the sentence.
const noMissionText = (argv) => (argv.includes('--json') || (String(argv[0]).toLowerCase() === 'plan' && String(argv[1]).toLowerCase() === 'json')
  ? JSON.stringify({ active: false, status: 'no-mission', missionId: null }, null, 2)
  : '[UKit] mission: none active (nothing captured yet).');

// A JSON file saved by a Windows editor or PowerShell 5 starts with a byte order mark, which JSON.parse rejects.
const stripBom = (text) => String(text).replace(/^\uFEFF/, '');

// `mission plan` subcommands that only read: without a mission they report "none active" and exit 0.
const PLAN_READS = new Set(['show', 'json', 'trace', 'reconcile']);

/** V5-09: a refusal by the controller lease names the holder and its generation. */
const heldBy = (r) => (r?.holder ? `; held by session ${r.holder.owner}, generation ${r.holder.generation}` : '');

async function runPlan({ projectRoot, inProject = (file) => file, missionId, args, log, fail, plan, safe, sessionKey = null, actor = null }) {
  const sub = (args.shift() || 'show').toLowerCase();
  const ctx = { projectRoot, missionId, sessionKey, actor };
  const done = (r, what, { needsPlan = true, invalidHint = '' } = {}) => {
    if (r?.ok) {
      // Without a plan the write stays in the mission journal (close-check and evidence readers use it there) but the plan view skips it: say so.
      const unlisted = needsPlan && !plan.readPlan(projectRoot, missionId);
      log(`[UKit] mission plan: ${what}.${unlisted ? ' No plan is set, so `ukit mission plan show` will not list this; it is kept in the mission journal only.' : ''}`);
      return;
    }
    // V5-09 (Codex has no PreToolUse gate): a standing owner STOP refuses new jobs and side-effect intents here.
    if (r?.reason === 'owner-stop') { fail(`refused: owner STOP is in effect for this task — no new job or side effect (commit/tag/publish) may start until the owner explicitly resumes. Record the outcome of an action already in flight with \`ukit mission plan receipt <id> success|failure|absent\`.`); return; }
    if (r?.reason === 'excluded' || r?.reason === 'effect-not-authorized') { fail(`refused (${r.reason}): this plan ${r.reason === 'excluded' ? `excludes ${r.detail}` : `authorizes only ${r.detail}`}; "${r.effect}" was not started. The owner widens it by updating the plan.`); return; }
    if (r?.reason === 'owner-prohibited') { fail(`refused (${r.reason}): the owner said ${r.detail}; "${r.effect}" was not started. It waits for a later owner message that asks for it.`); return; }
    if (r?.controllerHeld) { fail(`refused (${r.reason}): another session holds the controller lease for this mission (or this session's generation is stale)${heldBy(r)}; only the controller may write plan state.`); return; }
    fail(`plan ${what} failed (${r?.reason || 'error'}).${r?.reason === 'invalid' && invalidHint ? ` ${invalidHint}` : ''}`);
  };
  if (sub === 'show' || sub === 'json') {
    const st = plan.readPlan(projectRoot, missionId);
    if (!st) { log(sub === 'json' ? JSON.stringify({ active: true, status: 'no-plan', missionId }, null, 2) : '[UKit] mission plan: none (set one for substantial multi-step work).'); return; }
    log(sub === 'json' ? safe(JSON.stringify({ ...st, nextStep: plan.nextStep(st) }, null, 2)) : safe(plan.renderPlan(st, 4000)));
    return;
  }
  if (sub === 'set') {
    const file = args[0];
    if (!file) { fail('plan set needs a JSON file {objective, scope?, revision?, milestones:[{id,title,acceptance?,status?,after?}], exclusions?, effects?}'); return; }
    let body;
    try { body = JSON.parse(stripBom(await fsp.readFile(path.resolve(projectRoot, inProject(file)), 'utf8'))); } catch (e) { fail(`plan set: cannot read ${file} (${String(e?.message || e).slice(0, 80)})`); return; }
    done(await plan.setPlan({ ...ctx, ...body }), 'set', { invalidHint: 'The file needs "objective" (text) and "milestones" (a list).' });
    return;
  }
  if (sub === 'milestone') { done(await plan.updateMilestone({ ...ctx, id: args[0], status: args[1], note: args.slice(2).join(' ') }), `milestone ${args[0]} -> ${args[1]}`, { invalidHint: 'Status is one of pending, in_progress, partial, done, unknown, blocked.' }); return; }
  if (sub === 'candidate') { done(await plan.setCandidate({ ...ctx, id: args[0], version: args[1] || '' }), `candidate ${String(args[0] || '').slice(0, 12)}`); return; }
  if (sub === 'evidence') {
    const failed = toggle(args, '--fail');
    const role = flag(args, '--role'); const roleScope = flag(args, '--scope');
    if (role !== undefined) {
      if (!plan.addRoleEvidence) { fail('role evidence runtime unavailable (run `ukit install`).'); return; }
      done(await plan.addRoleEvidence({ ...ctx, role, scope: typeof roleScope === 'string' ? roleScope : '', kind: args[0], ref: args[1], ok: !failed, summary: args.slice(2).join(' ') }), `${role} evidence ${args[0]} (scoped; plan state unchanged)`);
      return;
    }
    done(await plan.addEvidence({ ...ctx, kind: args[0], ref: args[1], ok: !failed, summary: args.slice(2).join(' '), command: `ukit mission plan evidence ${args[0]}${failed ? ' --fail' : ''}` }), `evidence ${args[0]}`);
    return;
  }
  if (sub === 'job') {
    const op = args.shift();
    if (op === 'start') {
      const dl = flag(args, '--deadline-min'); const min = dl === true ? NaN : Number(dl); // flag() consumes: read once
      const str = (v) => (typeof v === 'string' ? v : '');
      const key = str(flag(args, '--key')); const hostId = str(flag(args, '--host-id')); const blocks = str(flag(args, '--blocks')); const scope = str(flag(args, '--scope')); const owner = str(flag(args, '--owner')); const command = str(flag(args, '--command'));
      const r = await plan.startJob({ ...ctx, jobId: args[0], kind: args[1], key, hostId, blocks, scope, owner, command, deadlineMs: Number.isFinite(min) && min > 0 ? min * 60000 : undefined });
      done(r, r?.ok ? `job ${args[0]} started (attempt ${r.attempt ?? '?'})` : `job ${args[0]} start`, { needsPlan: false });
      return;
    }
    if (op === 'end') {
      // --reported <outcome>: the genuine worker result when the recorded disposition differs (e.g. cancelled after STOP).
      const rep = flag(args, '--reported');
      const sc = flag(args, '--scope');
      const cand = flag(args, '--candidate'); const own = flag(args, '--owner'); const cmd = flag(args, '--command');
      // a mistyped id must not be reported as ended: the fold ignores it and the real job stays open
      const known = plan.readPlan(projectRoot, missionId);
      if (known && args[0] && !known.jobs.some((j) => j.jobId === String(args[0]).slice(0, 80))) { fail(safe(`no job ${args[0]} is recorded in this plan; nothing ended.`)); return; }
      const r = await plan.endJob({ ...ctx, jobId: args[0], outcome: args[1], ref: args.slice(2).join(' '), reported: typeof rep === 'string' ? rep : '', scope: typeof sc === 'string' ? sc : '', candidate: typeof cand === 'string' ? cand : '', owner: typeof own === 'string' ? own : '', command: typeof cmd === 'string' ? cmd : '' });
      // A replayed end never changes the stored outcome: say what is stored, not what was asked.
      done(r, r?.conflict ? `job ${args[0]} already ended as ${r.conflict.recorded}; the later "${r.conflict.received}" result was kept as a conflict, not applied` : r?.duplicate ? `job ${args[0]} already ended as ${args[1]}` : r?.ownerMismatch ?`job ${args[0]} recorded as failure: result came from owner "${r.ownerMismatch.executed}", not the job owner "${r.ownerMismatch.requested}"` : r?.commandMismatch ? `job ${args[0]} recorded as failure: result is for command "${r.commandMismatch.executed}", not the job command "${r.commandMismatch.requested}"` : r?.candidateMismatch ? `job ${args[0]} recorded as failure: result ran on candidate "${r.candidateMismatch.executed}", not the job candidate "${r.candidateMismatch.requested}"` : r?.scopeMismatch ? `job ${args[0]} recorded as failure: executed scope "${r.scopeMismatch.executed}" is not the requested "${r.scopeMismatch.requested}"` : `job ${args[0]} ${args[1]}`, { needsPlan: false, invalidHint: 'Outcome is one of success, failure, timeout, cancelled.' });
      return;
    }
    fail('plan job start|end');
    return;
  }
  if (sub === 'release') {
    const vr = flag(args, '--verified-ref');
    const cr = flag(args, '--consumer-ref');
    // Only explicit source provenance may be recorded; the current checkout may be unrelated to the release.
    const head = args[2] || '';
    const r = await plan.recordRelease({ ...ctx, version: args[0], tag: args[1] || 'latest', gitHead: head, gitTags: gitTagsAt(projectRoot, head), verifiedRef: typeof vr === 'string' ? vr : '', consumerRef: typeof cr === 'string' ? cr : '' });
    done(r, r?.duplicate ? `release ${args[0]} already recorded` : `release ${args[0]} recorded`);
    return;
  }
  if (sub === 'next') {
    const verified = flag(args, '--verified');
    const result = flag(args, '--result');
    done(await plan.setNext({ ...ctx, action: args.join(' '), verified: typeof verified === 'string' ? verified : undefined, result: result === undefined ? undefined : String(result) }), 'next action set'); // a bare --result (no value) fails as invalid-result
    return;
  }
  if (sub === 'trace') {
    const st = plan.readPlan(projectRoot, missionId);
    const text = st && plan.renderTrace ? plan.renderTrace(st) : '';
    log(text ? safe(text) : '[UKit] mission plan trace: none (recorded by `plan next "<next>" --verified "<done>" [--result ok|fail]`).');
    return;
  }
  if (sub === 'release-scope') {
    const closure = await load(projectRoot, 'closure.mjs');
    const p = flag(args, '--prompt'); const [reqId, scope] = args;
    const r = await closure.setReleaseScope({ ...ctx, reqId, scope, promptId: typeof p === 'string' ? p : null });
    if (r.reason === 'invalid-scope') fail(`plan release-scope <R-n> <${closure.RELEASE_SCOPES.join('|')}> [--prompt P-n]`);
    else if (r.reason === 'prompt-does-not-lift-publish') fail(`release-scope ${reqId} ${scope} refused: ${p || reqId} does not take the publish away; name the owner prompt that cancels it, hands it over or limits it.`);
    else if (r.reason === 'owner-prompt-required') fail(`release-scope ${reqId} ${scope} refused: name the owner prompt that says so with --prompt P-n (an owner prompt no older than ${reqId}).`);
    else done(r, `release scope of ${reqId}: ${scope} (${r.promptId})`, { needsPlan: false });
    return;
  }
  if (sub === 'blocker') {
    const op = args.shift();
    if (op === 'set') { const ms = flag(args, '--milestone'); done(await plan.setPlanBlocker({ ...ctx, id: args[0], cause: args[1], prerequisite: args[2], milestone: typeof ms === 'string' ? ms : '' }), `blocker ${args[0]} set`); return; }
    if (op === 'clear') {
      const known = plan.readPlan(projectRoot, missionId);
      if (known && args[0] && !known.blockers.some((b) => b.id === String(args[0]).slice(0, 40))) { fail(safe(`no blocker ${args[0]} is set; nothing cleared.`)); return; }
      done(await plan.clearPlanBlocker({ ...ctx, id: args[0] }), `blocker ${args[0]} cleared`); return;
    }
    fail('plan blocker set|clear');
    return;
  }
  if (sub === 'intent') { done(await plan.intendMutation({ ...ctx, id: args[0], action: args[1], target: args[2] || '', head: gitHead(projectRoot) }), `intent ${args[0]} recorded`); return; }
  if (sub === 'receipt') { done(await plan.confirmMutation({ ...ctx, id: args[0], outcome: args[1], ref: args.slice(2).join(' ') }), `receipt ${args[0]} ${args[1]}`, { invalidHint: 'Outcome is one of success, failure, absent.' }); return; }
  if (sub === 'decision') {
    const rejected = toggle(args, '--rejected'); const scope = flag(args, '--scope');
    const str = (v) => (typeof v === 'string' ? v : '');
    const taskId = str(flag(args, '--task')); const reqId = str(flag(args, '--req')); const files = str(flag(args, '--files')).split(',').filter(Boolean).map(inProject);
    done(await plan.recordDecision({ ...ctx, id: args[0], decision: args.slice(1).join(' '), scope: str(scope), rejected, taskId, reqId, files, decisionScope: await load(projectRoot, 'decision-scope.mjs') }), `decision ${args[0]} recorded`);
    return;
  }
  if (sub === 'grant') {
    const action = flag(args, '--action'); const by = flag(args, '--by'); const channel = flag(args, '--channel');
    const r = await plan.grantRelease({ ...ctx, version: args[0], action: typeof action === 'string' ? action : 'publish', by: typeof by === 'string' ? by : '', channel: typeof channel === 'string' ? channel : '' });
    done(r, `release grant ${args[0]}${typeof channel === 'string' && channel !== 'latest' ? ` (channel ${channel})` : ''} ${r?.reused ? 'already stands; reused' : 'recorded'}`);
    return;
  }
  if (sub === 'authority') {
    // V5-16:469: does a recorded grant already cover exactly this action, version, candidate and channel?
    const str = (v) => (typeof v === 'string' ? v : undefined);
    const action = str(flag(args, '--action')); const channel = str(flag(args, '--channel')); const candidate = str(flag(args, '--candidate'));
    if (!args[0]) { fail('plan authority needs a version: ukit mission plan authority <version> [--action publish] [--channel latest] [--candidate id]'); return; }
    const a = plan.releaseAuthority(plan.readPlan(projectRoot, missionId), { version: args[0], action, channel, candidate });
    const asked = `${a.action}@${a.version} channel ${a.channel} candidate ${a.candidate.slice(0, 16) || 'none'}`;
    if (a.reuse) { log(safe(`[UKit] mission plan authority: REUSE ${asked}; ${a.grant.summary || 'recorded grant'} (do not ask again).`)); return; }
    log(safe(`[UKit] mission plan authority: NOT COVERED ${asked}; ${a.grant ? `closest grant ${a.grant.ref} candidate ${String(a.grant.candidate).slice(0, 16)} differs in ${a.differs.join(', ')}` : a.differs.join(', ')}.`));
    process.exitCode = 1;
    return;
  }
  if (sub === 'expansion') {
    const op = args.shift();
    if (op === 'propose') {
      const s = (v) => (typeof v === 'string' ? v : '');
      const evidence = s(flag(args, '--evidence')); const modules = s(flag(args, '--modules')).split(',').filter(Boolean);
      const value = s(flag(args, '--value')); const scope = s(flag(args, '--scope'));
      done(await plan.proposeExpansion({ ...ctx, id: args[0], title: args.slice(1).join(' '), evidence, modules, value, scope }), `expansion ${args[0]} proposed (optional; the accepted scope stays closable)`);
      return;
    }
    if (op === 'accepted' || op === 'declined') { done(await plan.decideExpansion({ ...ctx, id: args[0], decision: op }), `expansion ${args[0]} ${op}`); return; }
    fail('plan expansion propose|accepted|declined');
    return;
  }
  if (sub === 'suspend') { done(await plan.suspend({ ...ctx, reason: args.join(' ') }), 'suspended'); return; }
  if (sub === 'reconcile') {
    const st = plan.readPlan(projectRoot, missionId);
    const bare = ['--candidate', '--version', '--registry-version', '--live-jobs'].find((o) => args.includes(o) && String(args[args.indexOf(o) + 1] ?? '--').startsWith('--'));
    if (bare) { fail(`plan reconcile: ${bare} needs a value.`); return; }
    const live = flag(args, '--live-jobs');
    // V5-01/02:452 — reconcile consults the ACTUAL host/destination state: the CLI binds the real
    // destination probes (git tag consult, npm registry consult) of THIS checkout to every run.
    const destination = typeof plan.destinationFromProject === 'function' ? plan.destinationFromProject(projectRoot) : undefined;
    const opts = { candidate: flag(args, '--candidate'), version: flag(args, '--version'), registryVersion: flag(args, '--registry-version'), liveJobIds: typeof live === 'string' ? live.split(',').filter(Boolean) : undefined, head: gitHead(projectRoot), destination };
    const r = plan.reconcile(st, opts);
    if (!r.mismatches.length) log('[UKit] mission plan: reconciled, no mismatch.');
    for (let i = 0; i < r.mismatches.length; i += 1) log(safe(`[UKit] mission plan mismatch: ${r.mismatches[i]} -> ${r.actions[i] || ''}`));
    // Results bound to another candidate are reconciled first: "eligible" would be read as a decision for the asked one.
    const other = typeof opts.candidate === 'string' && st?.candidate?.id && st.candidate.id !== opts.candidate;
    if (opts.version) log(`[UKit] mission plan publish: ${((d) => (other && d === 'eligible' ? 'not-eligible (evidence belongs to another candidate)' : d))(plan.publishDecision(st, opts).decision)}`);
    return;
  }
  fail(`unknown plan subcommand: ${sub}`);
}

// Commands whose outcome is an action or a gate verdict (not a read or a prompt capture, which the journal already keeps).
const RECEIPT_READS = { plan: new Set(['show', 'json', 'trace', undefined]), controller: new Set(['status', undefined]), worktree: new Set(['status', 'cleanup', undefined]) };
const RECEIPT_SUBS = new Set(['guard', 'normalize', 'controller', 'plan', 'close-check', 'verify', 'dispatch', 'job', 'worktree']);

// V5-03/07/08/09/10/20: every gating or mutating `ukit mission` command leaves ONE `cli.command` record in the existing mission
// event journal: the command, the owning session + channel, and the exact resulting status (ok|refused, exit code, the line the
// command printed). Best-effort: a journal failure never changes the command's own result, and no mission = nothing to write.
export async function runMission(opts = {}) {
  const argv = Array.isArray(opts.argv) ? opts.argv : [];
  // Read the subcommand the same way runMissionCommand does: after `--session <key>` is removed, so
  // `ukit mission --session X guard …` still leaves its receipt.
  const { argv: args } = splitSessionArg(argv, opts.sessionKey ?? SESSION_KEY);
  const sub = String(args[0] ?? 'status').toLowerCase();
  if (!RECEIPT_SUBS.has(sub)) return runMissionCommand(opts);
  const out = opts.log || console.log;
  const lines = []; const trace = {};
  const prev = process.exitCode;
  process.exitCode = 0;
  try {
    await runMissionCommand({ ...opts, log: (l) => { lines.push(String(l)); out(l); }, trace });
  } finally {
    const code = Number(process.exitCode) || 0;
    process.exitCode = code || prev;
    try {
      const op = String(args[1] ?? '').toLowerCase() || undefined;
      if (trace.missionId && !RECEIPT_READS[sub]?.has(op)) {
        const text = (v, n) => trace.safe(String(v ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);
        await trace.store.appendEvent(trace.projectRoot, trace.missionId, {
          kind: 'cli.command', dedupeKey: `cli.command:${Date.now()}:${Math.random()}`, sessionKey: trace.sessionKey, engine: 'cli',
          data: { command: text(argv.join(' '), 240), status: code ? 'refused' : 'ok', exitCode: code, detail: text(lines.join(' | '), 400) },
        });
      }
    } catch { /* the receipt is advisory */ }
  }
}

// V5-08: the session a host exports to its shell. A Codex thread (also one started inside a Claude Code shell) keeps the
// shared Codex key, and so does an environment that names two hosts at once.
export function hostSessionOf(env = process.env) {
  const named = String(env.UKIT_HARNESS || '').toLowerCase().replace('claude-code', 'claude');
  if (named === 'codex' || (!named && (env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CODEX_SANDBOX))) return null;
  const ids = { claude: env.CLAUDE_CODE_SESSION_ID || env.CLAUDE_SESSION_ID, omp: env.OMP_SESSION_ID || env.PI_SESSION_ID }; // omp names it PI_SESSION_ID in its shell
  const found = Object.keys(ids).filter((h) => ids[h] && (!named || h === named));
  return found.length === 1 ? { key: String(ids[found[0]]), engine: found[0] } : null;
}

// `verify all` credits only the calling session's own requirements. The caller is the named session, else the CLI's
// default key and/or the host session id Claude Code exports; when both have prompts here, only work foreign to both is
// left out. Unknown caller: nothing is foreign (previous behaviour).
async function foreignReqs({ projectRoot, missionId, sessionKey, explicit, graphMod }) {
  try {
    const [cm, jm] = [await load(projectRoot, 'classify.mjs'), await load(projectRoot, 'journal.mjs')];
    const prompts = jm.listPrompts(projectRoot, missionId, { origin: 'user' });
    const { reqs } = (await graphMod.loadGraph({ projectRoot, missionId })).state;
    const keys = [sessionKey, ...(explicit ? [] : [process.env.CLAUDE_CODE_SESSION_ID])].filter(Boolean);
    const scopes = keys.map((k) => cm.otherSessionReqs({ prompts, reqs, sid: String(k).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) })).filter((s) => s.ownPrompts.length);
    return scopes.length ? new Set([...scopes[0].foreign].filter((id) => scopes.every((s) => s.foreign.has(id)))) : new Set();
  } catch { return new Set(); }
}

// `--session <key>` addresses another session's goal/mission (default: the calling session if the mission runtime knows it, else the Codex session).
function splitSessionArg(rawArgv, defaultKey) {
  let argv = rawArgv; let sessionKey = defaultKey;
  const si = rawArgv.indexOf('--session');
  if (si >= 0 && !rawArgv[si + 1]) argv = rawArgv.filter((_, i) => i !== si);
  if (si >= 0 && rawArgv[si + 1]) { sessionKey = String(rawArgv[si + 1]).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80); argv = rawArgv.filter((_, i) => i !== si && i !== si + 1); }
  return { argv, sessionKey };
}

async function runMissionCommand({ projectRoot: cwd = process.cwd(), argv: rawArgv = [], log = console.log, sessionKey: defaultKey = SESSION_KEY, hostSession = null, trace = null } = {}) {
  // Codex runs these from whatever folder its shell is in; a second journal there would not see the owner STOP.
  // The state moves to the project root; file arguments and `verify --run` stay in the folder the command was typed in.
  const projectRoot = installedRoot(cwd);
  const inProject = (file) => typedPath(file, cwd, projectRoot);
  const folder = projectRoot === cwd ? '' : inProject('.');
  let { argv, sessionKey } = splitSessionArg(rawArgv, defaultKey); let engineName = 'codex';
  const sub = (argv[0] ?? 'status').toLowerCase();
  if (['help', '--help', '-h'].includes(sub)) { printMissionHelp(log); return; }
  const fail = (msg) => { log(`[UKit] mission: ${msg}`); process.exitCode = 1; };
  // An unknown subcommand is a usage error even before any mission exists — a typo such as
  // `ukit mission captur "<prompt>"` used to print "none active" and exit 0, silently dropping the prompt.
  if (!['status', 'recall', 'detail', 'raw', 'results', 'restore', 'checkpoint', 'capture', 'plan', 'normalize', 'close-check', 'verify', 'reply-check', 'dispatch', 'job', 'maintain', 'handoff-context', 'delay', 'diagnosis', 'metrics', 'schedule-report', 'worktree', 'reconcile-codex', 'controller', 'guard', 'goal'].includes(sub)) {
    printMissionHelp(log);
    process.exitCode = 1;
    return;
  }
  try {
    const [store, graphMod, redact] = await Promise.all([load(projectRoot, 'store.mjs'), load(projectRoot, 'graph.mjs'), load(projectRoot, 'redact.mjs')]);
    if (!store || !graphMod || !redact) { fail('runtime not installed (run `ukit install`).'); return; }
    const safe = (t) => redact.redactText(String(t ?? '')).text;
    const active = store.readActive(projectRoot);
    // Without this every Claude Code session typed its commands as one shared "codex" session: no goal for its jobs, one lease for all.
    if (hostSession && !rawArgv.includes('--session') && active?.sessions?.[hostSession.key]) { sessionKey = hostSession.key; engineName = hostSession.engine; }
    const missionId = active?.sessions?.[sessionKey]?.missionId || active?.activeMissionId || null;
    if (trace) Object.assign(trace, { projectRoot, missionId, sessionKey, store, safe });
    const git = async () => {
      try {
        const { execFileSync } = await import('node:child_process');
        const run = (a) => { try { return execFileSync('git', a, { cwd: projectRoot, encoding: 'utf8', timeout: 700, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
        return { head: run(['rev-parse', 'HEAD']), branch: run(['rev-parse', '--abbrev-ref', 'HEAD']), dirty: false, repoRoot: projectRoot };
      } catch { return {}; }
    };

    if (sub === 'guard') {
      // V5-09 Codex (no hooks): `ukit mission guard <command>` BEFORE git commit/push/tag or npm publish. Exit 1 = refused: do not run it.
      const plan = await load(projectRoot, 'plan.mjs');
      if (!plan?.guardCommand) { fail('guard runtime unavailable (run `ukit install`).'); return; }
      const cmd = argv.slice(1).join(' ').trim();
      if (!cmd) { fail('guard needs the command: ukit mission guard <command>'); return; }
      const st = missionId ? plan.readPlan(projectRoot, missionId) : null;
      // The guard reads the plan of `missionId`, so it reads the STOP of the same mission, also from a session that never spoke in it.
      const jm = missionId && plan.standingOwnerStop ? await load(projectRoot, 'journal.mjs') : null;
      const by = missionId ? plan.standingStopOf?.(projectRoot, missionId, sessionKey) : null;
      const stop = Boolean(by || missionId && (plan.missionOwnerStopFor(projectRoot, [sessionKey]) || (jm && plan.standingOwnerStop(jm.listPrompts(projectRoot, missionId)))));
      // No explicit --tag: npm's own resolved default is the channel; yarn/pnpm resolve theirs differently, so fail closed.
      const untagged = /\b(?:npm|yarn|pnpm)\b[^;&|]*\bpublish\b/.test(cmd) && !/(?:^|\s)--tag\b/.test(cmd);
      const configChannel = !untagged ? null : /\b(?:yarn|pnpm)\b/.test(cmd) ? false : await configuredPublishTag(packageDir(cwd, projectRoot));
      const v = plan.guardCommand(cmd, { st, stop, configChannel, bans: missionId ? plan.ownerEffectBans?.(projectRoot, missionId) : null });
      if (v.allowed) { log(`[UKit] mission guard: allowed${v.kind ? ` (${v.kind} command; no STOP, gates met)` : ''}.`); return; }
      log(safe(v.reason === 'owner-stop'
        ? `[UKit] mission guard: REFUSED - owner STOP is in effect; no commit/push/tag/publish until the owner explicitly resumes. Do not run it.${by && by.sessionKey !== sessionKey ? ` (STOP ${by.promptId} was given in session ${by.sessionKey || 'unknown'}.)` : ''}`
        : v.reason === 'excluded' || v.reason === 'effect-not-authorized' ? `[UKit] mission guard: REFUSED - ${v.reason}: "${v.effect}" (${v.reason === 'excluded' ? `plan excludes ${v.detail}` : `plan authorizes only ${v.detail}`}). Do not run it.`
        : v.reason === 'owner-prohibited' ? `[UKit] mission guard: REFUSED - the owner said "${v.detail}" (${v.promptId}); "${v.effect}" waits for a later owner message that asks for it. Do not run it.`
        : v.reason === 'channel-unverified' ? `[UKit] mission guard: REFUSED - effective publish channel cannot be verified (${v.detail || 'unknown'}); pass an explicit literal --tag <channel>. Do not publish.`
        : `[UKit] mission guard: REFUSED - release gate unmet (${v.decision}${v.missing?.length ? `; missing: ${v.missing.join(', ')}` : ''}). Do not publish.`));
      for (const why of plan.explainRefusal?.(st, cmd, v.missing, configChannel) ?? []) log(safe(`  ${why}`));
      process.exitCode = 1;
      return;
    }
    if (sub === 'worktree') {
      // V5-15 A25 (Codex/hookless path): `worktree claim <path>` writes the creation claim; `worktree status` reports every linked worktree's verdict.
      const wb = await load(projectRoot, 'worktree-binding.mjs');
      if (!wb) { fail('worktree runtime unavailable (run `ukit install`).'); return; }
      if (argv[1] === 'claim') {
        if (!argv[2]) { fail('worktree claim needs a path: ukit mission worktree claim <path>'); return; }
        const r = wb.claimWorktree({ projectRoot, sessionKey, missionId, worktree: path.resolve(argv[2]) });
        log(r.claimed ? `[UKit] mission: worktree claimed (${path.basename(r.worktree)}).` : `[UKit] mission: worktree NOT claimed (${r.reason}${r.owner ? `: ${r.owner}` : ''}); stays unbound.`);
        if (!r.claimed) process.exitCode = 1;
        return;
      }
      if (argv[1] === 'cleanup' && wb.cleanupWorktrees) {
        // V5-04 (127/327): cleanup removes nothing today (a claim proves association, not creation/consent); every claimed worktree is reported as kept with its reason.
        const r = wb.cleanupWorktrees({ projectRoot, sessionKey, dryRun: argv.includes('--dry-run') });
        if (argv.includes('--json')) { log(JSON.stringify(r)); return; }
        for (const x of r.removed) log(`[UKit] mission: worktree ${path.basename(x.path)} ${x.dryRun ? 'would be removed' : 'removed'} (HEAD ${String(x.head).slice(0, 8)} kept on its branch).`);
        for (const x of r.kept) log(`[UKit] mission: worktree ${path.basename(x.path)} kept (${x.reason}${x.dirty ? `: ${x.dirty.slice(0, 5).join(', ')}` : ''}).`);
        if (!r.removed.length && !r.kept.length) log('[UKit] mission: no worktrees claimed by this session.');
        return;
      }
      if (argv.includes('--json') && wb.worktreeSnapshot) { log(JSON.stringify(wb.worktreeSnapshot({ projectRoot, sessionKey }))); return; }
      const rows = wb.reportWorktrees({ projectRoot, sessionKey });
      if (!rows.length) { log('[UKit] mission: no linked worktrees.'); return; }
      for (const r of rows) log(`[UKit] mission: worktree ${path.basename(r.path)}: ${r.worktree ? 'bound' : 'unbound'} (${r.reason})`);
      return;
    }
    if (sub === 'capture' || sub === 'restore') {
      // Codex has no session hooks: these two calls start the temp-folder sweep the other hosts run at session start and turn end.
      try { const t = await import(pathToFileURL(path.join(projectRoot, '.claude/ukit/runtime/tmp-clean.mjs')).href); const c = t.resolveConfig(projectRoot); if (c.enabled) t.startClean({ projectRoot, idleMinutes: c.idleMinutes }); } catch { /* older runtime */ }
    }
    if (sub === 'capture') {
      const mi = argv.indexOf('--master');
      let text; let masterFile;
      if (mi > 0) {
        // Explicit master file = the same journaled artifact as a pasted master (long text -> side file, sha256 verified).
        if (!argv[mi + 1]) { fail('--master needs a file: ukit mission capture --master <file>'); return; }
        const hk = await load(projectRoot, 'hooks.mjs');
        const mf = hk?.readMasterFile ? hk.readMasterFile(projectRoot, inProject(argv[mi + 1])) : { ok: false, reason: 'hooks runtime unavailable' };
        if (!mf.ok && mf.reason === 'empty') text = '';
        else if (!mf.ok) { fail(`cannot read master file: ${mf.reason}`); return; }
        else { text = mf.text; masterFile = mf.rel; }
      } else text = argv.slice(1).join(' ').trim();
      if (!text) { fail('capture needs a prompt: ukit mission capture "<prompt>" | --master <file>'); return; }
      const hooks = await load(projectRoot, 'hooks.mjs');
      if (!hooks) { fail('hooks runtime unavailable.'); return; }
      // mission.enabled false records nothing (same as the hook path); say so instead of claiming a capture.
      if (hooks.missionEnabled) {
        let cfg = null;
        try { cfg = parseHostJson(await fsp.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')); } catch { /* missing/corrupt = defaults */ }
        if (!hooks.missionEnabled(cfg)) { log('[UKit] mission: recording disabled (mission.enabled false in .ukit/storage/config.json); prompt not captured.'); return; }
      }
      // V5-15: repeating the capture of an unchanged master with nothing said since is the same admission, not a second one
      // (a second one would add the same requirements again, without their proof).
      const journal = masterFile && missionId ? await load(projectRoot, 'journal.mjs') : null;
      const last = journal?.masterBindings ? journal.listPrompts(projectRoot, missionId).filter((p) => p.origin === 'user').at(-1) : null;
      if (last?.masterFile && last.sessionKey === sessionKey && journal.masterBindings(projectRoot, missionId, [last])[0].state === 'bound' && last.masterFile === masterFile.split(path.sep).join('/')) {
        log(`[UKit] mission: ${last.masterFile} is already admitted as ${last.promptId}, unchanged; nothing captured.`);
        return;
      }
      const drift = await hooks.captureStep({ projectRoot, payload: { prompt: text, session_id: sessionKey, ukit_harness: engineName, ...(masterFile ? { ukit_master_file: masterFile } : {}) } });
      log('[UKit] mission: prompt captured.');
      if (drift) log(safe(drift));
      return;
    }

    if (sub === 'normalize') {
      const arg = (n) => { const i = argv.indexOf(n); return i > 0 ? argv[i + 1] : undefined; };
      const pid = arg('--prompt');
      if (!missionId || !pid) { fail('normalize needs an active mission and --prompt P-n: ukit mission normalize --prompt P-n [--file english.md]'); return; }
      const [lang, journal] = await Promise.all([load(projectRoot, 'language.mjs'), load(projectRoot, 'journal.mjs')]);
      const rec = journal?.getPrompt(projectRoot, missionId, pid);
      if (!lang || !rec) { fail(`prompt ${pid} not found.`); return; }
      const file = arg('--file');
      // V5-20 English fast path: an English owner prompt is already the working representation — zero normalization
      // calls. Neither a reservation nor a stored "translation" is ever made for it (the journal original is used).
      if (rec.lang !== 'vi' && (file || argv.includes('--reserve'))) {
        if (file) fail(`normalize refused: ${pid} is English; it is used directly as the working representation (0 normalization calls).`);
        else log(`[UKit] mission: ${pid} is English; no normalization is needed (0 calls) — work from the original (ukit mission detail ${pid}).`);
        return;
      }
      if (argv.includes('--reserve') && lang.reserveNormalized) {
        // Reserve before translating: only the requester told `reserved` translates; others reuse or wait (no second call).
        // Agent-side translation of a long master can take many minutes: the reservation is only taken over after 30 min.
        // The reservation names the operation (prompt) and, when this session holds the controller lease, its generation.
        const ctl = await load(projectRoot, 'controller.mjs');
        const lease = ctl?.controllerStatus?.(projectRoot, missionId);
        const gen = lease?.active && lease.owner === sessionKey && Number.isInteger(lease.generation) ? lease.generation : null;
        const r = lang.reserveNormalized({ projectRoot, missionId, sha: rec.textSha256, owner: `${sessionKey || 'cli'}-${process.pid}`, staleMs: 30 * 60 * 1000, binding: { promptId: rec.promptId, sessionKey, ...(gen != null ? { controllerGeneration: gen } : {}) } });
        if (r.status === 'accepted') log(`[UKit] mission: normalization for ${pid} already stored; reuse it (no new translation).`);
        else if (r.status === 'reserved') log(`[UKit] mission: reserved normalization of ${pid}; translate it, then run \`ukit mission normalize --prompt ${pid} --file <english.md>\` (if the translation fails: \`ukit mission normalize --prompt ${pid} --release\`).`);
        else if (r.status === 'pending') log(`[UKit] mission: normalization of ${pid} is being produced by another worker; wait and run \`ukit mission normalize --prompt ${pid}\` to read it (do not translate again).${r.owner ? ` Reserved by ${r.owner}${r.binding?.controllerGeneration != null ? `, controller generation ${r.binding.controllerGeneration}` : ''}.` : ''}`);
        else { fail(`normalize reserve refused: ${r.reason}`); }
        return;
      }
      if (argv.includes('--release') && lang.releaseNormalizedIntent) {
        // A translation that failed or was abandoned hands the election back at once (no 30 min stale wait); only this
        // session's own reservation is released, and a stored result is never touched.
        const r = lang.releaseNormalizedIntent({ projectRoot, missionId, sha: rec.textSha256, ownerPrefix: `${sessionKey || 'cli'}-` });
        if (r.released) log(`[UKit] mission: reservation of ${pid} released; the next \`ukit mission normalize --prompt ${pid} --reserve\` may translate it.`);
        else if (r.owner) fail(`normalize release refused: reservation of ${pid} is held by ${r.owner}.`);
        else log(`[UKit] mission: no reservation held for ${pid}.`);
        return;
      }
      const cached = lang.getNormalized(projectRoot, missionId, rec.textSha256);
      if (!file) { log(cached ? safe(JSON.stringify(cached)) : `[UKit] mission: no normalization stored for ${pid}.`); return; }
      const english = await fsp.readFile(path.resolve(projectRoot, inProject(file)), 'utf8');
      const model = arg('--model') || process.env.UKIT_MODEL || 'unknown';
      const src = journal.readPromptText ? journal.readPromptText(projectRoot, missionId, rec) : null;
      // The result stays attributed to the controller generation recorded when this session reserved it (not the one now current).
      const mine = lang.reservationOf?.(projectRoot, missionId, rec.textSha256);
      // V5-01 (129): while another session is producing the view, a second author cannot put its own text in its place.
      const held = mine?.binding && (mine.binding.sessionKey ?? null) !== (sessionKey || null) && Date.now() - Number(mine.ts || 0) <= 30 * 60 * 1000;
      if (held && !cached) { fail(`normalize refused: ${pid} is reserved by ${mine.owner}; wait for its result, or work from the original (ukit mission raw ${pid}).`); return; }
      // Exact session match (a prefix test would let session `abc` adopt the reservation of `abc-def`).
      const gen = mine?.binding && (mine.binding.sessionKey ?? null) === (sessionKey || null) ? mine.binding.controllerGeneration : undefined;
      const res = lang.putNormalized({ projectRoot, missionId, sha: rec.textSha256, english: redact.redactText(english).text, model, source: src?.text, producer: `${sessionKey || 'cli'}-${process.pid}`, binding: { promptId: rec.promptId, sessionKey: rec.sessionKey, controllerGeneration: gen } });
      lang.releaseNormalizedIntent?.({ projectRoot, missionId, sha: rec.textSha256 });
      if (!res.ok) { fail(res.reason === 'budget-exhausted' ? `normalization for ${pid} already stored (budget 1); reuse it.` : `normalize refused: ${res.reason}`); return; }
      log(`[UKit] mission: English representation stored for ${pid}.`);
      const cov = res.record.coverage;
      if (cov) {
        log(`[UKit] mission: mapping ${cov.mapped}/${cov.sourceBlocks} source block(s) mapped, ${cov.missingLiterals} literal(s) missing${cov.forceLost ? `, ${cov.forceLost} force marker(s) lost` : ''}.`);
        for (const m of res.record.mapping.filter((x) => !x.en || x.missing.length || x.forceLost?.length).slice(0, 10)) {
          const why = !m.en ? 'not mapped' : [m.missing.length ? `missing ${m.missing.join(', ')}` : '', m.forceLost?.length ? `force lost: ${m.forceLost.join(', ')}` : ''].filter(Boolean).join('; ');
          log(safe(`[UKit]   - source lines ${m.src[0]}-${m.src[1]}${m.label ? ` (${m.label})` : ''}: ${why}`));
        }
      }
      return;
    }

    if (sub === 'reply-check') {
      // V5-06 (Codex has no hooks): check a final reply against the active playbook's Reply contract (advisory).
      const arg = (n) => { const i = argv.indexOf(n); return i > 0 ? argv[i + 1] : undefined; };
      const file = arg('--file'); const pbId = arg('--playbook');
      const skip = new Set([argv.indexOf('--file'), argv.indexOf('--file') + 1, argv.indexOf('--playbook'), argv.indexOf('--playbook') + 1, argv.indexOf('--literals'), argv.indexOf('--literals') + 1].filter((i) => i > 0));
      let replyText = argv.slice(1).filter((_, i) => !skip.has(i + 1)).join(' ').trim();
      if (file) { try { replyText = await fsp.readFile(path.resolve(projectRoot, inProject(file)), 'utf8'); } catch (e) { fail(`cannot read reply file: ${e.code || e.message}`); return; } }
      if (!replyText.trim()) { fail('reply-check needs the reply: ukit mission reply-check [--playbook <id>] --file <reply.md> | "<reply text>"'); return; }
      if (argv.includes('--owner-report')) {
        // V5-20 (all hosts): the final owner report against the bound delivery language, the closure ledger and release records.
        replyText = replyText.replace(/(^|\s)--owner-report(?=\s|$)/g, ' ').trim();
        const [lang, closure, plan, journal] = await Promise.all([load(projectRoot, 'language.mjs'), load(projectRoot, 'closure.mjs'), load(projectRoot, 'plan.mjs'), load(projectRoot, 'journal.mjs')]);
        if (!lang?.checkOwnerReport) { fail('reply-check runtime unavailable (run `ukit install`).'); return; }
        const st = missionId && journal ? lang.languageState({ projectRoot, missionId, prompts: journal.listPrompts(projectRoot, missionId) }) : null;
        const rep = missionId && closure ? await closure.closureCheck({ projectRoot, missionId, sessionKey }) : null;
        const releases = missionId && plan ? (plan.readPlan(projectRoot, missionId)?.releases || []) : [];
        const lits = String(arg('--literals') || '').split(',').map((x) => x.trim()).filter(Boolean);
        const { checkOwnerReply } = await import('../../core/ownerReply.js');
        const r = checkOwnerReply(lang.checkOwnerReport, { reply: replyText, delivery: st?.binding.delivery || 'vi', requiredLiterals: lits, closure: rep, releases });
        // V5-10: without a task record there is nothing to hold the counts and open items against; say so instead of "consistent with the ledger".
        if (r.ok) { log(rep?.requirements ? '[UKit] mission reply-check: owner report consistent with delivery language, ledger and release records.' : '[UKit] mission reply-check: owner report in the delivery language; this session has no task record, so its counts and open items were NOT checked.'); return; }
        for (const f of r.findings) log(safe(`[UKit] mission reply-check: owner report ${f.code}: ${f.detail}`));
        process.exitCode = 1;
        return;
      }
      let playbookFile = null;
      if (pbId) {
        const { loadRegistry } = await import('../../index/playbookRegistry.js');
        // the same user tier (~/.ukit/playbooks) routing reads; loadRegistry without homeDir skips it.
        playbookFile = (await loadRegistry({ projectRoot, homeDir: (await import('node:os')).homedir() })).find((r) => r.playbookId === pbId)?.file || null;
        if (!playbookFile) { fail(`unknown playbook ${pbId}.`); return; }
      }
      const hooks = await load(projectRoot, 'hooks.mjs');
      const r = hooks?.replyCheckStep ? await hooks.replyCheckStep({ projectRoot, payload: { session_id: sessionKey, ukit_harness: engineName }, replyText, playbookId: pbId || null, playbookFile }) : null;
      if (!r) { fail('reply-check runtime unavailable (run `ukit install`).'); return; }
      if (!r.playbook) { log('[UKit] mission reply-check: no active playbook (pass --playbook <id>).'); return; }
      if (!r.checked && r.reason === 'language') { log(`[UKit] mission reply-check: ${r.playbook} reply is not in English — sections not checked.`); return; }
      if (!r.checked) { log(`[UKit] mission reply-check: ${r.playbook} has no parseable Reply contract.`); return; }
      if (r.ok) { log(`[UKit] mission reply-check: ${r.playbook} Reply contract covered.`); return; }
      log(safe(`[UKit] mission reply-check: ${r.playbook} reply lacks ${r.missing.join('; ')} — include it or say n/a.`));
      process.exitCode = 1;
      return;
    }

    if (sub === 'goal') {
      // V5-02: the host's native Goal, read-only. `native` shows what the adapter observes on this host; `condition`
      // proposes the compact English goal condition the owner can set (UKit never sets or clears a native goal).
      const op = argv[1] || 'native';
      const ng = await load(projectRoot, 'native-goal.mjs');
      if (!ng?.buildGoalCondition) { fail('native goal runtime unavailable (run `ukit install`).'); return; }
      const json = argv.includes('--json');
      if (op === 'condition') {
        if (!missionId) { fail('goal condition needs an active mission (capture the prompt first).'); return; }
        const gm = await load(projectRoot, 'goal.mjs');
        const r = ng.buildGoalCondition({ projectRoot, missionId, sessionKey, promptId: gm?.goalStatus?.(projectRoot, missionId, sessionKey)?.promptId || null });
        if (json) { log(JSON.stringify(r, null, 2)); return; }
        log(safe(`[UKit] mission goal condition (${r.length}/${r.maxLength} chars, summary: ${r.summarySource}; not set — the owner sets it with /goal):`));
        log(safe(r.condition));
        return;
      }
      if (op !== 'native') { fail('goal native|condition [--json]'); return; }
      const engineArg = flag(argv, '--engine');
      const engine = typeof engineArg === 'string' ? engineArg : process.env.CODEX_THREAD_ID ? 'codex' : 'claude';
      let st;
      if (engine === 'codex') {
        const t = flag(argv, '--thread');
        st = await ng.readCodexNativeGoal({ threadId: typeof t === 'string' ? t : process.env.CODEX_THREAD_ID, cwd: projectRoot, timeoutMs: 5000 });
      } else if (engine === 'omp') st = ng.ompNativeGoal();
      else if (engine === 'claude') {
        const t = flag(argv, '--transcript');
        st = ng.readClaudeNativeGoal(typeof t === 'string' ? t : null);
      } else { fail(`unknown engine ${engine} (expected claude|codex|omp).`); return; }
      const out = { ...st, operations: ng.NATIVE_HOSTS[st.host]?.operations || [], maxCondition: ng.NATIVE_HOSTS[st.host]?.maxCondition ?? null };
      if (json) { log(JSON.stringify(out, null, 2)); return; }
      log(safe(`[UKit] mission goal native: ${out.host} ${out.status}${out.condition ? ` — ${out.condition}` : ''}${out.reason ? ` (${out.reason})` : ''}${out.version ? ` [host ${out.version}]` : ''}; source ${out.source}.`));
      return;
    }

    if (sub === 'dispatch' || sub === 'job') {
      // V5-02/04/08/20 on Codex (no tool hooks): the same runtime steps the Claude/omp hooks call, driven from the CLI.
      const rest = argv.slice(1);
      if (sub === 'job' && ['status', 'reconcile'].includes(rest[0])) {
        const [gm, hp] = await Promise.all([load(projectRoot, 'goal.mjs'), load(projectRoot, 'hostproc.mjs')]);
        if (!gm?.jobLiveness || !hp) { fail('job runtime unavailable (run `ukit install`).'); return; }
        if (!missionId) { fail('job status needs an active mission.'); return; }
        const rows = rest[0] === 'reconcile' ? await gm.reconcileJobs({ projectRoot, missionId, sessionKey }) : (gm.taskJobs ?? gm.jobLiveness)({ projectRoot, missionId, sessionKey, ended: true });
        if (!rows.length) log('[UKit] mission: no goal jobs.');
        const short = (x) => (x ? `${x.promptId} (${x.sha256.slice(0, 12)})` : 'none');
        for (const r of rows) log(safe(`[UKit] mission: job ${r.taskId}${r.session ? ` (started by session ${String(r.session).slice(0, 40)})` : ''} ${r.status} pid=${r.pid ?? 'none'} liveness=${r.liveness}${r.stillAlive ? ' STILL ALIVE after owner STOP - kill it, then `job end <id> killed`' : r.mayStillRun ? ' MAY STILL RUN after owner STOP - check whether that pid is this job; if so kill it, then `job end <id> killed`' : ''}${r.masterMoved ? ` started under master ${short(r.masterMoved.from)}, accepted now: ${short(r.masterMoved.to)} - check its result against the new text` : ''}${r.settled ? ' -> settled failed' : ''}`));
        return;
      }
      const pidFlag = flag(rest, '--pid');
      const bg = toggle(rest, '--background');
      const agent = flag(rest, '--agent'); const model = flag(rest, '--model'); const filesArg = flag(rest, '--files'); const taskArg = flag(rest, '--task');
      const [op, id, ...words] = rest;
      const STATUS = ['completed', 'failed', 'killed'];
      if (!['start', 'end'].includes(op) || !id) { fail(`${sub} start|end <id> ...`); return; }
      const [hooks, goalMod] = await Promise.all([load(projectRoot, 'hooks.mjs'), load(projectRoot, 'goal.mjs')]);
      if (!hooks?.dispatchStep || !goalMod?.dispatchEnd) { fail(`${sub} runtime unavailable (run \`ukit install\`).`); return; }
      if (op === 'end') {
        const status = words[0] || 'completed';
        if (!STATUS.includes(status)) { fail(`unknown status ${status} (expected ${STATUS.join('|')}).`); return; }
        if (!missionId) { fail(`${sub} end needs an active mission.`); return; }
        const r = sub === 'dispatch'
          ? await goalMod.dispatchEnd({ projectRoot, missionId, toolUseId: id, status, sessionKey, force: true, resultText: words.slice(1).join(' ') })
          : await goalMod.jobEnd({ projectRoot, missionId, sessionKey, taskId: id, status });
        if (r?.reason === 'foreign-dispatch') { fail(`${sub} ${id} end refused (foreign-dispatch): it belongs to session ${r.ownerSession}; only that session may end it.`); return; }
        if (!r?.ok) { fail(`${sub} ${id} end failed (${r?.reason || 'error'}).`); return; }
        log(`[UKit] mission: ${sub} ${id} ${r.skipped ? `not open (${r.skipped})` : r.duplicate ? 'already ended' : status}.`);
        if (r.reconcile && goalMod.reconcileNote) log(safe(goalMod.reconcileNote(id, r.reconcile)));
        return;
      }
      const text = words.join(' ').trim();
      if (!text) { fail(`${sub} start needs a ${sub === 'dispatch' ? 'brief' : 'command'}.`); return; }
      if (sub === 'job') {
        if (!missionId) { fail('job start needs an active mission (capture the prompt first).'); return; }
        const r = await goalMod.jobStart({ projectRoot, missionId, sessionKey, engine: engineName, taskId: id, command: text, pid: typeof pidFlag === 'string' ? Number(pidFlag) : null });
        if (!r?.ok) { fail(`job ${id} start failed (${r?.reason || 'error'})${heldBy(r)}.`); return; }
        log(r.skipped ? `[UKit] mission: job ${id} not attached (${r.skipped}; ${r.skipped === 'owner-stop' ? 'start nothing until the owner explicitly resumes' : 'a goal starts at the first dispatch'}).` : `[UKit] mission: job ${id} ${r.duplicate ? 'already open' : 'started'} on goal ${r.goalId}.`);
        return;
      }
      // Host tool-use ids are unique; CLI ids are chosen by the agent. A reused id of an ENDED dispatch (e.g. one refused over
      // the cap) would be deduped as a replay and never run, so it is refused here instead of being reported as admitted.
      const prev = missionId ? goalMod.goalStatus(projectRoot, missionId, sessionKey)?.dispatches.find((d) => d.toolUseId === id) : null;
      if (prev && prev.status !== 'running') { fail(`dispatch id ${id} was already used (${prev.status}); start it with a new id.`); return; }
      // V5-02 #082/#102: read the Codex thread's native goal (read-only app-server thread/goal/get) before a goal is attached.
      let nativeGoal = null;
      const threadId = process.env.CODEX_THREAD_ID;
      if (threadId && !(missionId && goalMod.goalStatus(projectRoot, missionId, sessionKey))) {
        const ng = await load(projectRoot, 'native-goal.mjs');
        if (ng?.readCodexNativeGoal) nativeGoal = await ng.readCodexNativeGoal({ threadId, cwd: projectRoot, timeoutMs: 3000 });
      }
      const res = await hooks.dispatchStep({ projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sessionKey, ukit_harness: engineName, ...(nativeGoal ? { ukit_native_goal: nativeGoal } : {}), tool_input: { description: text.slice(0, 200), prompt: text, run_in_background: bg, ...(typeof agent === 'string' ? { subagent_type: agent } : {}), ...(typeof taskArg === 'string' ? { task_id: taskArg } : {}), ...(typeof model === 'string' ? { model } : {}), ...(typeof filesArg === 'string' ? { files: filesArg.split(',').map((f) => f.trim()).filter(Boolean).map(inProject) } : {}) } } });
      if (!res?.ok) { fail(`dispatch ${id} not recorded (${res?.reason || 'error'})${heldBy(res)}.`); return; }
      const v = res.verdict || {};
      if (v.permissionDecision === 'deny') { log(safe(`[UKit] mission: dispatch ${id} REFUSED - ${v.permissionDecisionReason} Do not spawn it.`)); process.exitCode = 1; return; }
      log(`[UKit] mission: dispatch ${id} on goal ${res.goalId}${res.activated ? ' (goal activated)' : ''}${bg ? `, background job ${res.jobStarted ? 'started' : 'not started'}` : ''}; run \`ukit mission dispatch end ${id}\` when it finishes.`);
      if (v.additionalContext) log(safe(v.additionalContext));
      return;
    }

    if (sub === 'schedule-report') {
      // V5-04 section 22: scheduling/resource evidence derived only from recorded dispatch events.
      const sm = await load(projectRoot, 'schedule.mjs');
      if (!sm?.scheduleReport) { fail('schedule runtime unavailable (run `ukit install`).'); return; }
      if (!missionId) { log(noMissionText(argv)); return; }
      if (argv.includes('--evidence') && sm.scheduleEvidence) {
        const ev = sm.scheduleEvidence({ projectRoot, missionId });
        if (argv.includes('--json')) { log(safe(JSON.stringify(ev, null, 2))); return; }
        log(`[UKit] mission ${ev.missionId}: schedule evidence - ${ev.dispatches} dispatch(es), peak concurrency ${ev.peak.concurrency}, heavy-cap hits ${ev.heavyCapHits.length}, same-file denials ${ev.sameFileConflictsDenied.length}, idle gaps ${ev.idleGaps.length}${ev.states ? `; now ${Object.entries(ev.states).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}` : ''}`);
        for (const d of ev.dispatchRows) log(safe(`[UKit]   ${d.toolUseId} lane=${d.lane} tier=${d.tier} heavy=${d.heavy} files=${d.declaredFiles.join(',') || '-'} start=${d.startedAt} end=${d.endedAt} state=${d.state} outcome=${d.outcome}${d.denial ? ` (${d.denial.reason})` : ''}`));
        for (const u of ev.unknown) log(safe(`[UKit]   UNKNOWN: ${u}`));
        return;
      }
      const r = sm.scheduleReport({ projectRoot, missionId });
      if (argv.includes('--json')) { log(safe(JSON.stringify(r, null, 2))); return; }
      log(`[UKit] mission ${r.missionId}: ${r.dispatches} dispatch(es), ${r.admitted} admitted, ${r.denied.total} denied; peak concurrency ${r.peakConcurrency}`);
      log(`[UKit]   heavy: ${r.heavy.admitted} admitted, ${r.heavy.denied} denied; file conflicts denied: ${r.fileConflicts.denied}`);
      log(`[UKit]   waits: ${r.waits.samples ? `${r.waits.samples} sample(s), max ${r.waits.maxMs} ms, total ${r.waits.totalMs} ms` : 'no measured waits'}`);
      return;
    }

    if (sub === 'controller') {
      const ctl = await load(projectRoot, 'controller.mjs');
      if (!ctl) { fail('controller runtime unavailable (run `ukit install`).'); return; }
      const rest = argv.slice(1); const op = rest[0] || 'status';
      if (!missionId) { fail('controller needs an active mission.'); return; }
      const base = { projectRoot, missionId, sessionKey };
      if (op === 'status') { const st = ctl.controllerStatus(projectRoot, missionId); log(safe(st.held ? `[UKit] mission: controller ${st.owner} generation ${st.generation} ${st.active ? 'active' : 'expired'}${st.claim ? `; claim ${Object.entries(st.claim).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}${st.source?.head ? `; granted on ${st.source.branch || 'detached'}@${st.source.head.slice(0, 10)}` : ''}` : '[UKit] mission: no controller lease (unfenced).')); return; }
      const ttl = flag(rest, '--ttl-min'); const min = ttl === true ? NaN : Number(ttl); // a bare flag is not "1"
      // V5-08 #122: --task/--project/--worktree assert which task, repository and worktree this session means to control; a mismatch is refused.
      const claim = {}; for (const k of ['task', 'project', 'worktree']) { const v = flag(rest, `--${k}`); if (typeof v === 'string' && v) claim[k] = v; }
      const r = op === 'acquire' ? await ctl.acquireController({ ...base, ...(Number.isFinite(min) && min > 0 ? { ttlMs: min * 60000 } : {}), ...(Object.keys(claim).length ? { claim } : {}) })
        : op === 'renew' ? await ctl.renewController(base) : op === 'release' ? await ctl.releaseController(base) : null;
      if (!r) { fail('controller acquire|renew|release|status'); return; }
      if (!r.ok) { fail(safe(`controller ${op} refused (${r.reason}${r.field ? `: ${r.field} - ${r.detail}` : ''}${r.holder ? `; held by ${r.holder.owner} generation ${r.holder.generation}` : ''}).`)); return; }
      log(`[UKit] mission: controller ${op} ok${r.generation ? ` (generation ${r.generation}${r.tookOver ? ', took over' : ''})` : ''}.`);
      return;
    }

    if (sub === 'metrics') {
      // Continuation efficiency derived from the recorded journal (turns, idle gaps, duplicate work). `--all` = every mission.
      const mm = await load(projectRoot, 'metrics.mjs');
      if (!mm?.continuationEfficiency) { fail('metrics runtime unavailable (run `ukit install`).'); return; }
      const here = mm.measuredOn?.(argv.includes('--replay'));
      const ci = argv.indexOf('--compare');
      if (ci >= 0) {
        // Two recorded runs: mission ids (derived from their journals) or JSON files saved from `metrics --json`.
        const refs = argv.slice(ci + 1, ci + 3);
        if (refs.length !== 2 || refs.some((r) => r.startsWith('--'))) { fail('metrics --compare <baseline> <candidate> (mission ids or saved `metrics --json` files)'); return; }
        const load1 = async (r) => {
          if (/^M-/.test(r)) return { ...mm.continuationEfficiency({ projectRoot, missionId: r }), ...here };
          try { return JSON.parse(stripBom(await fsp.readFile(path.resolve(projectRoot, inProject(r)), 'utf8'))); } catch { return null; }
        };
        const [a, b] = await Promise.all(refs.map(load1));
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) { fail('metrics --compare: cannot read both runs'); return; }
        const cmp = mm.compareEfficiency(a, b);
        if (argv.includes('--json')) { log(safe(JSON.stringify(cmp, null, 2))); return; }
        const f = (v) => (v === null ? 'n/a' : v > 0 ? `+${v}` : String(v));
        log(`[UKit] metrics compare ${cmp.baseline.missionId || refs[0]} -> ${cmp.candidate.missionId || refs[1]} (delta = candidate - baseline; n/a = not recorded)`);
        log(`[UKit]   turns ${f(cmp.delta.turns)}; turns to completion ${f(cmp.delta.turnsToCompletion)}; median latency ${f(cmp.delta.medianLatencyMs)} ms; max latency ${f(cmp.delta.maxLatencyMs)} ms`);
        log(`[UKit]   duplicate dispatches ${f(cmp.delta.duplicateDispatches)}; duplicate verifications ${f(cmp.delta.duplicateVerifications)}`);
        log(cmp.comparable ? '[UKit]   equivalent workload and acceptance: yes' : `[UKit]   NOT a like-for-like comparison (${cmp.caveats.join(', ')}); deltas are not an efficiency effect`);
        return;
      }
      let ids = missionId ? [missionId] : [];
      if (argv.includes('--all')) { try { ids = (await fsp.readdir(store.missionRoot(projectRoot), { withFileTypes: true })).filter((d) => d.isDirectory() && /^M-/.test(d.name)).map((d) => d.name).sort(); } catch { ids = []; } }
      if (!ids.length) { log(argv.includes('--json') && argv.includes('--all') ? '[]' : noMissionText(argv)); return; }
      const rows = ids.map((id) => ({ ...mm.continuationEfficiency({ projectRoot, missionId: id }), ...here }));
      if (argv.includes('--json')) { log(safe(JSON.stringify(argv.includes('--all') ? rows : rows[0], null, 2))); return; }
      for (const r of rows) {
        log(`[UKit] mission ${r.missionId}: ${r.turns} turn(s); ${r.completion.closed ? `closed after ${r.completion.turnsToCompletion} turn(s)` : 'not closed in journal'}`);
        log(`[UKit]   continuation latency: ${r.latency.samples ? `${r.latency.samples} gap(s), median ${r.latency.medianMs} ms, max ${r.latency.maxMs} ms` : 'no measured gaps'}`);
        log(`[UKit]   duplicate work: ${r.duplicates.dispatches} dispatch(es), ${r.duplicates.verifications} verification(s)`);
      }
      return;
    }

    if (sub === 'close-check') {
      const closure = await load(projectRoot, 'closure.mjs');
      if (!closure) { fail('closure runtime unavailable (run `ukit install`).'); return; }
      const rep = await closure.closureCheck({ projectRoot, missionId, sessionKey });
      let closed = false;
      if (argv.includes('--close') && rep.verdict === 'closable') {
        const goalMod = await load(projectRoot, 'goal.mjs');
        const r = goalMod ? await goalMod.closeGoal({ projectRoot, missionId: rep.missionId, sessionKey, reason: 'closure-verified' }) : null;
        closed = Boolean(r?.ok && r.closed);
      }
      if (argv.includes('--json')) log(safe(JSON.stringify({ ...rep, goalClosed: closed }, null, 2)));
      else {
        log(`[UKit] mission close-check: ${rep.verdict} (${rep.requirements.satisfied}/${rep.requirements.total} requirement(s) satisfied)`);
        for (const i of rep.items) log(safe(`[UKit]   - ${i}`));
        for (const d of rep.deferred || []) log(safe(`[UKit]   deferred: ${d.id} (${d.reason})`));
        for (const d of rep.cancelled || []) log(safe(`[UKit]   cancelled: ${d.id} (${d.reason})`));
        for (const d of rep.superseded || []) log(safe(`[UKit]   replaced: ${d.id}${d.by ? ` by ${d.by}` : ''}`));
        for (const d of rep.restrictions || []) log(safe(`[UKit]   restriction, no proof of its own: ${d.id} (${d.promptId}); its text: ukit mission detail ${d.id}`));
        for (const d of rep.staleDecisions || []) log(safe(`[UKit]   decision to reassess: ${d.id} (${d.reasons.join('; ')})`));
        for (const w of rep.warnings) log(`[UKit]   warning: ${w.id} ${w.code}`);
        if (rep.releaseScope && !rep.releaseScope.applicable) log(safe(`[UKit]   release: not applicable (${rep.releaseScope.reason}, ${rep.releaseScope.requirement})`));
        for (const b of (rep.releaseBasis || []).filter((x) => x.applicable)) log(safe(`[UKit]   release: ${b.requirement} owes a publish (${b.basis === 'record' ? `recorded, ${b.promptId}` : `read from its wording; settle it with \`plan release-scope ${b.requirement} <publish|prepare|dry-run|owner-publishes|cancelled|none> --prompt P-n\``})`));
        if (closed) log('[UKit] mission: goal closed (closure-verified).');
      }
      if (rep.verdict !== 'closable') process.exitCode = 1;
      return;
    }

    if (sub === 'verify') {
      const KINDS = ['receipt', 'test', 'commit', 'review'];
      let files = null; let runIt = false; const pos = []; const origin = {};
      for (let i = 1; i < argv.length; i += 1) {
        const a = argv[i];
        if (a === '--run') { runIt = true; continue; }
        const opt = ['--job', '--worktree'].find((o) => a === o || a.startsWith(`${o}=`));
        if (a === '--files') { files = String(argv[i + 1] || ''); i += 1; } else if (a.startsWith('--files=')) files = a.slice(8);
        else if (opt) { const v = a === opt ? String(argv[(i += 1)] || '') : a.slice(opt.length + 1); if (v) origin[opt === '--job' ? 'jobId' : 'worktree'] = v; }
        else pos.push(a);
      }
      files = files ? files.split(',').map((f) => f.trim()).filter(Boolean).map(inProject) : null;
      const [target, kind, ...refParts] = pos;
      const typed = refParts.join(' ').trim(); // what `--run` executes; only the redacted form is stored
      const ref = safe(typed);
      if (!target || !kind || !ref) { fail('verify needs a target, kind and ref: ukit mission verify <AC-n|T-n|all> <receipt|test|commit|review> <ref> [--run] [--files a,b] [--job <id>] [--worktree <path>]'); return; }
      if (!KINDS.includes(kind)) { fail(`unknown evidence kind ${kind} (expected ${KINDS.join('|')}).`); return; }
      if (runIt && kind !== 'test') { fail('--run only applies to kind test (it executes <ref> and records its exit code).'); return; }
      if (!missionId) { fail('verify needs an active mission (nothing captured yet).'); return; }
      const foreign = target === 'all' ? await foreignReqs({ projectRoot, missionId, sessionKey, explicit: rawArgv.includes('--session'), graphMod }) : new Set();
      const mine = (a) => !foreign.has(a.reqId);
      const ctl = await load(projectRoot, 'controller.mjs');
      const gate = ctl ? await ctl.guardController({ projectRoot, missionId, sessionKey }) : { ok: true };
      if (!gate.ok) { fail(`refused (${gate.reason}): another session holds the controller lease for this mission; only the controller may record evidence.`); return; }
      // V5-17/19/03 + retain rows: every record carries its canonical producer (engine + session digest +
      // controller generation when this session holds the lease) and, when one stands, the owner STOP binding.
      const evMod = await load(projectRoot, 'evidence.mjs');
      const lease = ctl?.controllerStatus ? ctl.controllerStatus(projectRoot, missionId) : null;
      const gen = lease?.active && lease.owner === sessionKey && Number.isInteger(lease.generation) ? lease.generation : null;
      // Inside a Claude Code session the CLI's default key names no session: the host session id is the owner of the evidence.
      const hostSession = rawArgv.includes('--session') || ['codex', 'omp'].includes(evMod?.engineOf?.()) ? '' : String(process.env.CLAUDE_CODE_SESSION_ID || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
      const producer = evMod?.producerOf ? evMod.producerOf({ sessionKey: hostSession || sessionKey, controllerGeneration: gen }) : null;
      const evidenceOwner = producer?.session || null;
      let ownerStop = null;
      try {
        const planMod = await load(projectRoot, 'plan.mjs');
        const jm = await load(projectRoot, 'journal.mjs');
        const stop = planMod?.standingOwnerStop ? planMod.standingOwnerStop(jm.listPrompts(projectRoot, missionId)) : null;
        if (stop?.promptId) ownerStop = String(stop.promptId).slice(0, 40);
      } catch { /* the STOP binding is best-effort; the verify itself never depends on it */ }
      let runBound = null;
      // b30 (V5-09:438 / V5-10:415): a receipt is a claim about a run made outside UKit's observation. When the cited
      // ref resolves to a passing run this mission actually recorded (session execution ledger, or a journaled
      // verify.run of the same command on the current candidate / its result sha), the record carries that run
      // binding; otherwise it stays unbound and the closure audit will not let the mission rest on it.
      if (kind === 'receipt') {
        const ledgerProof = await findLedgerRunProof(projectRoot, ref, { folder, failedAt: lastFailedRunAt(store, projectRoot, missionId, ref) });
        if (ledgerProof) runBound = { exitCode: 0, via: ledgerProof.source, ts: Date.now() };
        else {
          const journalProof = await findJournalRunProof(projectRoot, missionId, ref, store, evMod, folder);
          // The run decides only while the same command has not failed since, whoever recorded that failure.
          const seen = { failedAt: 0 };
          if (journalProof) await findLedgerRunProof(projectRoot, journalProof.command, { failedAt: lastFailedRunAt(store, projectRoot, missionId, journalProof.command), seen });
          if (journalProof && journalProof.ts > seen.failedAt) runBound = { exitCode: 0, via: 'journal', ...(journalProof.sha256 ? { sha256: journalProof.sha256 } : {}), ts: Date.now() };
        }
      }
      // An UNKNOWN/unavailable result is no evidence at all: let the graph reject it with its own reason.
      if (kind === 'test' && !/^\s*(unknown|unavailable)\s*(:.*)?$/i.test(ref)) {
        if (runIt) {
          const masked = (await load(projectRoot, path.join('..', 'execution-ledger.mjs')))?.maskedRunStage?.(typed);
          // A runtime installed before this version answers with the stage only.
          if (masked) { fail(safe(`refused: the exit status of \`${masked.stage ?? ref}\` can be hidden by \`${masked.by ?? 'what follows it'}\`. Run the check on its own.`)); return; }
          const run = runVerificationCommand(cwd, typed);
          // V5-10: exit 0 with every test filtered out or skipped proves nothing.
          const executed = (await load(projectRoot, 'test-selection.mjs'))?.executedTests(run.raw) ?? null;
          const nothingRan = run.exitCode === 0 && executed === 0;
          const reused = (await load(projectRoot, 'test-selection.mjs'))?.reusedTests?.(run.raw) || 0;
          // V5-10 #446: every executed evaluator run (pass AND fail) is recorded in the mission journal with its
          // environment, invocation, expected result, observed result and terminal status. A record is never evidence.
          try {
            const evRun = evMod;
            const g0 = await graphMod.loadGraph({ projectRoot, missionId });
            const st0 = g0.state;
            const ids = target === 'all' ? Object.values(st0.acs).filter(mine).map((a) => a.id) : st0.acs[target] ? [target] : [...(st0.tasks[target]?.acIds || [])];
            await store.appendEvent(projectRoot, missionId, {
              kind: 'verify.run', dedupeKey: `verify.run:${Date.now()}:${run.sha}:${Math.random()}`, sessionKey,
              data: {
                target: safe(target).slice(0, 40), invocation: safe(ref).slice(0, 400),
                command: safe(ref).slice(0, 400),
                env: evRun ? evRun.envOf() : { platform: process.platform, arch: process.arch },
                ...(folder ? { folder } : {}),
                ...(evRun ? { candidate: evRun.candidateOf(projectRoot) } : {}),
                ...(producer ? { producer, evidenceOwner } : {}),
                ...(workOf(store, projectRoot, missionId, sessionKey)),
                ownerStop,
                expected: ids.slice(0, 20).map((id) => ({ ac: id, text: safe(g0.acText(st0.acs[id])).slice(0, 200) })),
                observed: { exitCode: run.exitCode, timedOut: run.timedOut, sha256: run.sha, output: safe(run.output), startedAt: run.startedAt, durationMs: run.durationMs, ...(executed === null ? {} : { executedTests: executed }), ...(reused ? { reusedFiles: reused } : {}) },
                status: run.exitCode === 0 && !nothingRan ? 'passed' : 'failed', ...(nothingRan ? { reason: 'no-test-executed' } : {}),
              },
            });
          } catch { /* the record is best-effort; the verdict below never depends on it */ }
          if (run.exitCode !== 0) {
            log(safe(`[UKit] mission: refused - \`${ref}\` ${run.timedOut ? 'timed out' : `exited ${run.exitCode}`}${run.tail ? ` (${run.tail})` : ''}; no evidence recorded (the failed run is logged).`));
            process.exitCode = 1; return;
          }
          if (nothingRan) {
            fail(`refused: \`${ref}\` exited 0 but executed no test (none selected, or all skipped); no evidence recorded. Check the file and name filter, then run it again.`);
            return;
          }
          runBound = { exitCode: 0, via: 'run', sha256: run.sha, ts: Date.now() };
        } else {
          const proof = await findLedgerRunProof(projectRoot, ref, { folder, failedAt: lastFailedRunAt(store, projectRoot, missionId, ref) });
          if (!proof) {
            fail(`refused: no passing run of \`${ref}\` is recorded for this project. Run the command first (hook engines record it automatically), or use \`ukit mission verify ${target} test ${ref} --run\` to execute it now and record its exit code.`);
            return;
          }
          runBound = { exitCode: 0, via: proof.source, ts: Date.now() };
        }
      }
      // V5-11: a review/receipt/commit record keeps the exact status its reference reports. A reference whose own record
      // says the check failed, was rejected or is still open proves nothing, so it is refused like a failed test run.
      const observed = !runBound && kind !== 'test' && evMod?.observedRefStatus ? evMod.observedRefStatus(projectRoot, kind, ref) : null;
      if (observed?.failed) { fail(`refused: ${observed.source} reports "${observed.status}" - that is not proof of a passing result; no evidence recorded.`); return; }
      let ok = []; let refused = []; let unknown = false; let left = 0;
      // V5-10: `all` also re-targets verified ACs whose every evidence record went stale (changed file/candidate or older
      // task revision), so re-verification after a corrective change records fresh proof instead of being skipped.
      // candidateOf shells out to git (2 spawns, 700ms cap each) — resolve it lazily: only the `all` path's
      // staleAc re-verification reads it, so single-target verifies never pay that cost.
      let cur = null;
      const curOf = () => (cur ??= evMod.candidateOf(projectRoot));
      const isClaim = (e) => e.kind === 'receipt' && e.runBound?.exitCode !== 0 && !e.files?.length && !e.jobId && !e.worktree;
      const staleAc = (a, st) => {
        const evs = a.evidence || [];
        if (!evMod || !evs.length) return false;
        const rev = graphMod.taskRevision ? graphMod.taskRevision(st.tasks[a.taskId]) : 1;
        const proof = evs.filter((e) => !isClaim(e)); // same rule as the closure audit: a later free-text receipt renews nothing
        return (proof.length ? proof : evs).every((e) => Boolean(graphMod.revisionStale?.(e, rev)) || Boolean(evMod.evidenceStale(projectRoot, e, curOf())));
      };
      // An AC resting only on free-text receipts does not satisfy the closure audit: `all` proves it with the real run.
      const claimOnly = (a) => Boolean(a.evidence?.length) && a.evidence.every(isClaim);
      const m = await graphMod.mutateGraph({ projectRoot, missionId }, (g) => {
        const st = g.state;
        let ids;
        ok = []; refused = []; unknown = false;
        if (target === 'all') {
          const due = Object.values(st.acs).filter((a) => a.status !== 'verified' || staleAc(a, st) || (kind !== 'receipt' && claimOnly(a)));
          ids = due.filter(mine).map((a) => a.id); left = due.length - ids.length;
        }
        else if (st.acs[target]) ids = [target];
        else if (st.tasks[target]) ids = [...(st.tasks[target].acIds || [])];
        else { unknown = true; return false; }
        if (!ids.length) return false;
        for (const id of ids) {
          if (g.recordEvidence(id, {
            kind, ref, ...(folder ? { folder } : {}), ...(runBound ? { runBound } : {}), files: files || undefined, missionId, ...origin,
            ...(producer ? { producer, command: ref, status: runBound ? (runBound.exitCode === 0 ? 'passed' : 'failed') : (observed?.status ?? null), ...(observed?.source ? { statusSource: { ref: observed.source, sha256: observed.sha256 } } : {}) } : {}),
            ...(ownerStop ? { ownerStop } : {}),
          })) ok.push(id);
          else refused.push(`${id} (${g.lastRejection || 'rejected'})`);
        }
        return true;
      }, { shouldPersist: (v) => v });
      if (unknown) { fail(`unknown target ${target} (expected AC-n, T-n or all).`); return; }
      if (left) log(`[UKit] mission: ${left} acceptance criterion(s) belong to another session's request and were left to it (name one, \`verify AC-n ...\`, if this evidence really covers it).`);
      if (m.value === false) { log('[UKit] mission: nothing to verify.'); return; }
      const r = m.persisted || { ok: true };
      if (!r?.ok) { fail(`evidence not persisted: ${String(r?.error || 'unknown error').slice(0, 120)}`); return; }
      if (ok.length) log(safe(`[UKit] mission: verified ${ok.join(', ')} by ${kind} ${ref}${r.spooled ? ` (${r.spooled} event(s) spooled; lock busy, applied on next write)` : ''}`));
      // b30 (V5-09:438 / V5-10:415): an unbound receipt is a free-text claim — named at the record so the owner sees
      // that the closure audit will not rest final acceptance on it.
      if (ok.length && kind === 'receipt' && !runBound && !files && !origin.jobId && !origin.worktree
        && !(await refCitesRecordedWork(projectRoot, missionId, ref, store, await load(projectRoot, 'plan.mjs')))) {
        log(safe(`[UKit] mission: warning: receipt "${ref.slice(0, 80)}" carries no run provenance (no files, job, worktree or recorded run) — it will not satisfy the closure audit until it is bound.`));
      }
      // b30 (V5-09:438 / V5-10:415): a --job/--worktree origin counts as provenance only when this mission actually
      // recorded it; a ghost origin is named at the record — the closure audit refuses it regardless of the warning.
      if (ok.length && kind === 'receipt' && (origin.jobId || origin.worktree)) {
        const o = await originResolves(projectRoot, missionId, origin, store, await load(projectRoot, 'plan.mjs'), await load(projectRoot, 'worktree-binding.mjs'));
        if (origin.jobId && !o.job) log(safe(`[UKit] mission: warning: receipt --job "${String(origin.jobId).slice(0, 80)}" names no dispatch or job this mission recorded — it will not satisfy the closure audit until the job is recorded.`));
        if (origin.worktree && !o.worktree) log(safe(`[UKit] mission: warning: receipt --worktree "${String(origin.worktree).slice(0, 80)}" is not a worktree this mission claimed or dispatched in — it will not satisfy the closure audit until the checkout is recorded (ukit mission worktree claim <path>).`));
      }
      if (refused.length) { log(safe(`[UKit] mission: refused ${refused.join(', ')}`)); process.exitCode = 1; }
      return;
    }
    if (sub === 'restore') await printUpdateNotice(projectRoot, log);
    if (!missionId && sub === 'plan' && !PLAN_READS.has(String(argv[1] ?? 'show').toLowerCase())) {
      // A plan write records nothing without a mission, and `plan authority` exits 0 only for a recorded grant that
      // covers the request: neither may exit 0 here (a caller reads 0 as recorded / covered).
      const what = String(argv[1]).toLowerCase();
      fail(what === 'authority'
        ? 'plan authority: NOT COVERED — no active mission, so no grant is recorded (capture the prompt first).'
        : `plan ${what} needs an active mission (capture the prompt first); nothing was recorded.`);
      return;
    }
    if (!missionId) { log(noMissionText(argv)); return; }

    if (sub === 'status') {
      const g = await graphMod.loadGraph({ projectRoot, missionId });
      const s = g.state;
      const c = g.isComplete();
      const driftMod = await load(projectRoot, 'drift.mjs');
      const drift = driftMod ? driftMod.detectDrift(g).filter((f) => f.severity === 'warn') : [];
      log(`[UKit] mission ${missionId}: ${Object.keys(s.reqs).length} requirement(s), ${Object.keys(s.tasks).length} task(s), ${Object.keys(s.acs).length} AC(s)`);
      // Evidence recorded for an earlier source state is not completion: same judgement as close-check, read-only.
      const closureMod = c.complete ? await load(projectRoot, 'closure.mjs') : null;
      const stale = closureMod ? (await closureMod.closureCheck({ projectRoot, missionId, sessionKey }).catch(() => null))?.items.filter((i) => /stale evidence/.test(i)) || [] : [];
      if (stale.length) log(safe(`[UKit] mission complete: no (${stale.slice(0, 3).join('; ')}) - run the check again and record it`));
      else log(`[UKit] mission complete: ${c.complete ? 'yes (all ACs verified)' : `no (unverified: ${c.missing.slice(0, 5).join(', ')})`}`);
      log(`[UKit] mission ready: ${g.readySet().slice(0, 3).map((t) => `${t.id} ${safe(t.title).slice(0, 60)}`).join('; ') || 'none'}`);
      const goalMod = await load(projectRoot, 'goal.mjs');
      const goalLine = goalMod ? goalMod.renderGoal(goalMod.goalStatus(projectRoot, missionId, sessionKey)) : '';
      if (goalLine) log(`[UKit] mission ${safe(goalLine)}`);
      const reviewLog = await load(projectRoot, 'review-log.mjs');
      if (reviewLog) for (const line of reviewLog.reviewLines(projectRoot, missionId, (await load(projectRoot, 'plan.mjs'))?.readPlan(projectRoot, missionId))) log(`[UKit] mission ${safe(line)}`);
      log(`[UKit] mission drift: ${drift.length ? drift.slice(0, 3).map((f) => `${f.code} ${f.ref}`).join(', ') : 'none'}`);
      return;
    }
    if (sub === 'raw') {
      // The restore Recall line promises `raw <P- id>`: the verbatim journaled original (side file for long masters).
      const pid = argv[1];
      if (!pid || !missionId) { fail('raw needs an active mission and a prompt id: ukit mission raw P-n'); return; }
      const journal = await load(projectRoot, 'journal.mjs');
      const r = journal?.readPromptText ? journal.readPromptText(projectRoot, missionId, pid) : null;
      if (!r || r.text == null) { fail(`prompt ${pid} not found.`); return; }
      log(safe(r.text));
      if (!r.complete) { log(`[UKit] mission: ${pid} original is incomplete (side file missing or changed); the text above is the stored ${journal.getPrompt?.(projectRoot, missionId, pid)?.truncated === false ? 'text, which no longer matches the hash taken when it was captured' : 'prefix'}.`); process.exitCode = 1; }
      return;
    }
    if (sub === 'results') {
      const rl = await load(projectRoot, 'review-log.mjs');
      if (!rl?.candidateResults || !missionId) { fail('results: no active mission.'); return; }
      const groups = rl.candidateResults(projectRoot, missionId);
      log(safe(argv.includes('--json') ? JSON.stringify(groups, null, 2) : rl.renderResults(groups) || '[UKit] mission results: nothing recorded yet.'));
      return;
    }
    if (sub === 'recall' || sub === 'detail') {
      // The answer is JSON already; `--json` is a switch, never part of the query or the id.
      const arg = argv.slice(1).filter((w) => w !== '--json').join(' ').trim();
      if (!arg) { fail(`${sub} needs an argument.`); return; }
      const rc = await load(projectRoot, 'recall.mjs');
      if (!rc) { fail('recall runtime unavailable.'); return; }
      const out = sub === 'recall' ? await rc.recall(arg, { projectRoot, missionId }) : await rc.detail(arg, { projectRoot, missionId });
      if (sub === 'detail' && out == null) { fail(`detail: nothing is recorded under ${safe(arg).slice(0, 80)} (ids look like R-1, T-1, AC-1, P-1).`); return; }
      log(safe(typeof out === 'string' ? out : JSON.stringify(out, null, 2)));
      return;
    }
    // V5-08 #047: a textual handoff (a summary written by another session or tool) is kept as CONTEXT with its source file and
    // proof level "hypothesis / unverified" - it is never evidence; only a verified AC can promote a claim.
    if (sub === 'handoff-context') {
      const rel = argv[1];
      if (!missionId) { fail('handoff-context: no active mission.'); return; }
      if (!rel) { fail('handoff-context <file> needs a file inside the project.'); return; }
      // Containment is checked on REAL paths (a symlink inside the project that points outside is refused) and segment-wise
      // (`..notes.md` is a normal name; only `..` or `../…` escapes). Only a regular file is read.
      let real = '';
      try {
        const rootReal = fs.realpathSync(projectRoot);
        real = fs.realpathSync(path.resolve(projectRoot, inProject(rel)));
        const r = path.relative(rootReal, real);
        if (r === '' || r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r)) real = '';
        else if (!fs.statSync(real).isFile()) { fail(`handoff-context: ${rel} is not a regular file.`); return; }
      } catch { fail(`handoff-context: cannot read ${rel}.`); return; }
      if (!real) { fail('handoff-context <file> needs a file inside the project (symlinks leaving the project are refused).'); return; }
      let body = '';
      try { body = await fsp.readFile(real, 'utf8'); } catch { fail(`handoff-context: cannot read ${rel}.`); return; }
      const source = path.relative(fs.realpathSync(projectRoot), real).split(path.sep).join('/');
      const wk = await load(projectRoot, 'working.mjs');
      const r = wk ? await wk.recordMemoryItem({ projectRoot, missionId, bucket: 'hypothesis', text: body, source }) : null;
      if (!r?.ok) { fail('handoff-context: could not record.'); return; }
      const cut = r.truncated ? ` - shortened: only the first ${r.kept} of ${r.length} chars are kept; the full text stays in ${source}` : '';
      log(`[UKit] mission: handoff ${source} kept as context ${r.id} (hypothesis/unverified, source ${source})${cut}; it is not evidence.`);
      return;
    }
    if (sub === 'maintain') {
      if (!missionId) { log('[UKit] mission: none active.'); return; }
      const r = await store.withMissionLock(projectRoot, missionId, async () => store.maintainMissionLocked(projectRoot, missionId), { deadlineMs: 2000 }).catch(() => null);
      if (!r?.ok) { fail('mission busy; try again.'); return; }
      log(r.value.length ? `[UKit] mission: re-chunked ${r.value.map((x) => `${x.base} (${x.split} split)`).join(', ')}.` : '[UKit] mission: journals already within the segment cap.');
      return;
    }
    if (sub === 'reconcile-codex') {
      const rest = argv.slice(1);
      const since = flag(rest, '--since');
      const cx = await load(projectRoot, 'codex-rollout.mjs');
      if (!cx) { fail('codex-rollout runtime unavailable (run `ukit install`).'); return; }
      const r = await cx.reconcileCodex({ projectRoot, sessionKey, since: typeof since === 'string' ? since : null });
      if (!r.ok) { fail(`reconcile-codex failed (${r.reason || 'error'}).`); return; }
      log(`[UKit] mission: reconcile-codex scanned ${r.files} rollout(s), ${r.matched} for this project; recorded ${r.started} new dispatch(es), ${r.ended} end(s); ${r.skippedRecords} unknown record(s) skipped${r.oversize ? `, ${r.oversize} oversize file(s) skipped` : ''}.`);
      return;
    }
    if (sub === 'restore') {
      // Codex has no hooks: recover sub-agent dispatches from its own rollouts first (bounded, never throws).
      try { const cx = await load(projectRoot, 'codex-rollout.mjs'); if (cx) await cx.reconcileCodex({ projectRoot, sessionKey }); } catch { /* advisory */ }
      const [rs, hooks] = await Promise.all([load(projectRoot, 'restore.mjs'), load(projectRoot, 'hooks.mjs')]);
      if (!rs) { fail('restore runtime unavailable.'); return; }
      if (!missionId) { log('[UKit] mission: nothing to restore.'); return; }
      // A new Codex conversation has not seen what an earlier one was shown, though both use the session key "codex".
      const thread = sessionKey === SESSION_KEY ? String(process.env.CODEX_THREAD_ID || '').slice(0, 80) || null : null;
      // `--full`: after a context reset inside the same conversation the earlier restore is gone from view, so the "unchanged" pointer would lose the state.
      const full = toggle(argv, '--full');
      const render = { projectRoot, missionId, sessionKey, git: await git(), maxChars: hooks?.COMBINED_RESTORE_CAP ?? 6000, thread, full };
      let out = await store.withMissionLock(projectRoot, missionId, async () => rs.renderRestore(render), { deadlineMs: 800 }).catch(() => null);
      // Another process holds the mission: its files are replaced atomically, so the task can still be read and told.
      if (!out?.ok) out = { ok: true, value: await rs.renderRestore({ ...render, readOnly: true }).catch(() => null) };
      log(out?.ok && out.value?.text ? safe(out.value.text) : '[UKit] mission: nothing to restore.');
      return;
    }
    if (sub === 'delay' || sub === 'diagnosis') {
      const dl = await load(projectRoot, 'delay.mjs');
      if (!dl) { fail('delay runtime unavailable (run `ukit install`).'); return; }
      const [op, id, ...rest] = argv.slice(1); const ctx = { projectRoot, missionId, id };
      const ok = (r, what) => (r?.ok ? log(`[UKit] mission ${sub}: ${what}.`) : fail(`${sub} ${what} failed (${r?.reason || 'invalid'}).`));
      if (sub === 'delay' && op === 'start') { ok(await dl.recordDelayStart({ ...ctx, reason: rest[0], note: rest.slice(1).join(' ') }), `start ${id}`); return; }
      if (sub === 'delay' && op === 'end') { ok(await dl.recordDelayEnd({ ...ctx, note: rest.join(' ') }), `end ${id}`); return; }
      if (sub === 'diagnosis' && op === 'failure') { ok(await dl.recordFailure({ ...ctx, text: rest.join(' ') }), `failure ${id}`); return; }
      if (sub === 'diagnosis' && op === 'cause') { ok(await dl.recordCause({ ...ctx, text: rest.join(' ') }), `cause ${id}`); return; }
      if (op === 'report' || op === undefined) { log(safe(JSON.stringify(dl.summarizeMissionDelays(projectRoot, missionId), null, 2))); return; }
      fail('usage: delay start <id> <quota|approval|preference|confirmation|provider|worktree|resource|verification|other> [note] | delay end <id> | diagnosis failure <id> "<what>" | diagnosis cause <id> "<cause>" | delay report');
      return;
    }
    if (sub === 'plan') {
      const plan = await load(projectRoot, 'plan.mjs');
      if (!plan) { fail('plan runtime unavailable (run `ukit install`).'); return; }
      await runPlan({ projectRoot, inProject, missionId, args: argv.slice(1), log, fail, plan, safe, sessionKey, actor: rawArgv.includes('--session') ? null : String(process.env.CLAUDE_CODE_SESSION_ID || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || null });
      return;
    }
    if (sub === 'checkpoint') {
      const cp = await load(projectRoot, 'checkpoint.mjs');
      if (!cp) { fail('checkpoint runtime unavailable.'); return; }
      const g = await graphMod.loadGraph({ projectRoot, missionId });
      const r = await store.withMissionLock(projectRoot, missionId, async () => cp.writeCheckpoint({ projectRoot, missionId, trigger: 'manual', git: await git(), graph: g }), { deadlineMs: 800 });
      log(r.ok && r.value ? `[UKit] mission checkpoint #${r.value.seq} saved.` : '[UKit] mission checkpoint skipped (lock busy).');
      return;
    }
    printMissionHelp(log);
    process.exitCode = 1;
  } catch (error) {
    fail(`failed open: ${String(error?.message || error).slice(0, 120)}`);
  }
}
