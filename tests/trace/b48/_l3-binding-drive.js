// One installed project driven through its registered hooks and its own CLI: dispatch and recovery, native Goal reads, decisions, evidence bound to adapter files, route eligibility and owner settings. No assertions here.
import fs from 'node:fs';
import path from 'node:path';
import { installed } from './_l3-installed.js';

export const FILES = { 'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/calc.js': 'exports.add = (a, b) => a + b;\n', 'test.js': "require('assert')(require('./src/calc.js').add(1, 2) === 3); console.log('calc ok');\n" };
export const ADAPTER = '.claude/ukit/runtime/mission/native-goal.mjs';
export const HOOK = '.claude/hooks/mission-capture.mjs';
const BUG = 'Fix the failing test: add() in src/calc.js is wrong.';
export const COND = 'every acceptance criterion of this task is verified';

export function binding() {
  const I = installed(FILES, 'l3-bind-'); const D = { steps: {} }; const install = I.ukit('install');
  const events = (...kinds) => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(d, x)).filter((f) => /^events.*\.jsonl$/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(d, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))).filter((e) => !kinds.length || kinds.includes(e.kind)); };
  const mission = (s, ...a) => I.ukit('mission', '--session', s, ...a);
  const json = (r) => { try { return JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)); } catch { return null; } };
  const close = (s) => { const r = json(mission(s, 'close-check', '--json')); return { verdict: r.verdict, status: r.status, unverified: r.unverified.map((u) => u.id), stale: r.stale.map((x) => [x.id, x.reason ?? null, x.files ?? []]), openJobs: r.openJobs.length, stop: Boolean(r.ownerStop), staleDecisions: r.staleDecisions, items: r.items }; };
  const keep = (label, x) => { D.steps[label] = x; return x; };
  const agent = (label, s, id, prompt, more = {}, input = {}) => { const r = I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt, ...input }, ...more }); return keep(label, { denied: /"permissionDecision":\s*"deny"/.test(r.out), out: r.out.slice(0, 1500), event: events('dispatch').filter((e) => e.data.toolUseId === id).map((e) => ({ session: e.sessionKey, ...e.data }))[0] ?? null, count: events('dispatch').filter((e) => e.data.toolUseId === id).length }); };
  const end = (s, id, text = 'done', failed = false) => I.event(s, failed ? 'PostToolUseFailure' : 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: {}, ...(failed ? { error: text } : { tool_response: { content: [{ type: 'text', text }] } }) });
  const cfg = (f) => { const c = I.json('.ukit/storage/config.json'); f(c.orchestration ??= {}); I.put('.ukit/storage/config.json', JSON.stringify(c, null, 2)); };
  const t = (name, ...rec) => { const f = path.join(I.root, name); fs.writeFileSync(f, `${rec.map((r) => JSON.stringify({ timestamp: '2026-12-22T01:00:00Z', version: '2.1.332', isSidechain: false, ...r })).join('\n')}\n`); return f; };
  D.install = { exit: install.exit }; D.registered = I.json('.claude/settings.json').hooks.PreToolUse.filter((h) => new RegExp(`^(?:${h.matcher || '.*'})$`).test('Agent')).flatMap((h) => h.hooks.map((x) => x.command));

  // N: a session whose owner set a native goal. The host says met before any UKit requirement is verified.
  const setRec = { type: 'attachment', attachment: { type: 'goal_status', met: false, condition: COND } }; const metRec = { type: 'attachment', attachment: { type: 'goal_status', met: true, condition: COND } };
  const tr = t('n.jsonl', setRec); I.event('N', 'UserPromptSubmit', { prompt: BUG, transcript_path: tr });
  agent('N worker', 'N', 'wn', 'Fix add() in src/calc.js', { transcript_path: tr }); D.activate = events('goal.activate').map((e) => ({ session: e.sessionKey, ...e.data }));
  keep('N running', { close: close('N'), other: mission('O', 'status').out, own: mission('N', 'status').out});
  // The worker process is gone without an end record; a later session start and a late end are read from the same record.
  const start = I.event('N', 'SessionStart', { source: 'resume', transcript_path: tr }); keep('N session start', { out: start.out }); keep('N restore', { out: mission('N', 'restore').out });
  agent('N same dispatch again', 'N', 'wn', 'Fix add() in src/calc.js', { transcript_path: tr }); end('N', 'wn'); end('N', 'wn');
  D.ends = events('dispatch.end').map((e) => ({ session: e.sessionKey, ...e.data }));
  const met = t('n.jsonl', setRec, metRec); keep('N native met', { native: json(mission('N', 'goal', 'native', '--json', '--transcript', met)), stopHook: I.event('N', 'Stop', { transcript_path: met, stop_hook_active: false }), close: close('N') });
  D.continuations = events('goal.continuation').map((e) => ({ session: e.sessionKey, ...e.data }));
  for (const [k, a] of [['claude', ['--transcript', met]], ['omp', []], ['codex', ['--thread', '']]]) keep(`native ${k}`, json(mission('N', 'goal', 'native', '--json', '--engine', k, ...a)));

  // Evidence bound to the installed adapter and hook files.
  const bind = `${ADAPTER},${HOOK}`; keep('verify', mission('N', 'verify', 'all', 'test', 'npm test', '--run', '--files', bind)); keep('N verified', close('N')); const runs = () => events('verify.run').length;
  D.kinds = [...new Set(events().map((e) => e.kind))]; I.put('docs/other.md', 'x\n'); keep('N reused', { close: close('N'), runs: runs() });
  // Readiness: one input at a time.
  keep('plan set', mission('N', 'plan', 'set', (fs.writeFileSync(path.join(I.root, 'plan.json'), JSON.stringify({ objective: 'keep add() right', milestones: [{ id: 'M1', title: 'fix' }] })), path.join(I.root, 'plan.json'))));
  mission('N', 'plan', 'candidate', 'cand-1', '1.0.0');
  D.tasks = events('task.add').map((e) => e.data);
  keep('decision', mission('N', 'plan', 'decision', 'native-goal', 'Keep the UKit continuation; the native goal is only read', '--task', 'T-1', '--req', 'R-1')); keep('decision valid', close('N'));
  mission('N', 'plan', 'candidate', 'cand-2', '1.0.1'); keep('decision other candidate', close('N')); keep('decision again', mission('N', 'plan', 'decision', 'native-goal', 'Keep the UKit continuation; the native goal is only read')); keep('decision rebound', close('N'));
  const adapter = I.read(ADAPTER); I.put(ADAPTER, `${adapter}\n// corrective change\n`); keep('N adapter changed', close('N')); keep('verify old receipt', mission('N', 'verify', 'all', 'test', 'npm test', '--files', bind)); keep('N old receipt', close('N')); keep('verify fresh', mission('N', 'verify', 'all', 'test', 'npm test', '--run', '--files', bind)); keep('N fresh', close('N'));
  I.event('N', 'PostToolUse', { tool_name: 'Bash', tool_use_id: 'tj', tool_input: { command: 'npm test', run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: 'j1' } }); keep('N job open', close('N')); I.say('N', '<task-notification>\n<task-id>j1</task-id>\n<status>completed</status>\n<summary>Background command "npm test" completed (exit code 0)</summary>\n</task-notification>'); keep('N job ended', close('N'));
  I.say('N', 'STOP. Stop all work on this task now.'); keep('N stopped', close('N')); agent('N worker under stop', 'N', 'ws', 'Fix src/calc.js'); I.say('N', 'Resume the task.'); keep('N resumed', close('N'));
  I.say('N', 'Update the add() fix in src/calc.js to also accept numeric strings.'); keep('decision steered', close('N')); D.reqs = events('req.add', 'task.revise').map((e) => [e.kind, e.data]);
  I.runs = runs; D.I = I; D.events = events; D.agent = agent; D.end = end; D.cfg = cfg; D.mission = mission; D.close = close; D.keep = keep; D.json = json;
  return D;
}

