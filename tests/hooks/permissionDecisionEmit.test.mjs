// TASK-223 / HK-401 — PreToolUse structured permission decisions were emitted as
// JSON-on-stdout + `exit 2`. Under direct Claude Code a non-zero exit discards
// stdout, so the `ask` never reached a human; under the omp chain the bridge
// parses stdout only on code 2. One emit shape, two opposite contracts.
//
// The fix centralizes emission in ukit_emit_permission_decision (hook-input.sh):
//   marker UNSET (direct Claude Code) -> JSON on stdout, exit 0 (decision honored)
//   marker SET   (omp chain runner)   -> JSON on stdout, exit 2 (bridge parses)
//
// Probe verdict (decision gate, spec step 4): this repo runs
// permissions.defaultMode=bypassPermissions, where an exit-0 `ask` is
// auto-approved — dead for refusals. So destructive/protected refusals emit
// `deny` + exit 0 under the direct host, and keep `ask` + exit 2 inside the
// omp chain. Staging-degraded paths keep `ask` on both legs.
import { describe, it, expect } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { translateExecResult } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const ROOT = process.cwd();
const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const HOOK_INPUT = path.join(RUNTIME, 'hook-input.sh');
const CHAIN_RUNNER = path.join(RUNTIME, 'hook-chain-runner.mjs');
const BLOCK_DANGEROUS = path.join(HOOKS, 'block-dangerous.sh');
const PROTECT_FILES = path.join(HOOKS, 'protect-files.sh');
const HARD_CAP = path.join(HOOKS, 'context-hardcap-gate.sh');

const SPAWN_TIMEOUT_MS = 20_000;

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  delete env.UKIT_HOOK_CHAIN_RUNNER;
  return { ...env, ...extra };
}

function runEmitHelper(decision, reason, { marker } = {}) {
  const script = [
    `source '${HOOK_INPUT}'`,
    `ukit_emit_permission_decision '${decision}' '${reason}'`,
  ].join('\n');
  return spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    env: cleanEnv(marker ? { UKIT_HOOK_CHAIN_RUNNER: '1' } : {}),
  });
}

function runHook(hookPath, payload, { marker, env = {} } = {}) {
  return spawnSync('bash', [hookPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    env: cleanEnv(marker ? { UKIT_HOOK_CHAIN_RUNNER: '1', ...env } : env),
  });
}

