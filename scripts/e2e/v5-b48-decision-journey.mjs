#!/usr/bin/env node
// Repo-only: one Auto Decision task from intake to closure, driven through two installed versions and recorded as raw
// observations (no verdicts here; tests/trace/b48/l4-decision-journey.test.js judges them against
// docs/release/evidence/v5-b48-l4-decision-expectations.json). Candidate = `npm pack` of a clean `git archive` of HEAD;
// comparator = the genuine npmjs tarball. Each has its own npm prefix, HOME and CODEX_HOME. The controlled scenarios use a
// counting stand-in for the decision CLI; `live` uses the configured gateway and real Claude Code sessions.
// Usage: node scripts/e2e/v5-b48-decision-journey.mjs --out <json> [--only installed,timing,live] [--reps 5] [--keep]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { PKG, sha256, sriOf, readJson, mkWorld, envFor, sh, globalPkgDir, globalVersion, projectVersion, hook } from './lib/update-world.mjs';
import { SCENARIOS, ask, cap, inline, journal, lanes, longTask, project, PROMPTS, T } from './lib/decision-scenarios.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const ONLY = opt('--only', 'installed,timing,live').split(','); const REPS = Number(opt('--reps', 5)); const OUT = opt('--out'); const PREV = '5.2.83';
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dj-')));
const rec = { kind: 'ukit-v5-b48-decision-journey', startedAt: new Date().toISOString(), scenarios: {} }; const W = {}; const arms = ['prev', 'cand'];
const load = () => Number(os.loadavg()[0].toFixed(1)); const say = (m) => console.error(`[decision +${((Date.now() - Date.parse(rec.startedAt)) / 1000).toFixed(0)}s load ${load()}] ${m}`);
const order = (i) => (i % 2 ? [...arms].reverse() : arms); const kind = (value) => ({ 'route.intent-kind.v1': { value } });

/** Which file really answered: the command on PATH, the package it belongs to, and the hooks the host would run. */
function callers(w, p) {
  const bin = fs.realpathSync(path.join(w.prefix, 'bin', 'ukit')); const s = readJson(path.join(p.dir, '.claude/settings.json')) || {}; const pkg = globalPkgDir(w);
  const files = ['index/route-task.mjs', 'index/decision-accept.mjs', 'index/decision-accept-route.mjs', 'index/unic-decision.mjs', 'runtime/skill-router-core.mjs', 'runtime/mission/hooks.mjs', 'runtime/mission/schedule.mjs', 'runtime/mission/plan.mjs'];
  return { bin: path.relative(w.prefix, bin), packageVersion: globalVersion(w), projectVersion: projectVersion(p.dir), versionOut: sh('ukit', ['--version'], { cwd: p.dir, env: envFor(w) }).out.trim().slice(0, 80), hooks: Object.fromEntries(['UserPromptSubmit', 'PreToolUse', 'PostToolUse'].map((e) => [e, (s.hooks?.[e] || []).flatMap((h) => h.hooks.map((x) => cap(x.command, 160)))])), sameAsPackage: Object.fromEntries(files.map((f) => { const a = path.join(p.dir, '.claude/ukit', f); const b = path.join(pkg, 'template_project/.claude/ukit', f); return [f, fs.existsSync(a) && fs.existsSync(b) && sha256(fs.readFileSync(a)) === sha256(fs.readFileSync(b))]; })) };
}
function installed() {
  const o = { prev: {}, cand: {}, callers: {} }; let i = 0;
  for (const k of Object.keys(SCENARIOS)) for (const a of order(i++)) { say(`${k} ${a}`); const l = load(); const t0 = Date.now(); let r; try { r = SCENARIOS[k](W[a]); } catch (e) { r = { harnessError: String(e?.stack || e).slice(0, 900) }; } o[a][k] = { ...r, load: l, wallMs: Date.now() - t0 }; }
  for (const a of arms) o.callers[a] = callers(W[a], project(W[a], 'callers')); return o;
}
/** The same requests on both versions, interleaved: the prompt hook with the decision off, cached and asked inline, the permission hook, the route helper. */
function timing() {
  const o = { samples: [], bareNodeMs: [] }; const P = {}; for (const a of arms) for (const m of ['off', 'cached', 'inline']) { const p = project(W[a], `time-${m}`, { deadline: null, config: (c) => { if (m === 'inline') inline(c, 1500); if (m === 'off') c.decisionPlane.accept.enabled = false; } }); p.mode('stub', kind('mutation')); P[`${a}-${m}`] = p; }
  for (let i = 0; i < REPS; i++) { say(`timing ${i}`); o.bareNodeMs.push(sh('node', ['-e', '0'], { env: envFor(W.cand) }).ms);
    for (const a of order(i)) for (const m of ['off', 'cached', 'inline']) { const p = P[`${a}-${m}`]; const s = `t-${i}`; const text = PROMPTS[i % 2 ? 0 : 4].text + ` (round ${i})`; const base = { arm: a, mode: m, round: i, load: load() };
      const r = ask(p, s, text); const again = ask(p, s, text); const t0 = Date.now(); hook(p.w, p.dir, 'PreToolUse', 'Edit', { session_id: s, tool_name: 'Edit', tool_use_id: `e${i}`, tool_input: { file_path: path.join(p.dir, 'src/pay.js'), old_string: 'a', new_string: 'b' } }); const permission = Date.now() - t0; const h = p.node('.claude/ukit/index/route-task.mjs', text, '--session-id', s);
      o.samples.push({ ...base, prompt: r.ms, calls: r.calls, repeat: again.ms, repeatCalls: again.calls, permission, route: h.ms, intent: r.intent, playbookId: r.playbookId, afterRepeat: { intent: again.intent, playbookId: again.playbookId } }); } }
  o.note = 'host events are synthetic; the hook commands are the installed ones; milliseconds include process start'; return o;
}

