import { describe, it, expect, afterEach } from 'vitest';
import { spawn, execFile } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const ROOT = process.cwd();
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const TEMPLATE_INDEX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');

const tmpDirs = [];
function makeTmpDir(prefix = 'ukit-c23a-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

// Copy a hook + the runtime helpers it sources into an isolated tree (C21/C22 pattern).
function stageHookTree(hookName, { extraRuntime = {} } = {}) {
  const dir = makeTmpDir();
  const hooksDir = path.join(dir, 'hooks');
  const runtimeDir = path.join(dir, 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_HOOKS, hookName), path.join(hooksDir, hookName));
  for (const helper of ['hook-input.sh', 'hook-telemetry.sh', 'async-lock.mjs']) {
    const src = path.join(TEMPLATE_RUNTIME, helper);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(runtimeDir, helper));
  }
  for (const [name, content] of Object.entries(extraRuntime)) {
    fs.writeFileSync(path.join(runtimeDir, name), content);
  }
  return { dir, hookPath: path.join(hooksDir, hookName), runtimeDir };
}

function runHook(hookPath, { env = {}, stdin = '', deadlineMs = 20000 } = {}) {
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

describe('BUG-C23-05: hardcap internal-error catch announces the fail-open degrade', () => {
  it('throwing compact-threshold runtime -> exit 0 + stdout systemMessage', async () => {
    const { dir, hookPath } = stageHookTree('context-hardcap-gate.sh', {
      extraRuntime: {
        // The .sh is a staging wrapper; the gate logic lives in the shared core module.
        'context-hardcap-core.mjs': fs.readFileSync(path.join(TEMPLATE_RUNTIME, 'context-hardcap-core.mjs'), 'utf8'),
        // Importable module whose evaluation path throws inside the gate's try block.
        'compact-threshold.mjs': [
          'export function buildCompactPressureState() { throw new Error("c23-05 injected internal error"); }',
          'export function syncCompactPressureStateWithTranscript(s) { return { state: s }; }',
          'export function writeCompactPressureState(_p, s) { return s; }',
          'export function buildCompactThresholds() { return { hardCapTokens: 500000 }; }',
        ].join('\n'),
      },
    });
    const projectRoot = path.join(dir, 'proj');
    fs.mkdirSync(projectRoot, { recursive: true });
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      stdin: '{"tool_name":"Edit","tool_input":{"file_path":"/tmp/x.js"},"session_id":"s1"}',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('internal error');
  });
});

describe('BUG-C23-06: completion-gate bounds the stop-coordinator spawn', () => {
  it('never-exiting coordinator -> bounded release + crash streak + announced outcome', async () => {
    const { dir, hookPath } = stageHookTree('completion-gate.sh');
    const projectRoot = path.join(dir, 'proj');
    const runtimeDir = path.join(projectRoot, '.claude', 'ukit', 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    // Coordinator stub that parks forever — the old unbounded OUTPUT=$(...) spawn would
    // wait until the host SIGKILL; the fix must kill it at deadline + margin.
    fs.writeFileSync(
      path.join(runtimeDir, 'stop-coordinator.mjs'),
      'setInterval(() => {}, 1000);\n',
    );
    const startedAt = Date.now();
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '300' },
      stdin: '{"hook_event_name":"Stop","session_id":"s1"}',
      deadlineMs: 20000,
    });
    const elapsed = Date.now() - startedAt;
    expect(result.timedOut).toBe(false);
    // deadline 300ms + 1500ms margin -> must release well under the host kill window.
    expect(elapsed).toBeLessThan(8000);
    const streakFile = path.join(
      projectRoot, '.ukit', 'storage', 'cache', 'completion-gate-crash.streak',
    );
    expect(fs.existsSync(streakFile)).toBe(true);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    // Forced kill routes through the existing crash path: fail-closed block with reason.
    expect(json.decision).toBe('block');
    expect(typeof json.reason).toBe('string');
  });
});

