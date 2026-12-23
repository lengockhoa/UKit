// b48 lane 4: the acceptance cases A12, A16 and A17 on an installed package. Every hook is the installed command with the payload the
// host sends; the background job is a real `npm test` process with its own exit status, and its output file and notification are written
// after that exit, as the host does.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { host } from './l5-admission.js';
import { alive } from './l5-recovery-drive.js';
import { commitAll, project, readJson, write } from './l5-installed.js';

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (ok) => { for (let i = 0; i < 300 && !ok(); i += 1) await pause(100); return ok(); };
export const line = (r) => ({ exit: r.exit, out: r.out.trim().split('\n').filter((l) => !/update available/i.test(l)).slice(0, 4).join('\n') });
// the test waits for the file `go`, so the job is still at work when its session is interrupted; the file says which result it shall have
const TEST = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport { sum } from '../src/sum.js';\ntest('sum', async () => { fs.appendFileSync('runs.log', `${process.pid}\\n`); for (let i = 0; i < 900 && !fs.existsSync('go'); i += 1) await new Promise((r) => { setTimeout(r, 100); }); assert.equal(sum(1, 2), Number(fs.readFileSync('go', 'utf8'))); });\n";
const FILES = { 'package.json': `${JSON.stringify({ name: 'jobs', version: '1.0.0', type: 'module', scripts: { test: 'node --test tests/sum.test.mjs' } })}\n`, 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'tests/sum.test.mjs': TEST };
const ASK = 'Fix the sum function in src/sum.js so it adds two numbers, and prove it with npm test.';

