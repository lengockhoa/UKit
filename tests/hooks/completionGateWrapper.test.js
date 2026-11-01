import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Resolved from THIS file's location (not process.cwd()): the worktree runner invokes
// vitest with --root from the main repo, so cwd-based roots would read another tree's
// templates and silently test the wrong implementation.
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks');
const GATE_TEMPLATE = path.join(TEMPLATE_DIR, 'completion-gate.sh');
const RECORD_TEMPLATE = path.join(TEMPLATE_DIR, 'record-execution.sh');

let sandbox;
let runtimeDir;

function installWrapper(template, name) {
  const hooksDir = path.join(sandbox, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  const dest = path.join(hooksDir, name);
  fs.copyFileSync(template, dest);
  return dest;
}

function writeRuntime(source) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  // TASK-025: completion-gate.sh is a thin delegate to the Stop coordinator now —
  // the wrapper's runtime contract is stop-coordinator.mjs, which in turn evaluates
  // the completion ledger and the task watchdog and emits at most one decision.
  fs.writeFileSync(path.join(runtimeDir, 'stop-coordinator.mjs'), source);
}

function runHook(hookPath, payload, env = {}) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, ...env },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20_000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gate-'));
  runtimeDir = path.join(sandbox, '.claude', 'ukit', 'runtime');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('completion-gate.sh / record-execution.sh fail-loud wrappers', () => {
  it('completion-gate.sh passes the runtime decision through unchanged', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    writeRuntime(`process.stdout.write('{"decision":"block","reason":"x"}\\n');\n`);

    const result = runHook(hookPath, { session_id: 'session-a', stop_hook_active: false });

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"decision":"block","reason":"x"}\n');
  });

  it('completion-gate.sh is loud when the runtime script is missing', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    // No runtime installed: the wrapper must announce the remedy, not exit silently.
    const result = runHook(hookPath, { session_id: 'session-a' });

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.systemMessage).toMatch(/ukit install/);
  });

  it('record-execution.sh is loud when the runtime script is missing', () => {
    const hookPath = installWrapper(RECORD_TEMPLATE, 'record-execution.sh');
    const result = runHook(hookPath, { session_id: 'session-a', tool_name: 'Edit' });

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.systemMessage).toMatch(/ukit install/);
  });

  it('wrapper blocks fail-closed with a redacted reason when the coordinator crashes', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    // TASK-025: a crashed Stop coordinator must not silently release the stop. The
    // reason stays redacted — the crash detail must never leak into the decision.
    writeRuntime('process.stderr.write("COORDINATOR_CRASH_DETAIL_SHOULD_NOT_LEAK");\nprocess.exit(1);\n');

    const result = runHook(hookPath, { session_id: 'session-a' });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).not.toBe('');
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/ukit install/);
    expect(parsed.reason).not.toContain('COORDINATOR_CRASH_DETAIL_SHOULD_NOT_LEAK');
  });

  it('a crashed coordinator leaves a bounded private diagnostic (exit status, elapsed, stderr head) outside the decision', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    writeRuntime('process.stderr.write("CRASH_HEAD_" + "x".repeat(2000));\nprocess.exit(3);\n');
    const result = runHook(hookPath, { session_id: 'session-a' });
    expect(JSON.parse(result.stdout.trim()).reason).not.toContain('CRASH_HEAD_');
    const diag = fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'completion-gate-crash.last'), 'utf8');
    expect(diag).toMatch(/^status=3 elapsed_s=\d+ deadline_ms=\d+/);
    expect(diag).toContain('CRASH_HEAD_');
    expect(diag.length).toBeLessThan(600);
  });

  it('wrapper blocks fail-closed when the coordinator hits its hook deadline (end-to-end)', () => {
    // Fix round 1 (reviewer critical), end-to-end through the REAL wrapper + REAL
    // coordinator. The hook wrapper is what turns the coordinator's output into a Stop
    // decision, and it reads "exit 0 with empty stdout" as a clean release — so a
    // coordinator that died on its own deadline without emitting a decision RELEASED
    // Stop instead of blocking it.
    //
    // The env-gated deadline (400ms) is set BELOW the coordinator's per-child ledger
    // budget (LEDGER_BUDGET_MS = 1500ms) on purpose: that is the only ordering in which
    // the coordinator's own deadline, not the ledger child's budget, ends the run.
    const runtimeDirName = path.join('.claude', 'ukit', 'runtime');
    const templateRuntime = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
    for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs']) {
      const dest = path.join(sandbox, runtimeDirName, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(templateRuntime, name), dest);
    }
    // A ledger stub that hangs forever: no output, no exit.
    fs.writeFileSync(
      path.join(sandbox, runtimeDirName, 'execution-ledger.mjs'),
      'setInterval(() => {}, 1_000);\n',
    );

    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    const result = runHook(hookPath, { session_id: 'session-deadline' }, { UKIT_HOOK_DEADLINE_MS: '400' });

    expect(result.status).toBe(0);
    // Non-negotiable: a coordinator that blew its deadline must not release the stop.
    expect(result.stdout.trim()).not.toBe('');
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/ukit install/);
    // Redaction holds on this path too.
    expect(parsed.reason).not.toContain('execution-ledger');
  });
});