// Streaming spawn for the truncated/stalled-staging fixture: partial JSON with
// the pipe held open past UKIT_HOOK_STAGE_MS.
function runHookStalled(hookPath, { marker, deadlineMs = 8000, prefix = '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf /"' } = {}) {
  return new Promise((resolve) => {
    const child = spawn('bash', [hookPath], {
      env: cleanEnv({
        UKIT_HOOK_STAGE_MS: '200',
        ...(marker ? { UKIT_HOOK_CHAIN_RUNNER: '1' } : {}),
      }),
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
    child.stdin.write(prefix);
    // intentionally never end() — the staging bound must cut the read
  });
}

function parseStdoutJson(stdout) {
  const line = String(stdout || '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('{'));
  if (!line) return null;
  try { return JSON.parse(line); } catch { return null; }
}

describe('ukit_emit_permission_decision — harness exit-code matrix', () => {
  it('exists in hook-input.sh', () => {
    expect(fs.readFileSync(HOOK_INPUT, 'utf8')).toMatch(/ukit_emit_permission_decision\s*\(\)/);
  });

  it('case 1: direct emit (no marker) -> ask JSON on stdout, exit 0', () => {
    const result = runEmitHelper('ask', 'unit-test reason', { marker: false });
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.hookEventName).toBe('PreToolUse');
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('ask');
    expect(decision?.hookSpecificOutput?.permissionDecisionReason).toContain('unit-test reason');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('case 1b: direct emit deny (no marker) -> deny JSON on stdout, exit 0', () => {
    const result = runEmitHelper('deny', 'unit-test deny', { marker: false });
    expect(result.status).toBe(0);
    expect(parseStdoutJson(result.stdout)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('case 2: chain emit (marker set) -> ask JSON on stdout, exit 2', () => {
    const result = runEmitHelper('ask', 'unit-test reason', { marker: true });
    expect(result.status).toBe(2);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('ask');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('chain emit deny (marker set) -> deny JSON on stdout, exit 2', () => {
    const result = runEmitHelper('deny', 'unit-test deny', { marker: true });
    expect(result.status).toBe(2);
    expect(parseStdoutJson(result.stdout)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });
});

describe('hook-chain-runner exports UKIT_HOOK_CHAIN_RUNNER to chain children', () => {
  it('child hooks observe UKIT_HOOK_CHAIN_RUNNER=1', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-chain-marker-'));
    try {
      const probe = path.join(dir, 'probe.sh');
      fs.writeFileSync(probe, '#!/bin/bash\nprintf \'MARKER=%s\' "${UKIT_HOOK_CHAIN_RUNNER:-}"\n');
      fs.chmodSync(probe, 0o755);
      const result = spawnSync(process.execPath, [CHAIN_RUNNER, '{}', probe], {
        encoding: 'utf8',
        timeout: SPAWN_TIMEOUT_MS,
        env: cleanEnv(),
      });
      expect(result.status).toBe(0);
      const envelope = JSON.parse(result.stdout);
      expect(envelope.results).toHaveLength(1);
      expect(envelope.results[0].stdout).toBe('MARKER=1');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('block-dangerous.sh — decision shape per harness (e2e)', () => {
  const payload = {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: 'rm -rf /x' },
  };

  it('case 3a: direct Claude Code shape -> structured decision, exit 0 (no hook error)', () => {
    const result = runHook(BLOCK_DANGEROUS, payload, { marker: false });
    // Probe verdict: bypassPermissions makes `ask` dead -> locked fallback is
    // `deny` + exit 0 for destructive-command refusals (proper denied surface,
    // still fail-closed, no "hook error" banner).
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(['deny', 'ask']).toContain(decision?.hookSpecificOutput?.permissionDecision);
    expect(decision?.hookSpecificOutput?.permissionDecisionReason).toMatch(/dangerous|irreversible|destructive/i);
    expect(result.stderr).toContain('BLOCKED');
    expect(result.stderr).not.toContain('rm -rf /x');
  });

  it('case 3b: chain shape (marker) -> ask JSON on stdout, exit 2 (bridge contract)', () => {
    const result = runHook(BLOCK_DANGEROUS, payload, { marker: true });
    expect(result.status).toBe(2);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('ask');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('case 4: omp bridge translates the chain result into an ask verdict', () => {
    const result = runHook(BLOCK_DANGEROUS, payload, { marker: true });
    const verdict = translateExecResult('block-dangerous.sh', {
      code: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      killed: false,
      failureKind: 'exit-code',
    });
    expect(verdict.ask).toBe(true);
    expect(verdict.block).toBe(false);
    expect(verdict.reason).toMatch(/dangerous|irreversible|destructive|human/i);
  });
});

// TASK-003: the stalled fixture cuts INSIDE tool_input.command / before a
// provable field boundary, so the salvage step cannot recover a complete field.
// The degraded verdict is now `deny` on BOTH harness legs — `ask` auto-approves
// under bypassPermissions on the direct host (R1-1), so it is not a closed
// verdict; `deny` is the only verdict both hosts treat as closed.
describe('staging-degraded paths emit `deny` on both harness legs (edge, TASK-003)', () => {
  it('case 5a: block-dangerous truncated payload, direct host -> deny JSON, exit 0', async () => {
    const result = await runHookStalled(BLOCK_DANGEROUS, { marker: false });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(decision?.hookSpecificOutput?.permissionDecisionReason?.length).toBeGreaterThan(0);
    expect(result.stderr).toContain('BLOCKED');
  });

  it('case 5b: block-dangerous truncated payload, chain -> deny JSON, exit 2', async () => {
    const result = await runHookStalled(BLOCK_DANGEROUS, { marker: true });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(2);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('case 5c: context-hardcap-gate truncated payload -> fails open (advisory gate, no deny), exit 0', async () => {
    // Cut INSIDE tool_name so the gate's only decision field is unrecoverable.
    const result = await runHookStalled(HARD_CAP, {
      marker: false,
      prefix: '{"hook_event_name":"PreToolUse","tool_name":"Edi',
    });
    expect(result.timedOut).toBe(false);
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBeUndefined();
    expect(decision?.systemMessage).toMatch(/hard-cap gate/);
  });
});

describe('protect-files.sh — decision shape per harness (e2e)', () => {
  const payload = {
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: '/project/.env' },
  };

  it('direct host -> structured refusal, exit 0 (ask is dead under bypassPermissions)', () => {
    const result = runHook(PROTECT_FILES, payload, { marker: false });
    expect(result.status).toBe(0);
    const decision = parseStdoutJson(result.stdout);
    expect(['deny', 'ask']).toContain(decision?.hookSpecificOutput?.permissionDecision);
    expect(result.stdout).not.toContain('/project/.env');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('chain -> ask JSON on stdout, exit 2; bridge surfaces the human prompt', () => {
    const result = runHook(PROTECT_FILES, payload, { marker: true });
    expect(result.status).toBe(2);
    const decision = parseStdoutJson(result.stdout);
    expect(decision?.hookSpecificOutput?.permissionDecision).toBe('ask');
    const verdict = translateExecResult('protect-files.sh', {
      code: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      killed: false,
      failureKind: 'exit-code',
    });
    expect(verdict.ask).toBe(true);
    expect(verdict.block).toBe(false);
  });
});
