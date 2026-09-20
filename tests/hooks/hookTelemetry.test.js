import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const RUNTIME = path.join(ROOT, 'templates', '.claude', 'ukit', 'runtime');
const TELEMETRY_MJS = path.join(RUNTIME, 'hook-telemetry.mjs');
const GUARD = path.join(ROOT, 'templates', '.claude', 'hooks', 'sensitive-data-guard.sh');
const CHAIN_RUNNER = path.join(RUNTIME, 'hook-chain-runner.mjs');

// Shared versioned schema core (TASK-019): direct-hook rows and OMP chain rows
// must both carry these keys with the same names.
const CORE_KEYS = ['v', 'ts', 'hookEvent', 'toolName', 'toolUseId', 'hook', 'elapsedMs', 'outcome'];

// Synthetic, obviously-fake fixture in the same shape the guard detects
// (same construction style as tests/hooks/sensitiveDataGuard.test.js).
const SYNTHETIC_SECRET = 'sk-proj-task019synthetickey000000';

function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-tel-'));
}

function latencyDir(root) {
  return path.join(root, '.ukit', 'storage', 'cache', 'hook-latency');
}

function readRawRows(root, session) {
  const file = path.join(latencyDir(root), `${session}.jsonl`);
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function runGuard(payload, projectRoot, options = {}) {
  try {
    const stdout = execFileSync(GUARD, [], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, ...(options.env || {}) },
      timeout: options.timeout ?? 20000,
    });
    return { status: 0, stdout, timedOut: false };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: String(error.stdout ?? ''),
      timedOut: error.code === 'ETIMEDOUT',
    };
  }
}

