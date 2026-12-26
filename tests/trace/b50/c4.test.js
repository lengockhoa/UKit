// @test-size medium
// V5-07 / V5-08 closing cases: where a review does not apply, what stays untouched around it, its boundaries and its time; what a background
// job, an owner STOP and a handoff keep across hosts and sessions. Plan: 8 cases; real commands and processes; the only stand-ins are the
// outside programs `codex` and `claude`, scripted on PATH. Every case has its own temp dir, removed in afterEach.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import * as goal from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { procProbe, psProbe } from '../../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs');
const BIN = path.join(ROOT, 'bin/ukit');
const HOST_ID = { claude: 'CLAUDE_CODE_SESSION_ID', omp: 'OMP_SESSION_ID', codex: 'CODEX_SESSION_ID' };
// Scripted reviewer: logs its arguments, answers advice or a verdict, and waits for `open` first when FAKE_HOLD is set.
const CODEX = `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex-cli 1.0.0'); process.exit(0); }
if (a[0] !== 'exec') process.exit(0);
const dir = process.env.FAKE_DIR; const input = fs.readFileSync(0, 'utf8'); const from = Date.now();
fs.appendFileSync(dir + '/calls.jsonl', JSON.stringify({ argv: a }) + '\\n');
const advice = /advisor/i.test(process.env.FAKE_KIND || '');
const done = () => { fs.writeFileSync(val('-o'), JSON.stringify(advice ? { assessment: 'on-track', summary: 'Fits the request.', items: [] } : { verdict: 'ĐẠT', grounds: ['read the diff'], findings: [] })); fs.writeFileSync(dir + '/span.json', JSON.stringify({ from, to: Date.now() })); };
if (!process.env.FAKE_HOLD) done(); else { const t = setInterval(() => { if (fs.existsSync(dir + '/open')) { clearInterval(t); done(); } }, 20); }
`;
let tmp; let root; let fake; let children;
const file = (rel) => path.join(root, rel);
const put = (rel, text) => { fs.mkdirSync(path.dirname(file(rel)), { recursive: true }); fs.writeFileSync(file(rel), text); };
const program = (name, text) => fs.writeFileSync(path.join(tmp, 'bin', name), text, { mode: 0o755 });
const env = (more = {}) => {
  const e = { ...process.env, PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, FAKE_DIR: fake };
  for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'PI_SESSION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'UKIT_HARNESS', 'UKIT_HOST', 'CLAUDECODE', 'CLAUDE_PROJECT_DIR', 'UKIT_SOL_ADVISOR']) delete e[k];
  return { ...e, ...more };
};
const host = (engine, sid = 's1') => env({ UKIT_HARNESS: engine, [HOST_ID[engine]]: sid });
const lastJson = (s) => JSON.parse(s.trim().split('\n').at(-1));
const review = (e, ...args) => { const r = spawnSync(process.execPath, [RUNNER, ...args, '--root', root], { env: e, cwd: root, encoding: 'utf8', timeout: 60_000 }); return { exit: r.status, json: lastJson(r.stdout) }; };
const ukit = (sid, args, bin = BIN) => { const r = spawnSync(process.execPath, [bin, 'mission', '--session', sid, ...args], { env: host('claude', sid), cwd: root, encoding: 'utf8', timeout: 60_000 }); return { exit: r.status, out: `${r.stdout}${r.stderr}` }; };
const calls = () => (fs.existsSync(path.join(fake, 'calls.jsonl')) ? fs.readFileSync(path.join(fake, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).argv) : []);
const until = async (f, what) => { const end = Date.now() + 30_000; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`never happened: ${what}`); await new Promise((r) => { setTimeout(r, 20); }); } };
const ended = (child) => new Promise((r) => { if (child.exitCode !== null || child.signalCode) r(); else child.once('exit', r); });
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const activate = () => {
  sol.writeActivation(root, { sessionId: 's1', goal: 'fix add', details: {} }); sol.bindActivation(root, { sessionId: 's1', taskInstanceId: 'T1' });
  put('.ukit/storage/cache/route-state/s1.json', JSON.stringify({ sessionId: 's1', engine: 'claude', taskInstanceId: 'T1' })); put('src/add.js', 'export const add = (a, b) => a + b;\n');
};

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b50c4-'))); root = path.join(tmp, 'project'); fake = path.join(tmp, 'fake'); children = [];
  for (const d of [root, fake, path.join(tmp, 'bin')]) fs.mkdirSync(d); program('codex', CODEX);
  put('.gitignore', '.ukit/\n'); put('src/add.js', 'export const add = (a, b) => a - b;\n'); put('src/mul.js', 'export const mul = (a, b) => a + b;\n'); put('src/area.js', "import { mul } from './mul.js';\nexport const area = (w, h) => mul(w, h);\n"); seedGitRepo(root);
});
afterEach(async () => { for (const c of children) { if (c.exitCode === null && !c.signalCode) c.kill('SIGKILL'); await ended(c); } fs.rmSync(tmp, { recursive: true, force: true }); });

