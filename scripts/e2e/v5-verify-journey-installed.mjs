#!/usr/bin/env node
// Repo-only observation harness (V5-10): one long owner task from entry to closure on an INSTALLED package. The hook commands
// of the installed .claude/settings.json and the installed `ukit mission` CLI admit the master, bind a worker and a real test
// job, read an advisor review, survive an interruption and decide closure from checks that really ran.
// "replay": this script plays the agent and Codex is a local recorder; no model and no network take part.
//   node scripts/e2e/v5-verify-journey-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out f.json]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, installSpec } from './v5-guard-installed.mjs';
import { clean, host, sibling } from './v5-stop-journey-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
export const MASTER = `Fix the CSV export of this project and prove it with tests.

1. Fix the quoted comma defect in src/csv.js so that a quoted field keeps its comma.
2. Add a test for an empty line in tests/csv.test.mjs.
3. Keep the exported function name split unchanged.

Do not publish.

${Array.from({ length: 12 }, (_, i) => `Note ${i + 1}: the export file of customer ${i + 1} is read by the billing job every night, so its column order stays as it is today.`).join('\n')}

A1. Export the constant LIMIT_B7Q with the value 4096 from src/csv.js.
`;
export const STEER = 'Also raise LIMIT_B7Q from 4096 to 8192 in src/csv.js.';
/** Written to disk before the first step; the test compares the run with it. */
export const EXPECTED = { openFirst: 'not-closable', failedCheckExit: 1, partial: 'not-closable', closed: 'closable', afterSteer: 'not-closable', afterEdit: 'not-closable', final: 'closable' };

const CODEX = `#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);const val=(k)=>{const i=a.indexOf(k);return i>=0?a[i+1]:null;};
if(a[0]!=='exec'||a.includes('--help')){console.log('codex-recorder');process.exit(0);}
let b='';process.stdin.on('data',(d)=>{b+=d;});process.stdin.on('end',()=>{fs.writeFileSync(process.env.UKIT_REC_PACKET,b);fs.writeFileSync(val('-o'),fs.readFileSync(process.env.UKIT_REC_ANSWER));});
`;
const CODE = {
  broken: 'export const split = (l) => l.split(",");\n',
  fixed: (n) => `export const LIMIT_B7Q = ${n};\nexport const split = (l) => (l === "" ? [] : l.match(/("[^"]*"|[^,]+)/g).map((f) => f.replace(/^"|"$/g, "")));\n`,
};
const TEST = (n) => `import test from "node:test";\nimport assert from "node:assert/strict";\nimport * as csv from "../src/csv.js";\ntest("quoted comma", () => assert.deepEqual(csv.split('a,"b,c"'), ["a", "b,c"]));\ntest("empty line", () => assert.deepEqual(csv.split(""), []));\ntest("limit", () => assert.equal(csv.LIMIT_B7Q, ${n}));\n`;