// ---------------------------------------------------------------- live: the configured gateway, then real sessions
const auth = () => Object.fromEntries(['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
function claude(p, text, turns, resume = null) {
  const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(turns), '--permission-mode', 'bypassPermissions', '--model', 'haiku', ...(resume ? ['--resume', resume] : []), text]; const T0 = Date.now(); const ev = [];
  return new Promise((done) => {
    const c = spawn('claude', a, { cwd: p.dir, env: envFor(p.w, auth()), stdio: ['ignore', 'pipe', 'pipe'] }); let buf = ''; let err = ''; const kill = setTimeout(() => c.kill('SIGKILL'), 900000); c.stderr.on('data', (d) => { err += d; });
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const j = T.json(buf.slice(0, i)); buf = buf.slice(i + 1); if (j) ev.push({ at: Date.now() - T0, j }); } });
    c.on('close', (code) => { clearTimeout(kill); const tools = new Map(); for (const { at, j } of ev) for (const q of Array.isArray(j.message?.content) ? j.message.content : []) { if (q.type === 'tool_use') tools.set(q.id, { id: q.id, name: q.name, worker: Boolean(j.parent_tool_use_id), from: at, input: cap(JSON.stringify(q.input), 400) }); if (q.type === 'tool_result' && tools.has(q.tool_use_id)) { const t = tools.get(q.tool_use_id); t.to = at; t.error = Boolean(q.is_error); t.result = cap(typeof q.content === 'string' ? q.content : JSON.stringify(q.content), 400); } }
      const init = ev.find((e) => e.j.subtype === 'init')?.j; const res = ev.find((e) => e.j.type === 'result')?.j; done({ command: `claude ${a.slice(0, -1).join(' ')} <prompt>`, prompt: text, exit: code, ms: Date.now() - T0, sessionId: init?.session_id ?? null, hostVersion: init?.claude_code_version ?? null, model: init?.model ?? null, tools: [...tools.values()], turns: res?.num_turns ?? null, output: res?.usage?.output_tokens ?? null, result: cap(res?.result, 900), stderr: res ? '' : cap(err, 300) }); });
  });
}
const ORDER = {
  'package.json': '{"name":"order","version":"1.0.0","scripts":{"test":"node --test test/*.test.js"}}\n',
  'src/order.js': 'exports.total = (items, coupon) => {\n  const sum = items.reduce((s, i) => s + i.price, 0);\n  return coupon ? sum - coupon : sum;\n};\n',
  'src/invoice.js': "const { total } = require('./order.js');\nexports.invoice = (items, coupon) => ({ lines: items.length, total: total(items, coupon) });\n",
  'test/order.test.js': "const t = require('node:test'); const a = require('node:assert'); const { total } = require('../src/order.js');\nt('an order', () => {\n  a.equal(total([{ price: 2, qty: 3 }]), 6);\n  a.equal(total([{ price: 0.1, qty: 3 }]), 0.3);\n  a.equal(total([{ price: 10, qty: 2 }], 0.25), 15);\n  a.equal(total([{ price: 10, qty: 1 }], 2), 0);\n});\n",
};
async function live() {
  const o = { gateway: null }; const extra = { home: os.homedir() }; say('live gateway'); o.gateway = longTask(mkSub('gw'), { mode: 'live', extra }); if (!Object.keys(auth()).length) return { ...o, sessions: { skipped: 'no provider variables in the environment' } };
  const calls = (p) => p.calls().map((c) => ({ mode: c.mode, keys: c.keys, status: c.status ?? null, observedModel: c.observedModel ?? null, answers: c.answers ?? null, ms: c.ms })); const seen = (p) => ({ calls: calls(p), dispatch: journal(p, 'dispatch').map((e) => e.data), tests: journal(p, 'test', 'evidence.add').map((e) => e.data), playbooks: journal(p, 'playbook.injected').map((e) => e.data), receipts: p.receipts(), route: p.state()?.routeSummary ? { intent: p.state().routeSummary.intent?.kind, playbookId: p.state().routeSummary.playbookId, lane: p.state().routeSummary.executionMode, escalatedLane: p.state().routeSummary.escalatedLane ?? null, reason: p.state().routeSummary.escalateReason ?? null } : null, changed: p.git('status', '--porcelain').stdout.split('\n').filter(Boolean).map((l) => l.slice(3)), finalTest: p.node('--test', 'test/order.test.js').exit });
  say('live long task'); const p = project(mkSub('long'), 'order', { files: ORDER }); p.mode('live', {}, extra); const text = 'Fix total() in src/order.js so the test test/order.test.js passes'; const l0 = load();
  const s1 = await claude(p, `${text}. It has several defects. Fix exactly ONE failing assertion per step and run \`node --test test/order.test.js\` after every step as a Bash command of its own (nothing before or after it on the command line), even when you already see the next defect. Do two such steps and then stop and tell me the remaining failure. Do not edit the test.`, 24);
  const s2 = await claude(p, `It still fails. Run \`node .claude/ukit/index/route-task.mjs "${text}" --session-id ${s1.sessionId}\` first. Then hand the rest to one Agent (subagent_type general-purpose) with the prompt "${text}. Files: src/order.js". When it is done run \`node --test test/order.test.js\` yourself, and then \`ukit mission verify AC-1 test npm test --run --files src/order.js\`.`, 24, s1.sessionId); o.long = { load: l0, sessions: [s1, s2], ...seen(p), close: p.mission(s1.sessionId, 'close-check', '--json').json };
  say('live three assignments'); const q = project(mkSub('lanes'), 'order', { files: ORDER }); q.mode('live', {}, extra); const s3 = await claude(q, 'Start exactly three agents in one message (Agent tool, subagent_type "general-purpose"), each with exactly this prompt. 1: "Read src/order.js and src/invoice.js and report which functions they export. Do not edit anything." 2: "Fix total() in src/order.js so it multiplies price by qty and run its test. Files: src/order.js" 3: "Decide the architecture trade-off: store prices as cents or as decimals across the order and invoice modules. Do not edit." Then summarise the three answers in three lines.', 16); o.three = { load: load(), sessions: [s3], ...seen(q), schedule: q.mission(s3.sessionId, 'schedule-report', '--json').json }; return o;
}
const mkSub = (n) => ({ ...W.cand, root: fs.mkdirSync(path.join(W.cand.root, `live-${n}`), { recursive: true }) ?? path.join(W.cand.root, `live-${n}`) });

