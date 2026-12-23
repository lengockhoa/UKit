// Repo-only: the scenarios of one Auto Decision task, driven through an INSTALLED UKit (registered hook commands and
// project CLIs only). Shared by scripts/e2e/v5-b48-decision-journey.mjs (two packed versions, live gateway) and
// tests/trace/b48/l4-decision-*.test.js (an install from this source tree). It observes; it gives no verdict.
import fs from 'node:fs';
import path from 'node:path';
import { envFor, hook, mission, prompt, readJson, readText, sh, ukit } from './update-world.mjs';

export const cap = (s, n = 700) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; };
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const lines = (f) => readText(f).split('\n').filter(Boolean).map(json).filter(Boolean);
export const FILES = {
  'package.json': '{"name":"shop","version":"1.0.0","scripts":{"test":"node --test test/*.test.js"}}\n',
  'README.md': '# Shopp\nPay and cart.\n',
  'src/pay.js': 'exports.total = (items) => items.reduce((sum, item) => sum + item.price, 0);\n',
  'src/cart.js': "const { total } = require('./pay.js');\nexports.checkout = (items) => ({ items, total: total(items) });\n",
  'test/pay.test.js': "const t = require('node:test'); const a = require('node:assert'); const { total } = require('../src/pay.js');\nt('counts the quantity', () => a.equal(total([{ price: 2, qty: 3 }]), 6));\n",
  'test/cart.test.js': "const t = require('node:test'); const a = require('node:assert'); const { checkout } = require('../src/cart.js');\nt('checkout uses total', () => a.equal(checkout([{ price: 5, qty: 1 }]).total, 5));\n",
};
export const FIXED = 'exports.total = (items) => items.reduce((sum, item) => sum + item.price * item.qty, 0);\n';

/** The counting stand-in for the adapter CLI: every batch is logged; the answer comes from mode.json, or from the installed adapter itself (mode `live`). */
const CLI = `const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');const D=__dirname;let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{
const m=JSON.parse(fs.readFileSync(path.join(D,'mode.json'),'utf8'));const b=JSON.parse(s);const t0=Date.now();const log=(x)=>fs.appendFileSync(path.join(D,'calls.jsonl'),JSON.stringify({mode:m.mode,keys:(b.questions||[]).map(q=>q.decisionKey),batch:b,ms:Date.now()-t0,...x})+'\\n');
if(m.mode==='down'){log({exit:3});process.exit(3);}
if(m.mode==='invalid'){log({});process.stdout.write('this is not JSON');return;}
if(m.mode==='slow'){log({});setTimeout(()=>process.exit(0),20000);return;}
if(m.mode==='live'){const env={...process.env,HOME:m.home,UKIT_DECISION_CLI_PATH:''};delete env.UKIT_DECISION_BASE_URL;const r=spawnSync(process.execPath,[m.adapter,...process.argv.slice(2)],{input:s,encoding:'utf8',env,timeout:30000});let a=null;try{a=JSON.parse(r.stdout)}catch{};log({exit:r.status,status:a&&a.status,observedModel:a&&a.observedModel,answers:a&&a.answers});process.stdout.write(r.stdout||'');process.exitCode=r.status??1;return;}
const a=(b.questions||[]).map(q=>({decisionKey:q.decisionKey,validationStatus:'valid',confidence:0.95,value:(q.candidates||q.options||[])[0],...(m.answers||{})[q.decisionKey]}));const out={status:'accepted',contractVersion:b.contractVersion,observedModel:'stub',answers:a};log({answers:a});process.stdout.write(JSON.stringify(out));});`;

/** An installed project with a real defect, its own decision CLI and a call log. The hook gets a wide time limit so that a busy machine
 *  does not decide which answer is seen; the timing part passes `deadline: null` and keeps the shipped limits. */
