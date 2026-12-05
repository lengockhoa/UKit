import { describe, it, expect, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const ROOT = process.cwd();
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const SYNC_FS_TOKENS = [
  'readFileSync', 'writeFileSync', 'existsSync', 'mkdirSync',
  'statSync', 'rmSync', 'renameSync', 'appendFileSync', 'readdirSync',
];

const tmpDirs = [];
function makeTmpDir(prefix = 'ukit-c22-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    try { fs.chmodSync(dir, 0o755); } catch {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});
function chmodTree(dir, mode) {
  fs.chmodSync(dir, mode);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) chmodTree(path.join(dir, entry.name), mode);
  }
}

// Copy a hook + the runtime helpers it sources into an isolated tree (C21 pattern).
function stageHookTree(hookName, { extraRuntime = {} } = {}) {
  const dir = makeTmpDir();
  const hooksDir = path.join(dir, 'hooks');
  const runtimeDir = path.join(dir, 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_HOOKS, hookName), path.join(hooksDir, hookName));
  for (const helper of ['hook-input.sh', 'hook-telemetry.sh', 'async-lock.mjs', 'verification-guard-core.mjs', 'auto-allow-bash-core.mjs']) {
    const src = path.join(TEMPLATE_RUNTIME, helper);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(runtimeDir, helper));
  }
  for (const [name, content] of Object.entries(extraRuntime)) {
    fs.writeFileSync(path.join(runtimeDir, name), content);
  }
  return { dir, hookPath: path.join(hooksDir, hookName), runtimeDir };
}

function runHook(hookPath, { env = {}, stdin = '', deadlineMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn('bash', [hookPath], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    const killer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ status: null, timedOut: true, stdout, stderr });
    }, deadlineMs);
    child.on('close', (code) => {
      clearTimeout(killer);
      resolve({ status: code, timedOut: false, stdout, stderr });
    });
    if (stdin) child.stdin.write(stdin);
    child.stdin.end();
  });
}

function stdoutJson(stdout) {
  for (const line of stdout.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { return JSON.parse(t); } catch {}
  }
  return null;
}

function hookNodeText(hookName) {
  return fs.readFileSync(path.join(TEMPLATE_HOOKS, hookName), 'utf8');
}

describe('BUG-C22-07: missing runtime script announces instead of silent exit 0', () => {
  for (const hookName of ['stale-spec-guard.sh', 'post-edit-verify.sh', 'pre-edit-backup.sh']) {
    it(`${hookName}: missing index script -> stdout systemMessage`, async () => {
      const { dir, hookPath } = stageHookTree(hookName);
      // CLAUDE_PROJECT_DIR points at a tree with no .claude/ukit/index/*.mjs
      const projectRoot = path.join(dir, 'proj');
      fs.mkdirSync(projectRoot, { recursive: true });
      const result = await runHook(hookPath, {
        env: { CLAUDE_PROJECT_DIR: projectRoot },
        stdin: '{"tool_name":"Edit","tool_input":{"file_path":"/tmp/x.js"}}',
      });
      expect(result.timedOut).toBe(false);
      expect(result.status).toBe(0);
      const json = stdoutJson(result.stdout);
      expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
      expect(typeof json.systemMessage).toBe('string');
      expect(json.systemMessage.length).toBeGreaterThan(0);
    });
  }
});

