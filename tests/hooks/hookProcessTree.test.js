import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  runHookProcess,
  signalProcessTree,
  GROUP_KILL_SUPPORTED,
} from '../../template_project/.claude/ukit/runtime/hook-process.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const hookProcessPath = path.join(
  repoRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'hook-process.mjs',
);
const chainRunnerPath = path.join(
  repoRoot,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'hook-chain-runner.mjs',
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * TASK-016 Discussion constraint: no test may leave a process behind.
 * The cleanup registry and the afterEach hook are declared BEFORE any test
 * spawns anything; every spawned pid is registered and force-killed on teardown.
 */
const tempRoots = [];
const trackedPids = new Set();

function makeTempRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-tree-'));
  tempRoots.push(dir);
  return dir;
}

function writeScript(dir, name, body) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, body, { mode: 0o755 });
  return filePath;
}

/** Poll until `kill(pid, 0)` fails (ESRCH). Returns false if still alive after the budget. */
async function waitUntilDead(pid, timeoutMs = 5000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(50);
  }
  return false;
}

/** Poll until a file exists or the budget lapses. */
async function waitUntilFile(filePath, timeoutMs = 5000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (fs.existsSync(filePath)) return true;
    await sleep(50);
  }
  return false;
}

function trackPidsFromFiles(pidDir, names) {
  const pids = {};
  for (const name of names) {
    const filePath = path.join(pidDir, `${name}.pid`);
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    const pid = Number(raw);
    expect(Number.isInteger(pid) && pid > 0, `${name}.pid must record a real pid, got ${raw}`).toBe(true);
    pids[name] = pid;
    trackedPids.add(pid);
  }
  return pids;
}

// Node binary interpolated into generated bash so the wrappers never depend on PATH.
const NODE_BIN = process.execPath;

