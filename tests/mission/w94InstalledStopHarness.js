// Wave 9 (N=4) V5-09 helpers: a disposable installed project (shipped `.claude/hooks`, `.claude/ukit`, `.omp`) driven
// through the real settings.json chains (hook-chain-runner), the omp bridge module and the `bin/ukit mission` CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = path.join(REPO, 'bin', 'ukit');
const tmp = [];
let base;

export function installBase() {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'w94-stop-base-')); tmp.push(base);
  fs.mkdirSync(path.join(base, '.claude'));
  for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(REPO, 'template_project', '.claude', d), path.join(base, '.claude', d), { recursive: true });
  fs.cpSync(path.join(REPO, 'template_project', '.omp'), path.join(base, '.omp'), { recursive: true });
}
export function removeTmp() { while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); }

const cleanEnv = (extra = {}) => {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(UKIT_|CLAUDE_|CODEX_|OMP_)/.test(k)) env[k] = v;
  return { ...env, ...extra };
};

// The chains exactly as template_project/.claude/settings.json wires them (step:timeout).
export const CHAINS = {
  prompt: ['sensitive-data-guard.mjs:8', 'record-execution.mjs:8', 'skill-router.sh:20', 'mission-capture.mjs:8'],
  anyTool: ['owner-stop-gate.mjs:5'],
  agent: ['sol-review-gate.mjs:8', 'delegation-gate.mjs:10', 'mission-capture.mjs:8'],
  bashPost: ['record-execution.mjs:8', 'mission-capture.mjs:8'],
};

// Fake Codex CLI (version/help/login/exec) so the sol-review preflight can admit without network.
const FAKE_CODEX = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') { console.log('OK'); process.exit(0); }
process.exit(1);
`;

/** opts.codex: put a fake Codex CLI on PATH (installCodex() can add it later) and make the project a git repo. */
export function project(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w94-stop-')); tmp.push(root);
  const extraEnv = {};
  if (opts.codex !== undefined) {
    fs.mkdirSync(path.join(root, 'bin')); fs.mkdirSync(path.join(root, 'codexhome'));
    fs.writeFileSync(path.join(root, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
    fs.writeFileSync(path.join(root, '.gitignore'), 'bin/\ncodexhome/\n.ukit/\n.claude/\n.omp\n');
    fs.writeFileSync(path.join(root, 'a.txt'), 'x\n');
    for (const a of [['init', '-q'], ['add', '.'], ['-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i']]) spawnSync('git', a, { cwd: root });
    extraEnv.PATH = `${path.join(root, 'bin')}${path.delimiter}/usr/bin${path.delimiter}/bin${path.delimiter}${path.dirname(process.execPath)}`;
    extraEnv.CODEX_HOME = path.join(root, 'codexhome');
  }
  const installCodex = () => fs.writeFileSync(path.join(root, 'bin/codex'), FAKE_CODEX, { mode: 0o755 });
  if (opts.codex) installCodex();
  fs.mkdirSync(path.join(root, '.claude'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  for (const d of ['hooks', 'ukit']) fs.symlinkSync(path.join(base, '.claude', d), path.join(root, '.claude', d));
  fs.symlinkSync(path.join(base, '.omp'), path.join(root, '.omp'));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), '{}');
  const chain = (steps, payload) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', ...steps.map((s) => path.join(root, '.claude/hooks', s))], {
      cwd: root, input: JSON.stringify({ session_id: 's1', ...payload }), encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: root, ...extraEnv }), timeout: 30000,
    });
    const line = r.stdout.split('\n').find((l) => l.includes('hookSpecificOutput'));
    const out = line ? JSON.parse(line).hookSpecificOutput : null;
    return { code: r.status, raw: `${r.stdout}${r.stderr}`, out, deny: out?.permissionDecision === 'deny' ? out.permissionDecisionReason : null, context: out?.additionalContext || '' };
  };
  const say = (prompt, sid = 's1') => chain(CHAINS.prompt, { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt });
  const tool = (name, input = {}, more = {}) => chain(CHAINS.anyTool, { hook_event_name: 'PreToolUse', tool_name: name, tool_input: input, ...more });
  const agent = (id, sid = 's1') => chain([...CHAINS.anyTool, ...CHAINS.agent], { session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: 'edit src/report.js' } });
  const bg = (id, taskId) => chain(CHAINS.bashPost, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: `Command running in background with ID: ${taskId}` } });
  const cli = (...argv) => {
    const r = spawnSync(process.execPath, [BIN, 'mission', ...argv], { cwd: root, encoding: 'utf8', env: cleanEnv(), timeout: 30000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const omp = () => import(pathToFileURL(path.join(root, '.omp/hooks/pre/ukit-bridge.js')).href);
  const missionDir = () => {
    const d = path.join(root, '.ukit', 'storage', 'mission');
    return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-')));
  };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const kinds = (k) => events().filter((e) => e.kind === k);
  const checkpoints = () => fs.readdirSync(path.join(missionDir(), 'checkpoints')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(missionDir(), 'checkpoints', f), 'utf8')));
  const routeState = (sid = 's1') => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state', `${sid}.json`), 'utf8'));
  return { root, installCodex, chain, say, tool, agent, bg, cli, omp, events, kinds, checkpoints, routeState };
}