describe('BUG-C23-07: advisory-hook error paths announce instead of silent exit', () => {
  it('vision-router: failing extractor -> stdout systemMessage + exit 0', async () => {
    const { dir, hookPath } = stageHookTree('vision-router.sh');
    const projectRoot = path.join(dir, 'proj');
    const indexDir = path.join(projectRoot, '.claude', 'ukit', 'index');
    fs.mkdirSync(indexDir, { recursive: true });
    // Extractor exists but always fails -> the stderr-only catch path.
    fs.writeFileSync(
      path.join(indexDir, 'extract-image.mjs'),
      'process.stderr.write("extractor boom\\n"); process.exit(1);\n',
    );
    const img = path.join(dir, 'shot.png');
    fs.writeFileSync(img, 'notreallypng');
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      stdin: JSON.stringify({ prompt: `please look at ${img} now` }),
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('vision-router');
  });

  it('skill-router: internal crash -> stdout systemMessage + exit 0', async () => {
    const { hookPath } = stageHookTree('skill-router.sh');
    const projectRoot = makeTmpDir();
    // Route catalog present (so the full route path runs) and the state path is a
    // DIRECTORY -> writeJsonFileAtomic throws EISDIR inside the try -> catch-all.
    const indexDir = path.join(projectRoot, '.claude', 'ukit', 'index');
    fs.mkdirSync(indexDir, { recursive: true });
    fs.copyFileSync(
      path.join(TEMPLATE_INDEX, 'route-catalog.mjs'),
      path.join(indexDir, 'route-catalog.mjs'),
    );
    fs.mkdirSync(path.join(projectRoot, '.claude', 'skills', 'code-review'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.claude', 'skills', 'code-review', 'SKILL.md'),
      '# code-review\n',
    );
    fs.mkdirSync(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), { recursive: true });
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      stdin: '{"prompt":"Review this auth token validation change for regressions"}',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('skill-router');
  });

  it('task-watchdog: crashing runtime -> stdout systemMessage + exit 0', async () => {
    const { hookPath } = stageHookTree('task-watchdog.sh');
    const projectRoot = makeTmpDir();
    const runtimeDir = path.join(projectRoot, '.claude', 'ukit', 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    // Runtime imports fine, then loadConfig throws -> outer catch-all path.
    fs.writeFileSync(
      path.join(runtimeDir, 'task-watchdog.mjs'),
      [
        'export function loadConfig() { throw new Error("c23-07 watchdog crash"); }',
        'export function readState() { return {}; }',
        'export function listInProgressTasks() { return []; }',
      ].join('\n'),
    );
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      stdin: '{"hook_event_name":"PostToolUse","tool_name":"Edit","session_id":"s1"}',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('task-watchdog');
  });

  it('task-watchdog: never-exiting coordinator delegate killed with no output -> degrade', async () => {
    const { hookPath } = stageHookTree('task-watchdog.sh');
    const projectRoot = makeTmpDir();
    const runtimeDir = path.join(projectRoot, '.claude', 'ukit', 'runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.writeFileSync(
      path.join(runtimeDir, 'stop-coordinator.mjs'),
      'setInterval(() => {}, 1000);\n',
    );
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '300' },
      stdin: '{"hook_event_name":"Stop","session_id":"s1"}',
      deadlineMs: 15000,
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const json = stdoutJson(result.stdout);
    expect(json, `stdout was: ${result.stdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('deadline');
  }, 20000);
});

describe('BUG-C23-12: permission-audit.log rotates inside the prune pass', () => {
  it('seeded old+new lines -> prune keeps only in-window entries', async () => {
    const { hookPath } = stageHookTree('auto-prune-bash.sh');
    const projectRoot = makeTmpDir();
    const ukitDir = path.join(projectRoot, '.claude', 'ukit');
    fs.mkdirSync(ukitDir, { recursive: true });
    const now = Date.now();
    const recent = new Date(now - 1 * 24 * 60 * 60 * 1000).toISOString();
    const stale = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    const auditPath = path.join(ukitDir, 'permission-audit.log');
    fs.writeFileSync(
      auditPath,
      [
        JSON.stringify({ ts: stale, event: 'auto_allow', rule: 'Bash(old)' }),
        'not-json-garbage',
        JSON.stringify({ ts: recent, event: 'auto_allow', rule: 'Bash(new)' }),
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(projectRoot, '.claude', 'settings.local.json'),
      JSON.stringify({ permissions: { allow: [] } }),
    );
    fs.writeFileSync(
      path.join(ukitDir, 'permission-usage.json'),
      JSON.stringify({ managedRules: {} }),
    );
    const result = await runHook(hookPath, {
      env: { CLAUDE_PROJECT_DIR: projectRoot },
      stdin: '',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const lines = fs.readFileSync(auditPath, 'utf8').split('\n').filter((l) => l.trim());
    const parsed = lines.map((l) => JSON.parse(l));
    // In-window entries and the new bookkeeping line survive; stale + garbage dropped.
    expect(parsed.some((e) => e.rule === 'Bash(new)')).toBe(true);
    expect(parsed.some((e) => e.rule === 'Bash(old)')).toBe(false);
    expect(lines.some((l) => l === 'not-json-garbage')).toBe(false);
  });
});

describe('BUG-C23-15: route-audit lock saturation stages entries, never drops them', () => {
  const ROUTE_CATALOG = path.join(TEMPLATE_INDEX, 'route-catalog.mjs');

  function buildRouterSandbox(projectRoot) {
    const ukitDir = path.join(projectRoot, '.claude', 'ukit');
    fs.mkdirSync(path.join(ukitDir, 'index'), { recursive: true });
    fs.writeFileSync(
      path.join(ukitDir, 'skill-router-state.json'),
      `${JSON.stringify({
        fingerprint: 'c23-15',
        routeSummary: {
          policyMode: 'auto-run-targeted-then-fallback',
          primaryCommands: ['yarn test tests/a.test.js'],
          fallbackCommands: ['yarn test'],
        },
      }, null, 2)}\n`,
    );
    fs.copyFileSync(ROUTE_CATALOG, path.join(ukitDir, 'index', 'route-catalog.mjs'));
    fs.mkdirSync(path.join(projectRoot, '.claude', 'skills', 'code-review'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.claude', 'skills', 'code-review', 'SKILL.md'),
      '# code-review\n',
    );
  }

  function runRouter(hookPath, projectRoot, prompt) {
    return new Promise((resolve, reject) => {
      const child = execFile(
        'bash',
        [hookPath],
        {
          env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, UKIT_HOOK_DEADLINE_MS: '20000' },
          timeout: 60000,
          killSignal: 'SIGKILL',
        },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      );
      child.stdin?.end(JSON.stringify({ prompt }));
    });
  }

  it('held lock -> entry lands in sidecar + degrade announced; next pass folds it in', async () => {
    const { hookPath } = stageHookTree('skill-router.sh');
    const projectRoot = makeTmpDir();
    buildRouterSandbox(projectRoot);

    const cacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const lockPath = path.join(cacheDir, 'route-audit.json.lock');
    fs.mkdirSync(lockPath);
    fs.writeFileSync(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'held-by-test', ts: Date.now() }),
    );
    // Keep the lock mtime fresh (fresh => not stale) for the duration of the run.
    const touchTimer = setInterval(() => {
      try {
        const now = new Date();
        fs.utimesSync(lockPath, now, now);
      } catch {}
    }, 1000);

    let firstStdout;
    try {
      firstStdout = await runRouter(
        hookPath,
        projectRoot,
        'Review this auth token validation change for regressions c23-15-held',
      );
    } finally {
      clearInterval(touchTimer);
    }

    // The entry must not be silently lost: it is staged in the append-only sidecar...
    const sidecarPath = path.join(cacheDir, 'route-audit.json.unlocked.jsonl');
    expect(fs.existsSync(sidecarPath)).toBe(true);
    const staged = fs.readFileSync(sidecarPath, 'utf8')
      .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    expect(staged.length).toBeGreaterThanOrEqual(1);
    // ...and the unlocked path announces itself.
    const json = stdoutJson(firstStdout);
    expect(json, `stdout was: ${firstStdout}`).not.toBeNull();
    expect(typeof json.systemMessage).toBe('string');
    expect(json.systemMessage).toContain('sidecar');

    // Lock released: the next router pass folds staged entries into route-audit.json.
    fs.rmSync(lockPath, { recursive: true, force: true });
    await runRouter(
      hookPath,
      projectRoot,
      'Review this auth token validation change for regressions c23-15-fold',
    );
    const audit = JSON.parse(
      fs.readFileSync(path.join(cacheDir, 'route-audit.json'), 'utf8'),
    );
    const keys = new Set(audit.entries.map((e) => e?.requestKey));
    expect(keys.size).toBe(audit.entries.length);
    expect(audit.entries.length).toBeGreaterThanOrEqual(2);
    expect(fs.existsSync(sidecarPath)).toBe(false);
  }, 90000);
});
