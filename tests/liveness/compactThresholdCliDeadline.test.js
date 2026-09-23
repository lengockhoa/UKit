import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

// TASK-066 — BUG-C22-15: skill-router.sh spawns `node compact-threshold.mjs
// prompt` with no deadline; a stalled mount (config read, pressure record,
// transcript tail) used to hang the child forever and the host SIGKILLed
// silently. runCli now arms an unref'd self-deadline that announces and exits 0.
// Fixture: an open stdin that never delivers data or EOF — readStdin() blocks
// forever, so the only way out is the deadline.

const MODULE = path.resolve('.claude/ukit/runtime/compact-threshold.mjs');
const MODULE_TEMPLATE = path.resolve('template_project/.claude/ukit/runtime/compact-threshold.mjs');

function runWithHungStdin(mod, env = {}) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c22-cli-'));
    const child = spawn(process.execPath, [mod, 'prompt'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env, PROJECT_ROOT: dir },
    });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    const started = Date.now();
    // Never write to or end child.stdin — the child blocks in readStdin forever
    // unless its own deadline fires.
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
      reject(new Error('child did not self-terminate within 10s — deadline broken'));
    }, 10_000);
    child.on('close', (code) => {
      clearTimeout(guard);
      fs.rmSync(dir, { recursive: true, force: true });
      resolve({ code, stdout, elapsed: Date.now() - started });
    });
  });
}

describe('BUG-C22-15 compact-threshold prompt CLI self-deadline', () => {
  for (const [label, mod] of [['installed', MODULE], ['template', MODULE_TEMPLATE]]) {
    it(`${label}: wedged stdin exits 0 inside the deadline with a degrade notice`, async () => {
      const res = await runWithHungStdin(mod, { UKIT_COMPACT_CLI_DEADLINE_MS: '300' });
      expect(res.code).toBe(0);
      expect(res.elapsed).toBeLessThan(8_000);
      expect(res.stdout).toMatch(/deadline|skipped this pass/);
    }, 15_000);
  }

  it('a normal empty-prompt run is unaffected (fast exit, no deadline noise)', async () => {
    const res = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [MODULE, 'prompt'], { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
      child.on('close', (code) => resolve({ code, stdout }));
      child.on('error', reject);
      child.stdin.end(JSON.stringify({ prompt: '' }));
      setTimeout(() => child.kill('SIGKILL'), 8_000).unref();
    });
    expect(res.code).toBe(0);
    expect(res.stdout).not.toMatch(/deadline/);
  }, 12_000);
});
