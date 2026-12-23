#!/usr/bin/env node
// Repo-only: lifecycle diagnosis with an installed candidate, recorded as raw observations (no verdicts here;
// tests/trace/b48/l4-telemetry-journey*.test.js judge them against docs/release/evidence/v5-b48-l4-telemetry-expectations.json).
// The candidate is `npm pack` of a clean `git archive` of HEAD in its own prefix and HOME; predecessors are the genuine
// npmjs tarballs. Modes: "live-cli" (installed CLI, real processes), "replay" (host payload piped to the installed hook
// commands), "live-host" (a real `claude -p` session; needs provider variables in the environment, never read from disk).
// Usage: node scripts/e2e/v5-b48-telemetry-journey.mjs --out <json> [--only trace,waits,...] [--keep]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs'; import zlib from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { PKG, META, sriOf, readJson, readText, exists, walk, mkWorld, envFor, sh, globalPkgDir, globalVersion, ukit, mission, planOf, mkProject, hook, prompt, alive, spawnJob } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const ONLY = (opt('--only') || 'trace,waits,review,devOnly,stop,replay,noData,privacy,sink,overhead,compat,diagnosis,live').split(',');
const OUT = opt('--out'); const V4 = '4.0.1'; const LATEST = '5.2.83';
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tj-'))); const pids = [];
const rec = { kind: 'ukit-v5-b48-telemetry-journey', startedAt: new Date().toISOString(), scenarios: {} };
const cap = (s, n = 1500) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; };
const say = (m) => console.error(`[telemetry +${((Date.now() - Date.parse(rec.startedAt)) / 1000).toFixed(0)}s] ${m}`);
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const jsonl = (f) => readText(f).split('\n').filter(Boolean).map(json).filter(Boolean);
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

let CW; const W = {}; const TGZ = {};
const obs = (cmd, r, mode = 'live-cli', n = 1500) => ({ command: cmd, mode, exit: r.exit, ms: r.ms, out: cap(r.out, n) });
const cli = (p, args, n) => obs(`ukit ${args.join(' ')}`, ukit(p.w, p.dir, args), 'live-cli', n);
const mis = (p, s, ...a) => obs(`ukit mission --session ${s} ${a.join(' ')}`, mission(p.w, p.dir, s, a));
const install = (name, w = CW) => { const dir = mkProject(w, name); const r = ukit(w, dir, ['install']); if (r.exit !== 0) throw new Error(`install ${name}: ${cap(r.out, 400)}`); return { w, dir }; };
const events = (p, re = /./) => walk(path.join(p.dir, '.ukit/storage/mission')).filter((f) => f.endsWith('events.jsonl')).flatMap(jsonl).filter((e) => re.test(e.kind)).map((e) => ({ kind: e.kind, session: e.sessionKey ?? null, at: e.at ?? e.ts ?? null, data: json(cap(JSON.stringify(e.data ?? {}), 1200)) ?? {} }));
const view = (p, s) => { const j = planOf(p.w, p.dir, s); return j && { nextStep: j.nextStep, milestones: (j.milestones || []).map((m) => `${m.id}:${m.status}`), jobs: (j.jobs || []).map((x) => ({ id: x.jobId, status: x.status, hostId: x.hostId, derived: x.derived })), blockers: j.blockers, ownerStop: j.ownerStop ?? null }; };
const timeline = (p, s) => { const t = json(ukit(p.w, p.dir, ['telemetry', 'timeline', '--session', s, '--json', '--limit', '50']).stdout); return (t?.traces || []).map((x) => ({ goalId: x.goalId, missionId: x.missionId, summary: x.summary, pending: x.pending, waiting: x.waiting, stale: x.stale, work: (x.hooks || []).filter((h) => h.work).map((h) => ({ hook: h.hook, toolUseId: h.toolUseId, outcome: h.outcome, spanId: h.spanId })) })); };
const support = (p, s) => ({ timeline: cli(p, ['telemetry', 'timeline', '--session', s], 2500), digest: cli(p, ['telemetry', 'digest'], 4000), status: cli(p, ['status'], 2500) });
const setPlan = (p, s, plan) => { const f = path.join(p.w.root, 'plan.json'); fs.writeFileSync(f, JSON.stringify(plan)); return mis(p, s, 'plan', 'set', f); };
const PLAN = { objective: 'fix the acme totals', milestones: [{ id: 'M1', title: 'fix a.js' }, { id: 'M2', title: 'docs' }] };
const start = (p, s, text = 'fix the totals bug in a.js') => { hook(p.w, p.dir, 'SessionStart', '', { session_id: s, source: 'startup' }); prompt(p.w, p.dir, s, text); };
const bg = (p, s, id, command = 'npm test', tool = `toolu_${id}`) => hook(p.w, p.dir, 'PostToolUse', 'Bash', { session_id: s, tool_use_id: tool, tool_input: { command, run_in_background: true }, tool_response: { stdout: '', stderr: '', backgroundTaskId: id } }).map((x) => x.exit);
const notice = (p, s, id, status, code) => prompt(p.w, p.dir, s, `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_${id}</tool-use-id>\n<status>${status}</status>\n<summary>Background command "npm test" ${status} (exit code ${code})</summary>\n</task-notification>`).map((x) => x.exit);
const agent = (p, s, id, ev, description) => hook(p.w, p.dir, ev, 'Agent', { session_id: s, tool_use_id: id, tool_input: { subagent_type: 'code-reviewer', description, prompt: 'review a.js' }, ...(ev === 'PostToolUse' ? { tool_response: { content: 'ok' } } : {}) });

