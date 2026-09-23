// TASK-010 (O3, SPEC §FR-009) — the stdin-stage vs execution split on telemetry
// rows.
//
// Why this suite exists: a hook's wall time was a single number, so a producer
// holding the pipe open looked exactly like a slow hook (the O3 finding:
// project-important.sh p95 = 1539ms, with 0 of 69 rows doing real work ≥ 1s).
// The split adds two OPTIONAL fields to the v1 row:
//   - `stdinStageMs` on chain rows, measured around the runner's bounded
//     `readStdinBounded()`;
//   - `stageMs` on direct-hook rows, the staged payload's mtime minus the arm
//     start marker's mtime — measured only when BOTH ends exist.
// Both stay additive: a row with no stage data carries neither key, so an exact
// v1 reader of the original fields keeps working (`hookTelemetry.test.js`'s
// exact key-set assertions and `chainTelemetryRowShape.test.js`'s subset
// assertion are the two sides of that posture).
import { describe, it, expect } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const TELEMETRY_MJS = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-telemetry.mjs');

// Runner resolves projectRoot as <firstScript>/../.. so telemetry lands under
// <tmp>/.ukit/... — the same fixture layout as tests/hooks/chainTelemetryRowShape.test.js.
function tmpProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-stage-'));
  const hooksDir = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooksDir, { recursive: true });
  return { root, hooksDir };
}

function writeScript(hooksDir, name, body) {
  const p = path.join(hooksDir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, input = '{}', env = {}) {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, ...env },
  });
}

function readRows(root, session) {
  const file = path.join(root, '.ukit', 'storage', 'cache', 'hook-latency', `${session}.jsonl`);
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function chainRowOf(rows) {
  const row = rows.find((r) => r.hook === 'hook-chain-runner');
  expect(row, 'runner must emit a hook-chain-runner row').toBeTruthy();
  return row;
}

function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-stage-'));
}

// The `--finish` invocation contract, copied from tests/hooks/hookTelemetry.test.js:
// every UKIT_TEL_* is blanked first so an ambient value from the outer test
// runner can never stand in for the field under test.
function runFinish(root, env = {}) {
  return spawnSync('node', [TELEMETRY_MJS, '--finish'], {
    encoding: 'utf8',
    timeout: 20000,
    env: {
      ...process.env,
      UKIT_TEL_RC: '0',
      UKIT_TEL_HOOK: '',
      UKIT_TEL_SESSION_ID: '',
      UKIT_TEL_EVENT: '',
      UKIT_TEL_START_MS: '',
      UKIT_TEL_START_FILE: '',
      UKIT_INPUT_FILE: '',
      PROJECT_ROOT: root,
      ...env,
    },
  });
}

