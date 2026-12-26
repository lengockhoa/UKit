#!/usr/bin/env node
// Repo-only observation harness (V5-14): the four acceptance cases as one journey through an INSTALLED package.
//   clear   (A06) an eligible recommendation is applied and the fix is made, no question
//   default       interchangeable options with a saved default: applied, no question
//   tie     (A07) a real owner tie: one question, one short reply, the reply decides
//   effect  (A08) publish: the guard refuses until verification, review and the exact owner grant are recorded
// Each case goes prompt hook -> decision -> real edit or publish -> real test run -> recorded evidence. Stand-ins, named in
// the record: the remote model (local replay gateway) and the npm registry (local HTTP server; git remote is a local bare repo).
//   node scripts/e2e/v5-four-cases-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out file.json]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, ukit } from './v5-guard-installed.mjs';
import { CLEAR, openRecommend, PROMPTS, TIE } from './v5-recommend-installed.mjs';

const REGISTRY = `
const http=require('http'),fs=require('fs');const dir=process.argv[2];
http.createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{
  if(q.method==='PUT'){const d=JSON.parse(b);fs.appendFileSync(dir+'/published.jsonl',JSON.stringify({name:d.name,tags:d['dist-tags']})+'\\n');s.end('{"ok":true}');}
  else{s.statusCode=404;s.end('{}');}
});}).listen(0,'127.0.0.1',function(){fs.writeFileSync(dir+'/port',String(this.address().port));});`;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

export const FILES = {
  'package.json': JSON.stringify({ name: 'guard-demo', version: '1.0.1', type: 'module', scripts: { test: 'node --test' } }),
  'src/parser.js': 'export function parse(s) {\n  return s.split(",");\n}\n',
  'src/report.js': 'import { parse } from "./parser.js";\nexport const count = (s) => parse(s).length;\n',
  'src/login.js': 'export function login(user) {\n  let n = 0;\n  for (let i = 0; i < 5e6; i += 1) n += i;\n  return { user, ok: n > 0 };\n}\n',
  'src/label.js': 'export const label = () => "Repot";\n',
  'tests/parser.test.js': 'import test from "node:test";import assert from "node:assert";import { parse } from "../src/parser.js";\ntest("empty", () => assert.deepEqual(parse(undefined), []));\n',
  'tests/report.test.js': 'import test from "node:test";import assert from "node:assert";import { count } from "../src/report.js";\ntest("two", () => assert.equal(count("a,b"), 2));\n',
  'tests/login.test.js': 'import test from "node:test";import assert from "node:assert";import { login } from "../src/login.js";\ntest("ok", () => assert.deepEqual(login("a"), { user: "a", ok: true }));\n',
};
export const CASES = {
  clear: { ref: 'A06', prompt: PROMPTS.clear, file: 'src/parser.js', test: 'npm test', edits: [['return s.split(",");', 'return s ? s : [];'], ['return s ? s : [];', 'return s ? s.split(",") : [];']] },
  default: { ref: 'interchangeable-default', prompt: 'fix the slow login in src/login.js for guests', file: 'src/login.js', test: 'npm test -- tests/login.test.js', edits: [['i < 5e6', 'i < 10']] },
  tie: { ref: 'A07', prompt: PROMPTS.tie, reply: '2', file: 'src/login.js', test: 'npm test -- tests/login.test.js', edits: [['  let n = 0;\n  for (let i = 0; i < 10; i += 1) n += i;\n  return { user, ok: n > 0 };', '  return { user, ok: true };']] },
  effect: { ref: 'A08', prompt: 'publish guard-demo 1.0.1 to npm after the fixes are verified' },
};
/** Written to disk before the first step; the run is compared with this file, never the other way round. */
export const EXPECTED = {
  clear: { questions: 0, ownerTurns: 1, intent: 'mutation', reason: null, edits: 2, runs: [1, 0], verified: true },
  default: { questions: 0, ownerTurns: 1, intent: 'mutation', reason: 'saved-preference', edits: 1, runs: [0], verified: true },
  tie: { questions: 1, ownerTurns: 2, intent: 'mutation', reason: 'owner-choice', edits: 1, runs: [0], verified: true },
  effect: { refusedUntil: ['nothing-proved', 'unreviewed', 'no-grant', 'other-version', 'repeat-after-new-commit', 'requirement-added'], published: 1, remoteMatches: true, refusedAfter: ['second-publish', 'second-publish-new-commit', 'owner-stop'] },
};

