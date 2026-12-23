// One fixed workload on an installed project: routed prompt, workers of two sessions, a background job, STOP and resume, steering, fallback route, closure.
// The same steps run on a predecessor and on the candidate, so outcomes and times are comparable. No assertions here.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { installed } from './_l3-installed.js';

export const FILES = { 'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/calc.js': 'exports.add = (a, b) => a - b;\n', 'test.js': "require('assert')(require('./src/calc.js').add(1, 2) === 3); console.log('calc ok');\n" };
export const SKILL = '---\nname: ledger-marker\ndescription: Ledger marker rule. Use for every change to ledger markers.\n---\nKeep the marker.\n';
const note = (id, status, exit) => `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>Background command "npm test" ${status} (exit code ${exit})</summary>\n</task-notification>`;

export function workload(cli) {
  const I = installed(FILES, 'l3-base-', cli); const steps = []; let n = 0;
  const act = (label, f) => { const t = performance.now(); const r = f(); const ms = Math.round(performance.now() - t); const x = { label, ms, exit: r.exit, denied: /"permissionDecision":\s*"deny"/.test(r.out), out: r.out.replaceAll(I.root, '<work>').slice(0, 1200) }; steps.push(x); return x; };
  const agent = (label, s, id, prompt) => act(label, () => I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt } }));
  const end = (label, s, id) => act(label, () => I.event(s, 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { content: [{ type: 'text', text: 'done' }] } }));
  const job = (label, s, id) => act(label, () => I.event(s, 'PostToolUse', { tool_name: 'Bash', tool_use_id: `t${n += 1}`, tool_input: { command: 'npm test', run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: id } }));
  const mission = (s, ...a) => I.ukit('mission', '--session', s, ...a);
  const look = (label, s) => { const r = act(label, () => mission(s, 'close-check', '--json')); const j = I.last = JSON.parse(mission(s, 'close-check', '--json').out.replace(/^[^{]*/, '').replace(/[^}]*$/, '')); const st = mission(s, 'status').out; Object.assign(r, { verdict: j.verdict, status: j.status, openJobs: (j.openJobs || []).length, unverified: (j.unverified || []).map((u) => u.id), stop: Boolean(j.ownerStop), stale: (j.stale || []).map((x) => x.id), goal: st.match(/goal (G-\w+)/)?.[1] ?? null, running: Number(st.match(/(\d+) running/)?.[1] ?? 0) }); return r; };

  act('install', () => I.ukit('install')); I.put('.claude/skills/ledger-marker/SKILL.md', SKILL);
  act('prompt A', () => I.say('A', 'Fix the failing test: add() in src/calc.js is wrong.'));
  agent('worker A', 'A', 'wa', 'Fix add() in src/calc.js'); agent('worker A again', 'A', 'wa', 'Fix add() in src/calc.js'); look('A running', 'A'); end('worker A end', 'A', 'wa');
  act('prompt B', () => I.say('B', 'Write docs/NOTES.md with one line about calc.')); agent('worker B', 'B', 'wb', 'Write docs/NOTES.md'); look('B running', 'B'); look('A beside B', 'A'); end('worker B end', 'B', 'wb');
  act('ordinary command', () => I.event('A', 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command: 'git status --short' } }));
  for (const [id, status, exit] of [['j-ok', 'completed', 0], ['j-bad', 'failed', 1], ['j-kill', 'killed', 137]]) { job(`${id} start`, 'A', id); look(`${id} open`, 'A'); act(`${id} notice`, () => I.say('A', note(id, status, exit))); look(`${id} ended`, 'A'); }
  act('stop', () => I.say('A', 'STOP. Stop all work on this task now.')); agent('worker under stop', 'A', 'ws', 'Fix src/calc.js'); look('A stopped', 'A');
  act('resume', () => I.say('A', 'Resume the task. Continue fixing src/calc.js.')); agent('worker after resume', 'A', 'wr', 'Fix src/calc.js'); end('worker after resume end', 'A', 'wr'); look('A resumed', 'A');
  I.edit('A', 'src/calc.js', 'a - b', 'a + b'); act('verify', () => mission('A', 'verify', 'AC-1', 'test', 'npm test', '--run')); look('A verified', 'A');
  act('steer', () => I.say('A', 'Update the add() fix in src/calc.js to also accept numeric strings.')); look('A steered', 'A'); for (const k of [1, 2, 3, 4]) act(`turn end ${k}`, () => I.event('A', 'Stop', { stop_hook_active: k > 1 }));
  act('verify all', () => mission('A', 'verify', 'all', 'test', 'npm test', '--run')); act('verify all B', () => mission('B', 'verify', 'all', 'test', 'npm test', '--run')); look('A complete', 'A');
  act('close', () => mission('A', 'close-check', '--close')); act('router', () => I.run(process.execPath, ['.claude/ukit/index/route-task.mjs', 'Apply the ledger marker rule in src/calc.js']));
  // Same request with the code tier marked unavailable: the fallback route.
  const cfg = I.json('.ukit/storage/config.json'); cfg.orchestration = { ...cfg.orchestration, routeFallback: { ...cfg.orchestration?.routeFallback, unavailable: { code: 'quota' } } }; I.put('.ukit/storage/config.json', JSON.stringify(cfg, null, 2));
  act('prompt C', () => I.say('C', 'Fix the failing test: add() in src/calc.js is wrong.')); agent('worker C on fallback', 'C', 'wc', 'Fix add() in src/calc.js'); end('worker C end', 'C', 'wc');
  const dispatches = events(I, 'dispatch').map((e) => ({ id: e.data.toolUseId, session: e.sessionKey, director: e.data.director ?? null, lane: e.data.lane ?? null, tier: e.data.tier ?? null, goal: e.data.goalId, fallback: e.data.routeFallback ?? null, taskId: e.data.taskId ?? null }));
  const ends = [...events(I, 'dispatch.end'), ...events(I, 'goal.job.end')].map((e) => [e.data.toolUseId ?? e.data.taskId, e.data.status, e.data.reason ?? null]);
  const metrics = JSON.parse(I.ukit('mission', 'metrics', '--json').out.replace(/^[^{]*/, '').replace(/[^}]*$/, '') || 'null'); const owner = events(I, 'prompt').filter((e) => !/task-notification/.test(e.data.origin ?? '')).length;
  const version = I.ukit('--version').out.trim(); for (let i = 0; i < 5; i += 1) { try { I.clean(); break; } catch { /* a hook child of the host is still writing */ } }
  return { version, steps, dispatches, ends, metrics, prompts: owner };
}
function events(I, kind) { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(d, x)).filter((f) => /^events.*\.jsonl$/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(d, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))).filter((e) => e.kind === kind); }

