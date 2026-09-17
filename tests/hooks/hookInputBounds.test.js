import { describe, it, expect } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { Readable } from 'node:stream';

const ROOT = process.cwd();
const HOOK_INPUT_MJS = path.join(ROOT, 'templates', '.claude', 'ukit', 'runtime', 'hook-input.mjs');
const HOOK_INPUT_SH = path.join(ROOT, 'templates', '.claude', 'ukit', 'runtime', 'hook-input.sh');
const TEMPLATE_HOOKS = path.join(ROOT, 'templates', '.claude', 'hooks');
const TASK_WATCHDOG = path.join(TEMPLATE_HOOKS, 'task-watchdog.sh');
const SENSITIVE_GUARD = path.join(TEMPLATE_HOOKS, 'sensitive-data-guard.sh');

const KIB = 1024;
const MIB = 1024 * KIB;
const DEFAULT_CAP = 2 * MIB;

// TASK-034: every spawn carries an explicit timeout (< the runner's global) + killSignal
// so a spawn starved by USB-volume I/O contention fails fast with a diagnostic instead of
// hanging out to the runner's global timeout.
const SPAWN_TIMEOUT_MS = 15_000;
const SPAWN_KILL_SIGNAL = 'SIGKILL';

function isTimeoutClass(result) {
  return result?.error?.code === 'ETIMEDOUT';
}

function runCli({ maxBytes, policy, input }) {
  const outFile = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-in-'));
  const target = path.join(outFile, 'staged.bin');
  const args = [HOOK_INPUT_MJS, '--max-bytes', String(maxBytes), '--policy', policy, '--out', target];
  try {
    const stdout = execFileSync('node', args, {
      input,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
    });
    return { status: 0, stdout, outFile: target };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      outFile: target,
    };
  }
}

async function readViaApi(chunks, options = {}) {
  const { readHookInput } = await import(`${HOOK_INPUT_MJS}`);
  const stdin = Readable.from(chunks);
  return readHookInput({ stdin, ...options });
}

describe('hook-input.mjs — bounded stdin transport contract', () => {
  it('reads a normal payload intact (happy parity)', async () => {
    const payload = JSON.stringify({ hook_event_name: 'Stop', prompt: 'ok' });
    const result = await readViaApi([payload]);
    expect(result.truncated).toBe(false);
    expect(result.tempPath).toBeNull();
    expect(result.text).toBe(payload);
  });

  it('truncates at maxBytes and flags it (never E2BIG)', async () => {
    const big = Buffer.alloc(DEFAULT_CAP + 128 * KIB, 0x61).toString('utf8');
    const result = await readViaApi([big], { maxBytes: DEFAULT_CAP, overflowPolicy: 'truncate' });
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.text, 'utf8')).toBe(DEFAULT_CAP);
  });

  it('temp-file policy preserves the full payload on disk, not in memory text', async () => {
    const big = Buffer.alloc(3 * MIB, 0x62).toString('utf8');
    const result = await readViaApi([big], { maxBytes: 4 * MIB, overflowPolicy: 'temp-file' });
    expect(result.tempPath).toBeTruthy();
    expect(fs.existsSync(result.tempPath)).toBe(true);
    expect(fs.statSync(result.tempPath).size).toBe(3 * MIB);
    fs.rmSync(path.dirname(result.tempPath), { recursive: true, force: true });
  });

  it('refuse policy throws a classified overflow error, never silently skips', async () => {
    const big = Buffer.alloc(DEFAULT_CAP + 1, 0x63).toString('utf8');
    await expect(
      readViaApi([big], { maxBytes: DEFAULT_CAP, overflowPolicy: 'refuse' }),
    ).rejects.toMatchObject({ name: 'HookInputOverflow' });
  });

  it('CLI stages bounded payload and reports truncation (32 MiB regression, H01)', async () => {
    const big = Buffer.alloc(32 * MIB, 0x64).toString('utf8');
    const started = Date.now();
    const result = runCli({ maxBytes: DEFAULT_CAP, policy: 'truncate', input: big });
    const elapsed = Date.now() - started;
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.truncated).toBe(true);
    expect(report.bytes).toBe(DEFAULT_CAP);
    expect(fs.statSync(result.outFile).size).toBe(DEFAULT_CAP);
    // Generous upper bound: the whole point is that staging never stalls.
    expect(elapsed).toBeLessThan(10000);
    fs.rmSync(path.dirname(result.outFile), { recursive: true, force: true });
  });

  it('CLI refuse policy exits 2 on overflow without writing the out file', () => {
    const big = Buffer.alloc(KIB, 0x65).toString('utf8');
    const result = runCli({ maxBytes: 128, policy: 'refuse', input: big });
    expect(result.status).toBe(2);
    expect(fs.existsSync(result.outFile)).toBe(false);
  });
});