/** One test job that outlives its session: `good` decides its real result. */
export async function driveJob(base, prefix, name, { good = true, moved = false } = {}) {
  const at = {}; const root = project(base, name, FILES, prefix); write(root, '.gitignore', '.claude/\n.ukit/\n.omp/\n.codex/\n.cache/\nCLAUDE.md\nAGENTS.md\ndocs/\nnode_modules\nruns.log\ngo\n'); commitAll(root);
  const out = path.join(base, `${name}-host`, 'tasks', 'bjob1.output'); const transcript = path.join(base, `${name}-host`, 'session.jsonl'); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(transcript, '');
  const env = {}; const a = host(prefix, root, 'job-a', env); const say = (h, prompt) => h.hook('UserPromptSubmit', null, { prompt, transcript_path: transcript });
  a.hook('SessionStart', null, { source: 'startup', transcript_path: transcript }); say(a, ASK); at.mission = a.active(); at.edited = a.edit('src/sum.js', 'export const sum = (a, b) => Number(a) + Number(b);\n'); commitAll(root); at.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  a.agent('d1', 'Read src/sum.js and say what it does.'); a.hook('PostToolUse', 'Agent', { tool_use_id: 'd1', tool_input: { description: 'd1', subagent_type: 'general-purpose', prompt: 'x' }, tool_response: { status: 'completed', content: [{ type: 'text', text: 'adds' }] } });
  const call = { tool_use_id: 'toolu_bjob1', transcript_path: transcript, tool_input: { command: 'npm test', run_in_background: true } }; at.pre = a.hook('PreToolUse', 'Bash', call).denied;
  const fd = fs.openSync(out, 'w'); const job = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], { cwd: root, env: prefix.env, detached: true, stdio: ['ignore', fd, fd], shell: process.platform === 'win32' }); let exit = null; job.on('exit', (c) => { exit = c; });
  a.hook('PostToolUse', 'Bash', { ...call, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bjob1' } }); at.started = await until(() => fs.existsSync(path.join(root, 'runs.log')));
  // the session is interrupted here: it never ends its turn, and the same host session comes back
  a.hook('PreCompact', null, { trigger: 'auto', transcript_path: transcript }); const jobs = (h) => line(h.mission('job', 'status')); const ends = () => a.events(at.mission).filter((e) => /^(goal\.)?job\.end$/.test(e.kind)).map((e) => ({ kind: e.kind, ...e.data }));
  const claim = (h, ...r) => line(h.mission('verify', 'AC-1', ...r)); at.during = { alive: alive(job.pid), jobs: jobs(a), ends: ends(), claim: claim(a, 'test', 'npm test'), byJob: claim(a, 'receipt', 'npm test passed', '--job', 'bash-bjob1'), closure: a.closure().verdict };
  at.resumed = a.hook('SessionStart', null, { source: 'resume', transcript_path: transcript }).raw; at.sameMission = a.active() === at.mission; const b = host(prefix, root, 'job-b', env); b.hook('SessionStart', null, { source: 'startup' }); b.say('tiếp tục'); at.other = { same: b.active() === at.mission, jobs: jobs(b) };
  if (moved) { a.edit('src/sum.js', 'export const sum = () => 4;\n'); commitAll(root); } // the job already loaded the older source
  fs.writeFileSync(path.join(root, 'go'), good ? '3' : '4'); await until(() => exit !== null); fs.closeSync(fd); at.exit = exit; fs.appendFileSync(out, `\n[exited with code ${exit}]\n`);
  const status = exit === 0 ? 'completed' : 'failed'; const notice = `<task-notification>\n<task-id>bjob1</task-id>\n<tool-use-id>toolu_bjob1</tool-use-id>\n<output-file>${out}</output-file>\n<status>${status}</status>\n<summary>Background command "npm test" ${status} (exit code ${exit})</summary>\n</task-notification>`;
  const read = () => { const c = { tool_use_id: `r-${Math.random()}`, transcript_path: transcript, tool_input: { file_path: out } }; a.hook('PreToolUse', 'Read', c); return a.hook('PostToolUse', 'Read', { ...c, tool_response: { type: 'text', file: { filePath: out, content: fs.readFileSync(out, 'utf8') } } }).raw; };
  const receipts = () => { const f = path.join(root, '.ukit/storage/cache/exec-ledger/job-a.json'); return (fs.existsSync(f) ? readJson(f).receipts ?? [] : []).filter((r) => r.kind === 'verification').map((r) => ({ command: r.command, success: r.success, exitCode: r.exitCode ?? null, launch: r.backgroundTaskId ?? null, completion: r.backgroundCompletion ?? null, verdict: r.verdict?.kind ?? null })); };
  at.beforeNotice = { read: read().slice(0, 400), receipts: receipts() }; // the output file alone is no host word
  fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: new Date().toISOString(), content: notice })}\n`); say(a, notice); at.ends = [ends()]; read(); at.receipts = [receipts()];
  say(a, notice); b.say(notice); read(); at.ends.push(ends()); at.receipts.push(receipts()); at.jobs = [jobs(a), jobs(b)]; at.runs = fs.readFileSync(path.join(root, 'runs.log'), 'utf8').trim().split('\n').length;
  at.settled = { closure: a.closure().verdict, claim: claim(a, 'test', 'npm test'), evidence: a.graph(at.mission).acs['AC-1'].evidence ?? [] }; const c = a.closure(); at.after = { verdict: c.verdict, rows: (c.audit ?? []).map((r) => [r.id, r.outcome]) };
  if (moved) { fs.writeFileSync(path.join(root, 'go'), '4'); at.fresh = { claim: claim(a, 'test', 'npm test', '--run'), closure: a.closure().verdict }; }
  return at;
}

const TWO = { 'package.json': `${JSON.stringify({ name: 'two', version: '1.0.0', type: 'module', scripts: { 'test:sum': 'node --test tests/sum.test.mjs', 'test:mul': 'node --test tests/mul.test.mjs' } })}\n`, 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'src/mul.js': 'export const mul = (a, b) => a * b;\n', 'tests/sum.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from '../src/sum.js';\ntest('sum', () => assert.equal(sum(1, 2), 3));\n", 'tests/mul.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { mul } from '../src/mul.js';\ntest('mul', () => assert.equal(mul(2, 2), 4));\n" };
/** Two tasks in one mission: the successful job of the first is offered as proof of the second, then the owner changes the second. */
export function driveReceipts(base, prefix) {
  const at = {}; const root = project(base, 'two-tasks', TWO, prefix); write(root, '.gitignore', '.claude/\n.ukit/\n.omp/\n.codex/\n.cache/\nCLAUDE.md\nAGENTS.md\ndocs/\n'); commitAll(root); const a = host(prefix, root, 'two-a', {}); const v = (ac, ...r) => line(a.mission('verify', ac, ...r)); const rows = () => { const c = a.closure(); return [c.verdict, ...(c.audit ?? []).map((r) => r.outcome)]; };
  a.say('Fix the sum function in src/sum.js so it handles strings.'); a.say('Also fix the mul function in src/mul.js so it handles strings.'); at.mission = a.active(); const helper = { tool_use_id: 'd1', tool_input: { description: 'd1', subagent_type: 'general-purpose', prompt: 'Test src/sum.js.', task_id: 'T-1' } }; at.launched = a.hook('PreToolUse', 'Agent', helper).denied; a.hook('PostToolUse', 'Agent', { ...helper, tool_response: { status: 'completed', content: [{ type: 'text', text: 'sum passes' }] } });
  const run = (id, command, out) => { const c = { tool_use_id: id, tool_input: { command } }; a.hook('PreToolUse', 'Bash', c); a.hook('PostToolUse', 'Bash', { ...c, tool_response: { stdout: out, stderr: '', interrupted: false } }); };
  run('t1', 'npm run test:sum', 'pass 1\nfail 0\n'); at.foreign = v('AC-2', 'test', 'npm run test:mul'); at.byJob = ['d1', 'dispatch-d1'].map((id) => v('AC-2', 'receipt', 'the sum work passed', '--job', id)); at.afterForeign = rows(); at.sum = v('AC-1', 'receipt', 'the sum work passed', '--job', 'd1'); at.afterSum = rows(); at.sumTest = v('AC-1', 'test', 'npm run test:sum'); a.edit('src/sum.js', 'export const sum = (a, b) => Number(a) + Number(b);\n'); at.sumOld = v('AC-1', 'test', 'npm run test:sum');
  at.own = v('AC-2', 'test', 'npm run test:mul', '--run'); at.proven = rows(); a.say('Change the mul function in src/mul.js so it handles strings and null.'); at.revised = rows(); at.renew = v('AC-2', 'test', 'npm run test:mul', '--run'); at.renewed = rows(); const g = a.graph(); at.tasks = Object.values(g.tasks); at.evidence = Object.values(g.acs).map((x) => [x.id, x.taskId, x.evidence]); at.jobs = a.events(at.mission).filter((e) => /job|dispatch/.test(e.kind)); return at;
}

const CONFIG = '.ukit/storage/config.json';
/** `ukit update` from an older version in three projects: the owner's own lane, the default lanes, and a setting that is not valid. */
export async function driveLanes(w) {
  const at = { from: w.globalVersion() }; const closed = 'http://127.0.0.1:9'; const p = { pkg: w.pkg, version: at.from, env: { ...w.env, npm_config_registry: closed, 'npm_config_@ngockhoale:registry': closed } }; const roots = {};
  const set = (root, change) => { const c = readJson(path.join(root, CONFIG)); c.orchestration ??= {}; change(c.orchestration); write(root, CONFIG, JSON.stringify(c, null, 2)); };
  for (const n of ['owner', 'plain', 'broken']) { roots[n] = await w.project(n, { 'src/a.js': 'export const a = 1;\n' }); commitAll(roots[n]); }
  set(roots.owner, (o) => { o.modelTiers = { ...o.modelTiers, code: { ...o.modelTiers?.code, claudeModel: 'owner-code-model', genericModel: 'owner-generic-model' } }; }); set(roots.broken, (o) => { o.director = { ...o.director, engine: 'nonsense-engine' }; });
  const roles = path.join(roots.owner, '.omp/config.yml'); fs.writeFileSync(roles, fs.readFileSync(roles, 'utf8').replace(/^ {2}default: .*$/m, '  default: owner-omp-model'));
  const facts = async (n, tag) => {
    const root = roots[n]; const h = host(p, root, `${n}-${tag}`, {}); h.say('Change the constant a in src/a.js to 2.'); const id = `${n}-${tag}`; const denied = h.agent(id, 'Change the constant a in src/a.js to 2.', 'src/a.js').denied; const x = host(p, root, `${n}-${tag}-cx`, { CLAUDECODE: '', UKIT_HOST: 'codex' }); x.mission('capture', 'Change the constant a in src/a.js to 3.'); const codex = line(x.mission('dispatch', 'start', `${id}-cx`, 'Change the constant a in src/a.js to 3.', '--agent', 'feature-implementer', '--files', 'src/a.js'));
    const sent = (y, t) => y.events(y.active()).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === t).map((e) => ({ host: e.data.host, lane: e.data.lane, tier: e.data.tier, director: e.data.director }))[0] ?? null; h.hook('PostToolUse', 'Agent', { tool_use_id: id, tool_input: { prompt: 'x' }, tool_response: { status: 'completed', content: [{ type: 'text', text: 'done' }] } }); h.hook('PreToolUse', 'Agent', { tool_use_id: `${id}-m`, tool_input: { description: 'named', subagent_type: 'feature-implementer', model: 'owner-code-model', prompt: 'Change the constant a in src/a.js to 2.' } }); const asked = h.events(h.active()).find((e) => e.kind === 'dispatch' && e.data.toolUseId === `${id}-m`)?.data.requestedTier ?? null; const status = await w.ukit(root, ['status']); const doctor = await w.ukit(root, ['doctor']); const o = readJson(path.join(root, CONFIG)).orchestration;
    return { setting: { code: o.modelTiers?.code ?? null, engine: o.director?.engine ?? null }, denied, claude: sent(h, id), asked, codex, codexSent: sent(x, `${id}-cx`), status: status.out.split('\n').filter((l) => /worker lanes|director|preset|invalid|must be one of/i.test(l)), doctor: { code: doctor.code, lines: doctor.out.split('\n').filter((l) => /director|must be one of/i.test(l)) }, omp: fs.readFileSync(path.join(root, '.omp/config.yml'), 'utf8').match(/^ {2}default: (.*)$/m)?.[1] ?? null };
  };
  at.before = { owner: await facts('owner', 'b'), plain: await facts('plain', 'b') }; at.update = [(await w.ukit(roots.owner, ['update'])).code]; for (const n of ['plain', 'broken']) at.update.push((await w.ukit(roots[n], ['install'])).code); at.to = w.globalVersion(); at.installed = Object.values(roots).map((r) => readJson(path.join(r, '.claude/ukit/.ukit/install.json')).version);
  at.after = {}; for (const n of Object.keys(roots)) at.after[n] = await facts(n, 'a'); set(roots.broken, (o) => { o.director.engine = 'claude-code'; }); at.corrected = await facts('broken', 'c'); return at;
}
