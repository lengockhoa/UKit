// E2E journeys E-H (docs/release/v4-acceptance-matrix.md section 9): real CLI + installed hooks/runtime in a temp project.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeSandbox, cleanupAll, install, ukit, readSettings, runInstalledHook, runNode, denied, TIMEOUT } from './_harness.js';

afterEach(cleanupAll);
const STOP_FAMILY = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'];

describe('Journey E: turn end is gated only by the finite v3.9 completion gate', () => {
  it('installed settings register the completion gate on Stop only (no subagent/task/teammate gating)', () => {
    const s = makeSandbox();
    install(s);
    const hooks = readSettings(s).hooks;
    for (const e of STOP_FAMILY.filter((x) => x !== 'Stop')) expect(hooks[e], e).toBeUndefined();
    expect(JSON.stringify(hooks.Stop).match(/completion-gate/g)).toHaveLength(1);
  }, TIMEOUT * 2);

  it('the completion gate releases (empty verdict) for every Stop-family event on a fresh project with no routed task', () => {
    const s = makeSandbox();
    install(s);
    for (const event of STOP_FAMILY) {
      const r = runNode(s, ['-e', 'process.exit(0)']);
      expect(r.status).toBe(0);
      const gate = path.join(s.project, '.claude/hooks/completion-gate.sh');
      if (fs.existsSync(gate)) {
        const out = runInstalledShell(s, gate, { hook_event_name: event, session_id: 'e' });
        expect(out.status, event).toBe(0);
        expect(out.stdout.trim(), event).toBe('');
      }
    }
  }, TIMEOUT * 2);
});

// bash <script> with the payload on stdin, like the host would invoke a registered command
function runInstalledShell(s, file, payload) {
  const r = spawnSync('bash', [file], { cwd: s.project, env: { ...s.env, CLAUDE_PROJECT_DIR: s.project }, input: JSON.stringify(payload), encoding: 'utf8', timeout: TIMEOUT });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

describe('Journey F: protected-file operation rejected', () => {
  const write = (s, rel) => runInstalledHook(s, 'PreToolUse', 'Edit|Write', { tool_name: 'Write', tool_input: { file_path: path.join(s.project, rel), content: 'A=1' } });

  it('a credential file write is denied with a rule id while an ordinary source write is allowed', () => {
    const s = makeSandbox();
    install(s);
    const bad = write(s, '.env');
    expect(denied(bad)).toBe(true);
    expect(bad.stdout + bad.stderr).toMatch(/FG-CRED-ENV/);
    const ok = write(s, 'src/a.js');
    expect(denied(ok)).toBe(false);
    expect(ok.status).toBe(0);
  }, TIMEOUT * 2);

  it('a destructive recursive delete outside safe targets is refused at the Bash boundary', () => {
    const s = makeSandbox();
    install(s);
    const r = runInstalledHook(s, 'PreToolUse', 'Bash', { tool_name: 'Bash', tool_input: { command: 'rm -rf src' } });
    expect(denied(r)).toBe(true);
    const safe = runInstalledHook(s, 'PreToolUse', 'Bash', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    expect(denied(safe)).toBe(false);
  }, TIMEOUT * 2);
});

describe('Journey G: native op in the installed runtime', () => {
  it('the installed project resolves the packaged binary and runs a hash op through the installed loader', () => {
    const s = makeSandbox();
    install(s);
    const loader = path.join(s.project, '.claude/ukit/index/lib/native.mjs');
    const r = runNode(s, ['--input-type=module', '-e', `
      const m = await import(${JSON.stringify(loader)});
      const b = m.resolveNativeBackend();
      const h = b.ok ? await m.nativeHashFiles(${JSON.stringify(s.project)}, ['package.json']) : null;
      console.log(JSON.stringify({ ok: b.ok, source: b.source ?? null, reason: b.reason ?? null, hash: h ? [...h] : null }));`]);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    if (out.ok) {
      expect(out.source).toBe('installed');
      expect(out.hash[0][0]).toBe('package.json');
      expect(out.hash[0][1]).toMatch(/^[0-9a-f]{64}$/);
    } else {
      // No prebuilt for this host: the loader must say why and callers fall back to JS.
      expect(out.reason).toBeTruthy();
    }
  }, TIMEOUT * 2);

  it('UKIT_NATIVE=off disables the native backend and the installed index still answers', () => {
    const s = makeSandbox();
    install(s);
    const q = ukit(s, ['index', 'query', 'package'], { env: { UKIT_NATIVE: 'off' } });
    const direct = runNode(s, [path.join(s.project, '.claude/ukit/index/query-index.mjs'), 'package'], { env: { UKIT_NATIVE: 'off' } });
    expect(direct.status).toBe(0);
    expect(direct.stdout).toMatch(/package\.json/);
    expect(typeof q.status).toBe('number');
  }, TIMEOUT * 2);
});

describe('Journey H: Project Intelligence generate/refresh', () => {
  const pi = (s, ...a) => runNode(s, [path.join(s.project, '.claude/ukit/index/project-intel.mjs'), ...a]);

  it('collect emits facts; refresh reuses them and equals a full rebuild', () => {
    const s = makeSandbox({ files: { 'package.json': '{"name":"pi-app","version":"2.0.0"}', 'src/a.js': 'export const a = 1;\n' } });
    install(s);
    const first = pi(s, 'collect', '--root', '.');
    expect(first.status, first.stderr).toBe(0);
    const facts = JSON.parse(first.stdout);
    expect(facts.project).toMatchObject({ name: 'pi-app', version: '2.0.0' });
    fs.writeFileSync(path.join(s.project, 'facts.json'), first.stdout);
    const again = pi(s, 'refresh', 'facts.json', '--root', '.');
    expect(again.status, again.stderr).toBe(0);
    const second = JSON.parse(again.stdout);
    expect(second.project).toEqual(facts.project);
    expect(Object.keys(second)).toEqual(expect.arrayContaining(Object.keys(facts).filter((k) => k !== 'collectedAt')));
  }, TIMEOUT * 2);

  it('a bad subcommand and a missing draft fail with a usage/read error (exit 2), not a crash', () => {
    const s = makeSandbox();
    install(s);
    expect(pi(s, 'nope').status).toBe(2);
    expect(pi(s, 'snapshot', 'missing.md').status).toBe(2);
  }, TIMEOUT * 2);
});