describe('hook-input.sh — shell staging helper contract', () => {
  it('exists and defines the staging + cleanup functions', () => {
    const source = fs.readFileSync(HOOK_INPUT_SH, 'utf8');
    expect(source).toMatch(/ukit_stage_hook_input\s*\(\)/);
    expect(source).toMatch(/ukit_cleanup_hook_input\s*\(\)/);
    expect(source).toMatch(/head -c/);
  });

  it('stages exactly max bytes for truncate policy', () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stage-'));
    const stageScript = path.join(fixture, 'stage.sh');
    fs.writeFileSync(
      stageScript,
      [
        '#!/bin/bash',
        `source '${HOOK_INPUT_SH}'`,
        'ukit_stage_hook_input 128 truncate',
        'wc -c < "$UKIT_INPUT_FILE"',
        'ukit_cleanup_hook_input',
        'test -z "$UKIT_INPUT_FILE" && echo cleaned',
      ].join('\n'),
    );
    const result = spawnSync('bash', [stageScript], {
      input: Buffer.alloc(256, 0x66).toString('utf8'),
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n')[0]).toBe('128');
    expect(result.stdout).toContain('cleaned');
    fs.rmSync(fixture, { recursive: true, force: true });
  });
});

describe('hook wrappers — no unbounded stdin materialization', () => {
  const wrappers = fs.readdirSync(TEMPLATE_HOOKS).filter((f) => f.endsWith('.sh'));

  it('no latency-sensitive wrapper reads stdin with INPUT=$(cat)', () => {
    const offenders = wrappers.filter((f) => {
      const source = fs.readFileSync(path.join(TEMPLATE_HOOKS, f), 'utf8');
      return /INPUT\s*=\s*"?\$\(cat\)"?/.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it('migrated wrappers stage stdin through the bounded helper', () => {
    const source = fs.readFileSync(TASK_WATCHDOG, 'utf8');
    expect(source).toMatch(/ukit_stage_hook_input/);
    expect(source).toMatch(/INPUT_FILE="\$UKIT_INPUT_FILE"/);
  });

  it('32 MiB payload through task-watchdog completes fast and fails open', () => {
    const big = Buffer.alloc(32 * MIB, 0x67).toString('utf8');
    const started = Date.now();
    const result = spawnSync('bash', [TASK_WATCHDOG], {
      input: big,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
      env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000' },
    });
    const elapsed = Date.now() - started;
    expect(result.status).toBe(0);
    expect(elapsed).toBeLessThan(15000);
  });

  it('oversized payload is refused by the security guard — fail-closed, no echo', () => {
    const payload = JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      prompt: Buffer.alloc(4 * MIB, 0x61).toString('utf8'),
    });
    const runGuardOnce = () =>
      spawnSync('bash', [SENSITIVE_GUARD], {
        input: payload,
        encoding: 'utf8',
        timeout: SPAWN_TIMEOUT_MS,
        killSignal: SPAWN_KILL_SIGNAL,
        env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000' },
      });
    let result = runGuardOnce();
    // Torn-read flake class (TASK-034 / TASK-014 note): under USB-volume I/O contention
    // the guard spawn can be starved past the spawn timeout. One bounded retry, reason
    // logged; a second timeout is a hard failure with a diagnostic instead of a hang.
    if (isTimeoutClass(result)) {
      console.warn(
        `[hookInputBounds] oversize guard spawn starved past ${SPAWN_TIMEOUT_MS}ms `
          + '(ETIMEDOUT, killed by SIGKILL); retrying once under I/O contention',
      );
      result = runGuardOnce();
    }
    expect(isTimeoutClass(result)).toBe(false);
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain('aaaaaa');
    expect(result.stderr).not.toContain('aaaaaa');
  });

  it('malformed stdin through an advisory hook fails open', () => {
    const result = spawnSync('bash', [TASK_WATCHDOG], {
      input: 'not-json{{{',
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
      env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000' },
    });
    expect(result.status).toBe(0);
  });
});