export async function driveVerifyJourney(inst) {
  inst = { ...inst, env: { ...inst.env, CLAUDECODE: '1', UKIT_HOST: 'claude-code' } }; const S = 'owner-1'; const P = inst.project; const h = host(inst, S); const rows = {}; const ms = {}; const c = (t) => clean(inst, t).trim();
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true }); fs.writeFileSync(path.join(P, rel), text); };
  const row = (id, ...a) => { const at = performance.now(); const r = h.m(...a); ms[id] = Math.round(performance.now() - at); rows[id] = { cmd: a.join(' '), exit: r.exit, out: c(r.out) }; return r; };
  const verdict = (id) => { row(id, 'close-check'); const r = rows[id]; r.verdict = /close-check: ([\w-]+)/.exec(r.out)?.[1] ?? null; r.open = [...r.out.matchAll(/^\[UKit\] {3}- (R-\d+): (.*)$/gm)].map((x) => [x[1], x[2]]); };
  const gate = (id) => { const r = h.stop(); rows[id] = { blocked: r.blocked.map(c), exit: r.exit }; };
  const actual = () => spawnSync(process.execPath, ['--test', 'tests/csv.test.mjs'], { timeout: 180_000, cwd: P, env: inst.env }).status;

  put('package.json', '{"name":"guard-demo","version":"1.0.1","type":"module","scripts":{"test":"node --test tests/csv.test.mjs"}}\n');
  put('src/csv.js', CODE.broken); put('tests/csv.test.mjs', TEST(4096)); git(inst, 'add', 'package.json', 'src', 'tests'); git(inst, 'commit', '-qm', 'before');
  const plan = path.join(inst.home, 'expected.json'); fs.writeFileSync(plan, JSON.stringify(EXPECTED)); rows.expected = { ...JSON.parse(fs.readFileSync(plan, 'utf8')) };
  // --- entry: the whole master through the prompt hook
  const at0 = performance.now(); h.say(MASTER); ms.entry = Math.round(performance.now() - at0);
  const active = JSON.parse(fs.readFileSync(path.join(h.storage, 'mission/active.json'), 'utf8')); const mission = active.sessions[S].missionId;
  const graph = () => JSON.parse(fs.readFileSync(path.join(h.storage, 'mission', mission, 'graph.json'), 'utf8')); const reqs = () => { const g = graph(); return Object.values((g.state ?? g).reqs); };
  const tasks = () => { const g = graph(); return Object.values((g.state ?? g).tasks); };
  const runs = () => h.kinds('verify.run').length; const proofs = () => h.kinds('ac.update').filter((e) => e.data?.status === 'verified' || e.data?.patch?.status === 'verified').length;
  const p1 = h.m('detail', 'P-1').out; let stored = null; try { stored = JSON.parse(p1).text; } catch { stored = p1; }
  rows.entry = { bytes: Buffer.byteLength(MASTER), verbatim: stored === MASTER || p1.includes(MASTER.trim()), sha: sha(MASTER), requirements: reqs().map((r) => ({ id: r.id, prompt: r.promptId, kind: r.kind, text: r.text, inMaster: MASTER.includes(r.text) })) };
  const idOf = (part) => reqs().find((r) => r.text.includes(part))?.id; const acOf = (part) => tasks().find((t) => t.reqIds.includes(idOf(part)))?.acIds[0];
  rows.ids = { quoted: idOf('quoted comma'), empty: idOf('empty line'), name: idOf('function name split'), appendix: idOf('LIMIT_B7Q'), publish: idOf('Do not publish') };
  verdict('open-first'); gate('stop-open');
  // --- a worker claims success, but the check it names fails
  rows.worker = { context: c(h.agent('d1', '[ukit-task T-1] fix src/csv.js').raw) }; h.agentDone('d1', 'All done, every test passes.');
  verdict('worker-claim'); row('failed-check', 'verify', acOf('quoted comma'), 'test', 'npm test', '--run');
  row('no-such-check', 'verify', acOf('quoted comma'), 'test', 'npm run missing-check', '--run'); rows['no-such-check'].out = rows['no-such-check'].out.replace(/\S+-debug-0\.log/, '<log>'); rows['failed-check'].actual = actual();
  verdict('after-failed-check');
  // --- the real edit, a real background test job, its missing end
  h.hook('PreToolUse', 'Edit', { tool_use_id: 'e1', tool_input: { file_path: path.join(P, 'src/csv.js'), old_string: CODE.broken, new_string: CODE.fixed(4096) } });
  put('src/csv.js', CODE.fixed(4096)); h.hook('PostToolUse', 'Edit', { tool_use_id: 'e1', tool_input: { file_path: path.join(P, 'src/csv.js') }, tool_response: { success: true } });
  const job = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { timeout: 180_000, cwd: P, stdio: 'ignore' });
  row('job-start', 'job', 'start', 'j1', 'npm test', '--pid', String(job.pid)); row('job-running', 'job', 'status');
  const gone = new Promise((r) => { job.on('exit', r); }); job.kill('SIGKILL'); await gone; // the runner dies without reporting back
  // --- the session ends and a new one resumes from disk
  h.hook('PreCompact', null, { trigger: 'auto' }); const back = h.hook('SessionStart', null, { source: 'compact' }); row('restore', 'restore');
  rows.resume = { sameMission: JSON.parse(fs.readFileSync(path.join(h.storage, 'mission/active.json'), 'utf8')).sessions[S].missionId === mission, missions: h.missions().length, context: c(back.raw.slice(Math.max(0, back.raw.indexOf('[mission')))) }; row('recall-appendix', 'detail', rows.ids.appendix);
  row('job-after-loss', 'job', 'reconcile', 'j1'); row('job-status-after-loss', 'job', 'status');
  // --- checks close what they name, one by one
  for (const [id, part] of [['check-quoted', 'quoted comma'], ['check-empty', 'empty line'], ['check-name', 'function name split']]) row(id, 'verify', acOf(part), 'test', 'npm test', '--run');
  verdict('partial'); const before = runs(); row('check-rest', 'verify', 'all', 'test', 'npm test', '--run'); rows['check-rest'].actual = actual(); rows['check-rest'].runs = runs() - before;
  // --- an independent look with the original, the diff and the evidence
  const bin = path.join(inst.home, 'recorder'); fs.mkdirSync(bin, { recursive: true }); fs.writeFileSync(path.join(bin, 'codex'), CODEX, { mode: 0o755 }); if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'codex.cmd'), '@node "%~dp0codex" %*\r\n');
  const packet = path.join(bin, 'packet'); const answer = path.join(bin, 'answer'); fs.writeFileSync(answer, JSON.stringify({ assessment: 'on-track', summary: 'recorded', items: [] }));
  const sol = spawnSync(process.execPath, ['.claude/ukit/runtime/sol-review.mjs', 'advise', '--session', S, '--stage', 'review', '--question', 'Is every numbered requirement met by this diff?'], { cwd: P, env: { ...inst.env, PATH: `${bin}${path.delimiter}${inst.env.PATH}`, CLAUDE_CODE_SESSION_ID: S, UKIT_REC_PACKET: packet, UKIT_REC_ANSWER: answer }, encoding: 'utf8', timeout: 180_000 });
  const sent = fs.existsSync(packet) ? fs.readFileSync(packet, 'utf8') : ''; rows.review = { exit: sol.status, original: sent.includes('A1. Export the constant LIMIT_B7Q with the value 4096'), diff: sent.includes('+export const LIMIT_B7Q = 4096'), effects: [] };
  verdict('closed'); h.hook('PreToolUse', 'Bash', { tool_use_id: 'b1', tool_input: { command: 'npm test' } }); h.hook('PostToolUse', 'Bash', { tool_use_id: 'b1', tool_input: { command: 'npm test' }, tool_response: { stdout: 'pass 3\nfail 0', stderr: '', exitCode: 0, interrupted: false } }); gate('stop-closed'); row('status-closed', 'status'); 
  rows.repeat = { runsBefore: runs() }; verdict('closed-again'); rows.repeat.runsAfter = runs();
  // --- one condition changes after success: only what it touches opens again
  h.say(STEER); rows.steer = { requirements: reqs().map((r) => ({ id: r.id, prompt: r.promptId, status: r.status, text: r.text })) }; verdict('after-steer');
  put('src/csv.js', CODE.fixed(8192)); put('tests/csv.test.mjs', TEST(8192)); verdict('after-edit'); rows['after-edit'].actual = actual();
  row('final-check', 'verify', 'all', 'test', 'npm test', '--run'); rows['final-check'].actual = actual(); verdict('final'); row('detail', 'detail', rows.ids.quoted); row('metrics', 'metrics');
  // --- a check of another installation of the same package proves nothing here, and this task proves nothing there
  const o = host(sibling(inst, 'other-task'), S); o.say('Fix the parser crash in src/parse.js and add tests.'); const oc = o.m('close-check'); rows.other = { exit: oc.exit, verdict: /close-check: ([\w-]+)/.exec(oc.out)?.[1] ?? null, missions: o.missions().length, shared: o.missions().includes(mission) };
  rows.candidate = { head: git(inst, 'rev-parse', 'HEAD').stdout.trim().length, src: sha(fs.readFileSync(path.join(P, 'src/csv.js'))), runs: h.kinds('verify.run').map((e) => ({ ...e.data, sessionKey: e.sessionKey ?? null })), proof: (() => { const g = graph(); const a = (g.state ?? g).acs[tasks().find((t) => t.reqIds.includes(rows.ids.appendix)).acIds[0]]; return { ac: a.id, status: a.status, evidence: a.evidence }; })() };
  return { rows, ms };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); if (!spec) throw new Error('--spec <tgz | package@version> is required');
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-verj-'));
  try {
    const inst = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: dir });
    const rec = { kind: 'ukit-v5-10-verify-journey-installed', version: inst.version, platform: `${process.platform}-${process.arch}`, node: process.version, closureSha256: sha(fs.readFileSync(path.join(inst.project, '.claude/ukit/runtime/mission/closure.mjs'))), ...(await driveVerifyJourney(inst)) };
    const text = `${JSON.stringify(rec, null, 1).replaceAll(dir, '<work>')}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), text); else console.log(text);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