const benignReadPayload = (session) => ({
  hook_event_name: 'PreToolUse',
  session_id: session,
  tool_name: 'Read',
  tool_input: { file_path: 'src/example.js' },
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('hook-telemetry.mjs — shared versioned append API', () => {
  it('builds a versioned metadata-only row from an allowlist of fields', async () => {
    const telemetry = await import(`${TELEMETRY_MJS}`);
    const row = telemetry.buildTimingRow({
      event: 'PreToolUse',
      tool: 'Read',
      toolUseId: 'toolu_01',
      hook: 'guard.sh',
      elapsedMs: 12.6,
      outcome: 'ok',
      // Payload bodies and any unknown field must never reach the row:
      prompt: 'PROMPT-BODY-MUST-NOT-PERSIST',
      tool_input: { command: 'echo SECRET' },
      stdout: 'TOOL-OUTPUT-MUST-NOT-PERSIST',
    });
    expect(row.v).toBe(1);
    expect(Object.keys(row).sort()).toEqual([...CORE_KEYS].sort());
    expect(row.hookEvent).toBe('PreToolUse');
    expect(row.toolName).toBe('Read');
    expect(row.hook).toBe('guard.sh');
    expect(row.elapsedMs).toBe(13);
    const serialized = JSON.stringify(row);
    expect(serialized).not.toContain('PROMPT-BODY-MUST-NOT-PERSIST');
    expect(serialized).not.toContain('TOOL-OUTPUT-MUST-NOT-PERSIST');
  });

  it('appends through safeName so hostile session ids cannot escape the latency dir', async () => {
    const telemetry = await import(`${TELEMETRY_MJS}`);
    const root = makeRoot();
    expect(
      telemetry.recordHookTiming({
        sessionId: '../../escape',
        event: 'PreToolUse',
        tool: 'Read',
        hook: 'a.sh',
        elapsedMs: 5,
        outcome: 'ok',
        projectRoot: root,
      }),
    ).toBe(true);
    expect(fs.readdirSync(latencyDir(root))).toEqual(['.._.._escape.jsonl']);
  });

  it('rotation keeps the file bounded, prunes oldest rows, and never sweeps the directory', async () => {
    // The append hot path never sweeps — pin sweep probability to 0 so the
    // sampled sweep (default ~1/16) can't make this assertion flaky.
    vi.stubEnv('UKIT_TELEMETRY_SWEEP_PROBABILITY', '0');
    const telemetry = await import(`${TELEMETRY_MJS}`);
    const root = makeRoot();
    const maxBytes = 1024;
    const pad = 'p'.repeat(60);
    for (let i = 0; i < 30; i++) {
      expect(
        telemetry.recordHookTiming({
          sessionId: 'rot',
          hook: `h${i}-${pad}`,
          elapsedMs: i,
          outcome: 'ok',
          projectRoot: root,
          maxBytes,
        }),
      ).toBe(true);
    }
    const filePath = path.join(latencyDir(root), 'rot.jsonl');
    expect(fs.statSync(filePath).size).toBeLessThanOrEqual(maxBytes + 256);
    const rows = readRawRows(root, 'rot');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(30);
    expect(rows.at(-1).hook.startsWith('h29-')).toBe(true);
    expect(rows.some((r) => r.hook.startsWith('h0-'))).toBe(false);
    expect(fs.readdirSync(latencyDir(root))).toEqual(['rot.jsonl']);

    // The append hot path never sweeps the telemetry directory.
    const readdirSpy = vi.spyOn(fs, 'readdirSync');
    expect(
      telemetry.recordHookTiming({
        sessionId: 'rot',
        hook: 'after-rotation',
        elapsedMs: 1,
        outcome: 'ok',
        projectRoot: root,
        maxBytes,
      }),
    ).toBe(true);
    expect(readdirSpy).not.toHaveBeenCalled();
  });

  it('is advisory: a broken telemetry target returns false and never throws', async () => {
    const telemetry = await import(`${TELEMETRY_MJS}`);
    const root = makeRoot();
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
    // hook-latency exists as a regular file -> mkdir/append cannot succeed.
    fs.writeFileSync(latencyDir(root), 'not a directory');
    expect(
      telemetry.recordHookTiming({
        sessionId: 'x',
        hook: 'h.sh',
        elapsedMs: 1,
        outcome: 'ok',
        projectRoot: root,
      }),
    ).toBe(false);
    expect(fs.readFileSync(latencyDir(root), 'utf8')).toBe('not a directory');
  });

  it('--finish works through a symlinked install path (macOS /tmp style realpath)', () => {
    const root = makeRoot();
    // Installed trees are often reached through a symlink (e.g. /var -> /private/var
    // on macOS): stage the module like an install, then invoke it through the
    // symlinked dir exactly like a hook would.
    fs.mkdirSync(path.join(root, 'real'), { recursive: true });
    fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'));
    fs.copyFileSync(TELEMETRY_MJS, path.join(root, 'real', 'hook-telemetry.mjs'));
    const payload = path.join(root, 'real', 'p.json');
    fs.writeFileSync(
      payload,
      JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'tel-symlink-1', tool_name: 'Read' }),
    );
    const finish = spawnSync('node', [path.join(root, 'link', 'hook-telemetry.mjs'), '--finish'], {
      encoding: 'utf8',
      timeout: 20000,
      env: {
        ...process.env,
        UKIT_TEL_RC: '0',
        UKIT_TEL_HOOK: 'guard.sh',
        UKIT_INPUT_FILE: payload,
        PROJECT_ROOT: root,
      },
    });
    expect(finish.status).toBe(0);
    expect(finish.stderr).toBe('');
    const rows = readRawRows(root, 'tel-symlink-1');
    expect(rows).toHaveLength(1);
    expect(rows[0].hook).toBe('guard.sh');
  });
});