describe('BUG-C22-08: deadline expiry announces a degrade instead of silent exit(0)', () => {
  it('verification-guard: never-resolving lock -> deadline emits systemMessage', async () => {
    const { dir, hookPath } = stageHookTree('verification-guard.sh', {
      extraRuntime: {
        // withAsyncLock never settles -> the deadline must fire and announce.
        // The ref'd interval keeps the event loop alive (a bare pending promise lets
        // node exit before the unref'd timer); process.exit in the deadline kills it.
        'async-lock.mjs': [
          'export function lockBudgetMs() { return 60000; }',
          'export function withAsyncLock() { setInterval(() => {}, 1000); return new Promise(() => {}); }',
        ].join('\n'),
      },
    });
    const projectRoot = path.join(dir, 'proj');
    const stateDir = path.join(projectRoot, '.claude', 'ukit');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'skill-router-state.json'), JSON.stringify({
      ts: Date.now(),
      fingerprint: 'fp1',
      routeSummary: { policyMode: 'auto-run-targeted', primaryCommands: ['yarn test foo'] },
    }));
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '400' },
      stdin: '{"tool_name":"Bash","tool_input":{"command":"yarn test foo"}}',
      deadlineMs: 12000,
    });
    expect(result.timedOut).toBe(false);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
  });

  it('handoff-model-guard: read outlives 1ms deadline -> deadline emits systemMessage', async () => {
    const { dir, hookPath } = stageHookTree('handoff-model-guard.sh');
    const projectRoot = path.join(dir, 'proj');
    const taskDir = path.join(projectRoot, 'docs', 'AI_HANDOFF', 'tasks');
    fs.mkdirSync(taskDir, { recursive: true });
    // A multi-MB task file keeps the first fsp.readFile in flight long past a 1ms
    // deadline; the deadline fires mid-read and must announce (exit waits for the
    // read to finish, which is bounded — unlike a truly stalled mount).
    const taskFile = path.join(taskDir, 'TASK-001.md');
    fs.writeFileSync(taskFile, `# TASK-001\n\n${'x'.repeat(8 * 1024 * 1024)}\n`);
    const payload = JSON.stringify({
      tool_name: 'Edit',
      tool_input: { file_path: taskFile, old_string: 'a', new_string: 'b' },
    });
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '1' },
      stdin: payload,
      deadlineMs: 20000,
    });
    expect(result.timedOut).toBe(false);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
  });
});

describe('BUG-C22-09: verification-guard catch-all degrade reaches stdout', () => {
  it('injected lock-module failure -> stdout systemMessage', async () => {
    const { dir, hookPath } = stageHookTree('verification-guard.sh', {
      extraRuntime: {
        'async-lock.mjs': [
          'export function lockBudgetMs() { return 1000; }',
          'export async function withAsyncLock() { throw new Error("injected lock failure"); }',
        ].join('\n'),
      },
    });
    const projectRoot = path.join(dir, 'proj');
    const stateDir = path.join(projectRoot, '.claude', 'ukit');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'skill-router-state.json'), JSON.stringify({
      ts: Date.now(),
      fingerprint: 'fp1',
      routeSummary: { policyMode: 'auto-run-targeted', primaryCommands: ['yarn test foo'] },
    }));
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '5000' },
      stdin: '{"tool_name":"Bash","tool_input":{"command":"yarn test foo"}}',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
  });
});