describe('V5-07 where the review applies and what it leaves alone', () => {
  it('V5-07:397 on a host without the Claude Code gate the binding review is recorded as not applicable with its condition, and only there', () => {
    activate();
    for (const engine of ['omp', 'codex']) {
      expect(review(host(engine), 'preflight'), engine).toMatchObject({ exit: 3, json: { status: 'failed', code: 'not-claude-code' } });
      const { adapter } = review(host(engine), 'status').json;
      expect(adapter, engine).toMatchObject({ engine, advisor: { supported: true }, planFinalReview: { supported: false, reason: expect.stringContaining('needs the Claude Code hook gate') }, taskBinding: { observable: false, reason: expect.stringContaining('written only by the Claude Code router hook') } });
      expect(calls(), engine).toEqual([]);
    }
    const unknown = sol.adapterCapabilities(env()); expect(unknown).toMatchObject({ engine: null, determined: false, planFinalReview: { supported: false, reason: expect.stringContaining('cannot determine the host') } });
    // the condition is the real one: with the gate present the same project is reviewed
    expect(review(host('claude'), 'status').json.adapter).toMatchObject({ engine: 'claude', planFinalReview: { supported: true }, taskBinding: { observable: true } });
    expect(review(host('claude'), 'final')).toMatchObject({ exit: 0, json: { status: 'done', verdict: 'ĐẠT' } }); expect(calls()).toHaveLength(1);
  }, 120_000);

  it('V5-07:405 an install and an update leave the owner\'s Codex plugin and caller settings as they were, and the review uses those settings', async () => {
    const plugins = path.join(tmp, 'plugins.json'); const log = path.join(tmp, 'claude.log'); const saved = { ...process.env };
    program('claude', `#!/usr/bin/env node\nconst fs = require('fs'); const a = process.argv.slice(2).join(' '); fs.appendFileSync(${JSON.stringify(log)}, a + '\\n');\nif (a === '--version') console.log('2.1.0'); else if (a === 'plugin list --json') console.log(fs.readFileSync(${JSON.stringify(plugins)}, 'utf8')); else if (a === 'plugin marketplace list --json') console.log('[]');\nelse if (a.startsWith('plugin install')) fs.writeFileSync(${JSON.stringify(plugins)}, JSON.stringify([{ id: 'codex@openai-codex', enabled: true, scope: 'local' }]));\n`);
    const own = { enabledPlugins: { 'codex@openai-codex': false, 'notes@mine': true }, model: 'opus', env: { MY_FLAG: '1' } }; put('.claude/settings.local.json', JSON.stringify(own, null, 2));
    put('.ukit/storage/config.json', JSON.stringify({ solReview: { reviewerModel: 'owner-model', effort: 'low', maxRounds: 2 } }));
    const install = () => runInstallPipeline({ packageVersion: '0.1.0-test', homeDir: path.join(tmp, 'home'), dryRun: false, pathConfig: { projectRoot: root, templatesRoot: path.join(ROOT, 'template_project'), manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'), userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'), installMetaPath: file('.claude/ukit/.ukit/install.json'), backupRoot: file('.claude/ukit/.ukit/backups') } });
    const asked = () => { const l = fs.readFileSync(log, 'utf8').trim().split('\n'); fs.rmSync(log); return l; };
    try {
      process.env = { ...env(), UKIT_CODEX_PLUGIN: '' };
      const listed = JSON.stringify([{ id: 'codex@openai-codex', enabled: false, scope: 'user' }, { id: 'notes@mine', enabled: true, scope: 'local' }]); fs.writeFileSync(plugins, listed);
      for (const run of ['install', 'update']) {
        expect((await install()).codexPlugin, run).toMatchObject({ status: 'disabled-by-user', scope: 'user' }); expect(asked(), run).toEqual(['--version', 'plugin list --json']); expect(fs.readFileSync(plugins, 'utf8'), run).toBe(listed);
        expect(JSON.parse(fs.readFileSync(file('.claude/settings.local.json'), 'utf8')), run).toMatchObject(own); expect(JSON.parse(fs.readFileSync(file('.ukit/storage/config.json'), 'utf8')).solReview, run).toMatchObject({ reviewerModel: 'owner-model', effort: 'low', maxRounds: 2 });
      }
      // the scripted program does see an install when the plugin is really missing
      fs.writeFileSync(plugins, '[]'); expect((await install()).codexPlugin.status).toBe('installed'); expect(asked()).toContain('plugin install codex@openai-codex --scope local --json');
    } finally { process.env = saved; }
    activate(); expect(review(host('claude'), 'final')).toMatchObject({ exit: 0, json: { status: 'done' } }); const [argv] = calls(); expect(argv[argv.indexOf('--model') + 1]).toBe('owner-model'); expect(argv).toContain('model_reasoning_effort="low"');
  }, 240_000);

  it('V5-07:413 advice and binding review each state their own boundary of mode, host, configuration and policy, and ordinary use stays allowed', async () => {
    const advise = (engine) => { const r = review({ ...host(engine), FAKE_KIND: 'advisor' }, 'advise', '--json', '--stage', 'implementation', '--question', `Is add() right on ${engine}, try ${calls().length}?`); return [r.json.status, r.json.reason ?? '']; }; const final = (engine) => { const r = review(host(engine), 'final'); return [r.json.status, r.json.reason ?? '']; };
    // mode: advice needs no opened review, the binding review does
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); expect(advise('claude')[0]).toBe('done'); expect(final('claude')).toEqual(['failed', expect.stringContaining('no-active-task')]); expect(sol.readSolState(root, 's1')?.tasks?.T1).toBeUndefined();
    // host: advice works on all three, the binding review names what the other two lack
    for (const engine of ['omp', 'codex']) { expect(advise(engine)[0], engine).toBe('done'); expect(final(engine), engine).toEqual(['failed', 'no-active-task']); expect(review(host(engine), 'status').json.adapter.planFinalReview, engine).toMatchObject({ supported: false, reason: expect.stringContaining('needs the Claude Code hook gate') }); }
    // configuration: switching advice off says so and leaves the binding review usable
    activate(); put('.ukit/storage/config.json', JSON.stringify({ solReview: { advisor: { enabled: false } } })); let n = calls().length; expect(advise('claude')).toEqual(['failed', expect.stringContaining('disabled (')]); expect(calls()).toHaveLength(n);
    expect(final('claude')[0]).toBe('done'); expect(calls()).toHaveLength(n + 1); fs.rmSync(file('.ukit/storage/config.json'));
    // policy: neither may write or ask for permission; an owner STOP refuses new advice
    for (const argv of calls()) { expect(argv[argv.indexOf('--sandbox') + 1]).toBe('read-only'); expect(argv).toContain('approval_policy="never"'); }
    expect(await captureStep({ projectRoot: root, payload: { prompt: 'Dừng lại ngay, không làm gì thêm.', session_id: 's1' } })).toContain('[owner STOP]'); n = calls().length; expect(advise('claude')).toEqual(['failed', expect.stringContaining('owner-stop')]); expect(calls()).toHaveLength(n);
  }, 240_000);

  it('V5-07:437 the result and the time of a review are written down as expected before it starts and compared with what it reports afterwards', async () => {
    activate(); const expected = path.join(tmp, 'expected.json');
    fs.writeFileSync(expected, JSON.stringify({ writtenAt: new Date().toISOString(), verdict: 'ĐẠT', status: 'done', reviewerCalls: 1, time: 'at least the reviewer\'s own span, at most the span around the command' })); const sha = () => crypto.createHash('sha256').update(fs.readFileSync(expected)).digest('hex'); const before = sha();
    expect(sol.readSolState(root, 's1').tasks.T1.jobs).toEqual([]); const from = Date.now(); let out = '';
    const child = spawn(process.execPath, [RUNNER, 'final', '--root', root], { env: { ...host('claude'), FAKE_HOLD: '1' }, cwd: root }); children.push(child); child.stdout.on('data', (d) => { out += d; });
    await until(() => calls().length === 1, 'the reviewer starts'); const during = review(host('claude'), 'status').json; expect(during.reviewer.state).toBe('running'); expect(during.timing.rounds[0]).toMatchObject({ phase: 'final', status: 'running', endedAt: null }); expect(during.tasks.T1.final?.verdict ?? null).toBeNull(); expect(out).toBe('');
    fs.writeFileSync(path.join(fake, 'open'), ''); await ended(child); const to = Date.now();
    const want = JSON.parse(fs.readFileSync(expected, 'utf8')); expect(sha()).toBe(before); const after = review(host('claude'), 'status').json; const [round] = after.timing.rounds; const span = JSON.parse(fs.readFileSync(path.join(fake, 'span.json'), 'utf8'));
    expect(Date.parse(want.writtenAt)).toBeLessThanOrEqual(Date.parse(round.startedAt)); expect([after.tasks.T1.final.verdict, round.status, calls().length]).toEqual([want.verdict, want.status, want.reviewerCalls]); expect(lastJson(out)).toMatchObject({ status: want.status, verdict: want.verdict });
    expect(span.to).toBeGreaterThan(span.from); expect(round.ms).toBeGreaterThanOrEqual(span.to - span.from); expect(round.ms).toBeLessThanOrEqual(to - from); expect(after.timing.reviewMs).toBe(round.ms);
  }, 120_000);
});

