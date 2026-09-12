import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_DIR = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks');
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
  fs.writeFileSync(path.join(runtimeDir, 'execution-ledger.mjs'), source);
}

function runHook(hookPath, payload) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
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

  it('wrapper is loud when the runtime script fails', () => {
    const hookPath = installWrapper(GATE_TEMPLATE, 'completion-gate.sh');
    writeRuntime('process.exit(1);\n');

    const result = runHook(hookPath, { session_id: 'session-a' });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).not.toBe('');
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.systemMessage).toMatch(/ukit install/);
  });
});
