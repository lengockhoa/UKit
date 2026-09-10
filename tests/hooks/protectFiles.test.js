import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'protect-files.sh');

function runHook(filePath, { env = process.env } = {}) {
  try {
    const stdout = execFileSync(HOOK, [], {
      input: JSON.stringify({ tool_input: { file_path: filePath } }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

describe('protect-files.sh', () => {
  it('blocks a protected edit with a structured user-visible decision', () => {
    const result = runHook('/project/.env');
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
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
      expect(result.status).toBe(2);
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
    expect(runHook('/project/config/.env.local').status).toBe(2);
    expect(runHook('/project/src/node_modules/cache.json').status).toBe(2);
    expect(runHook('/project/not-node_modules/file.js').status).toBe(0);
  });
});
