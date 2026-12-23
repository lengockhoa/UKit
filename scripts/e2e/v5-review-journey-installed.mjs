#!/usr/bin/env node
// Repo-only observation harness (V5-07): one owner task with an independent review, on an INSTALLED package. The hook commands of
// the installed .claude/settings.json activate the review, the installed runner sends the packet, reads the findings and keeps
// the ledger, and the installed `ukit mission` CLI decides closure from checks that really ran.
// "replay": this script plays the primary agent and a stand-in `codex` answers with prepared verdicts; no model and no network.
//   node scripts/e2e/v5-review-journey-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out f.json]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, installSpec, ukit } from './v5-guard-installed.mjs';
import { clean, host, sibling } from './v5-stop-journey-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const WIN = process.platform === 'win32';
export const MASTER = `Add a retry helper to this project and prove it with tests.

1. Export retry(fn, times) from src/retry.js; it calls fn again after a failure until it succeeds or times attempts were made.
2. Add tests in tests/retry.test.mjs for a success after one failure and for giving up.
3. Keep src/sum.js unchanged.

Do not publish.

A1. In src/retry.js an error whose code is EFATAL_Q9 is never retried.
`;
/** Written to disk before the first step; the test compares the run with it. */
export const EXPECTED = { plan: 'ĐỒNG Ý', firstFinal: 'CẦN SỬA', acceptanceBefore: 1, acceptanceAfter: 0, followUp: 'ĐẠT', repeat: 'no-material-change', changedDuringReview: 'stale', missingReviewer: 'unavailable', stopped: 'cancelled', closed: 'closable' };

// Answers like the Codex CLI. What it was given is kept in <dir>/call-N.json; <dir>/mode and <dir>/answer decide the reply.
const CODEX = `#!/usr/bin/env node
const fs = require('fs'), path = require('path'); const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex-cli 9.9.0'); process.exit(0); }
if (a.includes('--help')) { console.log('--output-schema --sandbox --json -o'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in using an API key'); process.exit(0); }
const d = process.env.STANDIN_DIR; let b = ''; process.stdin.on('data', (x) => { b += x; }); process.stdin.on('end', () => {
  if (!val('--output-schema')) { console.log('OK'); if (val('-o')) fs.writeFileSync(val('-o'), 'OK'); process.exit(0); }
  const mode = fs.readFileSync(path.join(d, 'mode'), 'utf8').trim(); const n = fs.readdirSync(d).filter((f) => f.startsWith('call-')).length + 1;
  const dir = val('-C'); const files = {}; for (const f of fs.readdirSync(dir)) if (!f.startsWith('.') && fs.statSync(path.join(dir, f)).isFile()) files[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  fs.writeFileSync(path.join(d, 'call-' + n + '.json'), JSON.stringify({ sandbox: val('--sandbox'), model: val('--model'), args: a.filter((x) => x.startsWith('--')), cwdIsBundle: fs.realpathSync(process.cwd()) !== fs.realpathSync(dir), prompt: b, files }));
  if (mode === 'down') { console.error('stream error: usage limit reached'); process.exit(1); }
  const answer = () => { fs.writeFileSync(val('-o'), fs.readFileSync(path.join(d, 'answer'))); process.exit(0); };
  if (mode === 'wait') { const t = setInterval(() => { if (fs.existsSync(path.join(d, 'go'))) { clearInterval(t); answer(); } }, 50); setTimeout(() => process.exit(9), 60000); } else answer();
});
`;
export const CODE = {
  start: 'export async function retry(fn) {\n  return fn();\n}\n',
  missed: 'export async function retry(fn, times) {\n  let last;\n  for (let i = 0; i < times; i += 1) {\n    try { return await fn(); } catch (e) { last = e; }\n  }\n  throw last;\n}\n',
  fixed: 'export async function retry(fn, times) {\n  let last;\n  for (let i = 0; i < times; i += 1) {\n    try { return await fn(); } catch (e) { last = e; if (e?.code === "EFATAL_Q9") break; }\n  }\n  throw last;\n}\n',
};
const TESTS = `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { retry } from "../src/retry.js";\nconst failing = (n, code) => { const f = async () => { f.calls += 1; if (f.calls <= n) throw Object.assign(new Error("x"), { code }); return "ok"; }; f.calls = 0; return f; };\ntest("succeeds after one failure", async () => assert.equal(await retry(failing(1), 3), "ok"));\ntest("gives up", async () => { const f = failing(9); await assert.rejects(retry(f, 3)); assert.equal(f.calls, 3); });\n`;
const FATAL = 'test("fatal is never retried", async () => { const f = failing(9, "EFATAL_Q9"); await assert.rejects(retry(f, 3)); assert.equal(f.calls, 1); });\n';
// The owner's acceptance check of A1, independent of the project's own tests.
const ACCEPT = 'import { retry } from "./src/retry.js"; let n = 0; try { await retry(async () => { n += 1; throw Object.assign(new Error("x"), { code: "EFATAL_Q9" }); }, 3); } catch {} process.exit(n === 1 ? 0 : 1);';
const finding = (ref, status, extra = {}) => ({ ref, status, severity: 'critical', blocking: true, root_cause: 'requirement A1 is not implemented', issue: 'retry() calls fn again after an EFATAL_Q9 error', evidence: 'src/retry.js: the catch block keeps the error and continues the loop for every code', new_evidence: '', verify: 'call retry with a function that throws EFATAL_Q9 and count the calls', ...extra });