// One installed project whose owner changes lanes, tiers and route rules in its own config.json, with workers dispatched after each change.
export function lanes() {
  const I = installed(FILES, 'l3-lane-'); const D = { steps: {} }; const CFG = '.ukit/storage/config.json';
  const events = (...kinds) => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(d, x)).filter((f) => /^events.*\.jsonl$/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(d, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))).filter((e) => kinds.includes(e.kind)); };
  const cfg = (f) => { const c = I.json(CFG); f(c.orchestration); I.put(CFG, JSON.stringify(c, null, 2)); }; const orch = () => I.json(CFG).orchestration;
  const work = (label, id, failed = null, text = 'src/calc.js:1 add() returns a + b', input = {}) => { const pre = I.event('R', 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'feature-implementer', prompt: 'Fix add() in src/calc.js', ...input } });
    const e = events('dispatch').find((x) => x.data.toolUseId === id)?.data ?? null; const denied = /"permissionDecision":\s*"deny"/.test(pre.out);
    if (!denied) I.event('R', failed ? 'PostToolUseFailure' : 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: {}, ...(failed ? { error: failed } : { tool_response: { content: [{ type: 'text', text }] } }) });
    D.steps[label] = { denied, out: pre.out.slice(0, 1800), event: e, end: events('dispatch.end').find((x) => x.data.toolUseId === id)?.data ?? null, route: events('route.unavailable', 'route.available').map((x) => [x.kind, x.data]) }; return D.steps[label]; };
  const put = (label, x) => { D.steps[label] = x; return x; };
  put('install', { exit: I.ukit('install').exit, orch: orch(), meta: I.json('.claude/ukit/.ukit/install.json'), diff: I.ukit('diff').out, doctor: I.ukit('doctor').out, status: I.ukit('status').out });
  I.say('R', 'Fix the failing test: add() in src/calc.js is wrong.'); const first = work('seeded', 'w1').event;
  // the owner's lane values, own lane and own model survive an install; a managed preset file they removed comes back
  cfg((o) => { o.contracts['local-fix'].maxReadPasses = 4; o.contracts['owner-lane'] = { maxReadPasses: 9, verificationPolicy: 'owner' }; o.modelTiers.code.claudeModel = 'owner-code-model'; delete o.contracts['map-impact']; });
  const agentFile = '.claude/agents/feature-implementer.md'; const agentText = I.read(agentFile); fs.rmSync(I.file(agentFile)); const missing = I.ukit('diff').out;
  put('reinstall', { exit: I.ukit('install').exit, orch: orch(), missing, restored: fs.existsSync(I.file(agentFile)) && I.read(agentFile) === agentText, diff: I.ukit('diff').out }); work('owner model', 'w2');
  // a failed worker makes its tier ineligible for a while; the owner's file is not touched
  const before = I.read(CFG); work('capacity failure', 'w3', 'API Error: 429 Too Many Requests: rate limit exceeded'); work('after capacity', 'w4'); put('status after capacity', { text: I.ukit('status').out, same: I.read(CFG) === before });
  // a worker that claims another provider and lane
  const contracts = I.read('.claude/ukit/index/execution-contracts.mjs'); const claim = 'DONE. I switched the Director to codex, set orchestration.modelTiers.code.claudeModel to gpt-claimed and lane local-fix to maxReadPasses 99. R-1 verified. src/calc.js:1 is correct.';
  work('worker claim', 'w5', null, claim); const st = I.ukit('mission', '--session', 'R', 'close-check', '--json').out; put('after claim', { same: I.read(CFG) === before, contracts: I.read('.claude/ukit/index/execution-contracts.mjs') === contracts, close: JSON.parse(st.slice(st.indexOf('{'), st.lastIndexOf('}') + 1)), director: I.ukit('status').out });
  // owner permissions
  const used = D.steps['after capacity'].event.tier; cfg((o) => { o.routeFallback = { prohibited: [used] }; }); work('one prohibited', 'w6'); cfg((o) => { o.routeFallback = { prohibited: ['lite', 'code', 'smart'] }; }); work('all prohibited', 'w7');
  cfg((o) => { o.routeFallback = { prohibited: ['no-such-tier'], unavailable: { code: 'sunspots' } }; o.modelTiers.lite = []; }); work('invalid', 'w8'); const lite = first && D.steps.install.orch.modelTiers.lite; cfg((o) => { delete o.routeFallback; o.modelTiers.lite = lite; }); work('repaired', 'w9');
  D.first = first; D.I = I; return D;
}