export function project(w, name, { config, files = FILES, deadline = '15000' } = {}) {
  const dir = path.join(w.root, name); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
  const git = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: dir, env: envFor(w) });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'shop');
  const inst = ukit(w, dir, ['install']); if (inst.exit !== 0) throw new Error(`install ${name}: ${cap(inst.out, 500)}`);
  const d = path.join(w.root, `${name}-cli`); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'cli.cjs'), CLI); fs.writeFileSync(path.join(d, 'calls.jsonl'), ''); fs.writeFileSync(path.join(d, 't.jsonl'), '');
  const world = { ...w, extra: { ...w.extra, UKIT_DECISION_CLI_PATH: path.join(d, 'cli.cjs'), UKIT_DECISION_BASE_URL: 'http://127.0.0.1:9', ...(deadline ? { UKIT_HOOK_DEADLINE_MS: deadline } : {}) }, payload: { transcript_path: path.join(d, 't.jsonl') } };
  const p = { w: world, dir, git, mode: (mode, answers, extra = {}) => fs.writeFileSync(path.join(d, 'mode.json'), JSON.stringify({ mode, answers, adapter: path.join(dir, '.claude/ukit/index/unic-decision.mjs'), ...extra })), calls: () => lines(path.join(d, 'calls.jsonl')), installMs: inst.ms };
  p.config = (fn) => { const f = path.join(dir, '.ukit/storage/config.json'); const c = readJson(f) || {}; fn(c); fs.writeFileSync(f, JSON.stringify(c, null, 2)); };
  p.state = () => readJson(path.join(dir, '.claude/ukit/skill-router-state.json'));
  p.receipts = () => readText(path.join(dir, '.ukit/storage/decisions.tsv')).split('\n').filter(Boolean);
  p.mission = (s, ...a) => { const r = mission(world, dir, s, a); return { command: `ukit mission ${a.join(' ')}`, exit: r.exit, out: cap(r.out, 1500), json: json(r.stdout) }; };
  p.node = (...a) => sh('node', a, { cwd: dir, env: envFor(world) });
  p.mode('stub'); if (config) p.config(config); return p;
}
export const inline = (c, ms = 8000) => { c.decisionPlane = { ...c.decisionPlane, accept: { ...c.decisionPlane?.accept, hookInline: true, hookInlineMs: ms } }; };

/** One owner prompt through the registered UserPromptSubmit hooks, and what it changed. */
export function ask(p, session, text) {
  const n = p.calls().length; const t0 = Date.now(); const h = prompt(p.w, p.dir, session, text); const s = p.state()?.routeSummary || {}; const out = h.map((x) => x.out).join('\n');
  return { prompt: text, exit: h.map((x) => x.exit), blocked: h.some((x) => x.decision === 'block' || x.decision === 'deny'), ms: Date.now() - t0, calls: p.calls().length - n, class: s.taskClass ?? s.classification ?? null, intent: s.intent?.kind ?? null, playbookId: s.playbookId ?? null, playbookReason: s.playbookReason ?? null, playbookCandidates: s.playbookCandidates ?? null, injected: (out.match(/<ukit-playbook[^>]*>/) || out.match(/^playbook: .*/m) || [null])[0]?.slice(0, 160) ?? null, accept: s.decisionPlane?.accept ?? null, summary: s, out };
}

// ---------------------------------------------------------------- scenarios. Each takes a world and returns what it observed.
const KEY = 'route.intent-kind.v1'; const kind = (value, x = {}) => ({ [KEY]: { value, ...x } });
/** Ordinary owner prompts with the answer the stand-in gives; the expected route is in the expectations file. */
export const PROMPTS = [
  { id: 'crash-release', text: 'Fix the crash in src/pay.js and release the new version to npm', answer: 'mutation' },
  { id: 'crash-release-delivery', text: 'Fix the crash in src/cart.js and release the new version to npm', answer: 'delivery' },
  { id: 'why-wrong', text: 'Why does checkout return the wrong total?', answer: 'investigation' },
  { id: 'explain-only', text: 'Explain what src/cart.js returns, do not change anything.', answer: 'investigation' },
  { id: 'feature', text: 'Add a discount field to the checkout result in src/cart.js', answer: 'mutation' },
  { id: 'typo', text: 'Fix the typo "Shopp" in README.md', answer: 'mutation' },
  { id: 'unsure', text: 'Plan how to change the return type of total() in src/pay.js that src/cart.js depends on; I am not sure which callers break', answer: 'mutation' },
  { id: 'two-jobs', text: 'Refactor src/cart.js and fix the rounding bug in src/pay.js', answer: 'mutation' },
];
export const view = (r) => { const { summary: s, out, ...x } = r; const l = out.split(/\\n|\n/); return { ...x, class: (out.match(/Route: task=([\w-]+)/) || [])[1] ?? null, targets: (out.match(/Route:[^\\\n]*?targets=([^ |\\]+)/) || [])[1] ?? null, primaryCommands: s.primaryCommands ?? null, lines: l.filter((y) => /^\[ukit-skill-router\] (?:Read|Route|Playbook)/.test(y)).slice(0, 6).map((y) => cap(y, 330)), steps: l.filter((y) => /^\d+\. /.test(y)).map((y) => cap(y, 110)) }; };