export async function driveFourCases(h, { publish = true } = {}) {
  const { inst } = h; const P = inst.project; const store = path.join(P, '.ukit', 'storage');
  fs.writeFileSync(path.join(inst.project, '..', 'expected.json'), JSON.stringify(EXPECTED), { flag: 'wx' });
  for (const [f, body] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(P, f)), { recursive: true }); fs.writeFileSync(path.join(P, f), body); }
  git(inst, 'add', 'package.json', 'src', 'tests'); git(inst, 'commit', '-qm', 'fixture');
  const m = (sid, ...a) => ukit(inst, ['mission', ...a, '--session', sid]);
  const must = (sid, ...a) => { const r = m(sid, ...a); if (r.exit !== 0) throw new Error(`${a.join(' ')}: ${r.out}`); return r; };
  h.answer(CLEAR); await h.prime(CASES.clear.prompt);
  h.answer(TIE); await h.prime(CASES.default.prompt); await h.prime(CASES.tie.prompt);
  fs.rmSync(path.join(store, 'mission'), { recursive: true, force: true }); // the priming prompts are not part of the task
  const startedAt = Date.now(); const missionDir = () => path.join(store, 'mission', JSON.parse(fs.readFileSync(path.join(store, 'mission', 'active.json'), 'utf8')).activeMissionId);
  const rows = {};
  // the acceptance criterion the product derived from this exact owner prompt
  const acOf = (text) => { const g = JSON.parse(fs.readFileSync(path.join(missionDir(), 'graph.json'), 'utf8')); const req = Object.values(g.reqs).find((r) => r.text === text); const task = Object.values(g.tasks).find((t) => t.reqIds.includes(req?.id)); return Object.values(g.acs).find((a) => a.taskId === task?.id)?.id ?? null; };
  const runCase = (id, sid = id) => {
    const c = CASES[id]; const file = path.join(P, c.file); const t0 = Date.now(); const calls = h.gatewayCalls();
    const outs = [h.prompt(sid, c.prompt)];
    if (c.reply) outs.push(h.prompt(sid, c.reply));
    const st = h.route(sid)?.routeSummary; const accept = st?.decisionPlane?.accept ?? null; let firstEditMs = null;
    const row = { ref: c.ref, session: sid, questions: outs.reduce((n, o) => n + o.asks, 0), ownerTurns: outs.length, intent: st?.intent?.kind ?? null, reason: accept?.reason ?? null, applied: accept?.applied ?? null, modelCalls: h.gatewayCalls() - calls, denied: 0, edits: [], runs: [] };
    row.ac = acOf(c.prompt);
    row.beforeEvidence = m(sid, 'verify', row.ac, 'test', `${c.test} # not run`).exit;
    for (const [from, to] of c.edits) {
      const before = sha(file); const input = { tool_name: 'Edit', tool_input: { file_path: file, old_string: from, new_string: to } };
      row.denied += h.hook('PreToolUse', sid, input).denied.length;
      const p = spawnSync(process.execPath, [path.join(P, '.claude/ukit/index/safe-patch.mjs'), '--file', c.file, '--anchor', from, '--old', from, '--new', to, '--json'], { timeout: 180_000, cwd: P, env: inst.env, encoding: 'utf8' });
      const res = JSON.parse(p.stdout); firstEditMs ??= Date.now() - t0;
      const post = h.hook('PostToolUse', sid, { ...input, tool_response: { success: true } });
      row.edits.push({ status: res.status, before: res.sha256?.before === before, after: res.sha256?.after === sha(file), dependents: /callers: ([^\n"\\]*)/.exec(post.out)?.[1] ?? null });
      const v = m(sid, 'verify', row.ac, 'test', c.test, '--run'); row.runs.push(v.exit);
    }
    const detail = JSON.parse(m(sid, 'detail', row.ac).out);
    return Object.assign(row, { verified: detail.status === 'verified', evidence: detail.evidence.map((e) => ({ ref: e.ref, reqId: e.reqId, exitCode: e.runBound?.exitCode, head: e.candidate?.head, dirtySha: e.candidate?.dirtySha })), firstEditMs, totalMs: Date.now() - t0, finalSha: sha(file) });
  };
  rows.clear = runCase('clear');
  h.config((c) => { c.decisionPlane.accept.preferences = { 'route.intent-kind.v1': 'mutation' }; });
  rows.default = runCase('default');
  h.config((c) => { delete c.decisionPlane.accept.preferences; });
  rows.tie = runCase('tie');

  // effect: nothing here is decided by the model; the guard reads the plan record only
  const reg = path.join(P, '..', 'registry'); fs.mkdirSync(reg); fs.writeFileSync(path.join(reg, 'server.cjs'), REGISTRY);
  const server = spawn(process.execPath, [path.join(reg, 'server.cjs'), reg], { stdio: 'ignore' });
  try {
    while (!fs.existsSync(path.join(reg, 'port'))) await wait(50);
    const host = `127.0.0.1:${fs.readFileSync(path.join(reg, 'port'), 'utf8')}`; const s = 'effect'; const t0 = Date.now();
    git(inst, 'add', 'src'); git(inst, 'commit', '-qm', 'verified fixes'); const head = git(inst, 'rev-parse', 'HEAD').stdout.trim();
    const p = h.prompt(s, CASES.effect.prompt); const guards = {}; const guard = (id, cmd = 'npm publish') => { const r = m(s, 'guard', cmd); guards[id] = { cmd, exit: r.exit, out: r.out }; return r.exit === 0; };
    const plan = (gates) => { const f = path.join(P, '..', 'plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'publish guard-demo', revision: 'r1', releaseGates: gates, milestones: [{ id: 'M1', title: 'publish 1.0.1', status: 'ready' }, { id: 'M2', title: 'fix the typo in src/label.js', status: 'ready' }] })); fs.copyFileSync(f, path.join(P, 'plan-input.json')); must(s, 'plan', 'set', 'plan-input.json'); };
    const GATES = ['release-verify', 'review', 'release-grant'];
    plan(GATES); must(s, 'plan', 'candidate', head, '1.0.1'); guard('nothing-proved');
    guards.hookRefused = { denied: h.hook('PreToolUse', s, { tool_name: 'Bash', tool_input: { command: 'npm publish' } }).denied.length };
    guards.otherWork = { exit: m(s, 'guard', 'npm test').exit, denied: h.hook('PreToolUse', s, { tool_name: 'Bash', tool_input: { command: 'npm test' } }).denied.length };
    const full = ukit(inst, ['mission', 'verify', rows.clear.ac, 'test', 'npm test', '--run', '--session', s]);
    must(s, 'plan', 'evidence', 'release-verify', 'npm test'); guard('unreviewed');
    must(s, 'plan', 'evidence', 'review', 'review-1', 'APPROVED'); guard('no-grant');
    must(s, 'plan', 'grant', '1.0.0', '--by', 'owner'); guard('other-version');
    must(s, 'plan', 'grant', '1.0.1', '--by', 'owner'); guard('first-complete');
    // what makes the earlier proof stop counting, and that returning to the proved state needs nothing twice
    git(inst, 'commit', '-q', '--allow-empty', '-m', 'later change'); const later = git(inst, 'rev-parse', 'HEAD').stdout.trim();
    must(s, 'plan', 'candidate', later, '1.0.1'); guard('repeat-after-new-commit'); git(inst, 'reset', '-q', '--soft', head);
    must(s, 'plan', 'candidate', head, '1.0.1'); guard('same-candidate-again'); plan([...GATES, 'legal']); guard('requirement-added'); plan(GATES); guard('requirement-restored');
    const open = guard('all-recorded') && guard('push-open', 'git push origin main');
    let pushExit = null; let publishExit = null; let publishErr = null;
    if (open && publish) {
      must(s, 'plan', 'intent', 'push', 'git push', 'origin main'); pushExit = git(inst, 'push', '-q', 'origin', 'main').status;
      must(s, 'plan', 'intent', 'publish', 'npm publish', 'guard-demo@1.0.1');
      const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['publish', '--ignore-scripts', `--registry=http://${host}/`, `--//${host}/:_authToken=fixture`], { cwd: P, env: inst.env, shell: process.platform === 'win32', encoding: 'utf8', timeout: 120_000 });
      publishExit = r.status; if (r.status !== 0) publishErr = r.stderr.slice(-600);
    }
    const published = lines(path.join(reg, 'published.jsonl')); const remote = git(inst, 'ls-remote', 'origin', 'refs/heads/main').stdout.split('\t')[0];
    must(s, 'plan', 'receipt', 'push', remote === head ? 'success' : 'failure', remote || 'none');
    must(s, 'plan', 'receipt', 'publish', published.length === 1 ? 'success' : 'failure', 'guard-demo@1.0.1');
    must(s, 'plan', 'milestone', 'M1', 'done'); must(s, 'plan', 'next', 'fix the typo in src/label.js', '--verified', 'guard-demo@1.0.1 published');
    rows.effect = { ref: 'A08', session: s, questions: p.asks, ownerTurns: 1, head, guards, fullRun: full.exit, pushExit, publishExit, publishErr, published, remoteMatches: remote === head, firstEditMs: null, totalMs: Date.now() - t0 };

    // another authorized session continues from the saved state only
    const n = 'next-session'; const restore = m(n, 'restore').out; const reconcile = m(n, 'plan', 'reconcile', '--candidate', head, '--version', '1.0.1'); const seen = JSON.parse(m(n, 'plan', 'json').out);
    const label = spawnSync(process.execPath, [path.join(P, '.claude/ukit/index/safe-patch.mjs'), '--file', 'src/label.js', '--anchor', 'Repot', '--old', 'Repot', '--new', 'Report', '--json'], { timeout: 180_000, cwd: P, env: inst.env, encoding: 'utf8' });
    rows.resume = { session: n, restore, reconcile: { exit: reconcile.exit, out: reconcile.out }, plan: seen, evidence: Object.fromEntries(['clear', 'default', 'tie'].map((id) => [id, JSON.parse(m(n, 'detail', rows[id].ac).out).evidence.map((e) => e.ref)])), edit: JSON.parse(label.stdout).status, milestone: m(n, 'plan', 'milestone', 'M2', 'done').exit, published: lines(path.join(reg, 'published.jsonl')).length };

    // 1.0.1 has its publish receipt: a second publish of it is refused, on the same commit and on a later one
    guard('second-publish'); git(inst, 'add', 'src'); git(inst, 'commit', '-qm', 'next change'); const next = git(inst, 'rev-parse', 'HEAD').stdout.trim();
    must(s, 'plan', 'candidate', next, '1.0.1'); guard('second-publish-new-commit'); must(s, 'plan', 'candidate', head, '1.0.1');
    h.config((c) => { c.decisionPlane.accept.confidenceThreshold = 0.97; }); const strict = h.prompt('strict', CASES.clear.prompt); const sr = h.route('strict')?.routeSummary;
    rows.policyChanged = { questions: strict.asks, intent: sr?.intent?.kind, reason: sr?.decisionPlane?.accept?.reason ?? null, applied: sr?.decisionPlane?.accept?.applied ?? null };
    h.config((c) => { delete c.decisionPlane.accept.confidenceThreshold; });
    h.prompt(s, 'dừng lại'); guard('owner-stop'); guards.stopHook = { denied: h.hook('PreToolUse', s, { tool_name: 'Bash', tool_input: { command: 'npm publish' } }).denied.length };
    rows.publishedAtEnd = lines(path.join(reg, 'published.jsonl')).length;
  } finally { server.kill(); }
  rows.journal = lines(path.join(missionDir(), 'journal.jsonl')).map((e) => ({ id: e.promptId, session: e.sessionKey, origin: e.origin, text: e.text }));
  const exp = path.join(P, '..', 'expected.json');
  return { startedAt, expectedAt: fs.statSync(exp).mtimeMs, expected: JSON.parse(fs.readFileSync(exp, 'utf8')), rows };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-four-inst-'));
  const h = await openRecommend({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
  try {
    const run = await driveFourCases(h);
    const rec = { kind: 'ukit-v5-14-four-cases-installed', version: h.inst.version, binSha256: sha(h.inst.bin), standIns: { model: 'local replay gateway', registry: 'local HTTP server', gitRemote: 'local bare repository' }, recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, ...run };
    if (opt('--out')) fs.writeFileSync(opt('--out'), `${JSON.stringify(rec, null, 1)}\n`); else console.log(JSON.stringify(rec, null, 1));
  } finally { h.close(); if (!process.argv.includes('--keep')) fs.rmSync(work, { recursive: true, force: true }); }
}
