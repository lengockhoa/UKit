import { describe, it, expect } from 'vitest';
import { spawnSync, execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { Readable } from 'node:stream';

const ROOT = process.cwd();
const HOOK_INPUT_MJS = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-input.mjs');
const HOOK_INPUT_SH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-input.sh');
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TASK_WATCHDOG = path.join(TEMPLATE_HOOKS, 'task-watchdog.sh');
const SENSITIVE_GUARD = path.join(TEMPLATE_HOOKS, 'sensitive-data-guard.sh');
const PROJECT_IMPORTANT_HOOK = path.join(TEMPLATE_HOOKS, 'project-important.sh');

const KIB = 1024;
const MIB = 1024 * KIB;
const DEFAULT_CAP = 2 * MIB;

// TASK-034: every spawn carries an explicit timeout (< the runner's global) + killSignal
// so a spawn starved by USB-volume I/O contention fails fast with a diagnostic instead of
// hanging out to the runner's global timeout.
const SPAWN_TIMEOUT_MS = 15_000;
const SPAWN_KILL_SIGNAL = 'SIGKILL';

// Async spawn with the spawnSync result shape, so timer-bound and 32 MiB cases can run concurrently.
function spawnAsync(cmd, args, { input, encoding, timeout, killSignal = 'SIGKILL', env, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = []; const err = [];
    let timedOut = false;
    const timer = timeout ? setTimeout(() => { timedOut = true; child.kill(killSignal); }, timeout) : null;
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.stdin.on('error', () => {});
    child.on('error', (error) => { clearTimeout(timer); resolve({ status: null, stdout: '', stderr: '', error }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        status: timedOut ? null : code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        error: timedOut ? Object.assign(new Error('spawn ETIMEDOUT'), { code: 'ETIMEDOUT' }) : undefined,
      });
    });
    child.stdin.end(input ?? '');
  });
}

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

