// E2E journey harness: drives the real `bin/ukit` CLI and the INSTALLED hook commands (taken verbatim from the
// installed .claude/settings.json) inside a throwaway project with an isolated HOME. Not a test file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildIsolatedEnv } from '../../helpers/testHomeIsolation.mjs';
import { cloneTree } from '../../helpers/fastFixture.js';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const UKIT_BIN = path.join(ROOT, 'bin', 'ukit');
export const TIMEOUT = 120_000;

const live = new Set();

/** Create `{project, home, env}` for one journey; call `cleanup()` (or cleanupAll in afterEach). */
export function makeSandbox({ files = { 'package.json': '{"name":"journey-app","version":"1.0.0"}' } } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-e2e-')));
  const project = path.join(base, 'project');
  const home = path.join(base, 'home');
  fs.mkdirSync(project);
  fs.mkdirSync(home);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), content);
  }
  const env = {
    ...process.env,
    ...buildIsolatedEnv(home),
    CI: '1',
    UKIT_CODEX_PLUGIN: 'off',
    UKIT_SELF_IMPROVE: '0',
    UKIT_BLOCK_BREAKER: '0',
    UKIT_TELEMETRY_DENY_ROOT: ROOT,
  };
  delete env.CLAUDE_PROJECT_DIR;
  delete env.UKIT_NATIVE;
  delete env.UKIT_NATIVE_BIN;
  const sandbox = { base, project, home, env, cleanup: () => { live.delete(sandbox); fs.rmSync(base, { recursive: true, force: true }); } };
  live.add(sandbox);
  return sandbox;
}

export function cleanupAll() {
  for (const sandbox of [...live]) sandbox.cleanup();
}

/** Run the real CLI. Returns `{status, out}` (stdout+stderr combined). */
export function ukit(sandbox, args, { input = '', env = {} } = {}) {
  const r = spawnSync(process.execPath, [UKIT_BIN, ...args], {
    cwd: sandbox.project, env: { ...sandbox.env, ...env }, input, encoding: 'utf8', timeout: TIMEOUT,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', out: `${r.stdout || ''}${r.stderr || ''}` };
}

export function install(sandbox, tools = 'claude') {
  const r = ukit(sandbox, ['install', `--tools=${tools}`]);
  if (r.status !== 0) throw new Error(`ukit install failed (${r.status}): ${r.out.slice(-800)}`);
  return r;
}

export function readSettings(sandbox) {
  return JSON.parse(fs.readFileSync(path.join(sandbox.project, '.claude', 'settings.json'), 'utf8'));
}

/** The installed hook command registered for `event` (+ matcher; null = no matcher). */
export function hookCommand(sandbox, event, matcher = null) {
  const entry = (readSettings(sandbox).hooks[event] || []).find((m) => (m.matcher ?? null) === matcher);
  if (!entry) throw new Error(`no installed hook for ${event}/${matcher}`);
  return entry.hooks[0].command;
}

/** Execute an installed hook command exactly as the host would: via a shell, payload on stdin. */
export function runInstalledHook(sandbox, event, matcher, payload) {
  const r = spawnSync('sh', ['-c', hookCommand(sandbox, event, matcher)], {
    cwd: sandbox.project,
    env: { ...sandbox.env, CLAUDE_PROJECT_DIR: sandbox.project },
    input: JSON.stringify({ session_id: 'e2e-session', cwd: sandbox.project, hook_event_name: event, ...payload }),
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
  const text = r.stdout || '';
  let json = null;
  try { json = JSON.parse(text.trim().split('\n').filter((l) => l.startsWith('{')).pop() || ''); } catch { /* not JSON */ }
  return { status: r.status, stdout: text, stderr: r.stderr || '', json };
}

export const denied = (r) => r.json?.hookSpecificOutput?.permissionDecision === 'deny' || r.status === 2;

export function runNode(sandbox, args, { env = {}, input = '' } = {}) {
  const r = spawnSync(process.execPath, args, { cwd: sandbox.project, env: { ...sandbox.env, ...env }, input, encoding: 'utf8', timeout: TIMEOUT });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Golden install: run the real `ukit install` once per file (beforeAll), then give each case a copy-on-write clone
// of the installed sandbox. The installed hooks/settings are byte-identical to a fresh install; only the three files
// that embed the sandbox path (project CLAUDE.md / AGENTS.md, home registry) are rewritten to the clone's path.
// Cases that assert install side effects themselves (fresh install, idempotent re-install) keep calling install().
export function installGolden(tools = 'claude') {
  const golden = makeSandbox();
  live.delete(golden); // owned by the file's afterAll, not by the per-case cleanupAll
  install(golden, tools);
  return golden;
}

export function cloneSandbox(golden) {
  const sandbox = makeSandbox();
  fs.rmSync(sandbox.base, { recursive: true, force: true });
  cloneTree(golden.base, sandbox.base);
  const rewrite = [path.join(sandbox.project, 'CLAUDE.md'), path.join(sandbox.project, 'AGENTS.md'), path.join(sandbox.home, '.ukit/storage/projects/registry.json')];
  for (const file of rewrite) {
    if (fs.existsSync(file)) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split(golden.base).join(sandbox.base));
  }
  return sandbox;
}

export function disposeGolden(golden) {
  if (golden) golden.cleanup();
}