// A producer that opens the pipe and holds it: the runner's bounded read must
// resolve on its own deadline/EOF instead of waiting forever for the producer.
function runRunnerHeldStdin(args, { payload, holdMs, env = {} }) {
  return new Promise((resolve) => {
    const child = spawn('node', [RUNNER, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdin.on('error', () => { /* the runner may exit before we close the pipe */ });
    child.stdin.write(payload);
    setTimeout(() => { try { child.stdin.end(); } catch { /* already closed */ } }, holdMs);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

describe('chain rows carry the stdin-stage split (O3)', () => {
  it('happy: a chain row carries a finite stdinStageMs measured around the bounded read', () => {
    const { root, hooksDir } = tmpProject();
    const ok = writeScript(hooksDir, 'stage-ok.sh', 'echo staged');
    const payload = JSON.stringify({
      session_id: 'stage-1',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 'tu-stage-1',
    });
    const res = runRunner(['-', ok], payload);
    expect(res.status).toBe(0);

    const row = chainRowOf(readRows(root, 'stage-1'));
    expect(Number.isFinite(row.stdinStageMs)).toBe(true);
    expect(row.stdinStageMs).toBeGreaterThanOrEqual(0);
    expect(row.stdinStageMs).toBeLessThanOrEqual(row.elapsedMs);
    expect(typeof row.elapsedMs).toBe('number');
  });

  it('edge: stdinStageMs never exceeds the row elapsedMs on a held-open producer', async () => {
    const { root, hooksDir } = tmpProject();
    const fast = writeScript(hooksDir, 'stage-fast.sh', 'echo fast');
    const payload = JSON.stringify({
      session_id: 'stage-4',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
    });
    // The producer holds the pipe for 1.2s, so the stage window dwarfs the
    // chain's own execution — the raw read is far LONGER than the part after it.
    // The split is an attribution INSIDE the row's own wall time, so it is
    // clamped instead of being reported larger than the whole it belongs to.
    const res = await runRunnerHeldStdin(['-', fast], { payload, holdMs: 1200 });
    expect(res.status).toBe(0);

    const row = chainRowOf(readRows(root, 'stage-4'));
    expect(Number.isFinite(row.stdinStageMs)).toBe(true);
    expect(row.stdinStageMs).toBeGreaterThan(0);
    expect(row.stdinStageMs).toBeLessThanOrEqual(row.elapsedMs);
  }, 30000);

  it('edge: a chain that never reads stdin carries no stage field at all', () => {
    const { root, hooksDir } = tmpProject();
    const ok = writeScript(hooksDir, 'stage-inline.sh', 'echo inline');
    const payload = JSON.stringify({
      session_id: 'stage-3',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
    });
    const res = runRunner([payload, ok]);
    expect(res.status).toBe(0);

    const row = chainRowOf(readRows(root, 'stage-3'));
    // Absent, never a fabricated 0: nothing was read, so nothing was staged.
    expect(row.stdinStageMs).toBeUndefined();
    expect(row.stageMs).toBeUndefined();
  });
});

describe('direct-hook rows carry the stage split (O3)', () => {
  it('happy: stageMs is the arm marker → staged payload window when both ends exist', () => {
    const root = makeRoot();
    const payload = path.join(root, 'payload.json');
    fs.writeFileSync(
      payload,
      JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'stage-2', tool_name: 'Read' }),
    );
    const started = Date.now() - 5000;
    const staged = started + 3000;
    fs.utimesSync(payload, staged / 1000, staged / 1000);

    const finish = runFinish(root, {
      UKIT_TEL_HOOK: 'protect-files.sh',
      UKIT_TEL_SESSION_ID: 'stage-2',
      UKIT_TEL_EVENT: 'PreToolUse',
      UKIT_TEL_START_MS: String(started),
      UKIT_INPUT_FILE: payload,
    });
    expect(finish.status).toBe(0);
    expect(finish.stderr).toBe('');

    const rows = readRows(root, 'stage-2');
    expect(rows).toHaveLength(1);
    // Two disjoint windows off one start reference: staging runs from the arm
    // marker to the staged payload (≈3000ms), execution from the staged payload
    // to now (≈2000ms plus the marker-to-now remainder).
    expect(rows[0].stageMs).toBeGreaterThanOrEqual(2900);
    expect(rows[0].stageMs).toBeLessThan(4500);
    expect(rows[0].elapsedMs).toBeGreaterThanOrEqual(4000);
    expect(rows[0].stageMs).toBeLessThanOrEqual(rows[0].elapsedMs);
  });

  it('edge: rows with no stage markers stay null-safe (the key is absent, never 0)', () => {
    const root = makeRoot();
    const finish = runFinish(root, {
      UKIT_TEL_HOOK: 'auto-prune-bash.sh',
      UKIT_TEL_SESSION_ID: 'stage-5',
      UKIT_TEL_EVENT: 'SessionStart',
    });
    expect(finish.status).toBe(0);

    const rows = readRows(root, 'stage-5');
    expect(rows).toHaveLength(1);
    // Both halves of the split are unmeasurable here — the arm path staged no
    // payload, and the start falls back to nothing at all.
    expect(rows[0].stageMs).toBeUndefined();
    expect(rows[0].elapsedMs).toBeNull();
  });

  it('edge: a staged payload without an arm marker leaves stageMs unmeasured', () => {
    const root = makeRoot();
    const payload = path.join(root, 'payload.json');
    fs.writeFileSync(
      payload,
      JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'stage-6', tool_name: 'Read' }),
    );
    const staged = Date.now() - 7000;
    fs.utimesSync(payload, staged / 1000, staged / 1000);

    const finish = runFinish(root, { UKIT_TEL_HOOK: 'guard.sh', UKIT_INPUT_FILE: payload });
    expect(finish.status).toBe(0);

    const rows = readRows(root, 'stage-6');
    expect(rows).toHaveLength(1);
    // The payload mtime IS the fallback start here, so elapsedMs already begins
    // at staging end — reporting a stage would invent a window that never existed.
    expect(rows[0].stageMs).toBeUndefined();
    expect(rows[0].elapsedMs).toBeGreaterThanOrEqual(6000);
  });
});
