// One installed project whose registered Claude Code hooks get the events of a session. A shell step is really executed, so the
// receipts, the workspace fingerprints and the gates see true results. No model, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO } from '../b48/l2-project.mjs';

const SCOPES = ['home:.claude/settings.json', 'proj:.claude/settings.json', 'proj:.claude/settings.local.json'];

export function install(files, runtime = null) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'ukit-stop-')));
  const proj = path.join(base, 'p'); const home = path.join(base, 'home'); fs.mkdirSync(home, { recursive: true });
  for (const [f, s] of Object.entries({ 'package.json': '{"name":"g","version":"1.0.0","type":"module"}\n', ...files })) { fs.mkdirSync(path.dirname(path.join(proj, f)), { recursive: true }); fs.writeFileSync(path.join(proj, f), s); }
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), CI: '1', UKIT_CODEX_PLUGIN: 'off', CLAUDE_PROJECT_DIR: proj };
  const git = (...a) => spawnSync('git', ['-c', 'core.hooksPath=no-hooks', '-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...a], { cwd: proj, env, encoding: 'utf8', timeout: 60_000 });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'start');
  const i = spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), 'install'], { cwd: proj, env, encoding: 'utf8', timeout: 240_000 });
  if (i.status !== 0) throw new Error(i.stdout + i.stderr);
  runtime?.(proj); git('add', '-A'); git('commit', '-qm', 'ukit');
  const load = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const registered = (event) => SCOPES.flatMap((s) => (load(path.join(s.startsWith('home:') ? home : proj, s.slice(5))).hooks?.[event] ?? []).flatMap((g) => g.hooks.map((x) => ({ matcher: g.matcher ?? '', command: x.command }))));
  let n = 0;
  const reset = () => { git('checkout', '-q', '.'); git('clean', '-fdq'); };
  function session(id) {
    const lines = []; const file = path.join(base, `${id}.jsonl`);
    const log = (role, content) => { lines.push(JSON.stringify({ sessionId: id, timestamp: new Date().toISOString(), type: role, message: { role, content } })); fs.writeFileSync(file, `${lines.join('\n')}\n`); };
    const fire = (event, input) => registered(event).filter((x) => !input.tool_name || !x.matcher || new RegExp(`^(?:${x.matcher})$`).test(input.tool_name))
      .map((x) => spawnSync(x.command, { cwd: proj, env, shell: true, encoding: 'utf8', timeout: 90_000, input: JSON.stringify({ session_id: id, cwd: proj, hook_event_name: event, transcript_path: file, ...input }) }).stdout)
      .flatMap((o) => o.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }));
    const denied = (out) => out.find((o) => o.hookSpecificOutput?.permissionDecision === 'deny')?.hookSpecificOutput.permissionDecisionReason ?? null;
    return {
      say(prompt) { log('user', prompt); return fire('UserPromptSubmit', { prompt }); },
      /** Runs the command for real; `endsIn` is the folder the host reports the shell stands in afterwards. */
      sh(command, { endsIn = proj } = {}) {
        const id2 = `toolu_${n += 1}`; log('assistant', [{ type: 'tool_use', id: id2, name: 'Bash', input: { command } }]);
        const no = denied(fire('PreToolUse', { tool_name: 'Bash', tool_input: { command }, tool_use_id: id2 })); if (no) return { denied: no };
        const r = spawnSync('bash', ['-c', command], { cwd: proj, env: { ...env, PATH: `${path.join(home, 'bin')}${path.delimiter}${env.PATH}` }, encoding: 'utf8', timeout: 90_000 });
        log('user', [{ type: 'tool_result', tool_use_id: id2, content: r.stdout + r.stderr, is_error: r.status !== 0 }]);
        const more = { tool_name: 'Bash', tool_input: { command }, tool_use_id: id2, cwd: endsIn };
        if (r.status === 0) fire('PostToolUse', { ...more, tool_response: { stdout: r.stdout, stderr: r.stderr, interrupted: false, isImage: false } });
        else fire('PostToolUseFailure', { ...more, error: `Exit code ${r.status}\n${r.stdout}${r.stderr}` });
        return { status: r.status, out: r.stdout + r.stderr };
      },
      /** The reasons the host is told to go on for; an empty list lets the turn end. */
      end(reply) { log('assistant', [{ type: 'text', text: reply }]); return fire('Stop', { stop_hook_active: false, last_assistant_message: reply }).filter((o) => o.decision === 'block').map((o) => o.reason); },
    };
  }
  return { proj, home, env, session, reset, remove: () => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) };
}