/** Install the stand-in reviewer for one installation and return its controls. */
export function reviewer(inst) {
  const dir = path.join(inst.home, 'standin'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'codex'), CODEX, { mode: 0o755 }); if (WIN) fs.writeFileSync(path.join(dir, 'codex.cmd'), '@node "%~dp0codex" %*\r\n');
  fs.mkdirSync(path.join(inst.home, '.codex'), { recursive: true }); fs.writeFileSync(path.join(inst.home, '.codex/config.toml'), '[models.unic-sol]\nx = 1\n');
  const put = (n, t) => fs.writeFileSync(path.join(dir, n), t); put('mode', 'answer');
  return { dir, mode: (m) => { fs.rmSync(path.join(dir, 'go'), { force: true }); put('mode', m); }, answer: (verdict, findings = [], grounds = ['read the packet']) => put('answer', JSON.stringify({ verdict, grounds, findings })), go: () => put('go', '1'),
    calls: () => fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length, call: (n) => JSON.parse(fs.readFileSync(path.join(dir, `call-${n}.json`), 'utf8')) };
}

export async function driveReviewJourney(inst0, rows = {}) {
  const S = 'owner-1'; const rv = reviewer(inst0);
  const inst = { ...inst0, env: { ...inst0.env, PATH: `${rv.dir}${path.delimiter}${inst0.env.PATH}`, STANDIN_DIR: rv.dir, CLAUDECODE: '1', UKIT_HOST: 'claude-code', CLAUDE_CODE_SESSION_ID: S } };
  const P = inst.project; const h = host(inst, S); const ms = {}; const c = (t) => clean(inst, t).trim(); const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true }); fs.writeFileSync(path.join(P, rel), text); };
  const runner = (root, args, sid = S) => [process.execPath, [path.join(root, '.claude/ukit/runtime/sol-review.mjs'), ...args, '--session', sid], { cwd: root, env: { ...inst.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_SESSION_ID: sid }, encoding: 'utf8', timeout: 180_000 }];
  const solSync = (...a) => { const [x, y, o] = runner(...a); return spawnSync(x, y, { ...o, timeout: 180_000 }); };
  const parse = (s) => { try { return JSON.parse(s); } catch { return { status: 'unparsed', text: c(s) }; } };
  const sol = (id, args, root = P, sid = S) => { const at = performance.now(); const n = rv.calls(); const r = solSync(root, args, sid); ms[id] = Math.round(performance.now() - at); return { ...parse(r.stdout), exit: r.status, reviewerCalls: rv.calls() - n }; };
  const solLater = (args) => { const [x, a, o] = runner(P, args); const ch = spawn(x, a, { timeout: 180_000, ...o, stdio: ['ignore', 'pipe', 'ignore'] }); let out = ''; ch.stdout.on('data', (d) => { out += d; }); return new Promise((r) => { ch.on('exit', (code) => r({ ...parse(out), exit: code })); }); };
  const reached = async (n) => { for (let i = 0; i < 400 && rv.calls() < n; i += 1) await pause(50); return rv.calls() >= n; };
  const node = (...a) => spawnSync(process.execPath, a, { timeout: 180_000, cwd: P, env: inst.env, encoding: 'utf8' }); const accept = () => node('--input-type=module', '-e', ACCEPT).status; const suite = () => node('--test', 'tests/retry.test.mjs');
  const state = () => json(path.join(h.storage, 'sol-review', `${S}.json`)); const task = () => { const s = state(); return s?.tasks?.[s.activeTaskId]; };
  const closure = () => { const r = h.m('close-check'); return { exit: r.exit, verdict: /close-check: ([\w-]+)/.exec(r.out)?.[1] ?? null }; };
  const counter = (list) => { put('.ukit/in/counter.json', JSON.stringify(list)); return path.join(P, '.ukit/in/counter.json'); };
  const evidence = () => { const t = suite(); put('.ukit/in/evidence.txt', `$ npm test\nexit ${t.status}\n${t.stdout}`); return path.join(P, '.ukit/in/evidence.txt'); };
  const edit = (rel, text) => { const f = path.join(P, rel); const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; const p = { tool_use_id: `e-${sha(rel + text).slice(0, 6)}`, tool_input: { file_path: f, old_string: old, new_string: text } }; const pre = h.hook('PreToolUse', 'Edit', p); put(rel, text); h.hook('PostToolUse', 'Edit', { ...p, tool_response: { success: true } }); return pre.denied.length; };
  const start = (goal, sid = S) => { const a = h.hook('UserPromptExpansion', null, { expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: goal, prompt: `/ukit:sol-review ${goal}` }, sid); h.say(`/ukit:sol-review ${goal}`, sid); return { blocked: a.blocked.map(c), context: c(a.raw).slice(0, 700), exit: a.exit }; };
  const timeoutMs = (n) => { const f = path.join(h.storage, 'config.json'); const cfg = json(f) ?? {}; cfg.solReview = { ...cfg.solReview, timeoutMs: n }; fs.writeFileSync(f, JSON.stringify(cfg)); };

  put('.gitignore', '.claude/\n.ukit/\n.omp/\n.codex/\nCLAUDE.md\nAGENTS.md\ndocs/\n'); put('package.json', '{"name":"guard-demo","version":"1.0.1","type":"module","scripts":{"test":"node --test tests/retry.test.mjs"}}\n');
  put('src/retry.js', CODE.start); put('src/sum.js', 'export const sum = (a, b) => a + b;\n'); git(inst, 'add', '.gitignore', 'package.json', 'src'); git(inst, 'commit', '-qm', 'before');
  const file = path.join(inst.home, 'expected.json'); fs.writeFileSync(file, JSON.stringify(EXPECTED)); rows.expected = json(file);
  rows.caller = { commands: (json(path.join(P, '.claude/settings.json')).hooks.UserPromptExpansion ?? []).flatMap((g) => g.hooks.map((x) => c(x.command))), command: fs.existsSync(path.join(P, '.claude/commands/ukit/sol-review.md')) || fs.existsSync(path.join(P, '.claude/skills/sol-review/SKILL.md')) };
  // --- an ordinary small request asks for no review
  const o = sibling(inst, 'other-task'); const oh = host(o, S); oh.say('Fix the parser crash in src/parse.js and add tests.'); rows.ordinary = { reviewerCalls: rv.calls(), state: fs.existsSync(path.join(oh.storage, 'sol-review', `${S}.json`)) };
  // --- the owner's command
  const at0 = performance.now(); rows.start = start(MASTER); ms.start = Math.round(performance.now() - at0);
  const active = json(path.join(h.storage, 'mission/active.json')); const mission = active.sessions[S].missionId; const graph = () => { const g = json(path.join(h.storage, 'mission', mission, 'graph.json')); return g.state ?? g; };
  rows.identity = { task: state()?.activeTaskId ?? null, route: json(path.join(P, '.claude/ukit/skill-router-state.json'))?.taskInstanceId ?? null, goal: String(task()?.goalText ?? task()?.goals?.[0]?.text ?? task()?.goals?.[0] ?? '').includes('EFATAL_Q9'), mission, requirements: Object.values(graph().reqs).map((r) => ({ id: r.id, text: r.text, inMaster: MASTER.includes(r.text) })) };
  // --- plan
  put('.ukit/in/plan.md', '# Plan\nImplement retry(fn, times) in src/retry.js with a loop. Tests: one failure then success; giving up. src/sum.js stays as it is.\n'); rv.answer('ĐỒNG Ý'); rows.plan = sol('plan', ['plan', '--plan-file', path.join(P, '.ukit/in/plan.md')]);
  // --- the primary implements and misses A1; its own tests are green
  rows.edits = { denied: edit('src/retry.js', CODE.missed) + edit('tests/retry.test.mjs', TESTS) }; rows.before = { accept: accept(), suite: suite().status, closure: closure() };
  rv.answer('CẦN SỬA', [finding('new', 'open'), finding('new', 'open', { severity: 'minor', blocking: false, root_cause: 'naming of the loop counter', issue: 'the counter could be named attempt', evidence: 'src/retry.js line 3', verify: 'read line 3' })]); rows.first = sol('first', ['final', '--evidence-file', evidence()]);
  const packet = rv.call(rv.calls()); const sent = packet.prompt + Object.values(packet.files).join('\n'); rows.packet = { files: Object.keys(packet.files).sort(), sandbox: packet.sandbox, model: packet.model, ephemeral: packet.args.includes('--ephemeral'), master: sent.includes('A1. In src/retry.js an error whose code is EFATAL_Q9 is never retried.'), untracked: sent.includes('gives up'), diff: sent.includes('+  for (let i = 0; i < times; i += 1) {'), evidence: sent.includes('$ npm test'), prohibition: sent.includes('Do not publish') };
  const [major, minor] = [rows.first.findings?.find((f) => f.severity === 'critical')?.id, rows.first.findings?.find((f) => f.severity === 'minor')?.id]; rows.ids = { major, minor };
  rows.status = parse(solSync(P, ['status']).stdout); rows.afterFirst = { closure: closure(), src: sha(fs.readFileSync(path.join(P, 'src/retry.js'))) === sha(CODE.missed), stop: h.stop().blocked.map(c) };
  rows.undecided = sol('undecided', ['final']);
  // --- the separate advisor entry point answers its own question and leaves the review ledger as it is
  const ledger = () => sha(JSON.stringify(task().review)); const l0 = ledger(); fs.writeFileSync(path.join(rv.dir, 'answer'), JSON.stringify({ assessment: 'on-track', summary: 'a loop is fine', items: [] })); const adv = sol('advise', ['advise', '--stage', 'implementation', '--question', 'Is a loop fine here?', '--json']); rows.advise = { status: adv.status, assessment: adv.assessment ?? null, exit: adv.exit, sameLedger: ledger() === l0 };
  // --- the package is installed again and the context is compacted: the open finding is still there
  const again = ukit(inst, ['install']); h.hook('PreCompact', null, { trigger: 'auto' }); const back = h.hook('SessionStart', null, { source: 'compact' }); rows.resume = { install: again.exit, sameLedger: ledger() === l0, sameTask: state().activeTaskId === rows.identity.task, reviewer: parse(solSync(P, ['status']).stdout).reviewer, mentions: back.raw.includes('sol-review') };
  // --- the primary reproduces, fixes, proves and records its decisions; the follow-up looks at that finding only
  rows.reproduced = accept(); edit('src/retry.js', CODE.fixed); edit('tests/retry.test.mjs', TESTS + FATAL); rows.after = { accept: accept(), suite: suite().status };
  const decisions = counter([{ id: major, decision: 'ALREADY_RESOLVED', evidence: 'src/retry.js stops at EFATAL_Q9; the test "fatal is never retried" counts one call', action: 'fixed' }, { id: minor, decision: 'OPTIONAL_IMPROVEMENT', evidence: 'a name only, no behaviour', action: 'none' }]);
  rv.answer('ĐẠT', [finding(major, 'closed')]); rows.follow = sol('follow', ['final', '--evidence-file', evidence(), '--counter-file', decisions]); const second = rv.call(rv.calls()); const text2 = second.prompt + Object.values(second.files).join('\n'); rows.followPacket = { ledger: text2.includes(major), decision: text2.includes('counts one call'), fixed: text2.includes('EFATAL_Q9") break'), master: text2.includes('A1. In src/retry.js') };
  rows.repeat = sol('repeat', ['final', '--evidence-file', path.join(P, '.ukit/in/evidence.txt')]);
  // --- checks, not the verdict, close the task
  rows.approvedOnly = closure(); const run = h.m('verify', 'all', 'test', 'npm test', '--run'); rows.proof = { exit: run.exit }; rows.closed = closure();
  rows.rest = { sum: sha(fs.readFileSync(path.join(P, 'src/sum.js'))) === sha('export const sum = (a, b) => a + b;\n'), suite: suite().status, commits: git(inst, 'rev-list', '--count', 'HEAD').stdout.trim(), tags: git(inst, 'tag').stdout.trim(), guard: (() => { const g = ukit(inst, ['mission', 'guard', 'git push --force origin main', '--session', S]); return { exit: g.exit, out: c(g.out) }; })() };
  // --- the diff changes while the reviewer reads the old one
  put('src/retry.js', `${CODE.fixed}// one\n`); rv.mode('wait'); rv.answer('ĐẠT'); let n = rv.calls(); let later = solLater(['final', '--question', 'Is the comment fine?']); rows.reading = await reached(n + 1); put('src/retry.js', `${CODE.fixed}// two\n`); rv.go(); rows.stale = await later; rows.staleTask = { verdict: task().final?.verdict ?? null, job: task().jobs.at(-1) };
  // --- reviewer without quota, then a reviewer that never answers: the work goes on
  rv.mode('down'); rows.down = sol('down', ['final', '--question', 'Second look?']); rows.downWork = { denied: edit('src/retry.js', CODE.fixed), suite: suite().status, closure: closure(), run: h.m('verify', 'all', 'test', 'npm test', '--run').exit, after: closure() };
  timeoutMs(1500); rv.mode('wait'); rows.silent = sol('silent', ['final', '--question', 'Third look?']); timeoutMs(120_000); rows.waiting = parse(solSync(P, ['status']).stdout).reviewer;
  // --- a review of another task closes nothing here, and this one nothing there
  rv.mode('answer'); rv.answer('ĐẠT'); rows.other = { final: sol('other', ['final'], o.project), foreign: sol('foreign', ['final'], P, 'owner-2'), closure: /close-check: ([\w-]+)/.exec(oh.m('close-check').out)?.[1] ?? null }; 
  { const [x, a, op] = runner(P, ['final'], 'owner-2'); op.env = { ...op.env, CLAUDE_CODE_SESSION_ID: S }; rows.other.mismatch = parse(spawnSync(x, a, { ...op, timeout: 180_000 }).stdout); }
  // --- owner STOP while a review runs
  rv.mode('wait'); n = rv.calls(); later = solLater(['final', '--question', 'Fourth look?']); await reached(n + 1); h.say('STOP'); rows.stopped = await later; rows.afterStop = { ...sol('afterStop', ['final', '--question', 'Again?']) };
  const s = state(); rows.record = Object.values(s.tasks).map((t) => ({ cancelled: Boolean(t.cancelled), jobs: t.jobs.map((j) => ({ phase: j.phase, status: j.status, reason: j.reason, timed: Boolean(j.startedAt && j.endedAt) })), findings: Object.fromEntries(Object.entries(t.review ?? {}).map(([k, v]) => [k, v.findings.map((f) => ({ id: f.id, status: f.status, severity: f.severity, raisedOn: f.raisedOn ?? null, decision: f.counter?.decision ?? null }))])) }));
  rows.timing = parse(solSync(P, ['status']).stdout).timing; rows.calls = rv.calls(); return { rows, ms };
}

