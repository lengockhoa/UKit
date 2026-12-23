// DRIVE for l3-lane-facts: one installed project whose own check scripts establish facts about the installed lane registry, assignment characterization, adapter limits and host surfaces. Each fact is bound to the files it is about; those files are then changed by their owner. No assertions here.
import fs from 'node:fs';
import path from 'node:path';
import { installed } from './_l3-installed.js';

export const LANES = '.claude/ukit/index/execution-contracts.mjs'; export const CFG = '.ukit/storage/config.json'; export const OWNED = '.claude/ukit/.ukit/install.json';
export const WORK = '.claude/ukit/runtime/mission/hooks.mjs'; export const LIMITS = '.claude/ukit/runtime/mission/route-fallback.mjs'; export const SETTINGS = '.claude/settings.json'; export const BRIDGE = '.omp/hooks/pre/ukit-bridge.js';
const A = "import assert from 'node:assert';import fs from 'node:fs';";
const FILES = {
  'package.json': JSON.stringify({ name: 'fx', version: '1.0.0', scripts: { 'test:lanes': 'node checks/lanes.mjs', 'test:work': 'node checks/work.mjs', 'test:limits': 'node checks/limits.mjs', 'test:hosts': 'node checks/hosts.mjs', 'test:final': 'node checks/final.mjs' } }), 'src/calc.js': 'exports.add = (a, b) => a + b;\n',
  'checks/lanes.mjs': `${A}import { EXECUTION_CONTRACTS as c } from '../${LANES}';const o=JSON.parse(fs.readFileSync('${CFG}','utf8')).orchestration;for(const k of ['tiny-fix','local-fix','local-build','find-cause','shared-edit','map-impact','review-release'])assert(c[k]&&o.contracts[k],k);assert(fs.existsSync('${OWNED}'));console.log('lanes ok');\n`,
  'checks/work.mjs': `${A}import { assignmentDepthCues as d } from '../${WORK}';import { resolveModelTier as t } from '../${LANES}';assert.deepEqual(d('It is unclear which rule applies'),{ambiguity:true,crossModule:false});assert.equal(t({executionMode:'local-fix',complexityEvidence:true}).effort,'high');assert.equal(t({executionMode:'local-fix'}).effort,'medium');console.log('work ok');\n`,
  'checks/limits.mjs': `${A}import { planEffortApplication as e, resolveWorkerRoute as r } from '../${LIMITS}';const c=JSON.parse(fs.readFileSync('${CFG}','utf8'));assert.equal(e({engine:'omp',effort:'high'}).why,'omp-bridge-cannot-rewrite-input');assert.equal(e({effort:'high',hostVersion:'2.1.332',permissionMode:'default',permissionRule:'deny'}).applied,'advisory');assert.equal(r({config:c,tier:'code'}).tier,'code');assert(JSON.parse(fs.readFileSync('${SETTINGS}','utf8')).permissions.deny.length>0);console.log('limits ok');\n`,
  'checks/hosts.mjs': `${A}const s=JSON.parse(fs.readFileSync('${SETTINGS}','utf8')).hooks;assert(JSON.stringify(s.PreToolUse).includes('mission-capture.mjs'));assert(fs.readFileSync('${BRIDGE}','utf8').includes('session_start'));console.log('hosts ok');\n`,
  'checks/final.mjs': `${A}import { execFileSync as x } from 'node:child_process';const p=JSON.stringify({session_id:'final',cwd:process.cwd(),hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command:'ls'}});for(const h of JSON.parse(fs.readFileSync('${SETTINGS}','utf8')).hooks.PreToolUse)if(new RegExp('^(?:'+(h.matcher||'.*')+')$').test('Bash'))for(const c of h.hooks)x('sh',['-c',c.command],{input:p,env:{...process.env,CLAUDE_PROJECT_DIR:process.cwd()}});console.log('final ok');\n`,
};
const ASKS = ['Fix the lane registry check: src/calc.js must keep the seven seeded presets in order.', 'Also add a function sub(a, b) to src/calc.js that returns a - b.', 'Also add a function mul(a, b) to src/calc.js that returns a * b.', 'Also add a function neg(a) to src/calc.js that returns -a.', 'Also add a function inc(a) to src/calc.js that returns a + 1.'];
const HOST_VARS = { 'claude-code': 'CLAUDECODE', codex: 'CODEX_SANDBOX', omp: 'OMP_SESSION_ID' };