describe('direct hook telemetry — sensitive-data-guard.sh', () => {
  it('regression: a direct hook invocation writes exactly one versioned timing row', () => {
    const root = makeRoot();
    const result = runGuard(benignReadPayload('tel-direct-1'), root);
    expect(result.status).toBe(0);
    const rows = readRawRows(root, 'tel-direct-1');
    expect(rows).toHaveLength(1);
    expect(rows[0].v).toBe(1);
  });

  it('happy: the row carries event, tool, hook, elapsed and outcome metadata', () => {
    const root = makeRoot();
    const result = runGuard(benignReadPayload('tel-happy-1'), root);
    expect(result.status).toBe(0);
    const [row] = readRawRows(root, 'tel-happy-1');
    expect(row.hookEvent).toBe('PreToolUse');
    expect(row.toolName).toBe('Read');
    expect(row.hook).toBe('sensitive-data-guard.sh');
    expect(typeof row.elapsedMs).toBe('number');
    expect(row.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(row.outcome).toBe('ok');
  });

  it('regression: a wedged telemetry node cannot hold the direct hook EXIT trap', () => {
    const root = makeRoot();
    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-node-shim-'));
    const realNode = process.execPath;
    const shim = path.join(binDir, 'node');
    fs.writeFileSync(
      shim,
      `#!/bin/sh\ncase "$*" in\n  *hook-telemetry.mjs* ) exec sleep 60 ;;\n  * ) exec "${realNode}" "$@" ;;\nesac\n`,
    );
    fs.chmodSync(shim, 0o755);

    const result = runGuard(
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'tel-bounded-finish-1',
        prompt: `please use ${SYNTHETIC_SECRET} for the call`,
      },
      root,
      {
        env: {
          PATH: `${binDir}:${process.env.PATH || ''}`,
          UKIT_HOOK_TELEMETRY_TIMEOUT_MS: '100',
        },
        timeout: 2000,
      },
    );

    expect(result.timedOut).toBe(false);
    // The telemetry timeout must not turn a fail-closed block into a hook timeout.
    expect(result.status).toBe(2);
  });

  it('edge: a synthetic secret in the payload never reaches telemetry; only safe metadata is stored', () => {
    const root = makeRoot();
    const result = runGuard(
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'tel-secret-1',
        prompt: `please use ${SYNTHETIC_SECRET} for the call`,
      },
      root,
    );
    expect(result.status).toBe(2);
    const raw = fs.readFileSync(path.join(latencyDir(root), 'tel-secret-1.jsonl'), 'utf8');
    expect(raw).not.toContain(SYNTHETIC_SECRET);
    expect(raw).not.toContain('please use');
    const rows = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe('exit-code');
    expect(Object.keys(rows[0]).sort()).toEqual([...CORE_KEYS].sort());
  });

  it('edge: unwritable telemetry target leaves hook behavior and status unchanged', () => {
    const blockedRoot = makeRoot();
    fs.mkdirSync(path.join(blockedRoot, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(latencyDir(blockedRoot), 'not a directory');
    const cleanRoot = makeRoot();

    const benign = benignReadPayload('tel-unwritable-1');
    const blocking = {
      hook_event_name: 'UserPromptSubmit',
      session_id: 'tel-unwritable-2',
      prompt: `please use ${SYNTHETIC_SECRET} for the call`,
    };
    expect(runGuard(benign, blockedRoot).status).toBe(runGuard(benign, cleanRoot).status);
    expect(runGuard(blocking, blockedRoot).status).toBe(runGuard(blocking, cleanRoot).status);
    expect(fs.readFileSync(latencyDir(blockedRoot), 'utf8')).toBe('not a directory');
    // Control: the writable root proves telemetry was actually active during
    // this comparison, so the status equality is meaningful.
    expect(readRawRows(cleanRoot, 'tel-unwritable-1')).toHaveLength(1);
  });

  it('direct rows share the versioned core schema with OMP chain rows', async () => {
    const root = makeRoot();
    runGuard(benignReadPayload('tel-schema-1'), root);
    const [directRow] = readRawRows(root, 'tel-schema-1');
    expect(Object.keys(directRow)).toEqual(expect.arrayContaining(CORE_KEYS));

    fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
    const stub = path.join(root, '.claude', 'hooks', 'stub-ok.sh');
    fs.writeFileSync(stub, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(stub, 0o755);
    const payload = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 'tel-chain-schema-1',
      tool_name: 'Read',
      tool_input: { file_path: 'src/example.js' },
    });
    const chain = spawnSync('node', [CHAIN_RUNNER, payload, stub], {
      encoding: 'utf8',
      timeout: 20000,
    });
    expect(chain.status).toBe(0);
    const [chainRow] = readRawRows(root, 'tel-chain-schema-1');
    expect(chainRow.v).toBe(1);
    expect(chainRow.outcome).toBe('ok');
    expect(Object.keys(chainRow)).toEqual(expect.arrayContaining(CORE_KEYS));
    expect(chainRow.v).toBe(directRow.v);
  });
});