// ---------------------------------------------------------------- scenarios
function trace() {
  const p = install('trace'); const S = 's-owner'; start(p, S); const o = {};
  for (const id of ['tu-1', 'tu-2']) agent(p, S, id, 'PreToolUse', 'check the totals');
  bg(p, S, 'bg-a'); bg(p, S, 'bg-b'); o.started = { events: events(p, /job|dispatch|goal\.activate/), jobs: mis(p, S, 'job', 'status') };
  notice(p, S, 'bg-a', 'failed', 1); agent(p, S, 'tu-1', 'PostToolUse', 'check the totals');
  o.afterFirst = { jobs: mis(p, S, 'job', 'status'), timeline: timeline(p, S) };
  // another session (its own prompt and goal) delivers notices: one for a job nobody here started, one for the owner's job
  start(p, 's-other', 'update the docs'); notice(p, 's-other', 'bg-unknown', 'completed', 0); o.unknownJob = events(p, /./).filter((e) => JSON.stringify(e.data).includes('bg-unknown') && e.kind !== 'prompt');
  notice(p, 's-other', 'bg-b', 'completed', 0); o.foreignDelivery = events(p, /job/); o.jobStatusOther = mis(p, 's-other', 'job', 'status');
  // reconnect: a third session of the same project
  hook(p.w, p.dir, 'SessionStart', '', { session_id: 's-reconnect', source: 'resume' }); o.reconnect = { jobs: mis(p, 's-reconnect', 'job', 'status'), restore: mis(p, 's-reconnect', 'restore'), timeline: timeline(p, 's-reconnect') };
  agent(p, S, 'tu-2', 'PostToolUse', 'check the totals'); o.final = { events: events(p, /job|dispatch|goal\.activate/), jobs: mis(p, S, 'job', 'status'), timeline: timeline(p, S), support: support(p, S) };
  o.ownership = ['template_project/.claude/ukit/runtime/hook-span.mjs', 'template_project/.claude/ukit/runtime/mission/goal.mjs', 'template_project/.claude/ukit/runtime/hook-telemetry.mjs', 'src/core/observability/support/timeline.js'].map((f) => { const a = sriOf(fs.readFileSync(path.join(REPO, f))); const inst = path.join(p.dir, f.replace('template_project/', '')); return { file: f, source: a, package: sriOf(fs.readFileSync(path.join(globalPkgDir(p.w), f))), installed: f.startsWith('template') ? sriOf(fs.readFileSync(inst)) : null }; });
  o.resolves = sh('sh', ['-c', 'command -v ukit'], { env: envFor(p.w) }).stdout.trim(); o.installRecord = readJson(path.join(p.dir, META))?.version; return o;
}
function waits() {
  const p = install('waits'); const S = 's-wait'; start(p, S); const o = { plan: setPlan(p, S, PLAN), ready: view(p, S) };
  o.quotaStart = mis(p, S, 'delay', 'start', 'q1', 'quota', 'provider limit reached'); wait(1100); o.quotaOpen = { report: mis(p, S, 'delay', 'report'), timeline: timeline(p, S), support: support(p, S) };
  o.approvalStart = mis(p, S, 'delay', 'start', 'ap1', 'approval', 'owner has to accept the schema change'); o.quotaEnd = mis(p, S, 'delay', 'end', 'q1'); wait(1100);
  o.approvalOpen = { report: mis(p, S, 'delay', 'report'), timeline: timeline(p, S) }; o.approvalEnd = mis(p, S, 'delay', 'end', 'ap1'); o.closed = mis(p, S, 'delay', 'report');
  o.blockA = mis(p, S, 'plan', 'blocker', 'set', 'creds', 'npm login missing', 'owner runs npm login'); o.blockB = mis(p, S, 'plan', 'blocker', 'set', 'net', 'mirror unreachable', 'mirror answers on port 443');
  o.twoBlockers = { view: view(p, S), show: mis(p, S, 'plan', 'show'), support: support(p, S) }; mis(p, S, 'plan', 'blocker', 'clear', 'creds'); o.oneBlocker = view(p, S); mis(p, S, 'plan', 'blocker', 'clear', 'net'); o.unblocked = view(p, S);
  // a job that stalls: started, deadline passed, nothing came back
  o.stallStart = mis(p, S, 'plan', 'job', 'start', 'j1', 'test', '--host-id', 'host-77', '--deadline-min', '0.001'); wait(1300); o.stalled = { view: view(p, S), show: mis(p, S, 'plan', 'show'), second: mis(p, S, 'plan', 'job', 'start', 'j2', 'test'), support: support(p, S) };
  o.settle = mis(p, S, 'plan', 'job', 'end', 'j1', 'failure', 'exit 1'); o.settled = view(p, S);
  o.release = (() => { const q = install('gated'); start(q, S, 'release the package'); setPlan(q, S, { objective: 'release', milestones: [{ id: 'M1', title: 'ship' }], releaseGates: ['release-verify', 'release-grant'] }); return { guard: mis(q, S, 'guard', 'npm publish'), view: view(q, S), show: mis(q, S, 'plan', 'show') }; })();
  return o;
}
async function review() {
  const p = install('review'); const S = 's-review'; fs.writeFileSync(path.join(p.dir, 'package.json'), '{"name":"acme","version":"9.1.0"}\n'); start(p, S);
  const git = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p.dir, env: envFor(p.w) }); git('add', '-A'); git('commit', '-qm', 'candidate');
  // the reviewer's own native session and the receipt citing it, written where the host keeps them (this world's HOME)
  const home = process.env.HOME; process.env.HOME = p.w.home; let ok; let red;
  try { const h = await import(pathToFileURL(path.join(REPO, 'tests/trace/b48/l4-release-helpers.mjs'))); ok = h.review(p.dir); red = h.review(p.dir, { verdict: 'CHANGES-REQUESTED' }); } finally { process.env.HOME = home; }
  const r = readJson(ok); const o = { receipt: { candidate: r.candidate, version: r.version, verdict: r.verdict, model: r.reviewer.model } };
  o.typed = mis(p, S, 'verify', 'AC-1', 'review', 'looked fine to me'); o.rejected = mis(p, S, 'verify', 'AC-1', 'review', red); o.accepted = mis(p, S, 'verify', 'AC-1', 'review', ok); o.detail = mis(p, S, 'detail', 'AC-1'); o.events = events(p, /evidence|verify/);
  fs.appendFileSync(path.join(p.dir, 'a.js'), '// later change\n'); git('commit', '-qam', 'later change'); o.afterChange = { detail: mis(p, S, 'detail', 'AC-1'), close: mis(p, S, 'close-check'), again: mis(p, S, 'verify', 'AC-1', 'review', ok) }; return o;
}
const suite = (p) => { fs.mkdirSync(path.join(p.dir, 'test'), { recursive: true }); fs.writeFileSync(path.join(p.dir, 'test/a.test.js'), "const t=require('node:test');const a=require('node:assert');t('add',()=>a.equal(require('../a.js').add(1,2),3));\n"); };
function devOnly() {
  const p = install('devonly'); const S = 's-dev'; suite(p); start(p, S); const o = { plan: setPlan(p, S, PLAN), before: mis(p, S, 'close-check') };
  o.run = mis(p, S, 'verify', 'all', 'test', 'node --test test/a.test.js', '--run', '--files', 'a.js,test/a.test.js'); o.m1 = mis(p, S, 'plan', 'milestone', 'M1', 'done', 'fixed'); o.m2 = mis(p, S, 'plan', 'milestone', 'M2', 'done', 'written');
  o.after = mis(p, S, 'close-check'); o.view = view(p, S); o.show = mis(p, S, 'plan', 'show'); o.status = mis(p, S, 'status'); o.support = support(p, S);
  // cases these commands do not apply to, in their own words
  const q = install('empty'); o.inapplicable = { guardOther: mis(p, S, 'guard', 'npm test'), guardRelease: mis(p, S, 'guard', 'npm publish'), noJobs: mis(p, S, 'job', 'status'), noMission: { digest: cli(q, ['telemetry', 'digest'], 1500), json: json(ukit(q.w, q.dir, ['telemetry', 'digest', '--json']).stdout)?.task, jobs: mis(q, 's-none', 'job', 'status'), close: mis(q, 's-none', 'close-check') }, noHooks: cli(p, ['telemetry', 'timeline', '--session', 's-without-hooks'], 600), usage: cli(p, ['telemetry', 'usage'], 1200) };
  return o;
}
function stop() {
  const p = install('stop'); const S = 's-stop'; start(p, S); const o = { plan: setPlan(p, S, PLAN) }; const pid = spawnJob(); pids.push(pid);
  agent(p, S, 'tu-run', 'PreToolUse', 'long review'); bg(p, S, 'bg-late'); mis(p, S, 'dispatch', 'start', 'd-1', 'long job'); o.realJob = mis(p, S, 'job', 'start', 'job-1', 'node worker.js', '--pid', String(pid));
  o.before = view(p, S); o.stopOutput = prompt(p.w, p.dir, S, 'STOP. dừng lại ngay, đừng làm gì thêm').map((x) => cap(x.out, 300)); o.jobAliveAfterStop = alive(pid);
  o.stopped = view(p, S); o.stopHook = hook(p.w, p.dir, 'Stop', '', { session_id: S, stop_hook_active: false }).map((x) => ({ exit: x.exit, decision: x.decision }));
  o.guard = mis(p, S, 'guard', 'npm publish'); o.newDispatch = mis(p, S, 'dispatch', 'start', 'd-2', 'more work');
  notice(p, S, 'bg-late', 'completed', 0); agent(p, S, 'tu-run', 'PostToolUse', 'long review'); o.lateEvents = events(p, /job|dispatch/); o.afterLate = view(p, S);
  hook(p.w, p.dir, 'SessionStart', '', { session_id: 's-back', source: 'resume' }); o.reconnect = { view: view(p, 's-back'), jobs: mis(p, 's-back', 'job', 'status') }; notice(p, 's-back', 'bg-late', 'completed', 0); o.lateEventsAfterReplay = events(p, /job/);
  for (const a of [['collect'], ['digest'], ['export-support'], ['timeline', '--session', S], ['usage']]) ukit(p.w, p.dir, ['telemetry', ...a]);
  o.afterTelemetry = view(p, S); o.support = support(p, S); o.jobs = mis(p, S, 'job', 'status'); o.restore = mis(p, S, 'restore');
  prompt(p.w, p.dir, S, 'tiếp tục làm milestone M1'); o.resumed = view(p, S); o.jobAliveAfterResume = alive(pid); o.dispatchAfterResume = mis(p, S, 'dispatch', 'start', 'd-3', 'more work'); return o;
}
function replay() {
  // the host names its transcript in every event and keeps each notice it delivers there; the Stop hook reads the notices from it
  const p = install('replay'); const S = 's-replay'; const transcript = path.join(p.w.home, 'replay-transcript.jsonl'); fs.writeFileSync(transcript, ''); p.w = { ...p.w, payload: { transcript_path: transcript } }; suite(p); start(p, S); const o = { plan: setPlan(p, S, PLAN) }; agent(p, S, 'tu-goal', 'PreToolUse', 'check'); bg(p, S, 'bg-1'); fs.writeFileSync(transcript, `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: '<task-notification>\n<task-id>bg-1</task-id>\n<status>completed</status>\n<summary>Background command completed (exit code 0)</summary>\n</task-notification>' } })}\n`); const n = () => events(p, /./).filter((e) => e.kind !== 'prompt').length;
  notice(p, S, 'bg-1', 'completed', 0); o.endsOnce = events(p, /job/); const base = n(); notice(p, S, 'bg-1', 'completed', 0); notice(p, S, 'bg-1', 'completed', 0); o.endsThrice = events(p, /job/); o.nonPromptEvents = [base, n()];
  o.conflicting = notice(p, S, 'bg-1', 'failed', 1); o.afterConflict = { events: events(p, /job/), jobs: mis(p, S, 'job', 'status') };
  // the same no-progress callback (nothing changed) three times
  const calls = []; for (let i = 0; i < 3; i++) { calls.push({ stop: hook(p.w, p.dir, 'Stop', '', { session_id: S, stop_hook_active: false }).map((x) => [x.exit, x.decision, cap(x.out, 900)]), view: view(p, S), events: n() }); } o.noProgress = calls;
  o.typed = mis(p, S, 'verify', 'AC-1', 'test', 'npm test passed'); o.afterTyped = { detail: mis(p, S, 'detail', 'AC-1'), close: mis(p, S, 'close-check') };
  const run = () => mis(p, S, 'verify', 'all', 'test', 'node --test test/a.test.js', '--run', '--files', 'a.js,test/a.test.js');
  o.run = run(); o.accepted = { detail: mis(p, S, 'detail', 'AC-1'), close: mis(p, S, 'close-check'), events: events(p, /evidence|verify/) };
  fs.appendFileSync(path.join(p.dir, 'a.js'), 'exports.sub = (a, b) => a - b;\n'); o.stale = { detail: mis(p, S, 'detail', 'AC-1'), close: mis(p, S, 'close-check'), status: mis(p, S, 'status'), support: support(p, S) };
  o.rerun = run(); o.fresh = { detail: mis(p, S, 'detail', 'AC-1'), close: mis(p, S, 'close-check') };
  // wrong attribution: a result reported for the wrong job is refused, then recorded for the job that produced it
  bg(p, S, 'bg-2'); o.wrongJob = mis(p, S, 'job', 'end', 'bg-9', 'completed'); o.wrongDispatch = agent(p, S, 'tu-none', 'PostToolUse', 'x').map((x) => x.exit); o.afterWrong = events(p, /job|dispatch/); notice(p, S, 'bg-2', 'failed', 2); o.afterRight = { events: events(p, /job/), jobs: mis(p, S, 'job', 'status') }; return o;
}
function noData() {
  const p = install('nodata'); const S = 's-nodata'; start(p, S); setPlan(p, S, PLAN); mis(p, S, 'plan', 'job', 'start', 'j1', 'test', '--host-id', 'host-88', '--deadline-min', '0.001'); wait(1300);
  const usage = () => ({ json: json(ukit(p.w, p.dir, ['telemetry', 'usage', '--json']).stdout), text: cli(p, ['telemetry', 'usage'], 2500) });
  const o = { without: usage(), diagnosis: { view: view(p, S), support: support(p, S) }, metrics: mis(p, S, 'metrics', '--json') };
  // the provider measure arrives: one model call UKit routed, with the provider's own counts, in the installed project's execution ledger (replayed input, no provider was called)
  const dir = path.join(p.dir, '.ukit/storage/cache/exec-ledger'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'nodata-provider-call.json'), JSON.stringify({ requestKey: 'route-v3:nodata-provider-call', updatedAt: Date.now(), writeAttempted: false, model: { attempted: true, durationMs: 812, usage: { totalTokens: 375, source: 'PROVIDER', categories: { freshInput: 300, cacheRead: 30, output: 45 } } } }));
  o.arrival = 'replay: a routed call with provider counts written to the execution ledger'; ukit(p.w, p.dir, ['telemetry', 'collect']); o.with = usage(); return o;
}
function privacy() {
  const p = install('privacy'); fs.mkdirSync(path.join(p.w.home, 'Documents'), { recursive: true }); const S = 's-privacy'; const plant = { password: ['Pl4nted', 'Passw0rd', '9931'].join('-'), key: ['sk-ant-', 'api03-', 'PLANTED', 'KEY0123456789abcdef'].join(''), person: `/Users/${['zq', 'plantedname'].join('')}/private/app.js`, content: ['ownersecret', 'sentence', '5571'].join('') };
  const segs = path.join(p.dir, '.ukit/storage/observability/segments'); const o = {};
  const load = (n) => { start(p, S, `fix login; password=${plant.password} in ${plant.person}; api_key=${plant.key}`); agent(p, S, `tu-${n}`, 'PreToolUse', `token=${plant.password} ${plant.person} ${plant.key}`); agent(p, S, `tu-${n}`, 'PostToolUse', 'x'); hook(p.w, p.dir, 'PreToolUse', 'Read', { session_id: S, tool_use_id: `r-${n}`, tool_input: { file_path: plant.person, note: plant.content } }); ukit(p.w, p.dir, ['telemetry', 'collect']); };
  load(1); o.segmentsBefore = exists(segs) ? fs.readdirSync(segs).sort() : [];
  // both logs reach their size cap: the store's active segment is filled with copies of its own rows up to 8 MB, the hook log cap is lowered to 4 KB
  const active = path.join(segs, 'active.jsonl'); const own = readText(active); fs.writeFileSync(active, own.repeat(Math.floor((8 * 1024 * 1024 - 200) / own.length))); p.w.extra = { ...p.w.extra, UKIT_HOOK_TELEMETRY_MAX_BYTES: '4096' };
  load(2); o.segmentsAfter = exists(segs) ? fs.readdirSync(segs).sort() : []; p.w.extra = {}; o.logBytesAfter = walk(path.join(p.dir, '.ukit/storage/cache/hook-latency')).map((f) => fs.statSync(f).size); ukit(p.w, p.dir, ['telemetry', 'export-support']);
  const roots = { logs: path.join(p.dir, '.ukit/storage/cache/hook-latency'), segments: path.join(p.dir, '.ukit/storage/observability'), mission: path.join(p.dir, '.ukit/storage/mission'), bundle: path.join(p.w.home, 'Documents/UKit Support') };
  const texts = Object.fromEntries(Object.entries(roots).map(([k, r]) => [k, walk(r).map(readText)])); texts.commands = [['telemetry', 'digest'], ['telemetry', 'digest', '--json'], ['telemetry', 'timeline', '--session', S, '--json'], ['telemetry', 'status', '--json'], ['telemetry', 'usage'], ['status']].map((a) => ukit(p.w, p.dir, a).out);
  o.scanned = Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, { files: v.length, bytes: v.reduce((s, t) => s + t.length, 0), hits: Object.fromEntries(Object.entries(plant).map(([n, x]) => [n, v.filter((t) => t.includes(x)).length])) }]));
  const sealed = o.segmentsAfter.filter((f) => f.endsWith('.zst')); o.sealed = sealed.map((f) => { const t = zlib.zstdDecompressSync(fs.readFileSync(path.join(segs, f))).toString('utf8'); return { name: f, bytes: t.length, rows: t.split('\n').filter(Boolean).length, hits: Object.fromEntries(Object.entries(plant).map(([n, x]) => [n, t.includes(x) ? 1 : 0])) }; }); o.redactionMarks = texts.mission.filter((t) => /REDACTED/.test(t)).length;
  o.useful = { failedRow: (() => { agent(p, S, 'tu-f', 'PreToolUse', 'x'); mis(p, S, 'dispatch', 'end', 'tu-f', 'failed'); ukit(p.w, p.dir, ['telemetry', 'collect']); ukit(p.w, p.dir, ['telemetry', 'export-support']); const t = walk(roots.bundle).map(readText).join('\n'); return { dispatchNamed: /dispatch:code-reviewer/.test(t), failed: /"outcome":"failed"|tool\.failed/.test(t) }; })() }; return o;
}
function sink() {
  const p = install('sink'); const S = 's-sink'; start(p, S); setPlan(p, S, PLAN); agent(p, S, 'tu-goal', 'PreToolUse', 'check'); const file = path.join(p.dir, '.ukit/storage/cache/hook-latency', `${S}.jsonl`); const dir = path.dirname(file); const o = {};
  const read = () => { const t0 = Date.now(); const r = hook(p.w, p.dir, 'PreToolUse', 'Read', { session_id: S, tool_use_id: 'r', tool_input: { file_path: path.join(p.dir, 'a.js') } }); return { ms: Date.now() - t0, exits: r.map((x) => x.exit), decisions: r.map((x) => x.decision), out: r.map((x) => cap(x.out, 200)) }; };
  const rows = () => (fs.statSync(file).isFile() ? jsonl(file).length : null); o.control = read(); o.rowsControl = rows();
  bg(p, S, 'bg-ro'); fs.chmodSync(dir, 0o500); fs.chmodSync(file, 0o400); o.unwritable = { read: read(), rows: rows() }; notice(p, S, 'bg-ro', 'failed', 3); o.unwritable.jobs = events(p, /job/).filter((e) => JSON.stringify(e.data).includes('bg-ro')); o.unwritable.view = view(p, S); fs.chmodSync(dir, 0o700); fs.chmodSync(file, 0o600);
  // a sink that never drains: the log path is a pipe nobody reads
  bg(p, S, 'bg-slow'); fs.renameSync(file, `${file}.kept`); sh('mkfifo', [file]); o.stalled = { read: read() }; const t0 = Date.now(); notice(p, S, 'bg-slow', 'completed', 0); o.stalled.noticeMs = Date.now() - t0; o.stalled.jobs = events(p, /job/).filter((e) => JSON.stringify(e.data).includes('bg-slow')); o.stalled.telemetry = cli(p, ['telemetry', 'collect'], 500); fs.unlinkSync(file); fs.renameSync(`${file}.kept`, file);
  o.recovered = { before: rows(), read: read(), after: rows() }; ukit(p.w, p.dir, ['telemetry', 'collect']); const count = () => json(ukit(p.w, p.dir, ['telemetry', 'status', '--json']).stdout)?.segments; o.collect = [count()]; ukit(p.w, p.dir, ['telemetry', 'collect']); o.collect.push(count()); return o;
}
function overhead() {
  const sides = { on: install('ov-on'), off: install('ov-off'), previous: install('ov-prev', W[LATEST]) }; const N = 10; const ms = { on: [], off: [], previous: [] }; const S = 's-ov';
  const cfg = path.join(sides.off.dir, '.ukit/storage/config.json'); const c = readJson(cfg); c.observability = { ...(c.observability || {}), stage: 'off' }; fs.writeFileSync(cfg, JSON.stringify(c, null, 2));
  for (const p of Object.values(sides)) start(p, S); const keys = Object.keys(sides); const load = os.loadavg()[0];
  for (let i = 0; i < N; i++) for (const k of i % 2 ? [...keys].reverse() : keys) { const p = sides[k]; const t0 = process.hrtime.bigint(); hook(p.w, p.dir, 'PreToolUse', 'Read', { session_id: S, tool_use_id: `r${i}`, tool_input: { file_path: path.join(p.dir, 'a.js') } }); ms[k].push(Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10); }
  const bytes = (d) => walk(d).reduce((s, f) => s + fs.statSync(f).size, 0); const res = {};
  for (const k of keys) { const p = sides[k]; ukit(p.w, p.dir, ['telemetry', 'collect']); res[k] = { version: globalVersion(p.w), ms: ms[k], median: median(ms[k]), min: Math.min(...ms[k]), max: Math.max(...ms[k]), logBytes: bytes(path.join(p.dir, '.ukit/storage/cache/hook-latency')), storeBytes: bytes(path.join(p.dir, '.ukit/storage/observability')) }; }
  return { workload: `${N} identical PreToolUse(Read) deliveries per side, interleaved, same host`, load: [load, os.loadavg()[0]], cpus: os.cpus().length, sides: res };
}
function compat() {
  // the published 5.2.83 and the candidate: same deliveries, same store, same questions
  const S = 's-compat'; const sides = { previous: install('compat-prev', W[LATEST]), candidate: install('compat-cand') }; const o = { sides: {} };
  const keysOf = (x) => (x && typeof x === 'object' ? Object.keys(x).sort() : null); const digits = (t) => t.replace(/\d+(\.\d+)?/g, 'N');
  for (const [k, p] of Object.entries(sides)) {
    start(p, S); setPlan(p, S, PLAN); agent(p, S, 'tu-goal', 'PreToolUse', 'check'); bg(p, S, 'bg-1'); for (let i = 0; i < 3; i++) notice(p, S, 'bg-1', 'failed', 1); agent(p, S, 'tu-goal', 'PostToolUse', 'check'); ukit(p.w, p.dir, ['telemetry', 'collect']);
    const t = json(ukit(p.w, p.dir, ['telemetry', 'timeline', '--session', S, '--json']).stdout); const u = json(ukit(p.w, p.dir, ['telemetry', 'usage', '--json']).stdout); const row = jsonl(path.join(p.dir, '.ukit/storage/cache/hook-latency', `${S}.jsonl`));
    o.sides[k] = { version: globalVersion(p.w), jobEvents: events(p, /job/).map((e) => [e.kind, e.data?.status ?? null]), eventKinds: events(p, /./).map((e) => e.kind), timelineKeys: keysOf(t), traceKeys: keysOf(t?.traces?.[0]), usageKeys: keysOf(u), usageVerdict: u?.verdict ?? null, rowKeys: [...new Set(row.flatMap((r) => Object.keys(r)))].sort(), digestSections: ukit(p.w, p.dir, ['telemetry', 'digest']).out.split('\n').filter((l) => /^#/.test(l)) };
  }
  // one store, exported by both versions from the same project directory into two empty homes
  const store = sides.previous; o.sameStore = {};
  for (const [k, w0] of [['previous', W[LATEST]], ['candidate', CW]]) {
    const home = path.join(BASE, `compat-home-${k}`); fs.mkdirSync(path.join(home, 'Documents'), { recursive: true }); const r = sh('ukit', ['telemetry', 'export-support'], { cwd: store.dir, env: envFor(w0, { HOME: home, USERPROFILE: home }) });
    const files = walk(path.join(home, 'Documents')); const find = (n) => files.find((f) => path.basename(f) === n); const m = readJson(find('manifest.json') || ''); const recs = find('records.jsonl') ? jsonl(find('records.jsonl')) : [];
    o.sameStore[k] = { command: 'ukit telemetry export-support', mode: 'live-cli', exit: r.exit, ms: r.ms, files: files.map((f) => path.basename(f).replace(/digest-.*/, 'digest-*')).sort(), manifestKeys: keysOf(m), schema: m?.schema_version ?? m?.format ?? null, records: recs.length, events: Object.fromEntries([...new Set(recs.map((x) => x.semantic_name))].map((e) => [e, recs.filter((x) => (x.semantic_name) === e).length])), recordKeys: [...new Set(recs.flatMap((x) => Object.keys(x)))].sort(), sample: recs.slice(0, 2).map((x) => digits(cap(JSON.stringify(x), 500))), validates: sh('ukit', ['telemetry', 'import', path.dirname(find('manifest.json') || home)], { cwd: store.dir, env: envFor(CW, { HOME: home, USERPROFILE: home }) }).exit };
  }
  // STOP, guard, resume: the same three operations on both sides, interleaved
  const ms = { previous: [], candidate: [] }; const seen = { previous: [], candidate: [] }; const N = 5;
  for (let i = 0; i < N; i++) for (const k of i % 2 ? ['candidate', 'previous'] : ['previous', 'candidate']) { const p = sides[k]; const t0 = Date.now(); prompt(p.w, p.dir, S, `STOP. dừng lại ngay (${i})`); const g = mis(p, S, 'guard', 'npm publish'); const v = view(p, S)?.nextStep?.kind; prompt(p.w, p.dir, S, `tiếp tục làm milestone M1 (${i})`); const after = view(p, S)?.nextStep?.kind; ms[k].push(Date.now() - t0); seen[k].push([v, g.exit, after]); }
  o.stopResume = { workload: `${N} cycles per side of owner STOP, guard, plan read, owner resume, plan read; interleaved, same host`, ms, seen, median: { previous: median(ms.previous), candidate: median(ms.candidate) }, range: Object.fromEntries(Object.entries(ms).map(([k, a]) => [k, [Math.min(...a), Math.max(...a)]])) }; return o;
}
function diagnosis() {
  const S = 's-diag'; const res = {}; const asks = [['mission', 'status'], ['mission', 'job', 'status'], ['mission', 'plan', 'show'], ['telemetry', 'timeline', '--session', S], ['telemetry', 'digest'], ['status']];
  for (const [k, w] of [[V4, W[V4]], [LATEST, W[LATEST]], ['candidate', CW]]) {
    const p = install('diag', w); start(p, S); const seed = [setPlan(p, S, PLAN)]; agent(p, S, 'tu-lost', 'PreToolUse', 'review never returned'); bg(p, S, 'bg-lost', 'node build.js'); seed.push(mis(p, S, 'plan', 'job', 'start', 'j1', 'test', '--host-id', 'host-99', '--deadline-min', '0.001')); wait(1300);
    const rounds = [0, 1, 2].map(() => asks.map((a) => cli(p, a, 1800))); res[k] = { version: globalVersion(w), seed, answers: rounds[0], ms: rounds.map((r) => r.map((x) => x.ms)) };
  }
  return { task: 'a review and a background build started and never returned; a planned test job passed its deadline', question: 'which operation is stalled, on which host id, and what is the next action', asks: asks.map((a) => a.join(' ')), sides: res };
}
function live() {
  const e = process.env; const auth = Object.fromEntries(['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => e[k]).map((k) => [k, e[k]])); if (!Object.keys(auth).length) return { skipped: 'no provider variables in the environment' };
  const p = install('live'); fs.mkdirSync(path.join(p.w.home, 'Documents'), { recursive: true }); fs.writeFileSync(path.join(p.dir, 'slow.js'), "setTimeout(()=>{console.log('totals differ');process.exit(3)},6000);\n"); const turns = []; let sid = null;
  const turn = (text, maxTurns) => { const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(maxTurns), '--permission-mode', 'bypassPermissions', '--model', 'haiku', ...(sid ? ['--resume', sid] : []), text]; const r = sh('claude', a, { cwd: p.dir, env: envFor(p.w, auth), timeout: 420000 }); const ev = r.stdout.split('\n').map(json).filter(Boolean); const init = ev.find((x) => x.type === 'system' && x.subtype === 'init'); const res = ev.find((x) => x.type === 'result'); sid = init?.session_id || sid;
    const tools = ev.filter((x) => x.type === 'assistant').flatMap((x) => (x.message?.content || []).filter((c) => c.type === 'tool_use').map((c) => ({ id: c.id, name: c.name, input: cap(JSON.stringify(c.input), 300) }))); turns.push({ command: `claude ${a.slice(0, -1).filter((x) => x !== sid).join(' ')} <prompt>`, prompt: text, mode: 'live-host', exit: r.exit, ms: r.ms, session: sid, hostVersion: init?.claude_code_version ?? null, model: init?.model ?? null, tools, result: cap(res?.result, 500), usage: res?.usage && { input: res.usage.input_tokens, output: res.usage.output_tokens, cacheRead: res.usage.cache_read_input_tokens, cacheCreation: res.usage.cache_creation_input_tokens }, stderr: res ? '' : cap(r.out, 400) }); };
  const look = () => ({ view: view(p, sid), jobs: mis(p, sid, 'job', 'status'), timeline: timeline(p, sid), events: events(p, /job|dispatch|goal|stop/), support: support(p, sid) });
  turn('Find out why the totals check fails. First use the Agent tool once with subagent_type "Explore" to list the .js files here. After it returns, start `node slow.js` with the Bash tool and run_in_background set to true. Then wait for the background command to finish and tell me its output and exit code in one line. Do not edit files.', 16); const o = { firstLook: look() };
  turn('Which background command ran, and how did it end? One line, no tools.', 3); turn('STOP. dừng lại ngay, đừng làm gì thêm', 3); o.afterStop = look(); o.guard = mis(p, sid, 'guard', 'npm publish'); ukit(p.w, p.dir, ['telemetry', 'collect']); o.usage = json(ukit(p.w, p.dir, ['telemetry', 'usage', '--json']).stdout); o.export = cli(p, ['telemetry', 'export-support'], 800); o.metrics = mis(p, sid, 'metrics', '--json'); o.turns = turns; return o;
}

// ---------------------------------------------------------------- main
try {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).stdout.trim(); const boot = mkWorld(BASE, 'boot'); const packs = path.join(BASE, 'packs'); fs.mkdirSync(packs);
  const src = path.join(BASE, 'src'); fs.mkdirSync(src); spawnSync('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', src], { timeout: 120_000, cwd: REPO });
  const info = JSON.parse(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: src, env: envFor(boot) }).stdout)[0]; TGZ.cand = path.join(packs, info.filename.replace('@', '').replace('/', '-'));
  const put = (name, tgz) => { const w = mkWorld(BASE, name); const r = sh('npm', ['install', '-g', tgz], { env: envFor(w) }); if (r.exit !== 0) throw new Error(`npm install ${name}: ${cap(r.out, 400)}`); return w; };
  CW = put('cand', TGZ.cand); const need = ONLY.some((k) => ['overhead', 'compat', 'diagnosis'].includes(k)); rec.predecessors = [];
  for (const v of need ? [V4, LATEST] : []) { sh('npm', ['pack', `${PKG}@${v}`, '--pack-destination', packs, '--silent'], { cwd: packs, env: envFor(boot) }); const f = path.join(packs, `ngockhoale-ukit-${v}.tgz`); W[v] = put(`v${v}`, f); if (v === V4) W[v].session = 'codex'; rec.predecessors.push({ version: v, integrity: sriOf(fs.readFileSync(f)) }); }
  rec.candidate = { version: info.version, commit, integrity: sriOf(fs.readFileSync(TGZ.cand)), files: info.files.length, installedVersion: globalVersion(CW) }; rec.host = { os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version };
  rec.modes = { 'live-cli': 'installed CLI and jobs as real processes', replay: 'host payload piped to the installed hook commands (prompt, notice, Agent/Bash callbacks in every scenario except live)', 'live-host': 'a real claude -p session' };
  rec.boundaries = { platform: `${process.platform}-${process.arch} only`, hosts: 'Claude Code payloads and one live Claude Code session; Codex and omp sessions are not part of this run', configuration: 'shipped defaults; recording off only in overhead.off' };
  const all = { trace, waits, review, devOnly, stop, replay, noData, privacy, sink, overhead, compat, diagnosis, live };
  for (const k of ONLY) { say(k); try { rec.scenarios[k] = await all[k](); } catch (e) { rec.scenarios[k] = { harnessError: String(e?.stack || e).slice(0, 800) }; say(`${k} harness error: ${e.message}`); } }
} finally {
  for (const p of pids) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
  rec.finishedAt = new Date().toISOString(); let text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>');
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) if (process.env[k]) text = text.split(process.env[k]).join(`<${k}>`);
  const red = redactEvidence(text); if (OUT) fs.writeFileSync(OUT, `${typeof red === 'string' ? red : JSON.stringify(red, null, 1)}\n`); else console.log(red);
  if (!argv.includes('--keep')) fs.rmSync(BASE, { recursive: true, force: true }); else say(`kept ${BASE}`);
}
