// Shared fixture for the createOwnerGitPublish.*.test.js files (not a test).
import { beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { cloneTree } from '../helpers/fastFixture.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Owner-authorized docs-only git publication inside a handoff-create session
// (handoff-model-guard.sh createScopeVerdict), plus the create-scope delegation
// isolation refusal. All fixtures are real local git repos in the OS temp dir —
// no live provider; omp/Claude are exercised through their documented payload
// shapes at the shared hook entrypoint, never claimed as a live host replay.
// Codex has no pre-tool hooks (advisory only) and is covered by a
// documentation-presence assertion, never claimed as enforced.

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const SPAWN_TIMEOUT_MS = 20_000;

export const CREATE_TAG = '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>';
// The expanded command body a Claude Code session records as a user turn — it
// contains "NO git commit. NO git push." and must never self-authorize.
export const CREATE_COMMAND_BODY = `${CREATE_TAG}\n> **NO git commit. NO git push.** This phase only writes docs files.`;
export const FULLSTACK_TAG = '<command-name>/ukit:handoff-fullstack</command-name>';

export const tmp = {};

export function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}

export function runHook({ input, projectDir = tmp.repo } = {}) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: projectDir };
  delete env.UKIT_TIER_OVERRIDE;
  env.UKIT_HOOK_DEADLINE_MS = String(SPAWN_TIMEOUT_MS);
  const r = spawnSync('bash', [HOOK], {
    cwd: projectDir,
    env,
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: Number.isFinite(r.status) ? r.status : 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export function transcript(entries, name = 't.jsonl') {
  const f = path.join(tmp.repo, name);
  fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return f;
}

export const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
export const assistant = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
export const bash = (command, t) => ({ session_id: 's1', transcript_path: t, tool_name: 'Bash', tool_input: { command } });
export const delegate = (t, input, toolName = 'Agent') => ({ session_id: 's1', transcript_path: t, tool_name: toolName, tool_input: input });

// Real local repo with an initial docs commit, a bare origin, and main pushed
// with upstream tracking — so the guard's outgoing verification has true data.
function buildRepo(tmp) {
  tmp.repo = path.join(tmp.root, 'repo');
  tmp.remote = path.join(tmp.root, 'origin.git');
  fs.mkdirSync(tmp.repo, { recursive: true });
  git(tmp.root, 'init', '-q', '-b', 'main', 'repo');
  git(tmp.repo, 'config', 'user.email', 't@t');
  git(tmp.repo, 'config', 'user.name', 't');
  fs.mkdirSync(path.join(tmp.repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(tmp.repo, 'docs/PLAN.md'), '# plan\n');
  git(tmp.repo, 'add', '-A');
  git(tmp.repo, 'commit', '-q', '-m', 'init');
  git(tmp.root, 'init', '-q', '--bare', 'origin.git');
  git(tmp.remote, 'symbolic-ref', 'HEAD', 'refs/heads/main'); // a real remote's HEAD names an existing branch
  git(tmp.repo, 'remote', 'add', 'origin', tmp.remote);
  git(tmp.repo, 'push', '-q', '-u', 'origin', 'main');
  git(tmp.repo, 'remote', 'set-head', 'origin', '--auto');
}

export function stage(rel, content = 'x\n') {
  fs.mkdirSync(path.dirname(path.join(tmp.repo, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp.repo, rel), content);
  git(tmp.repo, 'add', rel);
}

export function commit(rel, message, content = 'x\n') {
  stage(rel, content);
  git(tmp.repo, 'commit', '-q', '-m', message);
}

export function authAuditRows() {
  const f = path.join(tmp.repo, '.ukit/storage/cache/handoff-phase-audit.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

// Built once per file; every test gets a copy-on-write clone. Absolute paths git recorded
// (remote url) are rewritten textually, so no per-test git spawn is needed.
export function useOwnerGitFixture() {
  let golden;
  beforeAll(() => {
    golden = { root: fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-owner-git-golden-'))) };
    buildRepo(golden);
  });
  afterAll(() => fs.rmSync(golden.root, { recursive: true, force: true }));

  beforeEach(() => {
    for (const k of Object.keys(tmp)) delete tmp[k];
    tmp.root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-owner-git-')));
    cloneTree(golden.root, tmp.root);
    tmp.repo = path.join(tmp.root, 'repo');
    tmp.remote = path.join(tmp.root, 'origin.git');
    const cfg = path.join(tmp.repo, '.git', 'config');
    fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').split(path.join(golden.root, 'origin.git')).join(tmp.remote));
  });

  afterEach(() => {
    fs.rmSync(tmp.root, { recursive: true, force: true });
  });
}