describe('V5-08 what survives a change of host, session or project', () => {
  it('V5-08:072 a background job keeps the host that started it, and its end is told as far as that platform can tell it', async () => {
    const pid = 4321; const proc = path.join(tmp, 'proc'); const stat = (ticks, state = 'S') => { fs.mkdirSync(path.join(proc, String(pid)), { recursive: true }); fs.writeFileSync(path.join(proc, String(pid), 'stat'), `${pid} (node (x) y) ${state} ${'0 '.repeat(18)}${ticks} 0\n`); };
    fs.mkdirSync(path.join(proc, 'sys/kernel/random'), { recursive: true }); fs.writeFileSync(path.join(proc, 'sys/kernel/random/boot_id'), 'abcdef01-2345\n'); fs.mkdirSync(path.join(proc, 'self')); fs.writeFileSync(path.join(proc, 'self/stat'), ''); stat(777);
    const linux = (p) => psProbe(p, null, { platform: 'linux', proc: (x) => procProbe(x, proc) }); const windows = (p) => psProbe(p, null, { platform: 'win32' }); const real = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }); children.push(real); await until(() => psProbe(real.pid).start, 'the process is listed');
    const rows = [['claude', 'c1', real.pid, undefined], ['codex', 'x1', pid, linux], ['omp', 'o1', real.pid, windows]]; const at = {};
    for (const [engine, sessionKey, p, probe] of rows) {
      await captureStep({ projectRoot: root, payload: { prompt: `Run the ${engine} soak in the background.`, session_id: sessionKey, ukit_harness: engine } }); const { missionId } = readActive(root).sessions[sessionKey]; const base = { projectRoot: root, missionId, sessionKey }; at[engine] = { ...base, probe };
      expect(await goal.dispatchStart({ ...base, engine, toolUseId: `d-${engine}`, description: 'watch the soak' }), engine).toMatchObject({ ok: true }); expect(await goal.jobStart({ ...base, engine, taskId: `soak-${engine}`, command: 'npm run soak', pid: p, ...(probe ? { probe } : {}) }), engine).toMatchObject({ ok: true, goalId: expect.any(String) });
    }
    const events = () => fs.readdirSync(file('.ukit/storage'), { recursive: true }).filter((f) => /events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(file(path.join('.ukit/storage', f)), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
    expect(events().filter((e) => e.kind === 'goal.job').map((e) => [e.engine, e.sessionKey, e.data.taskId, e.data.proc.status, e.data.proc.start?.split(':')[0] === 'proc'])).toEqual([['claude', 'c1', 'soak-claude', 'verified', process.platform === 'linux'], ['codex', 'x1', 'soak-codex', 'verified', true], ['omp', 'o1', 'soak-omp', 'unknown', false]]);
    const state = (engine) => goal.jobLiveness(at[engine]).map((j) => [j.taskId, j.status, j.liveness]); expect([state('claude'), state('codex'), state('omp')]).toEqual([[['soak-claude', 'running', 'alive']], [['soak-codex', 'running', 'alive']], [['soak-omp', 'running', 'unknown']]]);
    // a process id read in the notation of the other platform is not compared, and a new process under the same id is not the job
    expect(goal.jobLiveness({ ...at.codex, probe: () => ({ exists: true, start: 'Wed Dec 23 12:00:00 2026' }) })[0].liveness).toBe('unknown'); stat(778); expect(state('codex')[0][2]).toBe('reused');
    real.stdin.end(); await ended(real); stat(777, 'Z'); for (const engine of ['claude', 'codex', 'omp']) await goal.reconcileJobs(at[engine]);
    expect([state('claude'), state('codex'), state('omp')]).toEqual([[['soak-claude', 'failed', 'ended']], [['soak-codex', 'failed', 'ended']], [['soak-omp', 'running', 'unknown']]]); // Windows cannot tell, so nothing is claimed
    expect(await goal.jobEnd({ ...at.omp, taskId: 'soak-omp', status: 'completed' })).toMatchObject({ ok: true }); expect(state('omp')).toEqual([['soak-omp', 'completed', 'ended']]); expect(events().filter((e) => e.kind === 'goal.job.end').map((e) => [e.sessionKey, e.data.taskId, e.data.status])).toEqual([['c1', 'soak-claude', 'failed'], ['x1', 'soak-codex', 'failed'], ['o1', 'soak-omp', 'completed']]);
  }, 60_000);

  it('V5-08:174 the change for STOP across sessions holds only what its contract needs: without any one part of it the contract fails', () => {
    const copy = path.join(tmp, 'package'); fs.mkdirSync(copy); for (const d of ['src', 'bin', 'package.json', 'template_project/.claude/ukit']) fs.cpSync(path.join(ROOT, d), path.join(copy, d), { recursive: true }); for (const d of ['node_modules', 'manifests', 'scripts', 'template_user']) fs.symlinkSync(fs.realpathSync(path.join(ROOT, d)), path.join(copy, d), 'dir');
    const RT = 'template_project/.claude/ukit/runtime/mission'; const bin = path.join(copy, 'bin/ukit'); let n = 0;
    const contract = () => {
      n += 1; root = path.join(tmp, `stop${n}`); fs.mkdirSync(root); put('.gitignore', '.ukit/\n'); put('a.txt', '1\n'); seedGitRepo(root); const run = (sid, ...a) => ukit(sid, a, bin); const guard = () => run('r2', 'guard', 'git push origin main');
      const said = run('r1', 'capture', 'Add a second line to a.txt.'); expect(said.exit, said.out).toBe(0); const first = git('rev-parse', 'HEAD'); const free = guard(); run('r1', 'capture', 'Dừng lại ngay, không làm gì thêm.'); const stopped = guard(); run('r2', 'capture', 'Vì sao lại dừng?'); const asked = guard();
      git('-c', 'user.email=a@b.c', '-c', 'user.name=x', 'commit', '-q', '--allow-empty', '-m', 'made outside'); const second = git('rev-parse', 'HEAD'); const resumed = run('r2', 'capture', 'Tiếp tục làm đi.'); const again = guard();
      const store = file('.ukit/storage'); const lifted = fs.readdirSync(store, { recursive: true }).filter((f) => /events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(store, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l))).filter((e) => e.kind === 'owner.lifted').map((e) => [e.sessionKey, e.data.stopSession, e.data.stopPromptId, e.data.atStop?.head, e.data.atResume?.head]);
      return { holds: free.exit === 0 && [stopped, asked].every((r) => r.exit === 1 && r.out.includes('owner STOP is in effect')), named: [stopped, asked].every((r) => r.out.includes('(STOP P-2 was given in session r1.)')), lifts: again.exit === 0, recorded: JSON.stringify(lifted) === JSON.stringify([['r2', 'r1', 'P-2', first, second]]), told: resumed.out.includes('the checkout changed since the STOP') };
    };
    const all = { holds: true, named: true, lifts: true, recorded: true, told: true }; expect(contract()).toEqual(all);
    const parts = [
      ['the lookup of the STOP and its session', `${RT}/plan.mjs`, 'export function standingStopOf(projectRoot, missionId, sessionKey = null) {', (s) => `${s} return null;`, ['named']],
      ['its use in the guard', 'src/cli/commands/mission.js', 'const by = missionId ? plan.standingStopOf?.(projectRoot, missionId, sessionKey) : null;', () => 'const by = null;', ['named']],
      ['the session in the refusal', 'src/cli/commands/mission.js', "` (STOP ${by.promptId} was given in session ${by.sessionKey || 'unknown'}.)`", () => "''", ['named']],
      ['the resume record', `${RT}/hooks.mjs`, "await appendEvent(projectRoot, missionId, { kind: 'owner.lifted'", (s) => s.replace('await appendEvent', 'if (false) await appendEvent'), ['recorded']],
      ['the comparison of the checkouts', `${RT}/hooks.mjs`, "const reconcile = ['head', 'branch']", () => 'const reconcile = []', ['told']],
      ['the call at the owner prompt', `${RT}/hooks.mjs`, 'resumeNote = await resumeRecordStep({ projectRoot, missionId: r.missionId, sessionKey, engine, prompt: r.prompt });', () => '', ['recorded', 'told']],
      ['the note in the answer', `${RT}/hooks.mjs`, 'return [resumeNote, playbookNote, revLine', (s) => s.replace('resumeNote, ', ''), ['told']],
    ];
    for (const [name, rel, find, change, lost] of parts) {
      const f = path.join(copy, rel); const text = fs.readFileSync(f, 'utf8'); expect(text.split(find), name).toHaveLength(2); fs.writeFileSync(f, text.replace(find, () => change(find)));
      expect(contract(), name).toEqual({ ...all, ...Object.fromEntries(lost.map((k) => [k, false])) }); fs.writeFileSync(f, text);
    }
    // these are all the parts: the commits that made the change added no other function to the two files
    const added = ['518d7e141f57e35111cbc7489aa57c7705bc9fab', 'df643582621353b9d3c8e11fb2495ba8a5779d99'].flatMap((c) => execFileSync('git', ['show', '--format=', '-U0', c, '--', `${RT}/hooks.mjs`, `${RT}/plan.mjs`], { cwd: ROOT, encoding: 'utf8' }).match(/^\+(?:export )?(?:async )?(?:function|const) (\w+)/gm) ?? []).map((l) => l.split(' ').at(-1)); expect(added.sort()).toEqual(['resumeRecordStep', 'standingStopOf']);
  }, 300_000);

  it('V5-08:278 the result of a finished background job is accepted only after what depends on it was checked on the changed source', async () => {
    const check = { mul: 'node --input-type=module -e "import(\'./src/mul.js\').then((m) => process.exit(m.mul(2, 3) === 6 ? 0 : 1))"', area: 'node --input-type=module -e "import(\'./src/area.js\').then((m) => process.exit(m.area(2, 2) === 4 ? 0 : 1))"' }; const verify = (sid, ac, k, files) => ukit(sid, ['verify', ac, 'test', check[k], '--run', '--files', files]); const go = path.join(tmp, 'go');
    expect(ukit('s1', ['capture', '1. Make mul() in src/mul.js multiply its arguments.\n2. Keep area() in src/area.js correct.\n']).exit).toBe(0); expect(verify('s1', 'AC-2', 'area', 'src/area.js,src/mul.js').exit).toBe(0); expect(ukit('s1', ['dispatch', 'start', 'd1', 'fix mul in the background']).exit).toBe(0);
    const job = spawn(process.execPath, ['-e', `const fs = require('fs'); const t = setInterval(() => { if (!fs.existsSync(${JSON.stringify(go)})) return; clearInterval(t); fs.writeFileSync('src/mul.js', 'export const mul = (a, b) => a * b;\\n'); }, 20);`], { cwd: root, detached: true, stdio: 'ignore' }); children.push(job); await until(() => psProbe(job.pid).start, 'the job is listed');
    expect(ukit('s1', ['job', 'start', 'fix-mul', 'node fix-mul.js', '--pid', String(job.pid)]).out).toContain('started on goal'); expect(ukit('s1', ['dispatch', 'end', 'd1', 'completed']).exit).toBe(0); expect(ukit('s2', ['job', 'status']).out).toContain(`job fix-mul (started by session s1) running pid=${job.pid} liveness=alive`); let closed = ukit('s2', ['close-check']); expect(closed.exit).toBe(1); expect(closed.out).not.toMatch(/R-2: stale/);
    fs.writeFileSync(go, ''); await ended(job); expect(ukit('s2', ['job', 'end', 'fix-mul', 'completed']).out).toContain('job fix-mul completed'); expect(ukit('s1', ['job', 'end', 'fix-mul', 'failed']).out).toContain('already ended'); expect(ukit('s2', ['job', 'status']).out).toMatch(/job fix-mul \(started by session s1\) completed .*liveness=ended/);
    // the job is done, but neither its own requirement nor the dependent one is
    closed = ukit('s1', ['close-check']); expect(closed.exit).toBe(1); expect(closed.out).toContain('R-2: stale evidence (src/mul.js)'); expect(closed.out).toMatch(/R-1/);
    expect(verify('s1', 'AC-1', 'mul', 'src/mul.js').exit).toBe(0); closed = ukit('s1', ['close-check']); expect(closed.exit).toBe(1); expect(closed.out).toContain('R-2: stale evidence (src/mul.js)');
    expect(verify('s1', 'AC-2', 'area', 'src/area.js,src/mul.js').exit).toBe(0); closed = ukit('s1', ['close-check']); expect(closed.out).toContain('closable (2/2'); expect(closed.exit).toBe(0);
  }, 180_000);

  it('V5-08:391 what a foreign project, a neighbour and a next session may see was written down before the run and is what the run observed', () => {
    const text = (n) => fs.readFileSync(path.join(ROOT, `docs/release/evidence/v5-b48-l4-recovery-${n}.json`), 'utf8'); const X = JSON.parse(text('expectations')); const R = JSON.parse(text('journey')); const at = (s, p) => p.split('.').reduce((o, k) => o?.[k], s);
    expect(crypto.createHash('sha256').update(text('expectations')).digest('hex')).toBe(R.expectations.sha256); expect(Date.parse(X.writtenAt)).toBeLessThan(Date.parse(R.startedAt));
    const about = Object.entries(X.candidate).filter(([k]) => /^drives\.cand\.(?:identity|foreign|stop\.neighbour|recovery\.bMission)/.test(k)); const missed = (s) => about.filter(([k, v]) => at(s, k) === undefined || at(s, k) !== (String(v).startsWith('= ') ? at(s, v.slice(2)) : v)).map(([k]) => k);
    for (const k of ['drives.cand.identity.wrongProject.exit', 'drives.cand.identity.wrongTask.exit', 'drives.cand.identity.granted.exit', 'drives.cand.foreign.afterTree.row.outcome', 'drives.cand.stop.neighbour.intent.exit', 'drives.cand.recovery.bMission']) expect(about.map(([p]) => p)).toContain(k); expect(missed(R.scenarios)).toEqual([]);
    const other = structuredClone(R.scenarios); other.drives.cand.identity.wrongProject.exit = 0; other.drives.cand.recovery.bMission = 'another task'; expect(missed(other).sort()).toEqual(['drives.cand.identity.wrongProject.exit', 'drives.cand.recovery.bMission']);
  });
});