try {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8', timeout: 60000 }).stdout.trim(); const boot = mkWorld(BASE, 'boot'); const packs = path.join(BASE, 'packs'); fs.mkdirSync(packs); const tree = path.join(BASE, 'src'); fs.mkdirSync(tree);
  spawnSync('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', tree], { cwd: REPO, timeout: 120000 }); const info = JSON.parse(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: tree, env: envFor(boot) }).stdout)[0]; const tgz = path.join(packs, info.filename.replace('@', '').replace('/', '-'));
  sh('npm', ['pack', `${PKG}@${PREV}`, '--pack-destination', packs, '--silent'], { cwd: packs, env: envFor(boot) }); const prevTgz = path.join(packs, `ngockhoale-ukit-${PREV}.tgz`);
  const put = (name, file) => { const w = mkWorld(BASE, name); const r = sh('npm', ['install', '-g', file], { env: envFor(w) }); if (r.exit !== 0) throw new Error(`npm install ${name}: ${cap(r.out, 400)}`); return w; }; W.cand = put('cand', tgz); W.prev = put('prev', prevTgz);
  rec.candidate = { version: info.version, commit, integrity: sriOf(fs.readFileSync(tgz)), sha256: sha256(fs.readFileSync(tgz)), installedVersion: globalVersion(W.cand) }; rec.comparator = { version: PREV, integrity: sriOf(fs.readFileSync(prevTgz)), sha256: sha256(fs.readFileSync(prevTgz)), installedVersion: globalVersion(W.prev) };
  rec.expectations = { file: 'docs/release/evidence/v5-b48-l4-decision-expectations.json', sha256: sha256(fs.readFileSync(path.join(tree, 'docs/release/evidence/v5-b48-l4-decision-expectations.json'))) };
  rec.master = (({ sources }) => sources.map((s) => ({ ref: s.ref ?? null, sha256: s.sha256 })))(readJson(path.join(tree, 'docs/release/v5-trace/V5-03.json')));
  rec.host = { os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, cpus: os.cpus().length, ramMb: Math.round(os.totalmem() / 1048576), load: os.loadavg().map((x) => Number(x.toFixed(1))), provider: Object.keys(auth()).length ? 'a configured Anthropic-compatible endpoint (address withheld)' : 'none' };
  rec.boundaries = { platform: `${process.platform}-${process.arch} only`, mode: { installed: 'controlled replay: real installed commands, host events written by this script, answers from a counting stand-in (observedModel "stub")', timing: 'controlled replay, as above', live: 'live observation: the configured decision gateway; `long` and `three` are real Claude Code sessions' }, hosts: 'Claude Code hook events and sessions; Codex uses the same project commands without hooks; omp is not part of this run', configuration: 'shipped defaults, except accept.hookInline where a scenario says so; outside the timing part the prompt hook gets a wide time limit (UKIT_HOOK_DEADLINE_MS), so that a busy machine does not decide which answer is seen', policy: 'nothing is published; the release commands are only judged by the guard', load: 'other work runs on this machine at the same time: ranges only, no version is called faster from this run alone' };
  for (const k of ONLY) { const t0 = new Date().toISOString(); try { rec.scenarios[k] = { startedAt: t0, ...await { installed, timing, live }[k]() }; } catch (e) { rec.scenarios[k] = { harnessError: String(e?.stack || e).slice(0, 1200) }; say(`${k} harness error: ${e.message}`); } }
} finally {
  rec.finishedAt = new Date().toISOString(); let text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>').split(os.homedir()).join('<home>');
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) if (process.env[k]) text = text.split(process.env[k]).join(`<${k}>`);
  const red = redactEvidence(text); if (OUT) fs.writeFileSync(OUT, `${typeof red === 'string' ? red : JSON.stringify(red, null, 1)}\n`); else console.log(red);
  if (!argv.includes('--keep')) { spawnSync('find', [BASE, '-name', 'node_modules', '-type', 'l', '-delete'], { timeout: 120000 }); fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } else say(`kept ${BASE}`);
}