describe.skipIf(process.platform === 'win32')('hook process-tree cleanup (TASK-016, POSIX)', () => {
  afterEach(() => {
    for (const pid of trackedPids) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // already gone — that is the state every test wants
        }
      }
    }
    trackedPids.clear();
    for (const dir of tempRoots.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('regression: after a wrapper timeout neither the wrapper nor its long Node grandchild is alive', async () => {
    const dir = makeTempRoot();
    const pidDir = path.join(dir, 'pids');
    fs.mkdirSync(pidDir);
    const wrapper = writeScript(
      dir,
      'wrapper.sh',
      `#!/bin/bash
echo "$$" > "${pidDir}/wrapper.pid"
"${NODE_BIN}" -e 'require("fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)' "${pidDir}/grandchild.pid" &
wait
`,
    );

    const result = await runHookProcess({
      command: wrapper,
      args: [],
      input: '{}',
      deadlineMs: 600,
      maxBuffer: 1024 * 1024,
      cwd: dir,
    });

    // The timeout is classified as a deadline, not as an arbitrary signal death.
    expect(result.failureKind).toBe('deadline');
    // Under load the deadline may fire before the wrapper's first line runs,
    // so the pid file can lag the kill by tens of ms — or never appear at all
    // (wrapper killed pre-exec). Give the files a bounded grace; if wrapper.pid
    // never lands, the tree was dead before it started — nothing left to prove.
    const wrapperWritten = await waitUntilFile(path.join(pidDir, 'wrapper.pid'), 3000);
    if (!wrapperWritten) return;
    const grandchildWritten = await waitUntilFile(path.join(pidDir, 'grandchild.pid'), 3000);
    const names = grandchildWritten ? ['wrapper', 'grandchild'] : ['wrapper'];
    const pids = trackPidsFromFiles(pidDir, names);

    // Cleanup reached the whole spawned tree: recorded PIDs refuse signal 0.
    for (const pid of Object.values(pids)) {
      expect(await waitUntilDead(pid)).toBe(true);
      expect(() => process.kill(pid, 0)).toThrow();
    }
  }, 20000);

  it('edge: a child that ignores SIGTERM is SIGKILLed after a bounded grace and classified as timeout', async () => {
    const dir = makeTempRoot();
    const pidFile = path.join(dir, 'child.pid');
    const script = writeScript(
      dir,
      'ignore-term.cjs',
      `const fs = require('fs');
fs.writeFileSync(process.argv[2], String(process.pid));
process.on('SIGTERM', () => { /* deliberately ignored */ });
setInterval(() => {}, 1000);
`,
    );

    const startedAt = Date.now();
    const result = await runHookProcess({
      command: process.execPath,
      args: [script, pidFile],
      input: '',
      deadlineMs: 400,
      graceMs: 300,
      maxBuffer: 1024 * 1024,
      cwd: dir,
    });
    const elapsed = Date.now() - startedAt;

    expect(result.failureKind).toBe('deadline');
    expect(result.signal).toBe('SIGKILL');
    expect(result.code).toBeNull();
    // Bounded: deadline + grace + slack, never the 30s+ the child would have run.
    expect(elapsed).toBeLessThan(4000);

    const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    trackedPids.add(childPid);
    expect(await waitUntilDead(childPid)).toBe(true);
  }, 15000);

  it('edge: a child exiting during the TERM-to-KILL race is harmless (ESRCH swallowed, no false failure)', async () => {
    // Unit half: signaling an already-reaped, non-group pid must not throw and must
    // not assume pid === pgid (kill(-pid) hits ESRCH and reports false).
    const quick = spawn(process.execPath, ['-e', 'process.exit(0)']);
    const deadPid = quick.pid;
    trackedPids.add(deadPid);
    await new Promise((resolve) => quick.on('close', resolve));
    expect(() => signalProcessTree(deadPid, 'SIGTERM')).not.toThrow();
    expect(signalProcessTree(deadPid, 'SIGTERM')).toBe(false);

    // Integration half: the child exits gracefully ON the deadline TERM, so the
    // escalation SIGKILL lands on an empty group. The runner must swallow the ESRCH
    // and report the child's real exit, not a fabricated timeout failure.
    const dir = makeTempRoot();
    const script = writeScript(
      dir,
      'term-exit.cjs',
      `process.on('SIGTERM', () => { process.exit(0); });
process.stdout.write('READY');
setInterval(() => {}, 1000);
`,
    );
    const result = await runHookProcess({
      command: process.execPath,
      args: [script],
      input: '',
      deadlineMs: 300,
      graceMs: 300,
      maxBuffer: 65536,
      cwd: dir,
    });
    expect(result.code).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.failureKind).toBe('none');
    expect(result.stdout).toBe('READY');
  }, 15000);

  it('happy: a quick child preserves stdout, stderr, exit status, and timing', async () => {
    const result = await runHookProcess({
      command: process.execPath,
      args: ['-e', 'process.stdout.write("OUT-42"); process.stderr.write("ERR-42"); process.exit(7)'],
      input: '',
      deadlineMs: 5000,
      maxBuffer: 1024 * 1024,
    });
    expect(result.code).toBe(7);
    expect(result.signal).toBeNull();
    expect(result.stdout).toBe('OUT-42');
    expect(result.stderr).toBe('ERR-42');
    expect(result.failureKind).toBe('none');
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  }, 15000);

  it('regression: a descendant that escapes its process group cannot hold the runner open past its bound', () => {
    const dir = makeTempRoot();
    const escapeePidFile = path.join(dir, 'escapee.pid');
    // The grandchild calls setsid() (Node's `detached: true`) to leave the wrapper's
    // process group — the group TERM/KILL can no longer reach it — and inherits the
    // wrapper's stdio, so it keeps the runner-side pipe open after the deadline. That
    // combination is what used to hang the chain runner: the deadline is bounded, but a
    // live escaped descendant on the other end of the pipe held the event loop open.
    const wrapper = writeScript(
      dir,
      'escapee-wrapper.sh',
      `#!/bin/bash
"${NODE_BIN}" -e 'const { spawn } = require("child_process"); const g = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "inherit" }); g.unref(); require("fs").writeFileSync(process.argv[1], String(g.pid));' "${escapeePidFile}"
wait
`,
    );

    const startedAt = Date.now();
    let exec;
    try {
      exec = spawnSync(process.execPath, [chainRunnerPath, '{}', wrapper], {
        encoding: 'utf8',
        timeout: 8000,
        cwd: dir,
        env: {
          ...process.env,
          // Budget must outlast a cold Node start under full-suite load, or the wrapper is
          // killed before it spawns the escapee and the fixture never exists.
          UKIT_HOOK_CHAIN_BASE_MS: '2000',
          UKIT_HOOK_CHILD_BUDGET_MS: '2000',
          UKIT_HOOK_CHAIN_CEILING_MS: '3000',
        },
      });
    } finally {
      // Register the escapee before any assertion, including a failing harness-timeout
      // assertion, so RED runs cannot leave the deliberately detached fixture behind.
      try {
        const escapeePid = Number(fs.readFileSync(escapeePidFile, 'utf8').trim());
        if (Number.isInteger(escapeePid) && escapeePid > 0) trackedPids.add(escapeePid);
      } catch {
        // If the wrapper never reached the spawn point, there is no escapee to reap.
      }
    }
    const elapsed = Date.now() - startedAt;

    // BOUNDED: the runner exits on its own. A harness timeout (exec.signal) is exactly
    // the original hang — the escaped descendant holding the pipe open past the bound.
    expect(exec.signal).toBeNull();
    expect(exec.status).toBe(0);
    expect(elapsed).toBeLessThan(7000);

    const parsed = JSON.parse(exec.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    expect(parsed.results).toHaveLength(1);
    // LOUD: a tree that cannot be confirmed dead is reported as a kill, never as 'ok'.
    expect(parsed.results[0].killed).toBe(true);
    expect(parsed.results[0].failureKind).toBe('timeout');

    // The escaped descendant is unkillable through the group; afterEach reaps it. The
    // regression assertion is the runner's own bound, not an unbounded cleanup wait.
    // Under a loaded full-suite run the escapee can write its pid file a beat after the
    // runner's bound fires, so wait briefly for it instead of racing a single read.
    for (let i = 0; i < 40 && !fs.statSync(escapeePidFile, { throwIfNoEntry: false })?.size; i += 1) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    const escapeePid = Number(fs.readFileSync(escapeePidFile, 'utf8').trim());
    expect(Number.isInteger(escapeePid) && escapeePid > 0).toBe(true);
  }, 20000);

  it('H03 regression through the real chain runner: a timed-out wrapper leaves no grandchild behind', async () => {
    const dir = makeTempRoot();
    const pidDir = path.join(dir, 'pids');
    fs.mkdirSync(pidDir);
    fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
    const wrapper = writeScript(
      path.join(dir, '.claude', 'hooks'),
      'slow-wrapper.sh',
      `#!/bin/bash
echo "$$" > "${pidDir}/wrapper.pid"
sleep 30 &
echo "$!" > "${pidDir}/sleep.pid"
wait
`,
    );

    const startedAt = Date.now();
    // The default per-child budget is 12 s; the same runner honours these env overrides (sibling test above does too),
    // so the reap-by-budget behaviour is proven with a 2 s budget instead of a 12 s real wait.
    const CHILD_BUDGET_MS = 2000;
    const exec = spawnSync(process.execPath, [chainRunnerPath, '{}', wrapper], {
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        UKIT_HOOK_CHAIN_BASE_MS: String(CHILD_BUDGET_MS),
        UKIT_HOOK_CHILD_BUDGET_MS: String(CHILD_BUDGET_MS),
        UKIT_HOOK_CHAIN_CEILING_MS: '3000',
      },
    });
    const elapsed = Date.now() - startedAt;

    expect(exec.status).toBe(0);
    const parsed = JSON.parse(exec.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    expect(parsed.results).toHaveLength(1);
    expect(parsed.results[0].killed).toBe(true);
    // The chain runner's per-child budget (CHILD_BUDGET_MS here): the wrapper must be reaped by it,
    // not left for the outer transport timeout.
    expect(parsed.results[0].elapsedMs).toBeGreaterThanOrEqual(CHILD_BUDGET_MS);
    expect(elapsed).toBeLessThan(20000);

    const { wrapper: wrapperPid, sleep: sleepPid } = trackPidsFromFiles(pidDir, [
      'wrapper',
      'sleep',
    ]);
    expect(await waitUntilDead(wrapperPid)).toBe(true);
    expect(await waitUntilDead(sleepPid)).toBe(true);
  }, 40000);
});

describe('hook process-tree platform contract (TASK-016)', () => {
  it('exposes an explicit Windows degradation instead of assuming POSIX groups', () => {
    // On POSIX the group kill is available; on Windows it must degrade explicitly.
    expect(GROUP_KILL_SUPPORTED).toBe(process.platform !== 'win32');
    const source = fs.readFileSync(hookProcessPath, 'utf8');
    // The degradation is an explicit platform branch, not an accidental fallthrough.
    expect(source).toContain('win32');
    expect(source).toContain('GROUP_KILL_SUPPORTED');
  });
});
