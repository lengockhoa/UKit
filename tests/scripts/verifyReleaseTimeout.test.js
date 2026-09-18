import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// TASK-067 — BUG-C22-20: verify-release.mjs spawned children with no timeout —
// a wedged npm child (network partition / hung credential helper) hung the
// verifier forever. Both spawn sites now carry timeout + killSignal SIGKILL.

const SCRIPT = path.resolve('scripts/release/verify-release.mjs');

const tmpDirs = [];
function fakeBin(name, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-fakebin-${name}-`));
  tmpDirs.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  fs.chmodSync(file, 0o755);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('BUG-C22-20 verify-release.mjs child timeouts', () => {
  it('a wedged yarn step fails in bounded time with a timeout message', () => {
    const binDir = fakeBin('yarn', '#!/bin/sh\nsleep 120\n');
    const started = Date.now();
    const result = spawnSync(process.execPath, [SCRIPT], {
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_STEP_TIMEOUT_MS: '500',
      },
      encoding: 'utf8',
      timeout: 30_000, // test-side guard — fix must make the script finish far sooner
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(result.status).not.toBe(0);
    expect(elapsed).toBeLessThan(15_000);
    expect(`${result.stdout}${result.stderr}`).toMatch(/timed out|FAILED at step/);
  });

  it('a wedged npm registry check resolves <unavailable> in bounded time', () => {
    const binDir = fakeBin('npm', '#!/bin/sh\nsleep 120\n');
    const started = Date.now();
    const result = spawnSync(process.execPath, [SCRIPT, '--post-publish'], {
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        UKIT_VERIFY_REGISTRY_TIMEOUT_MS: '500',
      },
      encoding: 'utf8',
      timeout: 30_000,
    });
    const elapsed = Date.now() - started;

    expect(result.error).toBeUndefined();
    expect(elapsed).toBeLessThan(15_000);
    expect(result.stdout + result.stderr).toContain('<unavailable>');
  });
});
