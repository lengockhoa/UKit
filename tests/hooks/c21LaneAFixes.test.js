import { describe, it, expect } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const ROOT = process.cwd();
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const SPAWN_TIMEOUT_MS = 20_000;

function makeTmpDir(prefix = 'ukit-c21-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Spawn a hook with a controllable stdin. `producer(dup)` decides what to write;
// resolve with {status, stdout, stderr} when the hook exits. Rejects after
// `deadlineMs` with the captured output so a hang is observable (RED) rather
// than a runner-level timeout.
function runHookStreaming(hookPath, { env = {}, write = null, deadlineMs = 8000, hookEnv = {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn('bash', [hookPath], {
      env: { ...process.env, ...hookEnv, ...env },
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
    if (typeof write === 'function') write(child.stdin);
    else child.stdin.end();
  });
}

function parseStdoutJson(stdout) {
  const line = stdout.split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
  if (!line) return null;
  try { return JSON.parse(line); } catch { return null; }
}

// Copy a hook plus the runtime helpers it sources into an isolated tree so the
// fixture can also control sibling runtime modules (e.g. a wedged scanner).
function stageHookTree(hookName, { extraRuntime = {} } = {}) {
  const dir = makeTmpDir();
  const hooksDir = path.join(dir, 'hooks');
  const runtimeDir = path.join(dir, 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_HOOKS, hookName), path.join(hooksDir, hookName));
  // TASK-002 (C40): thin .sh wrappers delegate to a same-basename .mjs module —
  // stage it (and the shared salvage helper) when present so staged trees run
  // the real delegation path instead of a missing-file node crash.
  const mjsCompanion = hookName.replace(/\.sh$/, '.mjs');
  const mjsSrc = path.join(TEMPLATE_HOOKS, mjsCompanion);
  if (mjsCompanion !== hookName && fs.existsSync(mjsSrc)) {
    fs.copyFileSync(mjsSrc, path.join(hooksDir, mjsCompanion));
  }
  for (const helper of ['hook-input.sh', 'hook-telemetry.sh', 'hook-field-salvage.mjs']) {
    const src = path.join(TEMPLATE_RUNTIME, helper);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(runtimeDir, helper));
  }
  for (const [name, content] of Object.entries(extraRuntime)) {
    fs.writeFileSync(path.join(runtimeDir, name), content);
  }
  return { dir, hookPath: path.join(hooksDir, hookName), runtimeDir };
}

describe('BUG-C21-01: truncated/stalled staged stdin is announced, not silently passed', () => {
  it('block-dangerous: stalled producer -> §8 ask decision + exit 0 (direct host honors stdout)', async () => {
    const result = await runHookStreaming(path.join(TEMPLATE_HOOKS, 'block-dangerous.sh'), {
      hookEnv: { UKIT_HOOK_STAGE_MS: '200' },
      write: (stdin) => {
        // Slow producer: partial JSON, pipe held open past the staging bound.
        stdin.write('{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf /"');
        // intentionally never end() — the staging bound must cut the read
      },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.hookEventName).toBe('PreToolUse');
    expect(['ask', 'deny']).toContain(decision?.hookSpecificOutput?.permissionDecision);
    expect(typeof decision?.hookSpecificOutput?.permissionDecisionReason).toBe('string');
    expect(decision.hookSpecificOutput.permissionDecisionReason.length).toBeGreaterThan(0);
  });

  it('protect-files: stalled producer -> §8 ask decision + exit 0 (direct host honors stdout)', async () => {
    const result = await runHookStreaming(path.join(TEMPLATE_HOOKS, 'protect-files.sh'), {
      hookEnv: { UKIT_HOOK_STAGE_MS: '200' },
      write: (stdin) => {
        stdin.write('{"hook_event_name":"PreToolUse","tool_name":"Edit","tool_input":{"file_path":"/tmp/x"');
      },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.hookEventName).toBe('PreToolUse');
    expect(['ask', 'deny']).toContain(decision?.hookSpecificOutput?.permissionDecision);
    expect(decision?.hookSpecificOutput?.permissionDecisionReason?.length).toBeGreaterThan(0);
  });

  it('task-watchdog (advisory): stalled producer -> systemMessage degrade + exit 0', async () => {
    const result = await runHookStreaming(path.join(TEMPLATE_HOOKS, 'task-watchdog.sh'), {
      hookEnv: { UKIT_HOOK_STAGE_MS: '200' },
      write: (stdin) => {
        stdin.write('{"hook_event_name":"PostToolUse","tool_name":"Bash"');
      },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const msg = parseStdoutJson(result.stdout);
    expect(typeof msg?.systemMessage).toBe('string');
    expect(msg.systemMessage.length).toBeGreaterThan(0);
  });
});

describe('BUG-C21-02: sensitive-data-guard staging refusal announces (never a silent block)', () => {
  it('oversize payload refusal -> exit 2 WITH §8 systemMessage', () => {
    const big = `{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"echo ${'x'.repeat(3 * 1024 * 1024)}"}}`;
    const result = spawnSync('bash', [path.join(TEMPLATE_HOOKS, 'sensitive-data-guard.sh')], {
      input: big,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    expect(result.status).toBe(2);
    const msg = parseStdoutJson(result.stdout || '');
    expect(typeof msg?.systemMessage).toBe('string');
    expect(msg.systemMessage.length).toBeGreaterThan(0);
  });

  it('stalled producer refusal -> exit 2 WITH §8 systemMessage', async () => {
    const result = await runHookStreaming(path.join(TEMPLATE_HOOKS, 'sensitive-data-guard.sh'), {
      hookEnv: { UKIT_HOOK_STAGE_MS: '200' },
      write: (stdin) => {
        stdin.write('{"hook_event_name":"PreToolUse"'); // held open past the bound
      },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(2);
    const msg = parseStdoutJson(result.stdout);
    expect(typeof msg?.systemMessage).toBe('string');
    expect(msg.systemMessage.length).toBeGreaterThan(0);
  });
});

describe('BUG-C21-03: sensitive-data gate fails CLOSED on deadline/crash', () => {
  it('wedged scanner past deadline -> exit 2 + §8 reason (fail-closed parity)', async () => {
    const { hookPath } = stageHookTree('sensitive-data-guard.sh', {
      extraRuntime: {
        'sensitive-value-scanner.mjs': `
// Keep the event loop alive (a bare pending promise alone would let node exit)
// while the top-level await never settles: import() stays pending forever, so
// the scanner load wedges the gate like a stalled-mount read would.
setInterval(() => {}, 60000);
await new Promise(() => {});
export function isSensitiveDataGateEnabled() { return true; }
export function loadSensitiveAllowlist() { return []; }
export function scanText() { return { labels: [] }; }
`,
      },
    });
    const payload = JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      prompt: 'please review this text for me',
    });
    const result = await runHookStreaming(hookPath, {
      hookEnv: { UKIT_HOOK_DEADLINE_MS: '300', UKIT_HOOK_STAGE_MS: '2000' },
      write: (stdin) => { stdin.end(payload); },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(2);
    const msg = parseStdoutJson(result.stdout);
    expect(typeof msg?.systemMessage).toBe('string');
    expect(msg.systemMessage.length).toBeGreaterThan(0);
  });

  it('node crash (exit 1) -> announced fail-closed exit 2, not silent non-blocking error', async () => {
    const { dir, hookPath } = stageHookTree('sensitive-data-guard.sh');
    const binDir = path.join(dir, 'bin');
    fs.mkdirSync(binDir);
    const fakeNode = path.join(binDir, 'node');
    fs.writeFileSync(fakeNode, '#!/bin/bash\nexit 1\n');
    fs.chmodSync(fakeNode, 0o755);
    const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hello' });
    const result = await runHookStreaming(hookPath, {
      hookEnv: { PATH: `${binDir}:${process.env.PATH}` },
      write: (stdin) => { stdin.end(payload); },
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(2);
    const msg = parseStdoutJson(result.stdout);
    expect(typeof msg?.systemMessage).toBe('string');
  });
});

describe('BUG-C21-06: stale-spec-guard stalled pre-check falls through to the real check', () => {
  it('deadline-expired pre-check does NOT masquerade as a worktree match', async () => {
    const dir = makeTmpDir();
    const hooksDir = path.join(dir, 'hooks');
    const runtimeDir = path.join(dir, 'ukit', 'runtime');
    const indexDir = path.join(dir, 'proj', '.claude', 'ukit', 'index');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.mkdirSync(indexDir, { recursive: true });
    fs.copyFileSync(path.join(TEMPLATE_HOOKS, 'stale-spec-guard.sh'), path.join(hooksDir, 'stale-spec-guard.sh'));
    for (const helper of ['hook-input.sh', 'hook-telemetry.sh']) {
      const src = path.join(TEMPLATE_RUNTIME, helper);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(runtimeDir, helper));
    }
    // Sentinel "real check": prints a marker we can assert on.
    fs.writeFileSync(path.join(indexDir, 'stale-spec-check.mjs'),
      'process.stdout.write("REALCHECK_RAN");\nprocess.exit(0);\n');

    // ~1MB payload: stdin transfer to the pre-check node outlives the 1ms deadline,
    // so the timer path is the one that decides the pre-check exit code.
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: '/x/.worktrees/task-9/file.js' },
      pad: 'y'.repeat(1024 * 1024),
    });
    const result = await runHookStreaming(path.join(hooksDir, 'stale-spec-guard.sh'), {
      hookEnv: { UKIT_HOOK_DEADLINE_MS: '1', CLAUDE_PROJECT_DIR: path.join(dir, 'proj') },
      write: (stdin) => { stdin.end(payload); },
    });
    expect(result.timedOut).toBe(false);
    // Deadline path must fall THROUGH to stale-spec-check.mjs (sentinel), not
    // silently skip the guard by pretending the worktree pre-check matched.
    expect(result.stdout).toContain('REALCHECK_RAN');
  });
});

describe('BUG-C21-04: deadline-guarded node blocks carry no sync fs calls', () => {
  const LANE_A_FILES = [
    'task-watchdog.sh',
    'skill-router.sh',
    'handoff-model-guard.sh',
    'sensitive-data-guard.sh',
  ];
  const SYNC_FS_RE = /\b(?:fs|require\(['"]fs['"]\))\.(?:readFileSync|writeFileSync|statSync|lstatSync|readdirSync|existsSync|mkdirSync|renameSync|rmSync|unlinkSync|appendFileSync)\b/;

  for (const file of LANE_A_FILES) {
    it(`${file}: no sync fs.*Sync calls inside the node block`, () => {
      const src = fs.readFileSync(path.join(TEMPLATE_HOOKS, file), 'utf8');
      const offenders = src.split('\n')
        .map((line, i) => ({ line: line.trim(), n: i + 1 }))
        .filter(({ line }) => !line.startsWith('//') && !line.startsWith('#') && SYNC_FS_RE.test(line));
      expect(offenders, offenders.map((o) => `${file}:${o.n} ${o.line}`).join('\n')).toEqual([]);
    });
  }

  it('task-watchdog: wedged fs.promises.readFile still self-terminates at the deadline', async () => {
    const dir = makeTmpDir();
    const stallModule = path.join(dir, 'stall.js');
    fs.writeFileSync(stallModule, `
const fsp = require('fs').promises;
const orig = fsp.readFile.bind(fsp);
fsp.readFile = (p, ...rest) => {
  if (String(p).includes('ukit-hook-in')) return new Promise(() => {});
  return orig(p, ...rest);
};
`);
    const payload = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash' });
    const result = await runHookStreaming(path.join(TEMPLATE_HOOKS, 'task-watchdog.sh'), {
      hookEnv: {
        UKIT_HOOK_DEADLINE_MS: '400',
        NODE_OPTIONS: `--require ${stallModule}`,
      },
      write: (stdin) => { stdin.end(payload); },
      deadlineMs: 6000,
    });
    // The wedged staged-payload read must NOT park the event loop: the unref'd
    // 400ms deadline fires and the hook exits inside a generous bound.
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
  });
});