describe('BUG-C22-02: handoff-resume has no sync fs inside its deadline window', () => {
  it('template hook contains no sync fs calls in the node block', () => {
    const text = hookNodeText('handoff-resume.sh');
    for (const token of SYNC_FS_TOKENS) {
      expect(text.includes(token), `found ${token}`).toBe(false);
    }
  });
  it('still emits the resume banner for a live run', async () => {
    const { dir, hookPath } = stageHookTree('handoff-resume.sh');
    const projectRoot = path.join(dir, 'proj');
    const runDir = path.join(projectRoot, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(runDir, { recursive: true });
    const runId = `handoff-${'c'.repeat(64)}`;
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    await bindHandoffRun({ projectRoot, runId, sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
    const runtimeDir = path.join(projectRoot, '.claude/ukit/runtime');
    fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), runtimeDir, { recursive: true });
    const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routeDir, { recursive: true });
    fs.writeFileSync(path.join(routeDir, 'owned.json'), JSON.stringify({ sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
    fs.writeFileSync(path.join(runDir, 'RUN.md'), [
      `RunId: ${runId}`, 'Goal: cycle goal', 'Base: main', 'Phase: implement', 'Cursor: TASK-001', 'Next: do it', '',
    ].join('\n'));
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '2000' },
      stdin: '{"source":"compact","session_id":"owned"}',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('UKIT HANDOFF RESUME');
  });
  it('fresh startup session gets an informational note, not a resume order', async () => {
    const { dir, hookPath } = stageHookTree('handoff-resume.sh');
    const projectRoot = path.join(dir, 'proj');
    const runDir = path.join(projectRoot, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(runDir, { recursive: true });
    const runId = `handoff-${'c'.repeat(64)}`;
    const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
    await bindHandoffRun({ projectRoot, runId, sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
    const runtimeDir = path.join(projectRoot, '.claude/ukit/runtime');
    fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), runtimeDir, { recursive: true });
    const routeDir = path.join(projectRoot, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routeDir, { recursive: true });
    fs.writeFileSync(path.join(routeDir, 'owned.json'), JSON.stringify({ sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
    fs.writeFileSync(path.join(runDir, 'RUN.md'), [
      `RunId: ${runId}`, 'Goal: cycle goal', 'Base: main', 'Phase: implement', 'Cursor: TASK-001', 'Next: do it', '',
    ].join('\n'));
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '2000' },
      stdin: '{"source":"startup","session_id":"owned"}',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('UKIT HANDOFF RESUME');
    expect(result.stdout).toContain('earlier session');
  });
});

describe('BUG-C22-06: auto-allow-bash has no sync fs inside its deadline window', () => {
  it('template hook contains no sync fs calls', () => {
    const text = fs.readFileSync(path.join(TEMPLATE_RUNTIME, 'auto-allow-bash-core.mjs'), 'utf8');
    for (const token of SYNC_FS_TOKENS) {
      expect(text.includes(token), `found ${token}`).toBe(false);
    }
  });
  it('stalled usage-file read -> deadline fires instead of hanging', async () => {
    const { dir, hookPath } = stageHookTree('auto-allow-bash.sh');
    const projectRoot = path.join(dir, 'proj');
    const ukitDir = path.join(projectRoot, '.claude', 'ukit');
    fs.mkdirSync(ukitDir, { recursive: true });
    const fifo = path.join(ukitDir, 'permission-usage.json');
    const { execFileSync } = await import('node:child_process');
    execFileSync('mkfifo', [fifo]);
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '400' },
      stdin: '{"tool_name":"Bash","tool_input":{"command":"git status"}}',
      deadlineMs: 12000,
    });
    // Pre-fix: sync readFileSync on the fifo parks the loop -> killed (timedOut).
    // Post-fix: fsp read stays pending -> 400ms deadline fires -> clean exit 0.
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
  });
});

describe('BUG-C22-03: reset-compact-pressure announces failures + async fs', () => {
  it('template hook contains no sync fs calls', () => {
    const text = hookNodeText('reset-compact-pressure.sh');
    for (const token of SYNC_FS_TOKENS) {
      expect(text.includes(token), `found ${token}`).toBe(false);
    }
  });
  it('write failure -> stdout systemMessage degrade', async () => {
    const { dir, hookPath } = stageHookTree('reset-compact-pressure.sh');
    const projectRoot = path.join(dir, 'proj');
    const cacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, 'compact-pressure.json'), JSON.stringify({
      v: 2, sessions: { s1: { sessionTokens: 10 } },
    }));
    // Read-only cache dir: mutation throws -> catch path must announce on stdout.
    chmodTree(path.join(projectRoot, '.ukit'), 0o555);
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '5000' },
      stdin: '{"session_id":"s1"}',
    });
    chmodTree(path.join(projectRoot, '.ukit'), 0o755);
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
  });
});

describe('BUG-C22-04: auto-prune-bash announces failures + async fs', () => {
  it('template hook contains no sync fs calls', () => {
    const text = hookNodeText('auto-prune-bash.sh');
    for (const token of SYNC_FS_TOKENS) {
      expect(text.includes(token), `found ${token}`).toBe(false);
    }
  });
  it('audit/write failure -> stdout systemMessage degrade', async () => {
    const { dir, hookPath } = stageHookTree('auto-prune-bash.sh');
    const projectRoot = path.join(dir, 'proj');
    const claudeDir = path.join(projectRoot, '.claude');
    const ukitDir = path.join(claudeDir, 'ukit');
    fs.mkdirSync(ukitDir, { recursive: true });
    fs.writeFileSync(path.join(claudeDir, 'settings.local.json'), JSON.stringify({
      permissions: { allow: ['Bash(ls:*)'] },
    }));
    fs.writeFileSync(path.join(ukitDir, 'permission-usage.json'), JSON.stringify({
      managedRules: { 'Bash(ls:*)': { firstSeen: '2020-01-01T00:00:00Z', lastSeen: '2020-01-01T00:00:00Z' } },
    }));
    // Lock lives beside usage file; make the ukit dir read-only so lock mkdir and
    // the audit append both fail -> failure path must announce on stdout.
    fs.chmodSync(ukitDir, 0o555);
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '5000', CLAUDE_AUTO_ALLOW_TTL_DAYS: '30' },
      stdin: '{}',
    });
    fs.chmodSync(ukitDir, 0o755);
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
  });
});