export function laneFacts() {
  const I = installed(FILES, 'l3-facts-'); const D = { I, install: I.ukit('install').exit };
  for (const k of Object.keys(I.env)) if (/^(CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|CODEX_SANDBOX|CODEX_CI|ORCA_CODEX_HOME|ORCA_OMP_|OMP_|UKIT_HOST|UKIT_HARNESS)/.test(k)) delete I.env[k];
  const events = (...kinds) => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d, { recursive: true }).filter((f) => /events.*\.jsonl$/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(d, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => kinds.includes(e.kind)).sort((a, b) => a.seq - b.seq); };
  const m = (...a) => I.ukit('mission', '--session', 'S', ...a); const graph = () => { const d = I.file('.ukit/storage/mission'); return JSON.parse(fs.readFileSync(path.join(d, fs.readdirSync(d).find((x) => /^M-/.test(x)), 'graph.json'), 'utf8')); };
  const stale = () => { const o = m('close-check', '--json').out; const r = JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)); return { stale: Object.fromEntries(r.stale.map((x) => [x.id, x.files])), unverified: r.unverified.map((x) => x.id), runs: events('verify.run').length }; };
  const work = (id, task) => { const c = { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'feature-implementer', prompt: `[ukit-task ${task}] Continue this task in src/calc.js` } }; const pre = I.event('S', 'PreToolUse', c); I.event('S', 'PostToolUse', { ...c, tool_response: { content: [{ type: 'text', text: 'done' }] } }); return { exit: pre.exit, out: pre.out, denied: /"permissionDecision":\s*"deny"/.test(pre.out), event: events('dispatch').find((e) => e.data.toolUseId === id)?.data ?? null }; };
  const refs = () => { const g = graph(); return ['1', '2', '3'].map((n) => { const t = g.tasks[`T-${n}`]; const r = g.reqs[`R-${n}`]; return { task: t.id, reqIds: t.reqIds, paths: t.paths, req: r.id, text: r.text, promptId: r.promptId, span: r.span, status: r.status }; }); };
  const verify = (t, script, files, ...more) => m('verify', t, 'test', `npm run test:${script}`, ...more, '--files', files.join(','));
  const swap = (rel, f) => { const was = I.read(rel); I.put(rel, f(was)); return () => I.put(rel, was); };
  const step = (label, x) => { D[label] = x; return x; };
  for (const p of ASKS) I.say('S', p); D.refs = { before: refs() };
  // facts, each established by running its check once
  const BIND = { lanes: ['T-1', [LANES, CFG, OWNED]], work: ['T-2', [WORK, LANES]], limits: ['T-3', [LIMITS, SETTINGS]], hosts: ['T-4', [SETTINGS, BRIDGE]], final: ['T-5', [SETTINGS, WORK]] };
  D.established = Object.entries(BIND).map(([k, [t, f]]) => verify(t, k, f, '--run').exit); step('fresh', stale());
  I.put('docs/note.md', 'an unrelated change\n'); step('reused', stale());
  // the owner of each file changes it; `touched` maps a label to what the closure check then says
  D.touched = {}; const touch = (label, rel, f) => { const back = swap(rel, f); D.touched[label] = stale().stale; back(); D.touched[`${label} back`] = stale().stale; };
  const cfg = (f) => (t) => { const c = JSON.parse(t); f(c.orchestration); return JSON.stringify(c, null, 2); };
  touch('lane preset file', LANES, (t) => `${t}\n// changed\n`); touch('owner lane', CFG, cfg((o) => { o.contracts['owner-lane'] = { maxReadPasses: 9 }; })); touch('ownership record', OWNED, (t) => `${t} `);
  touch('characterization', WORK, (t) => `${t}\n// changed\n`); touch('capability', LIMITS, (t) => `${t}\n// changed\n`); touch('permission', SETTINGS, (t) => { const s = JSON.parse(t); s.permissions.deny = [...s.permissions.deny, 'Agent(owner-denied)']; return JSON.stringify(s, null, 2); }); touch('omp bridge', BRIDGE, (t) => `${t}\n// changed\n`);
  // a changed host surface: the old probe result is refused, a new probe is accepted
  I.put(BRIDGE, `${I.read(BRIDGE)}\n// changed\n`); step('oldProbe', verify('T-4', 'hosts', BIND.hosts[1])); step('oldProbeState', stale()); step('newProbe', verify('T-4', 'hosts', BIND.hosts[1], '--run')); step('newProbeState', stale());
  // requirement and scope references across a lane change and across a permission change that both stay in place
  D.workers = { before: work('w1', 'T-1') }; const own = I.read(CFG); I.put(CFG, cfg((o) => { o.contracts['local-fix'].maxReadPasses = 4; o.contracts['owner-lane'] = { maxReadPasses: 9 }; delete o.contracts['map-impact']; })(own)); D.reinstall = I.ukit('install').exit; D.lanesAfter = I.json(CFG).orchestration.contracts; D.refs.lanes = refs(); D.workers.lanes = work('w2', 'T-1');
  const laned = I.read(CFG); I.put(CFG, cfg((o) => { o.routeFallback = { prohibited: ['code'] }; })(laned)); D.refs.permission = refs(); D.workers.permission = work('w3', 'T-3'); I.put(CFG, cfg((o) => { o.routeFallback = { prohibited: ['lite', 'code', 'smart'] }; })(laned)); D.workers.refused = work('w4', 'T-3'); D.refs.refused = refs(); I.put(CFG, laned);
  // the same registry fact established from each host
  D.byHost = Object.entries(HOST_VARS).map(([host, v]) => { I.env[v] = '1'; const r = verify('T-1', 'lanes', BIND.lanes[1], '--run'); delete I.env[v]; const g = graph(); return { host, exit: r.exit, ac: g.acs['AC-1'], run: events('verify.run').at(-1).data }; }); D.runsKept = events('verify.run').filter((e) => e.data.target === 'T-1').map((e) => [e.data.producer.engine, e.data.candidate]);
  // dependencies of each host integration, one missing at a time
  const doctor = () => { const r = I.ukit('doctor'); return { exit: r.exit, failed: r.out.split('\n').filter((l) => /^\[UKit\]\s+✗/.test(l) && !/verification-map/.test(l)).map((l) => l.replace(/^.*✗\s*/, '')), remedy: /Run ukit install/i.test(r.out), codex: /hook surface: absent — Codex exposes no hook surface; routing is instruction-mediated/.test(r.out) }; };
  D.hosts = { whole: doctor(), alias: I.ukit('advisor', 'status').out }; for (const [k, rel] of [['claude', SETTINGS], ['omp', BRIDGE], ['codex', 'AGENTS.md'], ['shared', '.claude/ukit/runtime/project-important.mjs']]) { fs.renameSync(I.file(rel), I.file(`${rel}.off`)); D.hosts[k] = doctor(); fs.renameSync(I.file(`${rel}.off`), I.file(rel)); }
  // a material failure: the installed dispatch module is gone
  const goal = '.claude/ukit/runtime/mission/goal.mjs'; const text = I.read(goal); fs.rmSync(I.file(goal)); D.broken = { worker: work('w5', 'T-1'), diff: I.ukit('diff').out.split('\n').filter((l) => /\[(create|update|restore)[^\]]*\]/.test(l)), install: I.ukit('install').exit, same: null, after: null }; D.broken.same = fs.existsSync(I.file(goal)) && I.read(goal) === text; D.broken.after = work('w6', 'T-1');
  return D;
}