const GATES = [['release-verify', 'npm test exit 0; ukit diff create=0 update=0'], ['review', 'installed files equal the package']];

// One project installed by `first`, worked in, then updated by `second` from its own CLI. Entry points, stored data and evidence owners are read back.
export function upgrade(first, second, packageDir) {
  const I = installed(FILES, 'l3-up-', first); const steps = []; const D = { steps }; const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
  const cli = (label, ...a) => { const r = I.ukit(...a); const x = { label, command: `ukit ${a.join(' ')}`, exit: r.exit, out: r.out.replaceAll(I.root, '<work>') }; steps.push(x); return x; };
  const close = (label) => { const o = I.ukit('mission', '--session', 'U', 'close-check', '--json').out; const j = JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)); const x = { label, command: 'ukit mission --session U close-check --json', verdict: j.verdict, items: j.items, audit: j.audit, stale: j.stale }; steps.push(x); return x; };
  const meta = () => { const j = I.json('.claude/ukit/.ukit/install.json'); return { tool: j.tool, schemaVersion: j.schemaVersion, version: j.version, manifest: j.manifest, files: j.files.length }; };
  // installed runtime files against the package that installed them, and the hook commands the host is told to run
  const source = (dir) => ['.claude/ukit/runtime/mission/closure.mjs', '.claude/ukit/runtime/mission/goal.mjs', '.claude/ukit/index/route-catalog.mjs', '.claude/ukit/runtime/hook-chain-runner.mjs'].map((f) => { const p = path.join(dir, 'template_project', f); return { file: f, package: fs.existsSync(p) ? sha(p) : null, installed: fs.existsSync(I.file(f)) ? sha(I.file(f)) : null }; });
  const hooks = () => Object.entries(I.json('.claude/settings.json').hooks).flatMap(([event, l]) => l.flatMap((h) => h.hooks.map((x) => ({ event, matcher: h.matcher ?? null, command: x.command }))));
  cli('install', 'install'); D.before = { meta: meta(), source: source(packageDir.first) };
  I.put('.claude/skills/ledger-marker/SKILL.md', SKILL); const c = I.json('.ukit/storage/config.json'); c.orchestration.modelTiers.code.claudeModel = 'owner-code-model'; c.ownerNote = 'keep me'; I.put('.ukit/storage/config.json', JSON.stringify(c, null, 2));
  I.say('U', 'Fix the failing test: add() in src/calc.js is wrong.'); I.event('U', 'PreToolUse', { tool_name: 'Agent', tool_use_id: 'u1', tool_input: { description: 'u1', subagent_type: 'general-purpose', prompt: 'Fix add() in src/calc.js' } }); I.event('U', 'PostToolUse', { tool_name: 'Agent', tool_use_id: 'u1', tool_input: {}, tool_response: { content: [{ type: 'text', text: 'done' }] } });
  I.edit('U', 'src/calc.js', 'a - b', 'a + b'); cli('verify before update', 'mission', '--session', 'U', 'verify', 'all', 'test', 'npm test', '--run'); close('closed before update'); const kept = events(I, 'dispatch').length; const journal = fs.readdirSync(I.file('.ukit/storage/mission')).filter((x) => /^M-/.test(x));
  // `ukit` in the session's shell is the updated package, not a copy installed on this machine
  I.cli = second; I.put('../bin/ukit', `#!/bin/sh\nexec "${process.execPath}" "${second}" "$@"\n`); fs.chmodSync(I.file('../bin/ukit'), 0o755); I.env.PATH = `${path.join(I.root, 'bin')}:${I.env.PATH}`; cli('version', '--version'); cli('diff before update', 'diff'); cli('update', 'install'); D.after = { meta: meta(), source: source(packageDir.second), hooks: hooks() }; cli('diff after update', 'diff');
  const n = I.json('.ukit/storage/config.json'); D.data = { ownerModel: n.orchestration.modelTiers.code.claudeModel, ownerNote: n.ownerNote, ownerSkill: I.read('.claude/skills/ledger-marker/SKILL.md') === SKILL, sameMission: JSON.stringify(fs.readdirSync(I.file('.ukit/storage/mission')).filter((x) => /^M-/.test(x))) === JSON.stringify(journal), dispatches: [kept, events(I, 'dispatch').length] }; close('read after update');
  // the proof of the update itself, produced by the session that ran it; a failing diagnostic run is recorded under the same producer
  const plan = path.join(I.root, 'plan.json'); fs.writeFileSync(plan, '{"objective":"release 9.9.9"}'); const m = ['mission', '--session', 'U', 'plan']; cli('plan', ...m, 'set', plan); cli('candidate', ...m, 'candidate', 'c1', '9.9.9');
  I.say('U', 'Update UKit in this project and check that the update works.'); I.env.CLAUDE_CODE_SESSION_ID = 'U'; cli('failing diagnostic', 'mission', 'verify', 'all', 'test', 'node absent-check.js', '--run'); close('after failing diagnostic'); cli('proof', 'mission', 'verify', 'all', 'test', 'ukit install', '--run'); close('after proof');
  D.runs = events(I, 'verify.run').map((e) => ({ command: e.data.command, status: e.data.status, exitCode: e.data.observed?.exitCode ?? null, evidenceOwner: e.data.evidenceOwner, producer: e.data.producer })); delete I.env.CLAUDE_CODE_SESSION_ID;
  // the comparison result is bound to candidate c1; read for c2 it is reconciled and recorded again before a release may use it
  for (const [k, r] of GATES) cli(`gate ${k}`, ...m, 'evidence', k, r); const guard = (label) => cli(label, 'mission', '--session', 'U', 'guard', 'npm publish'); cli('reconcile c1', ...m, 'reconcile', '--candidate', 'c1', '--version', '9.9.9'); guard('guard on c1'); cli('reconcile other candidate', ...m, 'reconcile', '--candidate', 'c2', '--version', '9.9.9');
  cli('candidate c2', ...m, 'candidate', 'c2', '9.9.9'); cli('reconcile c1 results on c2', ...m, 'reconcile', '--candidate', 'c2', '--version', '9.9.9'); guard('guard with c1 results on c2'); for (const [k, r] of GATES) cli(`gate ${k} on c2`, ...m, 'evidence', k, `${r} on c2`); cli('reconcile c2', ...m, 'reconcile', '--candidate', 'c2', '--version', '9.9.9'); guard('guard on c2');
  D.last = { meta: meta(), source: source(packageDir.second) }; cli('metrics', 'mission', '--session', 'U', 'metrics'); cli('status', 'status'); cli('doctor', 'doctor');
  for (const s of steps) if (s.out) s.out = s.out.split('\n').filter((l) => !/^- \[(unchanged|create|update)\]/.test(l)).join('\n').slice(0, 3000);
  for (let i = 0; i < 5; i += 1) { try { I.clean(); break; } catch { /* a hook child is still writing */ } }
  return D;
}
