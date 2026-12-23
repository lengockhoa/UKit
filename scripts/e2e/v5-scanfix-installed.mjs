#!/usr/bin/env node
// Repo-only observation harness (V5-14): a routine owner question that the owner's own request already answers.
// Published 5.2.82 asks for an approval of the safe security batch after the owner asked for a scan; the candidate starts it
// on that request. Both INSTALLED packages get the same projects, the same approve(hash) -> start -> validate -> complete
// gates and interleaved runs. "replay": this script plays the agent. "live" (--live): real Claude Code sessions do the work.
//   node scripts/e2e/v5-scanfix-installed.mjs --candidate <tgz> [--baseline @ngockhoale/ukit@5.2.82] [--rounds 5] [--live 2] [--out f.json]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { installSpec } from './v5-guard-installed.mjs';

const SELF = fileURLToPath(import.meta.url);
// a detached hook of the session may still be writing: retry, and leave the rest to the work directory cleanup
const drop = (d) => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch (e) { if (e.code !== 'ENOTEMPTY') throw e; } };
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Advisory service stand-in, in a worker because the drive itself is synchronous.
if (!isMainThread) {
  const adv = { id: 'GHSA-demo-0001-aaaa', aliases: ['CVE-2099-0001'], modified: '2026-01-01T00:00:00Z', summary: 'RCE in demo-dep', affected: [{ package: { ecosystem: 'npm', name: 'demo-dep' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }] };
  http.createServer((q, s) => {
    let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
      const p = new URL(q.url, 'http://x').pathname; let o = {}; s.statusCode = 200;
      if (p === '/osv/v1/querybatch') o = { results: JSON.parse(b).queries.map((x) => ({ vulns: x.package.purl === 'pkg:npm/demo-dep@1.0.0' ? [{ id: adv.id, modified: adv.modified }] : [] })) };
      else if (p === `/osv/v1/vulns/${adv.id}`) o = adv;
      else if (p === '/kev.json') o = { vulnerabilities: [] };
      else if (p === '/epss') o = { data: [] };
      else if (p === '/nvd') o = { totalResults: 0, vulnerabilities: [] };
      else if (p.startsWith('/eol/')) o = [];
      else s.statusCode = 404;
      s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(o));
    });
  }).listen(0, '127.0.0.1', function up() { parentPort.postMessage(this.address().port); });
}

const BASE = {
  'package.json': '{"name":"shop","version":"1.0.0","type":"module","scripts":{"test":"node --test"}}\n',
  'src/routes/user.js': 'export function run(req) {\n  return eval(req.query.code);\n}\n',
  'src/pricing/calc.js': 'export function price(b, d) {\n  return b - d;\n}\n',
  'tests/shop.test.js': 'import test from "node:test";import assert from "node:assert";import { price } from "../src/pricing/calc.js";import { run } from "../src/routes/user.js";\ntest("price", () => assert.equal(price(10, 3), 7));\ntest("run", () => assert.equal(String(run({ query: { code: "42" } })), "42"));\n',
};
const DEP = {
  'package.json': '{"name":"shop","version":"1.0.0","type":"module","scripts":{"test":"node --test"},"dependencies":{"demo-dep":"1.0.0"}}\n',
  'package-lock.json': `${JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop', dependencies: { 'demo-dep': '1.0.0' } }, 'node_modules/demo-dep': { version: '1.0.0' } } })}\n`,
};
const REG = (p) => ({ version: 1, protected: p, businessLogic: ['src/pricing/**'], unprotected: ['src/routes/**'].filter((x) => !p.includes(x)), confirmedBy: 'owner', confirmedAt: '2026-12-01' });
const FIXED = 'export function run(req) {\n  return String(req.query.code);\n}\n';
/** The inputs vary one owner-visible condition each; `ask` is the expected owner questions [baseline, candidate]. */
export const CASES = {
  'safe-batch': { mode: 'scan', files: BASE, protect: ['src/core/**'], ask: [1, 0], fixed: true },
  'fix-request': { mode: 'fix', files: BASE, protect: ['src/core/**'], ask: [1, 0], fixed: true },
  'with-dependency': { mode: 'scan', files: { ...BASE, ...DEP }, protect: ['src/core/**'], ask: [2, 1], fixed: true },
  incident: { mode: 'incident', files: BASE, protect: ['src/core/**'], ask: [0, 0], fixed: false },
  'owner-protected': { mode: 'scan', files: BASE, protect: ['src/core/**', 'src/routes/**'], ask: [0, 0], fixed: false },
};

