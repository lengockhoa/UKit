// A disposable project with UKit installed by the shipped CLI (this checkout's, or a packed one given as `cli`; isolated HOME and CODEX_HOME) and driven through the hook commands that its own settings.json registers. No assertions here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '../../..');
export const installed = (files = {}, tag = 'l3-inst-', cli = path.join(REPO, 'bin/ukit')) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), tag))); const home = path.join(root, 'home'); const p = path.join(root, 'project'); fs.mkdirSync(home); fs.mkdirSync(p);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), UKIT_CODEX_PLUGIN: 'off', CLAUDE_PROJECT_DIR: p }; for (const k of Object.keys(env)) if (/^(UKIT_DECISION|UKIT_EMBED|CLAUDE_CODE_|CLAUDE_SESSION|OMP_)/.test(k)) delete env[k];
  const run = (cmd, args, input) => { const r = spawnSync(cmd, args, { cwd: p, env, encoding: 'utf8', input }); return { exit: r.status, out: `${r.stdout}${r.stderr}` }; };
  const file = (rel) => path.join(p, rel); const read = (rel) => fs.readFileSync(file(rel), 'utf8'); const json = (rel) => JSON.parse(read(rel)); const put = (rel, text) => { fs.mkdirSync(path.dirname(file(rel)), { recursive: true }); fs.writeFileSync(file(rel), text); };
  const git = (...a) => run('git', ['-c', 'user.name=f', '-c', 'user.email=f@example.invalid', '-c', 'commit.gpgsign=false', ...a]); const I = { cli }; const ukit = (...a) => run(process.execPath, [I.cli, ...a]);
  for (const [k, v] of Object.entries(files)) put(k, v); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'init');
  // every command that settings.json registers for this event and tool, in order, with the payload on stdin
  const event = (session, name, more = {}) => { const res = []; for (const h of json('.claude/settings.json').hooks[name] || []) { if (h.matcher && more.tool_name && !new RegExp(`^(?:${h.matcher})$`).test(more.tool_name)) continue; for (const x of h.hooks) res.push(run('sh', ['-c', x.command], JSON.stringify({ session_id: session, cwd: p, hook_event_name: name, ...more }))); } return { exit: res.map((r) => r.exit), out: res.map((r) => r.out).join('\n') }; };
  const say = (s, prompt) => event(s, 'UserPromptSubmit', { prompt });
  const edit = (s, rel, from, to) => { const i = { file_path: file(rel), old_string: from, new_string: to }; const pre = event(s, 'PreToolUse', { tool_name: 'Edit', tool_use_id: `e-${Date.now()}`, tool_input: i }); put(rel, read(rel).replace(from, to)); const post = event(s, 'PostToolUse', { tool_name: 'Edit', tool_use_id: `e-${Date.now()}`, tool_input: i, tool_response: { filePath: i.file_path } }); return { pre, post }; };
  const bash = (s, command, real = null) => { const id = `b-${Date.now()}`; const pre = event(s, 'PreToolUse', { tool_name: 'Bash', tool_use_id: id, tool_input: { command } }); if (/"permissionDecision":\s*"deny"/.test(pre.out) || pre.exit.includes(2)) return { pre, denied: true }; const r = real ?? run('sh', ['-c', command]); const post = event(s, r.exit ? 'PostToolUseFailure' : 'PostToolUse', { tool_name: 'Bash', tool_use_id: id, tool_input: { command }, ...(r.exit ? { error: `Exit code ${r.exit}\n${r.out}` } : { tool_response: { stdout: r.out, stderr: '', interrupted: false } }) }); return { pre, r, post, denied: false }; };
  const state = () => json('.claude/ukit/skill-router-state.json'); const audit = () => json('.ukit/storage/cache/route-audit.json').entries;
  return Object.assign(I, { root, home, p, env, run, file, read, json, put, git, ukit, event, say, edit, bash, state, audit, clean: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }) });
};
