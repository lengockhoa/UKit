// TASK-006 (SPEC §S6, F-RC-2): after the verdict is written to stdout the
// runner process must exit promptly. A timed-out in-proc `.mjs` step abandons
// its Promise.race loser — when that loser holds ref'd libuv handles (a
// setInterval, a watcher, an open socket) the event loop stays pinned and the
// host used to wait the full registered 30–73s timeout for a process that had
// already produced its verdict.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

// Runner resolves projectRoot as <firstScript>/../.. — lay fixtures out as
// <tmp>/.claude/hooks/<name>.mjs (same convention as hookChainModuleSteps).
function tmpProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-exit-'));
  const hooksDir = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  return { root, hooksDir };
}

function writeModule(hooksDir, name, body) {
  const p = path.join(hooksDir, name);
  fs.writeFileSync(p, body);
  return p;
}

// spawnSync `timeout` is the HOST's patience: if the runner lingers past it the
// child is SIGTERM'd and res.status comes back null — that is the RED signal.
// 12s is far above the 1s step budget + flush, far below the real 30–73s
// registered timeouts this regression emulates.
function runRunner(args, input = '{}', env = {}) {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 12000,
    // The flush test writes a 1MB verdict — above spawnSync's 1MB default
    // maxBuffer, which would kill the child for the wrong reason.
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
}
// A step whose abandoned promise keeps a ref'd handle alive forever. The
// interval is what pins the loop — `await new Promise(() => {})` alone would
// let the process exit naturally and could never reproduce the stall.
const PINNED_LOOP_STEP = `
  export async function runHook() {
    setInterval(() => {}, 60000);
    await new Promise(() => {});
    return { code: 0, stdout: '', stderr: '' };
  }
`;

describe('hook-chain-runner exits after verdict (F-RC-2)', () => {
  it('emits the JSON verdict then exits promptly even when a step pins the loop', () => {
    const { hooksDir } = tmpProject();
    const hang = writeModule(hooksDir, 'pin-loop.mjs', PINNED_LOOP_STEP);
    const start = Date.now();
    const res = runRunner(['{}', `${hang}:1`]);
    const elapsed = Date.now() - start;

    // Exited on its own (status 0), not SIGTERM'd by the host timeout.
    expect(res.signal).toBeNull();
    expect(res.status).toBe(0);
    expect(elapsed).toBeLessThan(10000);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].failureKind).toBe('timeout');
    expect(out.results[0].killed).toBe(true);
  });

  it('exits promptly on the --emit-verdict path with a pinned loop', () => {
    const { hooksDir } = tmpProject();
    const hang = writeModule(hooksDir, 'pin-loop.mjs', PINNED_LOOP_STEP);
    const start = Date.now();
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`]);
    const elapsed = Date.now() - start;

    expect(res.signal).toBeNull();
    expect(res.status).not.toBeNull();
    expect(elapsed).toBeLessThan(10000);
  });

  it('flushes a large verdict fully before exit (no truncated stdout)', () => {
    const { hooksDir } = tmpProject();
    const big = 'x'.repeat(1024 * 1024);
    const mod = writeModule(hooksDir, 'big-out.mjs', `
      export async function runHook() {
        return { code: 0, stdout: ${JSON.stringify(big)}, stderr: '' };
      }
    `);
    // JSON envelope path: the whole aggregate must parse.
    const res = runRunner(['{}', mod]);
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].stdout).toHaveLength(big.length);

    // --emit-verdict path: the child's stdout is replayed verbatim.
    const emit = runRunner(['--emit-verdict', '{}', mod]);
    expect(emit.status).toBe(0);
    expect(emit.stdout).toHaveLength(big.length);
  });
});