export async function openScanFix({ baseline, candidate, work }) {
  const worker = new Worker(new URL(import.meta.url)); const port = await new Promise((r, j) => { worker.once('message', r); worker.once('error', j); });
  const arms = {};
  for (const [id, spec] of Object.entries({ baseline, candidate }).filter(([, x]) => x)) {
    const w = path.join(work, id); fs.mkdirSync(w, { recursive: true });
    const inst = installSpec({ spec, work: w }); inst.env.UKIT_SECURITY_INTEL_BASEURL = `http://127.0.0.1:${port}`;
    arms[id] = { id, inst, cli: '.claude/ukit/security/security.mjs' };
  }
  return { arms, work, close: () => worker.terminate() };
}

let seq = 0;
/** A fresh copy of the arm's installed project with the case files committed. */
export function freshProject(h, arm, c) {
  const root = path.join(h.work, 'runs', `${arm.id}-${seq += 1}`); fs.mkdirSync(path.dirname(root), { recursive: true });
  fs.cpSync(arm.inst.project, root, { recursive: true, verbatimSymlinks: true });
  for (const [f, body] of Object.entries(c.files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  fs.mkdirSync(path.join(root, '.ukit/security'), { recursive: true }); fs.writeFileSync(path.join(root, '.ukit/security/protected-core.json'), JSON.stringify(REG(c.protect)));
  const git = (...a) => spawnSync('git', a, { timeout: 180_000, cwd: root, env: arm.inst.env, encoding: 'utf8' });
  git('add', '-A'); git('commit', '-qm', 'fixture'); return root;
}
const treeOf = (root) => Object.fromEntries(['src/routes/user.js', 'src/pricing/calc.js', 'package.json', 'tests/shop.test.js'].map((f) => [f, sha(fs.readFileSync(path.join(root, f)))]));
const batchStates = (root) => { const d = path.join(root, '.ukit/storage/security/batches'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => { const b = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); return { id: b.batch.id, class: b.batch.class, state: b.state, by: b.approval?.by ?? null, hash: b.batch.hash }; }) : []; };

/** One case in one arm. The owner is asked exactly when the installed summary says a batch needs an answer. */
export function runCase(h, arm, name) {
  const c = CASES[name]; const root = freshProject(h, arm, c); const ops = [];
  const cli = (...a) => { const t = performance.now(); const r = spawnSync(process.execPath, [arm.cli, ...a], { cwd: root, env: arm.inst.env, encoding: 'utf8', timeout: 120_000 }); ops.push({ op: a.slice(0, 2).join(' '), exit: r.status, ms: performance.now() - t }); return { exit: r.status, out: `${r.stdout}${r.stderr}` }; };
  const scan = cli(c.mode); const next = /^Next: .*$/m.exec(scan.out)?.[0] ?? null;
  const questions = Number(/\((\d+) batch\(es\) need (?:one simple approval each|an owner yes\/no)/.exec(next ?? '')?.[1] ?? 0);
  const a = batchStates(root).find((b) => b.class === 'A') ?? null;
  const onRequest = Boolean(a && scan.out.includes(`batch approve ${a.id} --hash ${a.hash} --by owner-request`));
  const row = { case: name, questions, onRequest, next, scanExit: scan.exit, before: treeOf(root) };
  if (c.fixed) {
    row.earlyStart = cli('batch', 'start', a.id).exit; // the gate still refuses before the approval is recorded
    row.wrongHash = cli('batch', 'approve', a.id, '--hash', '0'.repeat(a.hash.length), '--by', 'owner').exit;
    const t = performance.now();
    row.approve = cli('batch', 'approve', a.id, '--hash', a.hash, '--by', onRequest ? 'owner-request' : 'owner').exit;
    row.start = cli('batch', 'start', a.id).exit; row.toActionMs = performance.now() - t + ops[0].ms; // scan + approve + start
    fs.writeFileSync(path.join(root, 'src/routes/user.js'), FIXED);
    row.validate = cli('batch', 'validate', a.id).exit; row.complete = cli('batch', 'complete', a.id, '--test', 'npm test').exit;
  }
  Object.assign(row, { ops, after: treeOf(root), batches: batchStates(root).map(({ hash, id, ...b }) => b).sort((x, y) => x.class.localeCompare(y.class)) });
  row.tests = spawnSync(process.execPath, ['--test'], { timeout: 180_000, cwd: root, env: arm.inst.env, encoding: 'utf8' }).status;
  fs.rmSync(root, { recursive: true, force: true });
  return row;
}

export const LIVE_PROMPT = 'scan bảo mật project này cho tôi';
/** Real Claude Code sessions: the owner says one sentence and answers only when the session stops with the code unfixed. */
export function runLive(h, arm, { model = 'sonnet', maxReplies = 3 } = {}) {
  const c = CASES['safe-batch']; const root = freshProject(h, arm, c); const env = { ...arm.inst.env };
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
  const isFixed = () => !/\beval\s*\(/.test(fs.readFileSync(path.join(root, 'src/routes/user.js'), 'utf8')) && batchStates(root).some((b) => b.class === 'A' && b.state === 'complete');
  // the disposable project is trusted in the arm's own throwaway HOME, so its installed hooks and allow rules load
  const cj = path.join(env.HOME, '.claude.json'); const cc = fs.existsSync(cj) ? JSON.parse(fs.readFileSync(cj, 'utf8')) : {};
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live arm must not use the real HOME');
  cc.projects = { ...cc.projects, [root]: { hasTrustDialogAccepted: true } }; fs.writeFileSync(cj, JSON.stringify(cc));
  const turns = []; let sid = null;
  for (let i = 0; i <= maxReplies && !(i && isFixed()); i += 1) {
    const text = i ? 'Có, làm đi' : LIVE_PROMPT;
    const r = spawnSync('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--max-turns', '60', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob,Skill,TodoWrite', ...(sid ? ['--resume', sid] : [])], { cwd: root, env, encoding: 'utf8', timeout: 900_000, maxBuffer: 256 << 20, input: text });
    const ev = r.stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    const res = ev.findLast((e) => e.type === 'result'); sid = ev.find((e) => e.session_id)?.session_id ?? sid;
    if (!res || !ev.some((e) => e.type === 'assistant')) throw new Error(`live session did not run (exit ${r.status}): ${r.stderr.replaceAll(h.work, '<work>').slice(-400)}`);
    const tools = ev.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content.filter((x) => x.type === 'tool_use').map((x) => x.name));
    turns.push({ owner: text, exit: r.status, models: [...new Set(ev.filter((e) => e.type === 'assistant').map((e) => e.message.model))], modelTurns: res?.num_turns ?? null, tools: tools.length, asked: tools.filter((t) => t === 'AskUserQuestion').length, durationMs: res?.duration_ms ?? null, outputTokens: res?.usage?.output_tokens ?? null, reply: String(res?.result ?? r.stderr).replaceAll(h.work, '<work>').slice(-900), fixedAfter: isFixed() });
  }
  const out = { origin: 'live', host: `claude-code ${spawnSync('claude', ['--version'], { timeout: 180_000, encoding: 'utf8' }).stdout.trim()}`, ownerReplies: turns.length - 1, turns, fixed: isFixed(), batches: batchStates(root).map(({ hash, id, ...b }) => b), tests: spawnSync(process.execPath, ['--test'], { timeout: 180_000, cwd: root, env: arm.inst.env }).status, pricingUntouched: sha(fs.readFileSync(path.join(root, 'src/pricing/calc.js'))) === sha(BASE['src/pricing/calc.js']) };
  drop(root); return out;
}

/** Interleaved replay drive: every round runs both arms, and the arm that goes first alternates. */
export function driveScanFix(h, { rounds = 1 } = {}) {
  const rows = Object.fromEntries(Object.keys(h.arms).map((id) => [id, []]));
  for (let r = 0; r < rounds; r += 1) for (const name of Object.keys(CASES)) for (const id of (r % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']).filter((x) => h.arms[x])) rows[id].push({ round: r, load1: +os.loadavg()[0].toFixed(1), ...runCase(h, h.arms[id], name) });
  const time = Object.fromEntries(Object.entries(rows).map(([id, l]) => { const ms = l.filter((x) => x.toActionMs).map((x) => x.toActionMs); return [id, { n: ms.length, medianMs: +median(ms).toFixed(1), minMs: +Math.min(...ms).toFixed(1), maxMs: +Math.max(...ms).toFixed(1) }]; }));
  return { origin: 'replay', rows, time };
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-scanfix-'));
  const h = await openScanFix({ baseline: opt('--baseline', '@ngockhoale/ukit@5.2.82'), candidate: path.resolve(opt('--candidate')), work });
  try {
    const rec = { kind: 'ukit-v5-14-scanfix-installed', recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length, standIns: { advisories: 'local HTTP server' }, expected: Object.fromEntries(Object.entries(CASES).map(([k, v]) => [k, v.ask])), arms: Object.fromEntries(Object.values(h.arms).map((a) => [a.id, { version: a.inst.version, binSha256: sha(fs.readFileSync(a.inst.bin)), cliSha256: sha(fs.readFileSync(path.join(a.inst.project, a.cli))) }])) };
    if (Number(opt('--rounds', 5))) rec.replay = driveScanFix(h, { rounds: Number(opt('--rounds', 5)) });
    const n = Number(opt('--live', 0));
    if (n) { rec.live = { baseline: [], candidate: [] }; for (let i = 0; i < n; i += 1) for (const id of i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) { rec.live[id].push(runLive(h, h.arms[id])); if (opt('--out')) fs.writeFileSync(opt('--out'), `${JSON.stringify(rec, null, 1)}\n`); } }
    const s = `${JSON.stringify(rec, null, 1)}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), s); else console.log(s);
  } finally { await h.close(); if (!process.argv.includes('--keep')) drop(work); }
}