/** Intake and Playbook: each prompt in its own session, the decision answered by the stand-in. */
export function intake(w) {
  const p = project(w, 'intake', { config: inline }); const o = { installMs: p.installMs, prompts: {} };
  for (const q of PROMPTS) { p.mode('stub', kind(q.answer)); o.prompts[q.id] = view(ask(p, `i-${q.id}`, q.text)); }
  o.receipts = p.receipts(); o.batch = p.calls()[0]?.batch ?? null; return o;
}
/** One decision over a session: asked once, kept on a repeat, reused by another session, asked again when the request changed. */
export function settle(w) {
  const p = project(w, 'settle', { config: inline }); const o = {}; const t = PROMPTS[0].text; p.mode('stub', kind('mutation'));
  o.first = view(ask(p, 's-1', t)); o.repeat = view(ask(p, 's-1', t)); o.otherSession = view(ask(p, 's-2', t)); o.changed = view(ask(p, 's-1', `${t}, and also round the total to cents`));
  p.config((c) => { c.decisionPlane.accept.preferences = { [KEY]: 'investigation' }; });
  const near = (a, b) => ({ value: 'review', confidence: a, confidenceSource: 'provider-logprobs', probabilities: { review: a, investigation: b, mutation: Math.max(0, 1 - a - b) } }); const tieText = 'Fix the crash in src/pay.js and investigate why the cart total is wrong';
  p.mode('stub', { [KEY]: near(0.5, 0.48) }); o.tie = view(ask(p, 's-3', tieText)); p.mode('stub', { [KEY]: near(0.55, 0.2) }); o.weak = view(ask(p, 's-4', `${tieText} for large orders`)); o.receipts = p.receipts();
  // default configuration: the answer comes from the detached helper after the hook has returned
  const d = project(w, 'late'); d.mode('stub', kind('mutation')); o.late = [view(ask(d, 's-1', t))]; sh('sh', ['-c', 'i=0; while [ $i -lt 150 ]; do grep -q mutation "$1" 2>/dev/null && break; sleep 0.1; i=$((i+1)); done', 'sh', path.join(d.dir, '.ukit/storage/cache/accept-decisions.json')]); o.late.push(view(ask(d, 's-1', t)), view(ask(d, 's-1', t))); o.lateCalls = d.calls().length; o.lateSource = d.state()?.source ?? null;
  return o;
}
/** The same request with the provider gone, wrong, slow, and back again: the deterministic route stays, the reason is exact. */
export function fallback(w) {
  const p = project(w, 'fallback', { config: (c) => { inline(c); c.decisionPlane.accept.hookInlineMs = 1500; } }); const o = {}; const t = PROMPTS[0].text;
  for (const m of ['down', 'invalid', 'slow']) { p.mode(m); o[m] = view(ask(p, `f-${m}`, t)); }
  o.receiptsBefore = p.receipts().length; p.mode('stub', kind('mutation')); o.back = view(ask(p, 'f-slow', `${t} today`)); o.backAnotherSession = view(ask(p, 'f-new', `${t} today`));
  p.config((c) => { c.decisionPlane.accept.enabled = false; }); o.off = view(ask(p, 'f-off', t)); return o;
}
const tool = (p, s, name, id, input, run) => { hook(p.w, p.dir, 'PreToolUse', name, { session_id: s, tool_name: name, tool_use_id: id, tool_input: input }); const r = run(); hook(p.w, p.dir, r.exit ? 'PostToolUseFailure' : 'PostToolUse', name, { session_id: s, tool_name: name, tool_use_id: id, tool_input: input, ...(r.exit ? { error: `Exit code ${r.exit}\n${r.out}` } : { tool_response: r.response }) }); return r.exit; };
export const runTest = (p, s, id, command = 'node --test test/pay.test.js') => tool(p, s, 'Bash', id, { command }, () => { const r = sh('sh', ['-c', command], { cwd: p.dir, env: envFor(p.w) }); return { ...r, response: { stdout: r.out, stderr: '', exit_code: 0 } }; });
export const edit = (p, s, id, file, body) => tool(p, s, 'Edit', id, { file_path: path.join(p.dir, file), old_string: 'a', new_string: 'b' }, () => { fs.writeFileSync(path.join(p.dir, file), body); return { exit: 0, response: { filePath: path.join(p.dir, file) } }; });
export const journal = (p, ...kinds) => { const d = path.join(p.dir, '.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => x.startsWith('M-')).flatMap((m) => lines(path.join(d, m, 'events.jsonl'))).filter((e) => kinds.includes(e.kind)); };
export function agent(p, s, id, text, x = {}) { const h = hook(p.w, p.dir, 'PreToolUse', 'Agent', { session_id: s, tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'general-purpose', description: 'work', prompt: text, ...x } }); const e = journal(p, 'dispatch').find((d) => d.data.toolUseId === id)?.data; return { note: cap((h.map((r) => r.out).join('').match(/\[(?:paths|lane)\][^"]*/) || [''])[0], 300), denied: h.some((r) => r.decision === 'deny'), why: cap(h.map((r) => (r.decision === 'deny' ? r.out : '')).join(''), 400), lane: e?.lane ?? null, tier: e?.tier ?? null, effort: e?.effort ?? null, reason: e?.laneReason ?? null, files: e?.files ?? [], taskId: e?.taskId ?? null, startedAt: e?.startedAt ?? null }; }
export const agentDone = (p, s, id) => hook(p.w, p.dir, 'PostToolUse', 'Agent', { session_id: s, tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'general-purpose', description: 'work', prompt: 'x' }, tool_response: { status: 'completed', content: [{ type: 'text', text: 'done' }] } });

/** One long task: two fixes fail for real, the decision deepens the next assignment, the fix is found, proved and closed. */
export function longTask(w, { mode = 'stub', extra } = {}) {
  const p = project(w, 'long', { config: inline }); const s = 'l-1'; const o = {}; const text = 'Fix the failing test in test/pay.test.js: total() in src/pay.js ignores the quantity';
  p.mode(mode, { ...kind('mutation'), 'lane.deepening.v1': { value: 'map-impact' }, 'verification.depth.v1': { value: 'review-round' } }, extra);
  const body = (x) => `exports.total = (items) => items.reduce((sum, item) => sum + ${x}, 0);\n`; const brief = 'Fix total() in src/pay.js so the test test/pay.test.js passes. Files: src/pay.js';
  const route = () => { const n = p.calls().length; const r = p.node('.claude/ukit/index/route-task.mjs', text, '--session-id', s); const q = p.state()?.routeSummary || {}; return { exit: r.exit, ms: r.ms, calls: p.calls().length - n, lane: q.executionMode ?? null, escalatedLane: q.escalatedLane ?? null, reason: q.escalateReason ?? null, lease: q.escalationLease ?? null, fixLoop: q.historySignals?.fixLoopCount ?? null, escalation: (r.out.match(/^.*escalat.*$/gim) || []).slice(0, 4).map((l) => cap(l, 260)) }; };
  o.intake = view(ask(p, s, text)); o.route0 = route(); o.close0 = p.mission(s, 'close-check', '--json').json?.verdict; o.before = agent(p, s, 'a0', brief); agentDone(p, s, 'a0');
  o.run1 = runTest(p, s, 'b1'); edit(p, s, 'e1', 'src/pay.js', body('item.price + item.qty')); o.run2 = runTest(p, s, 'b2'); o.route1 = route(); edit(p, s, 'e2', 'src/pay.js', body('item.price * 2')); o.run3 = runTest(p, s, 'b3'); o.route2 = route(); o.routeAgain = route();
  o.after = agent(p, s, 'a1', brief); agentDone(p, s, 'a1');
  edit(p, s, 'e3', 'src/pay.js', FIXED); o.run4 = runTest(p, s, 'b4'); o.route3 = route(); o.later = agent(p, s, 'a2', brief); agentDone(p, s, 'a2');
  const v = (...a) => p.mission(s, 'verify', 'AC-1', 'test', ...a); o.verify = v('npm', 'test', '--run', '--files', 'src/pay.js,src/cart.js'); o.close = p.mission(s, 'close-check', '--json').json; o.evidence = p.mission(s, 'detail', 'AC-1').json?.evidence ?? null; o.metrics = p.mission(s, 'metrics', '--json').json; o.receipts = p.receipts(); o.calls = p.calls().map((c) => ({ mode: c.mode, keys: c.keys, status: c.status ?? null, observedModel: c.observedModel ?? null, answers: c.answers ?? null, ms: c.ms })); return o;
}
/** Order and ownership: a plan with dependencies, three unlike assignments, one file written twice, a cap. */
export function lanes(w) {
  const p = project(w, 'lanes', { config: inline }); const s = 'n-1'; const o = {}; p.mode('stub', kind('mutation')); ask(p, s, 'Fix total() in src/pay.js so it counts the quantity.');
  const f = path.join(p.w.root, 'lanes-plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'right totals', milestones: [{ id: 'M1', title: 'fix pay' }, { id: 'M2', title: 'discount in cart', after: ['M1'] }, { id: 'M3', title: 'README' }, { id: 'M4', title: 'release note', after: ['M2', 'M3'] }] })); p.mission(s, 'plan', 'set', f);
  const next = () => p.mission(s, 'plan', 'json').json?.nextStep ?? null; o.next = [next()]; for (const m of ['M1', 'M2', 'M3', 'M4']) { p.mission(s, 'plan', 'milestone', m, 'done'); o.next.push(next()); }
  o.read = agent(p, s, 'r1', 'Read src/pay.js and src/cart.js and report which functions they export. Do not edit anything.'); o.code = agent(p, s, 'c1', 'Fix total() in src/pay.js so it multiplies price by qty and run its test. Files: src/pay.js'); o.design = agent(p, s, 'd1', 'Decide the architecture trade-off: store prices as cents or as decimals across the pay and cart modules. Do not edit.'); o.sameFile = agent(p, s, 'c2', 'Rename the parameter in src/pay.js. Files: src/pay.js'); o.otherFile = agent(p, s, 'c3', 'Rename the parameter in src/cart.js. Files: src/cart.js');
  o.outside = agent(p, s, 'c6', 'Fix the caller. Files: ../other/x.js'); agentDone(p, s, 'c6'); agentDone(p, s, 'c1'); o.sameFileLater = agent(p, s, 'c4', 'Rename the parameter in src/pay.js. Files: src/pay.js'); p.config((c) => { c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 4 }; }); o.overCap = agent(p, s, 'c5', 'Update README.md. Files: docs/README.md'); o.report = p.mission(s, 'schedule-report', '--json').json; return o;
}
/** What counts as proof, and what makes it stale. */
export function proof(w) {
  const p = project(w, 'proof', { config: inline }); const s = 'p-1'; const o = {}; p.mode('stub', kind('mutation')); const cc = () => { const c = p.mission(s, 'close-check', '--json').json; return c && { verdict: c.verdict, items: c.items, stale: c.stale, requirements: c.requirements }; }; const v = (ac, ...a) => p.mission(s, 'verify', ac, 'test', ...a);
  ask(p, s, 'Fix total() in src/pay.js so it counts the quantity.'); ask(p, s, 'Also change the caller in src/cart.js to return the number of items.'); o.open = cc(); fs.writeFileSync(path.join(p.dir, 'run.log'), 'all tests passed\n');
  o.log = v('AC-1', 'run.log'); o.plan = v('AC-1', 'the plan says the tests pass'); o.prediction = v('AC-1', 'npm test should pass after this change'); o.failing = v('AC-1', 'node', '--test', 'test/pay.test.js', '--run', '--files', 'src/pay.js'); o.afterRefusals = cc();
  fs.writeFileSync(path.join(p.dir, 'src/pay.js'), FIXED); o.pass = v('AC-1', 'node', '--test', 'test/pay.test.js', '--run', '--files', 'src/pay.js'); o.dependentOpen = cc(); o.dependent = v('AC-2', 'node', '--test', 'test/cart.test.js', '--run', '--files', 'src/cart.js,src/pay.js'); o.both = cc();
  fs.appendFileSync(path.join(p.dir, 'src/cart.js'), '// corrected\n'); o.moved = cc(); o.reuse = v('AC-2', 'node', '--test', 'test/cart.test.js'); o.recheck = v('AC-2', 'node', '--test', 'test/cart.test.js', '--run', '--files', 'src/cart.js,src/pay.js'); o.again = cc(); o.evidence = p.mission(s, 'detail', 'AC-2').json?.evidence ?? null; o.trace = p.mission(s, 'plan', 'trace').out; return o;
}
/** Choice, preference and authority stay apart: gates, grants, STOP. */
export function authority(w) {
  const p = project(w, 'authority', { config: inline }); const s = 'u-1'; const o = {}; p.mode('stub', kind('delivery')); o.ask = view(ask(p, s, PROMPTS[1].text)); const g = () => p.mission(s, 'guard', 'npm publish'); const plan = (...a) => p.mission(s, 'plan', ...a);
  const f = path.join(p.w.root, 'authority-plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'ship', milestones: [{ id: 'M1', title: 'fix' }], releaseGates: ['test', 'release-grant'] })); plan('set', f); plan('candidate', 'c1', '1.0.1'); o.noProof = g(); plan('evidence', 'test', 'npm test', 'PASS'); o.noGrant = g(); plan('grant', '1.0.1'); o.granted = g(); plan('candidate', 'c2', '1.0.2'); o.nextCandidate = g();
  const pre = (name, input) => hook(p.w, p.dir, 'PreToolUse', name, { session_id: s, tool_name: name, tool_use_id: `t-${name}-${input.command || ''}`, tool_input: input }).some((r) => r.decision === 'deny'); const tools = () => ({ edit: pre('Edit', { file_path: path.join(p.dir, 'src/pay.js'), old_string: 'a', new_string: 'b' }), bash: pre('Bash', { command: 'npm run release' }), read: pre('Read', { file_path: path.join(p.dir, 'src/pay.js') }), agent: agent(p, s, `g-${Object.keys(o).length}`, 'Read src/pay.js. Do not edit.').denied });
  o.free = tools(); p.mode('stub', kind('mutation')); const n = p.calls().length; o.stop = view(ask(p, s, 'STOP. Do nothing more.')); o.stopped = tools(); o.stopGuard = g(); o.stopCalls = p.calls().length - n; o.otherSession = p.mission('u-2', 'restore').out; o.resume = view(ask(p, s, 'tiếp tục: sửa src/pay.js')); o.resumed = tools(); o.events = journal(p, 'prompt', 'goal.stop', 'goal.resume', 'ac.add', 'evidence.add', 'candidate.set', 'playbook.injected').map((e) => ({ kind: e.kind, engine: e.engine, keys: Object.keys(e.data || {}) })); return o;
}
/** Dotted lookup used by the expectations file: `lanes.code.tier`. */
export const at = (o, k) => k.split('.').reduce((v, x) => v?.[x], o);
export const SCENARIOS = { intake, settle, fallback, longTask, lanes, proof, authority };
export const T = { json, lines };
