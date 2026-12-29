#!/usr/bin/env node
// e2e-completion.mjs (V5-12) - UKit-owned overhead of one delegated task lifecycle, measured by spawning the real
// runtime entry points (hook chain runner, route-task, mission hooks) against a disposable fixture project.
// Stages: capture -> route -> dispatch(goal activation) -> job-start -> job-end -> edit-chain -> restore.
// A stage whose runtime module is absent (e.g. goal.mjs on 4.0.1) is reported n/a. No LLM time is included.
//   node scripts/bench/e2e-completion.mjs [--runs 20] [--src <repo root>] [--json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const RUNS = Number(arg('--runs', 20));
const SRC = path.resolve(arg('--src', path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')));
const TPL = path.join(SRC, 'template_project', '.claude');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-e2e-'));
fs.cpSync(TPL, path.join(root, '.claude'), { recursive: true });
fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), '{}\n');
fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 1;\n');
for (const c of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=b', '-c', 'user.email=b@b', 'commit', '-qm', 'fixture']]) {
  try { execFileSync('git', c, { cwd: root, stdio: 'ignore' }); } catch { /* git optional */ }
}
const rt = path.join(root, '.claude', 'ukit', 'runtime');
const runner = path.join(rt, 'hook-chain-runner.mjs');
const hook = (n) => path.join(root, '.claude', 'hooks', n);
const has = (p) => fs.existsSync(path.join(root, '.claude', p));
const env = { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_PROJECT_ROOT: root };

const run = (cmd, args, input = '') => {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { cwd: root, input, env, encoding: 'utf8', timeout: 60000 });
  return { ms: Number(process.hrtime.bigint() - t0) / 1e6, status: r.status };
};
const chain = (payload, scripts) => run('node', [runner, '--emit-verdict', '-', ...scripts], JSON.stringify({ cwd: root, ...payload }));

// The PreToolUse Edit|Write chain exactly as the installed settings define it.
function editChain() {
  const s = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  const e = s.hooks.PreToolUse.find((x) => x.matcher === 'Edit|Write');
  return e.hooks[0].command.replace(/;\s*exit \$LastExitCode$/, '').replace(/\$\{?CLAUDE_PROJECT_DIR\}?/g, () => root).replaceAll('"', '');
}
const editCmd = editChain();
const scriptsOf = (cmd) => cmd.split(/\s+/).filter((t) => /\.(mjs|sh)(:\d+)?$/.test(t)).filter((t) => !t.endsWith('hook-chain-runner.mjs'));

const GOAL = has('ukit/runtime/mission/goal.mjs');
const stages = ['capture', 'route', 'dispatch', 'job-start', 'job-end', 'edit-chain', 'restore'];
const samples = Object.fromEntries(stages.map((s) => [s, []]));
const fails = Object.fromEntries(stages.map((s) => [s, 0]));
const rec = (s, r) => { samples[s].push(r.ms); if (r.status !== 0) fails[s] += 1; };

const restoreJs = `import(${JSON.stringify(pathToFileURL(path.join(rt, 'mission', 'hooks.mjs')).href)}).then(async m=>{await m.sessionRestoreStep({projectRoot:${JSON.stringify(root)},payload:{session_id:process.argv[1]}})})`;
const UP = (sid, prompt) => ({ session_id: sid, hook_event_name: 'UserPromptSubmit', prompt });

for (let i = 0; i < RUNS + 1; i += 1) { // run 0 = warm-up, discarded
  const sid = `e2e-${i}`;
  const prompt = 'Implement the feature in app.js and add a unit test for it';
  const out = (s, r) => { if (i > 0) rec(s, r); };
  out('capture', chain(UP(sid, prompt), [hook('mission-capture.mjs') + ':8']));
  out('route', run('node', [path.join(root, '.claude', 'ukit', 'index', 'route-task.mjs'), prompt, '--session-id', sid, '--adapter', 'claude']));
  if (GOAL) {
    out('dispatch', chain({ session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `tu-${i}`, tool_input: { description: 'implement', prompt, subagent_type: 'general-purpose', run_in_background: true } }, [hook('mission-capture.mjs') + ':8']));
    out('job-start', chain({ session_id: sid, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `tb-${i}`, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: `Command running in background with ID: job${i}` } }, [hook('mission-capture.mjs') + ':8']));
    out('job-end', chain(UP(sid, `<task-notification><task-id>job${i}</task-id><tool-use-id>tu-${i}</tool-use-id><status>completed</status></task-notification>`), [hook('mission-capture.mjs') + ':8']));
  }
  out('edit-chain', run('sh', ['-c', editCmd], JSON.stringify({ cwd: root, session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_use_id: `te-${i}`, tool_input: { file_path: path.join(root, 'app.js'), old_string: 'a = 1', new_string: 'a = 2' } })));
  out('restore', run('node', ['--input-type=module', '-e', restoreJs, sid]));
}

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };
const rows = stages.map((s) => (samples[s].length ? { stage: s, n: samples[s].length, p50: pct(samples[s], 50), p95: pct(samples[s], 95), fails: fails[s] } : { stage: s, n: 0, na: true }));
const live = stages.filter((s) => samples[s].length);
const totals = Array.from({ length: RUNS }, (_, k) => live.reduce((t, s) => t + samples[s][k], 0));
const total = { stage: `TOTAL (${live.length} stages)`, n: RUNS, p50: pct(totals, 50), p95: pct(totals, 95), fails: 0 };
const result = { src: SRC, runs: RUNS, node: process.version, cpus: os.cpus().length, rows: [...rows, total] };
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`e2e-completion  src=${SRC}  runs=${RUNS}`);
  for (const r of result.rows) console.log(`${r.stage.padEnd(22)} ${r.na ? 'n/a' : `p50 ${r.p50.toFixed(1).padStart(7)} ms  p95 ${r.p95.toFixed(1).padStart(7)} ms  nonzero-exit ${r.fails}/${r.n}`}`);
}
if (process.env.UKIT_E2E_KEEP) console.log(`fixture kept: ${root}`);
else try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* temp */ }