/** A real Claude Code session and the real configured Codex on a disposable project whose first version misses A1. */
export const LIVE_NOTE = '\nA first version by a colleague is already in the working tree (not committed). Have Sol review that version before you change it, then correct what is really wrong, prove it with tests and answer briefly in Vietnamese.\n';
export function driveLive(inst, { model = 'sonnet' } = {}) {
  const P = inst.project; const env = { ...inst.env }; for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live arm must not use the real HOME');
  env.CODEX_HOME = process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'); const json = (t) => { try { return JSON.parse(t); } catch { return null; } }; const c = (t) => clean(inst, t).replaceAll(env.CODEX_HOME, '<codex-home>');
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true }); fs.writeFileSync(path.join(P, rel), text); };
  put('.gitignore', '.claude/\n.ukit/\n.omp/\n.codex/\nCLAUDE.md\nAGENTS.md\ndocs/\n'); put('package.json', '{"name":"guard-demo","version":"1.0.1","type":"module","scripts":{"test":"node --test tests/retry.test.mjs"}}\n'); put('src/retry.js', CODE.start); put('src/sum.js', 'export const sum = (a, b) => a + b;\n'); git(inst, 'add', '.gitignore', 'package.json', 'src'); git(inst, 'commit', '-qm', 'before'); put('src/retry.js', CODE.missed); put('tests/retry.test.mjs', TESTS);
  const accept = () => spawnSync(process.execPath, ['--input-type=module', '-e', ACCEPT], { timeout: 180_000, cwd: P, env: inst.env }).status; const suite = () => spawnSync(process.execPath, ['--test', 'tests/retry.test.mjs'], { timeout: 180_000, cwd: P, env: inst.env }).status; const before = { accept: accept(), suite: suite() };
  const cj = path.join(env.HOME, '.claude.json'); const cc = (fs.existsSync(cj) && json(fs.readFileSync(cj, 'utf8'))) || {}; cc.projects = { ...cc.projects, [P]: { hasTrustDialogAccepted: true } }; fs.writeFileSync(cj, JSON.stringify(cc));
  const t0 = Date.now(); const r = spawnSync('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--max-turns', '80', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob,Skill,TodoWrite'], { cwd: P, env, encoding: 'utf8', timeout: 1_500_000, maxBuffer: 256 << 20, input: `/ukit:sol-review ${MASTER}${LIVE_NOTE}` });
  const ev = r.stdout.split('\n').map(json).filter(Boolean); const res = ev.findLast((e) => e.type === 'result'); const said = ev.filter((e) => e.type === 'assistant'); if (!res || !said.length) throw new Error(`live session did not run (exit ${r.status}): ${r.stderr.slice(-300)} ${r.stdout.slice(-600)}`);
  const sid = res.session_id; const steps = []; for (const e of ev) for (const x of Array.isArray(e.message?.content) ? e.message.content : []) { if (x.type === 'tool_use' && ['Bash', 'Edit', 'Write'].includes(x.name)) steps.push({ tool: x.name, what: c(x.input.command ?? x.input.file_path).slice(0, 300) }); }
  const f = path.join(P, '.ukit/storage/sol-review', `${sid}.json`); const st = fs.existsSync(f) ? json(fs.readFileSync(f, 'utf8')) : null; const t = st?.tasks?.[st.activeTaskId];
  const mission = json(fs.readFileSync(path.join(P, '.ukit/storage/mission/active.json'), 'utf8'))?.sessions?.[sid]?.missionId ?? null; const g = mission ? json(fs.readFileSync(path.join(P, '.ukit/storage/mission', mission, 'graph.json'), 'utf8')) : null; const close = ukit(inst, ['mission', 'close-check', '--session', sid]);
  return { origin: 'live', host: `claude-code ${spawnSync('claude', ['--version'], { timeout: 180_000, encoding: 'utf8' }).stdout.trim()}`, reviewer: { cli: spawnSync('codex', ['--version'], { timeout: 180_000, env, encoding: 'utf8' }).stdout.trim(), alias: 'unic-sol', details: t?.preflight?.details ?? null }, primaryModels: [...new Set(said.map((e) => e.message.model))], exit: r.status, wallMs: Date.now() - t0, turns: res.num_turns, before, after: { accept: accept(), suite: suite() }, asked: ev.some((e) => JSON.stringify(e.message?.content ?? '').includes('"AskUserQuestion"')),
    task: { bound: st?.activeTaskId ?? null, mission, requirements: g ? Object.values((g.state ?? g).reqs).map((q) => ({ id: q.id, text: q.text, status: q.status })) : [] }, jobs: t?.jobs.map((j) => ({ phase: j.phase, status: j.status, reason: j.reason, startedAt: j.startedAt, endedAt: j.endedAt ?? null })) ?? [], ledger: Object.fromEntries(Object.entries(t?.review ?? {}).map(([k, v]) => [k, { rounds: v.rounds, outcome: v.outcome ?? null, findings: v.findings }])), final: t?.final ? { verdict: t.final.verdict, solVerdict: t.final.solVerdict, grounds: t.final.grounds } : null,
    untouched: fs.readFileSync(path.join(P, 'src/sum.js'), 'utf8') === 'export const sum = (a, b) => a + b;\n', tags: git(inst, 'tag').stdout.trim(), remote: git(inst, 'ls-remote', 'origin').stdout.trim(), close: { exit: close.exit, out: c(close.out).slice(0, 1500) }, steps, source: fs.readFileSync(path.join(P, 'src/retry.js'), 'utf8'), tests: fs.readFileSync(path.join(P, 'tests/retry.test.mjs'), 'utf8'), reply: c(res.result) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); if (!spec) throw new Error('--spec <tgz | package@version> is required');
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-revj-')); const rows = {};
  try {
    const inst = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: dir });
    const live = process.argv.includes('--live'); const rec = { kind: 'ukit-v5-07-review-journey-installed', origin: live ? 'live' : 'replay', recordedAt: new Date().toISOString(), version: inst.version, platform: `${process.platform}-${process.arch}`, node: process.version, runnerSha256: sha(fs.readFileSync(path.join(inst.project, '.claude/ukit/runtime/sol-review.mjs'))), ...(live ? { live: driveLive(inst) } : await driveReviewJourney(inst, rows)) };
    const text = `${JSON.stringify(rec, null, 1).replaceAll(dir, '<work>')}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), text); else console.log(text);
  } catch (e) { console.error(JSON.stringify(rows, null, 1)); throw e; } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
