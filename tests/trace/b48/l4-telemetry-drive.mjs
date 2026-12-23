// The committed capture of the installed lifecycle-diagnosis journey, the expectations written before its first run, and one
// live drive of this tree's own bin/ukit and installed hooks that reproduces the same properties on real files and processes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists, hook, killTree, mission, mkProject, mkWorld, planOf, prompt, readJson, readText, spawnJob, ukit, walk, alive } from '../../../scripts/e2e/lib/update-world.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
const ev = (n) => readJson(path.join(REPO, 'docs/release/evidence', n));
export const CAP = ev('v5-b48-l4-telemetry-journey.json');
/** The same journey on the package made after the corrective changes the first run led to. */
export const R2 = ev('v5-b48-l4-telemetry-journey-r2.json');
export const EXP = ev('v5-b48-l4-telemetry-expectations.json');
export const METHOD = ev('v5-b48-l4-telemetry-method.json');
export const CHANGE = ev('v5-b48-l4-change-record.json');
export const S = CAP.scenarios;
export const src = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
export const row = (id) => { const [r, n] = id.split(':'); return readJson(path.join(REPO, `docs/release/v5-trace/${r}.json`)).requirements.find((x) => x.id === n || x.id === id); };
export const change = (slice) => CHANGE.changes.find((c) => c.slice === slice);
export const PLAN = { objective: 'fix the acme totals', milestones: [{ id: 'M1', title: 'fix a.js' }, { id: 'M2', title: 'docs' }] };
export const section = (text) => { const l = String(text).split('\n'); const i = l.indexOf('## task state'); return i < 0 ? '' : l.slice(i, l.findIndex((x, n) => n > i && /^#/.test(x))).join('\n'); };

let made;
/** One real run per test file; `close()` ends its job process and removes the world. */
export function drive() {
  if (made) return made;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-tel-'))); const w = mkWorld(base, 'w'); const o = { w, base, pid: spawnJob() };
  o.close = () => { killTree(o.pid); fs.rmSync(base, { recursive: true, force: true }); made = undefined; };
  fs.mkdirSync(path.join(w.prefix, 'bin')); fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 }); fs.mkdirSync(path.join(w.home, 'Documents'));
  const p = mkProject(w, 'app'); o.p = p; ukit(w, p, ['install']); const T = 's-own';
  const cli = (...a) => ukit(w, p, a); const mis = (s, ...a) => mission(w, p, s, a); o.cli = cli; o.mis = mis;
  const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const agent = (s, id, event) => hook(w, p, event, 'Agent', { session_id: s, tool_use_id: id, tool_input: { subagent_type: 'code-reviewer', description: 'check the totals', prompt: 'review a.js' }, ...(event === 'PostToolUse' ? { tool_response: { content: 'ok' } } : {}) });
  const bg = (s, id) => hook(w, p, 'PostToolUse', 'Bash', { session_id: s, tool_use_id: `toolu_${id}`, tool_input: { command: 'npm test', run_in_background: true }, tool_response: { stdout: '', stderr: '', backgroundTaskId: id } });
  const notice = (s, id, status, code) => prompt(w, p, s, `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_${id}</tool-use-id>\n<status>${status}</status>\n<summary>Background command "npm test" ${status} (exit code ${code})</summary>\n</task-notification>`);
  o.events = (re = /./) => walk(path.join(p, '.ukit/storage/mission')).filter((f) => f.endsWith('events.jsonl')).flatMap((f) => readText(f).split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => re.test(e.kind));
  const digest = () => section(cli('telemetry', 'digest').stdout); const next = (s) => planOf(w, p, s)?.nextStep;
  o.emptyDigest = digest();
  const setPlan = (body) => { const f = path.join(base, 'plan.json'); fs.writeFileSync(f, JSON.stringify(body)); return mis(T, 'plan', 'set', f); };
  hook(w, p, 'SessionStart', '', { session_id: T, source: 'startup' }); prompt(w, p, T, 'fix the totals bug in a.js'); setPlan(PLAN); o.ready = { next: next(T), digest: digest() };
  agent(T, 'tu-1', 'PreToolUse'); agent(T, 'tu-2', 'PreToolUse'); bg(T, 'bg-a'); bg(T, 'bg-b'); o.started = digest();
  notice(T, 'bg-a', 'failed', 1); notice(T, 'bg-a', 'failed', 1); notice(T, 'bg-a', 'failed', 1); agent(T, 'tu-1', 'PostToolUse');
  prompt(w, p, 's-foreign', 'update the docs'); notice('s-foreign', 'bg-unknown', 'completed', 0); notice('s-foreign', 'bg-b', 'completed', 0);
  hook(w, p, 'SessionStart', '', { session_id: 's-back', source: 'resume' }); o.reconnect = mis('s-back', 'job', 'status').out; o.afterNotices = { digest: digest(), own: mis(T, 'job', 'status').out };
  mis(T, 'delay', 'start', 'q1', 'quota', 'provider limit reached'); o.quota = digest(); mis(T, 'delay', 'end', 'q1'); o.quotaEnded = digest();
  mis(T, 'plan', 'blocker', 'set', 'creds', 'npm login missing', 'owner runs npm login'); mis(T, 'plan', 'blocker', 'set', 'net', 'mirror unreachable', 'mirror answers on port 443'); o.blocked = { next: next(T), digest: digest() };
  mis(T, 'plan', 'blocker', 'clear', 'creds'); o.oneBlocker = next(T); mis(T, 'plan', 'blocker', 'clear', 'net'); o.cleared = next(T);
  mis(T, 'plan', 'job', 'start', 'j1', 'test', '--host-id', 'host-77', '--deadline-min', '0.001'); wait(1300); o.stalled = { next: next(T), digest: digest(), usage: JSON.parse(cli('telemetry', 'usage', '--json').stdout) };
  mis(T, 'plan', 'job', 'end', 'j1', 'failure', 'exit 1'); o.settled = next(T);
  mis(T, 'dispatch', 'start', 'd-1', 'long job'); mis(T, 'job', 'start', 'job-1', 'node worker.js', '--pid', String(o.pid)); bg(T, 'bg-late');
  prompt(w, p, T, 'STOP. dừng lại ngay, đừng làm gì thêm'); notice('s-back', 'bg-late', 'completed', 0); o.stopped = { next: next(T), digest: digest(), json: JSON.parse(cli('telemetry', 'digest', '--json').stdout).task, guard: mis(T, 'guard', 'npm publish'), dispatch: mis(T, 'dispatch', 'start', 'd-2', 'more') };
  const count = () => o.events(/^(?!prompt)/).length; const n0 = count(); for (const a of [['collect'], ['digest'], ['usage'], ['timeline', '--session', T], ['export-support']]) o.last = cli('telemetry', ...a); o.telemetryEvents = [n0, count()]; o.stoppedAfter = next(T);
  const b = path.join(w.home, 'Documents/UKit Support'); o.bundle = walk(b).filter((f) => f.endsWith('records.jsonl')).flatMap((f) => readText(f).split('\n').filter(Boolean).map((l) => JSON.parse(l))); o.bundleText = walk(b).map(readText).join('\n'); o.goalId = o.events(/goal\.activate/)[0]?.data?.goalId;
  prompt(w, p, T, 'tiếp tục làm milestone M1'); o.resumed = { next: next(T), dispatch: mis(T, 'dispatch', 'start', 'd-3', 'more'), alive: alive(o.pid) };
  // Evidence of a real run, a source change under it, and the rerun, on a second project of the same world.
  const q = mkProject(w, 'proof'); fs.mkdirSync(path.join(q, 'test')); fs.writeFileSync(path.join(q, 'test/a.test.js'), "const t = require('node:test'); t('adds', () => require('node:assert').equal(require('../a.js').add(1, 2), 3));\n"); ukit(w, q, ['install']);
  const V = 's-proof'; const mq = (...a) => mission(w, q, V, a); o.q = q; o.mq = mq; prompt(w, q, V, 'fix the totals bug in a.js'); const run = ['verify', 'all', 'test', 'node', '--test', 'test/a.test.js', '--run', '--files', 'a.js,test/a.test.js']; const look = () => ({ close: mq('close-check'), status: mq('status').out, detail: JSON.parse(mq('detail', 'AC-1').stdout ?? mq('detail', 'AC-1').out) });
  o.run = run; o.look = look; o.proof = { typed: mq('verify', 'AC-1', 'test', 'npm test passed'), afterTyped: look(), run: mq(...run), accepted: look() }; o.proof.receipt = walk(path.join(q, '.ukit/storage/mission')).filter((f) => f.endsWith('events.jsonl')).flatMap((f) => readText(f).split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => e.kind === 'verify.run');
  fs.appendFileSync(path.join(q, 'a.js'), '// changed\n'); o.proof.stale = look(); o.proof.rerun = mq(...run); o.proof.fresh = look();
  // A test job of the second project passes its deadline: found, refused a second start, reconciled with its host.
  const qd = () => section(ukit(w, q, ['telemetry', 'digest']).stdout); const f2 = path.join(base, 'plan2.json'); fs.writeFileSync(f2, JSON.stringify({ objective: 'finish the proof', milestones: [{ id: 'M1', title: 'run it' }] })); mq('plan', 'set', f2); mq('plan', 'job', 'start', 'z1', 'test', '--host-id', 'host-78', '--deadline-min', '0.001'); wait(1300);
  o.late = { next: planOf(w, q, V)?.nextStep, digest: qd(), second: mq('plan', 'job', 'start', 'z2', 'test', '--host-id', 'host-79') }; mq('plan', 'job', 'end', 'z1', 'success', 'exit 0'); o.late.settled = planOf(w, q, V)?.nextStep; o.late.after = qd();
  o.hasRows = exists(path.join(p, '.ukit/storage/cache/hook-latency', `${T}.jsonl`)); return (made = o);
}
