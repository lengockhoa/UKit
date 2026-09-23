import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'protect-files.sh');

// TASK-223: decisions now exit 0 on the direct host — capture stderr on the
// success path too (execFileSync only exposes it on a thrown error).
function runHook(filePath, { env = process.env } = {}) {
  const result = spawnSync('bash', [HOOK], {
    input: JSON.stringify({ tool_input: { file_path: filePath } }),
    encoding: 'utf8',
    env,
  });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('protect-files.sh', () => {
  it('blocks a protected edit with a structured user-visible decision', () => {
    const result = runHook('/project/.env');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/BLOCKED/);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
      },
    });
    expect(result.stdout).not.toContain('/project/.env');
  });

  // jq is absent on stock macOS. Its absence must not silently turn this security
  // boundary into an exit-0 no-op.
  it('still blocks protected files when jq is unavailable', () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-no-jq-'));
    try {
      const fakeJq = path.join(bin, 'jq');
      fs.writeFileSync(fakeJq, '#!/bin/sh\nexit 127\n');
      fs.chmodSync(fakeJq, 0o755);
      const result = runHook('/project/.env', { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/BLOCKED/);
    } finally {
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });

  it('allows the documented .env.example exception', () => {
    expect(runHook('/project/.env.example').status).toBe(0);
  });

  it('does not mistake source filenames containing .env for secret files', () => {
    expect(runHook('/project/src/types/.env.d.ts').status).toBe(0);
    expect(runHook('/project/src/app.envrc').status).toBe(0);
  });

  it('still blocks only real sensitive filename and directory components', () => {
    expect(runHook('/project/config/.env.local').status).toBe(0);
    expect(JSON.parse(runHook('/project/config/.env.local').stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(runHook('/project/src/node_modules/cache.json').status).toBe(0);
    expect(runHook('/project/not-node_modules/file.js').status).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TASK-003: truncated payload salvage of tool_input.file_path. A complete
// recovered path gets the normal verdict; an incomplete/unrecoverable one
// emits `deny` — never `ask` (ask auto-approves under bypassPermissions).
// ---------------------------------------------------------------------------
describe('protect-files.sh — truncated payload salvage (TASK-003)', () => {
  const MIB = 1024 * 1024;
  const PAD = 'p'.repeat(3 * MIB);
  const truncatedInput = (prefix) => `${prefix},"pad":"${PAD}`;

  function runRaw(input) {
    const result = spawnSync('bash', [HOOK], { input, encoding: 'utf8', timeout: 30000 });
    return {
      status: Number(result.status ?? 1),
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  function decision(result) {
    const line = result.stdout.split('\n').find((l) => l.trim().startsWith('{'));
    try { return JSON.parse(line); } catch { return null; }
  }

  it('complete salvaged protected path (.env) -> deny verdict', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/.env"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('complete salvaged benign path -> normal allow (silent exit 0)', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/src/app.js"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('cut INSIDE the file_path string -> deny, not ask', () => {
    const input = truncatedInput(
      '{"tool_name":"Edit","tool_input":{"file_path":"/project/.en',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result.stderr).toMatch(/BLOCKED/);
  });
});