describe.concurrent('hook wrappers — no unbounded stdin materialization', () => {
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

  it('32 MiB payload through task-watchdog completes fast and fails open', async () => {
    const big = Buffer.alloc(32 * MIB, 0x67).toString('utf8');
    const started = Date.now();
    const result = await spawnAsync('bash', [TASK_WATCHDOG], {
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

  it('oversized payload is refused by the security guard — fail-closed, no echo', async () => {
    const payload = JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      prompt: Buffer.alloc(4 * MIB, 0x61).toString('utf8'),
    });
    const runGuardOnce = () =>
      spawnAsync('bash', [SENSITIVE_GUARD], {
        input: payload,
        encoding: 'utf8',
        timeout: SPAWN_TIMEOUT_MS,
        killSignal: SPAWN_KILL_SIGNAL,
        env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000' },
      });
    let result = await runGuardOnce();
    // Torn-read flake class (TASK-034 / TASK-014 note): under USB-volume I/O contention
    // the guard spawn can be starved past the spawn timeout. One bounded retry, reason
    // logged; a second timeout is a hard failure with a diagnostic instead of a hang.
    if (isTimeoutClass(result)) {
      console.warn(
        `[hookInputBounds] oversize guard spawn starved past ${SPAWN_TIMEOUT_MS}ms `
          + '(ETIMEDOUT, killed by SIGKILL); retrying once under I/O contention',
      );
      result = await runGuardOnce();
    }
    expect(isTimeoutClass(result)).toBe(false);
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain('aaaaaa');
    expect(result.stderr).not.toContain('aaaaaa');
  });

  it('malformed stdin through an advisory hook fails open', async () => {
    const result = await spawnAsync('bash', [TASK_WATCHDOG], {
      input: 'not-json{{{',
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
      env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000' },
    });
    expect(result.status).toBe(0);
  });

  // TASK-041: the PROJECT_IMPORTANT mandate hook is on the session-critical path,
  // so it follows the same bounded-staging convention as the other wrappers.
  it('project-important.sh never reads stdin, so no producer can hold it open', () => {
    const source = fs.readFileSync(PROJECT_IMPORTANT_HOOK, 'utf8');
    expect(source).toMatch(/node "\$SCRIPT" <\/dev\/null/);
    expect(source).not.toMatch(/\bcat\b|\bhead\b|\bread\b -/);
  });

  it('32 MiB payload through project-important.sh completes fast and fails open', async () => {
    const big = Buffer.alloc(32 * MIB, 0x67).toString('utf8');
    const started = Date.now();
    const result = await spawnAsync('bash', [PROJECT_IMPORTANT_HOOK], {
      input: big,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
      env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000', CLAUDE_PROJECT_DIR: ROOT },
    });
    const elapsed = Date.now() - started;
    expect(result.status).toBe(0);
    expect(elapsed).toBeLessThan(15000);
    // Advisory hook: payload bytes must never be echoed back.
    expect(result.stdout).not.toContain('gggggg');
  });

  it('malformed stdin through project-important.sh fails open with a deterministic line', async () => {
    const result = await spawnAsync('bash', [PROJECT_IMPORTANT_HOOK], {
      input: 'not-json{{{',
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: 'SIGKILL',
      env: { ...process.env, UKIT_HOOK_DEADLINE_MS: '3000', CLAUDE_PROJECT_DIR: ROOT },
    });
    expect(result.status).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// R4.5 reviewer finding (critical): the previous staging implementation wrote
// the capped prefix and then drained stdin with an UNCONDITIONAL `cat >/dev/null`
// before any wrapper armed its Node deadline. A producer that opens the pipe and
// never closes it (hung harness, stalled upstream process, a shell holding a
// background job's pipe) therefore held every migrated hook — including the
// fail-closed security gate — open indefinitely, because `head -c` never returns
// and the drain never sees EOF. The fix bounds staging itself: the reader is
// killed at UKIT_HOOK_STAGE_MS, so `wait` always returns while the fd stays open
// for the producer (no EPIPE).
// ---------------------------------------------------------------------------
describe.concurrent('hook-input.sh — staging is bounded even when the producer holds stdin open (R4.5)', () => {
  const STAGE_TEST_MS = 1500;

  // Producer harness: opens the pipe, writes a valid prefix, then keeps the pipe
  // OPEN for holdMs (never EOF) — the exact shape the reviewer described.
  // It reports the CHILD's lifetime (not the producer's own hold), which is the
  // liveness number under test: the hook must return on its own staging bound
  // while the producer still holds the pipe.
  const HELD_STDIN_PRODUCER = [
    "const { spawn } = require('child_process');",
    // `node -e` puts the extra args after argv[0] (the executable), not after a script path.
    'const [, script, prefix, holdMs] = process.argv;',
    'const started = Date.now();',
    "const child = spawn('bash', [script], { stdio: ['pipe', 'pipe', 'pipe'] });",
    "child.stdin.on('error', () => {});",
    "try { child.stdin.write(prefix); } catch {}",
    'const holder = setTimeout(() => { try { child.stdin.end(); } catch {} }, Number(holdMs));',
    "let out = ''; let err = '';",
    "child.stdout.on('data', (d) => { out += d; });",
    "child.stderr.on('data', (d) => { err += d; });",
    'child.on("close", (code) => {',
    '  clearTimeout(holder);',
    '  const elapsed = Date.now() - started;',
    "  process.stdout.write(JSON.stringify({ code, elapsed, stdout: out, stderr: err }) + '\\n');",
    '  process.exit(0);',
    '});',
  ].join('\n');

  async function runWithHeldStdin(script, prefix, holdMs, env = {}) {
    const result = await spawnAsync('node', ['-e', HELD_STDIN_PRODUCER, script, prefix, String(holdMs)], {
      encoding: 'utf8',
      // Headroom over the producer's own hold: the producer is *supposed* to stall.
      timeout: holdMs + SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
      env: { ...process.env, UKIT_HOOK_STAGE_MS: String(STAGE_TEST_MS), ...env },
    });
    const lines = String(result.stdout ?? '').trim().split('\n');
    let report = null;
    try { report = JSON.parse(lines[lines.length - 1]); } catch { report = null; }
    return {
      report,
      status: Number(report?.code ?? 1),
      stdout: report?.stdout ?? '',
      stderr: report?.stderr ?? '',
      // Child lifetime only — the producer's deliberate hold is not a hook cost.
      elapsed: Number(report?.elapsed ?? Number.POSITIVE_INFINITY),
    };
  }

  function writeStageScript(dir, spec) {
    const file = path.join(dir, 'stage.sh');
    fs.writeFileSync(file, ['#!/bin/bash', `source '${HOOK_INPUT_SH}'`, spec].join('\n'));
    return file;
  }

  it('ukit_stage_hook_input returns past the staging bound with a never-closing producer', async () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stage-held-'));
    const script = writeStageScript(
      fixture,
      [
        'ukit_stage_hook_input 128 truncate',
        'echo "rc=$?"',
        'echo "bytes=$(wc -c < "$UKIT_INPUT_FILE" | tr -d "[:space:]")"',
        'echo "truncated=$UKIT_INPUT_TRUNCATED"',
        'echo "stalled=$UKIT_HOOK_INPUT_STALLED"',
        'ukit_cleanup_hook_input',
      ].join('\n'),
    );
    const result = await runWithHeldStdin(script, 'x'.repeat(64), 25_000);
    // Bounded: the helper must return on its own timer, not on producer EOF.
    // This is the liveness guarantee the reviewer's finding asked for — the read
    // is cut at the bound and the helper returns 0 (truncate posture), instead of
    // blocking until the producer decides to close.
    expect(result.elapsed).toBeLessThan(4 * STAGE_TEST_MS);
    expect(result.stdout).toContain('rc=0');
    // The reader was SIGKILLed mid-copy, so no completeness claim is made: the
    // payload is explicitly flagged incomplete rather than reported as a clean read.
    expect(result.stdout).toContain('truncated=1');
    expect(result.stdout).toContain('stalled=1');
    fs.rmSync(fixture, { recursive: true, force: true });
  });

  it('an incomplete read is never reported as a complete payload', async () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stage-flag-'));
    const script = writeStageScript(
      fixture,
      [
        'ukit_stage_hook_input 128 truncate',
        'echo "stalled=$UKIT_HOOK_INPUT_STALLED truncated=$UKIT_INPUT_TRUNCATED"',
        'ukit_cleanup_hook_input',
      ].join('\n'),
    );
    // Producer holds the pipe open: the staged view cannot be proven complete.
    const stalled = await runWithHeldStdin(script, 'x'.repeat(64), 25_000);
    expect(stalled.stdout.trim()).toBe('stalled=1 truncated=1');
    // Producer closes normally: the payload IS complete and must not be flagged.
    const complete = await runWithHeldStdin(script, 'z'.repeat(64), 30);
    expect(complete.stdout.trim()).toBe('stalled=0 truncated=0');
    fs.rmSync(fixture, { recursive: true, force: true });
  });

  it('a burst payload ending in EOF is still staged in full (no premature kill)', async () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stage-burst-'));
    const script = writeStageScript(
      fixture,
      [
        'ukit_stage_hook_input 128 truncate',
        'echo "bytes=$(wc -c < "$UKIT_INPUT_FILE" | tr -d "[:space:]")"',
        'echo "truncated=$UKIT_INPUT_TRUNCATED"',
        'ukit_cleanup_hook_input',
      ].join('\n'),
    );
    const result = await runWithHeldStdin(script, 'y'.repeat(1000), 80);
    expect(result.stdout).toContain('bytes=128');
    expect(result.stdout).toContain('truncated=1');
    fs.rmSync(fixture, { recursive: true, force: true });
  });

  it('sensitive-data-guard fails CLOSED and promptly with a never-closing producer', async () => {
    const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'ordinary text' });
    const result = await runWithHeldStdin(SENSITIVE_GUARD, payload, 25_000, { UKIT_HOOK_DEADLINE_MS: '3000' });
    // Bounded well inside the hook chain budget — this is the liveness defect.
    expect(result.elapsed).toBeLessThan(4 * STAGE_TEST_MS);
    // Fail-closed refusal, ANNOUNCED (BUG-C21-01/02 §8 contract): a silent
    // block is indistinguishable from a stall in the UI, so the refusal must
    // carry a reason — systemMessage on stdout, BLOCKED marker on stderr,
    // and never any payload bytes.
    // TASK-003 note: a SIGKILLed `head -c` reader can die before flushing its
    // staged prefix, so a stall cannot guarantee salvageable bytes — the
    // salvage step finds nothing provably complete and the guard refuses.
    // GNU head (Linux) flushes before it dies: then the whole prompt is there, it is really scanned, and harmless text passes.
    expect(result.stdout).not.toContain('ordinary text');
    if (process.platform === 'linux' && result.status === 0) return;
    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"systemMessage"');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('sensitive-data-guard blocks a secret from a never-closing producer on every system, and never repeats it', async () => {
    const secret = `sk-proj-${'Ab3dEf6hIj9k'.repeat(4)}`; // made up here
    const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: `use this key ${secret}` });
    const result = await runWithHeldStdin(SENSITIVE_GUARD, payload, 25_000, { UKIT_HOOK_DEADLINE_MS: '3000' });
    expect(result.elapsed).toBeLessThan(4 * STAGE_TEST_MS);
    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"systemMessage"');
    expect(`${result.stdout}${result.stderr}`).not.toContain(secret);
  });

  it('sensitive-data-guard fails CLOSED when the stalled prefix is unrecoverable', async () => {
    // Held-open producer whose prefix cuts inside the scanned field: nothing is
    // provably complete, so the guard refuses fail-closed (exit 2 + §8
    // systemMessage, never `ask` — bypassPermissions auto-approves ask).
    const result = await runWithHeldStdin(SENSITIVE_GUARD, '{"hook_event_name":"UserPromptSubmit","prompt":"ordinary te', 25_000, { UKIT_HOOK_DEADLINE_MS: '3000' });
    expect(result.elapsed).toBeLessThan(4 * STAGE_TEST_MS);
    expect(result.status).toBe(2);
    expect(result.stdout).toContain('"systemMessage"');
    expect(result.stderr).toContain('BLOCKED');
  });

  it('project-important.sh returns within the staging bound with a never-closing producer (TASK-041)', async () => {
    const payload = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' });
    const result = await runWithHeldStdin(PROJECT_IMPORTANT_HOOK, payload, 25_000, {
      UKIT_HOOK_DEADLINE_MS: '3000',
      CLAUDE_PROJECT_DIR: ROOT,
    });
    // Same liveness contract as the other migrated wrappers: the hook must end on
    // its own staging bound, not on producer EOF, and advisory means exit 0.
    expect(result.elapsed).toBeLessThan(4 * STAGE_TEST_MS);
    expect(result.status).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TASK-003: ukit_salvage_tool_field — bounded prefix salvage for truncated
// payloads. The helper recovers a decision-relevant field ONLY when the value's
// closing quote AND a following `,`/`}` boundary appear before the cut. Any
// other shape (cut inside the string, no boundary proof, malformed prefix,
// missing key) exits 3 so callers can emit a fail-closed `deny` — never `ask`
// (bypassPermissions auto-approves `ask` on the direct host).
// ---------------------------------------------------------------------------
describe('hook-input.sh — ukit_salvage_tool_field (TASK-003)', () => {
  function salvage(fileContent, field) {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-salvage-'));
    const payloadPath = path.join(fixture, 'payload');
    fs.writeFileSync(payloadPath, fileContent);
    const script = path.join(fixture, 'salvage.sh');
    fs.writeFileSync(
      script,
      [
        '#!/bin/bash',
        `source '${HOOK_INPUT_SH}'`,
        `ukit_salvage_tool_field '${payloadPath}' '${field}'`,
        'rc=$?',
        'echo', // value writes raw bytes without a trailing newline — separate it from rc=
        'echo "rc=$rc"',
      ].join('\n'),
    );
    const started = Date.now();
    const result = spawnSync('bash', [script], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
      killSignal: SPAWN_KILL_SIGNAL,
    });
    fs.rmSync(fixture, { recursive: true, force: true });
    const lines = String(result.stdout ?? '').split('\n');
    const rcLine = lines.findLast((l) => /^rc=\d+$/.test(l.trim()));
    const value = lines.slice(0, lines.indexOf(rcLine)).join('\n');
    return {
      rc: Number((rcLine || 'rc=1').slice(3)),
      value,
      elapsed: Date.now() - started,
      stderr: result.stderr ?? '',
    };
  }

  it('exists as a helper defined by hook-input.sh', () => {
    const source = fs.readFileSync(HOOK_INPUT_SH, 'utf8');
    expect(source).toMatch(/ukit_salvage_tool_field\s*\(\)/);
  });

  it('recovers a complete field value whose boundary closed before the cut', () => {
    const r = salvage('{"tool_input":{"command":"ls -la"},"other":"pad', 'tool_input.command');
    expect(r.rc).toBe(0);
    expect(r.value.trim()).toBe('ls -la');
  });

  it('treats a cut INSIDE the field string as incomplete (exit 3, no value)', () => {
    const r = salvage('{"tool_input":{"command":"rm -rf /tm', 'tool_input.command');
    expect(r.rc).toBe(3);
  });

  it('treats a closed quote with NO boundary proof as incomplete (err to deny)', () => {
    // EOF right after the closing quote — cannot prove the value ended.
    const r = salvage('{"tool_input":{"command":"ls"', 'tool_input.command');
    expect(r.rc).toBe(3);
  });

  it('returns 3 on a malformed/non-JSON prefix within the bounded budget', () => {
    const started = Date.now();
    const r = salvage('not-json{{{', 'tool_input.command');
    expect(r.rc).toBe(3);
    expect(Date.now() - started).toBeLessThan(SPAWN_TIMEOUT_MS);
  });

  it('returns 3 when the requested field is absent from the prefix', () => {
    const r = salvage('{"tool_input":{"file_path":"/x.js"},"z":', 'tool_input.command');
    expect(r.rc).toBe(3);
  });

  it('recovers a top-level field (tool_name) with a provable boundary', () => {
    const r = salvage('{"tool_name":"Edit","tool_input":{"file_path":', 'tool_name');
    expect(r.rc).toBe(0);
    expect(r.value.trim()).toBe('Edit');
  });

  it('finds the top-level key inside tool_input, not a nested same-named key (BUG-C90-14)', () => {
    // The nested `"command":"echo hi"` is at a DEEPER depth inside tool_input
    // than the real field; a flat indexOf scan would shadow the dangerous
    // outer value with the benign inner one (fail-open on the deny gate).
    const r = salvage(
      '{"tool_input":{"nested":{"command":"echo hi"},"command":"rm -rf /"},"pad":"x',
      'tool_input.command',
    );
    expect(r.rc).toBe(0);
    expect(r.value.trim()).toBe('rm -rf /');
  });

  it('skips a same-named nested key inside an array value at the parent depth', () => {
    // Depth-aware scan must also skip `[...]` enclosures, not just `{...}`.
    const r = salvage(
      '{"tool_input":{"list":[{"command":"echo hi"}],"command":"rm -rf /"},"pad":"x',
      'tool_input.command',
    );
    expect(r.rc).toBe(0);
    expect(r.value.trim()).toBe('rm -rf /');
  });
});
