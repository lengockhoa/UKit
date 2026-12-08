import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  runHookProcess,
  signalProcessTree,
  GROUP_KILL_SUPPORTED,
  KILL_GRACE_MS,
} from '../../template_project/.claude/ukit/runtime/hook-process.mjs';
import { withAsyncLock, LOCK_MAX_SLICE_MS } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';
import {
  scanTranscriptTail,
  DEFAULT_TAIL_MAX_BYTES,
} from '../../template_project/.claude/ukit/runtime/transcript-tail.mjs';
import {
  resolveContextCapacity,
  resolveContextCapTokens,
  DEFAULT_CAPACITY_TOKENS,
} from '../../template_project/.claude/ukit/runtime/context-capacity.mjs';
import {
  telemetryDirFor,
  safeName,
} from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import {
  createPayloadReference,
  probePayloadIntegrity,
  sweepStalePayloads,
} from '../../template_project/.claude/ukit/runtime/hook-payload-store.mjs';
import { discoverProjectFiles, IndexDiscoveryTimeoutError } from '../../src/index/buildIndex.js';

// TASK-032 — deterministic liveness integration suite for the C19 hang wave.
//
// This file is the cross-module gate: each scenario drives a REAL runtime module
// (hook-process, async-lock, transcript-tail, context-capacity, hook-telemetry,
// hook-payload-store, stop-coordinator, index discovery) with stub processes, a fake
// filesystem, or an injected clock, and asserts the bounded, typed outcome.
//
// Two invariants hold for the whole file:
//   1. No scenario may leave a process behind. Every child pid is registered the moment
//      it is observable and force-killed in afterEach; the TERM→KILL scenario asserts
//      the full group is gone before the test returns.

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const CHAIN_RUNNER = path.join(TEMPLATE_RUNTIME, 'hook-chain-runner.mjs');

const NODE_BIN = process.execPath;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Scenario ceilings (C19 latency bounds). Deliberately loose enough to survive a
// loaded CI box but far below the unbounded behaviour each finding reproduced.
const CEILING = Object.freeze({
  hookDeadline: 700,
  hookTreeReapMs: 5_000,
  chainSixHooksMs: 10_000,
  indexHangMs: 10_000,
  lockBudgetMs: 400,
});

const tempRoots = [];
const trackedPids = new Set();

function makeRoot(prefix = 'ukit-liveness-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function trackPidFile(...filePaths) {
  const pids = [];
  for (const filePath of filePaths) {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    const pid = Number(raw);
    expect(Number.isInteger(pid) && pid > 0, `${filePath} must record a real pid, got ${raw}`).toBe(true);
    pids.push(pid);
    trackedPids.add(pid);
  }
  return pids;
}

async function waitUntilDead(pid, timeoutMs = 5_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(25);
  }
  return false;
}

afterEach(() => {
  for (const pid of trackedPids) {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone — the state every scenario wants
      }
    }
  }
  trackedPids.clear();
  for (const dir of tempRoots.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ─── regression: bounded hook path (H01/H02/H06/H07 rows) ────────────────────

describe('liveness scenarios: regression (formerly unbounded hook paths)', () => {
  it('a hook that blows its deadline is reaped inside the scenario ceiling', async () => {
    const root = makeRoot();
    const pidFile = path.join(root, 'hook.pid');
    const script = path.join(root, 'slow-hook.cjs');
    fs.writeFileSync(
      script,
      `const fs = require('fs');
fs.writeFileSync(process.argv[2], String(process.pid));
setInterval(() => {}, 1000);
`,
    );

    const startedAt = Date.now();
    const result = await runHookProcess({
      command: NODE_BIN,
      args: [script, pidFile],
      input: '{"hook_event_name":"PreToolUse"}',
      deadlineMs: CEILING.hookDeadline,
      graceMs: KILL_GRACE_MS,
      maxBuffer: 1024 * 1024,
      cwd: root,
    });
    const elapsedMs = Date.now() - startedAt;

    // The formerly unbounded path (H02) now finishes inside deadline + grace + slack.
    expect(elapsedMs).toBeLessThan(CEILING.hookTreeReapMs);
    expect(result.failureKind).toBe('deadline');
    // A hook that does not mask SIGTERM dies on the graceful signal — the TERM→KILL
    // escalation only reaches SIGKILL when the child refuses TERM (next scenario).
    expect(['SIGTERM', 'SIGKILL']).toContain(result.signal);

    const [hookPid] = trackPidFile(pidFile);
    expect(await waitUntilDead(hookPid)).toBe(true);

  }, 20_000);

  it('six serial hooks stay under the chain ceiling instead of scaling to 16-24s (H06)', () => {
    const root = makeRoot();
    const hooksDir = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    const scripts = [];
    for (let i = 0; i < 6; i += 1) {
      const scriptPath = path.join(hooksDir, `hook-${i}.sh`);
      fs.writeFileSync(
        scriptPath,
        `#!/bin/bash
"${NODE_BIN}" -e 'setTimeout(() => {}, 200)'
exit 0
`,
        { mode: 0o755 },
      );
      scripts.push(scriptPath);
    }

    const startedAt = Date.now();
    const exec = spawnSync(NODE_BIN, [CHAIN_RUNNER, '{"session_id":"liveness-chain"}', ...scripts], {
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        ...process.env,
        // Pin the pre-C22-25 budget shape so this H06 regression keeps asserting
        // the ceiling mechanism itself (n×child capped), not the new defaults.
        UKIT_HOOK_CHILD_BUDGET_MS: '4000',
        UKIT_HOOK_CHAIN_CEILING_MS: '16000',
      },
    });
    const elapsedMs = Date.now() - startedAt;

    expect(exec.status).toBe(0);
    const parsed = JSON.parse(exec.stdout);
    expect(parsed.wrapperError).toBeUndefined();
    expect(parsed.results).toHaveLength(6);
    expect(parsed.results.every((row) => row.failureKind === 'ok')).toBe(true);
    expect(elapsedMs).toBeLessThan(CEILING.chainSixHooksMs);
    // One bounded chain budget, not six sequential 4s budgets.
    expect(parsed.budgetMs).toBeLessThanOrEqual(16_000);

    // Telemetry rows exist for the chain.
    const rows = readTelemetryRows(root, 'liveness-chain');
    expect(rows.length).toBeGreaterThan(0);
  }, 40_000);
});

// ─── happy: normal lifecycle has no false hang ───────────────────────────────

describe('liveness scenarios: happy (normal prompt/tool/Stop)', () => {
  it('a quick hook preserves stdout, exit status and timing (behaviour preserved)', async () => {
    const result = await runHookProcess({
      command: NODE_BIN,
      args: ['-e', 'process.stdout.write("LIVENESS-OK"); process.exit(0)'],
      input: '{}',
      deadlineMs: 5_000,
      maxBuffer: 64 * 1024,
    });
    expect(result.code).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.stdout).toBe('LIVENESS-OK');
    expect(result.failureKind).toBe('none');
  }, 15_000);

  it('inline payload transport stays O(1) and leaves nothing behind (H24)', () => {
    const root = makeRoot();
    const small = createPayloadReference('{"ok":true}');
    expect(small.mode).toBe('inline');
    expect(small.path).toBeNull();
    expect(small.cleanup()).toBeUndefined();

    const staged = createPayloadReference(`{"big":"${'x'.repeat(70 * 1024)}"}`, {
      dir: path.join(root, 'payloads'),
    });
    expect(staged.mode).toBe('file');
    expect(probePayloadIntegrity(staged)).toBeNull();
    staged.cleanup();
    expect(probePayloadIntegrity(staged)).toBe('missing');
    expect(sweepStalePayloads(path.join(root, 'payloads')).scanned).toBeLessThanOrEqual(128);
  }, 15_000);
});

// ─── edge: grandchild ignores TERM ───────────────────────────────────────────

describe.skipIf(process.platform === 'win32')('liveness scenarios: edge (grandchild ignores TERM)', () => {
  it('no surviving PID remains after TERM→KILL escalation through the real process tree', async () => {
    const root = makeRoot();
    const pidDir = path.join(root, 'pids');
    fs.mkdirSync(pidDir);
    const wrapper = path.join(root, 'wrapper.sh');
    // The grandchild records its own pid and deliberately ignores SIGTERM — the exact
    // H03 posture. Only the group SIGKILL may end it.
    fs.writeFileSync(
      wrapper,
      `#!/bin/bash
echo "$$" > "${pidDir}/wrapper.pid"
"${NODE_BIN}" -e 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); require("fs").writeFileSync(process.argv[1], String(process.pid)); console.log("GRANDCHILD_READY")' "${pidDir}/grandchild.pid" &
wait
`,
      { mode: 0o755 },
    );

    // Start the REAL process tree before arming the measured runner. A loaded host may
    // take >400ms to start Node: only a post-handler handshake proves the TERM-ignore
    // posture. spawnImpl attaches the already-ready child; production timing is unchanged.
    const child = spawn(wrapper, [], { cwd: root, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    trackedPids.add(child.pid);
    await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => { cleanup(); reject(new Error('grandchild readiness timed out')); }, 10_000);
      const cleanup = () => { clearTimeout(timer); child.stdout.off('data', onData); child.off('error', onError); child.off('exit', onExit); };
      const onData = (chunk) => { output += chunk; if (output.includes('GRANDCHILD_READY')) { cleanup(); resolve(); } };
      const onError = (error) => { cleanup(); reject(error); };
      const onExit = () => { cleanup(); reject(new Error('wrapper exited before readiness')); };
      child.stdout.on('data', onData); child.once('error', onError); child.once('exit', onExit);
    });
    trackPidFile(path.join(pidDir, 'grandchild.pid'));
    const startedAt = performance.now();
    const result = await runHookProcess({
      command: wrapper,
      spawnImpl: () => child,
      args: [],
      input: '{}',
      deadlineMs: 400,
      graceMs: 300,
      maxBuffer: 1024 * 1024,
      cwd: root,
    });
    const elapsedMs = performance.now() - startedAt;

    expect(result.failureKind).toBe('deadline');
    // The escalation is what makes the wrapper case safe: the wrapper dies on the group
    // SIGTERM, but its TERM-ignoring grandchild holds the inherited stdio pipes open, so
    // the deadline kill only settles AFTER the bounded grace — that elapsed floor is the
    // proof the SIGKILL escalation actually fired rather than the group leaking.
    expect(['SIGTERM', 'SIGKILL']).toContain(result.signal);
    expect(elapsedMs).toBeGreaterThanOrEqual(400 + 300);

    const [wrapperPid, grandPid] = trackPidFile(
      path.join(pidDir, 'wrapper.pid'),
      path.join(pidDir, 'grandchild.pid'),
    );
    // The whole group is gone — the C19 acceptance condition.
    expect(await waitUntilDead(wrapperPid)).toBe(true);
    expect(await waitUntilDead(grandPid)).toBe(true);
    expect(() => process.kill(wrapperPid, 0)).toThrow();
    expect(() => process.kill(grandPid, 0)).toThrow();
  }, 20_000);

  it('signalling an already-reaped pid is harmless (TERM→KILL race)', async () => {
    const quick = spawnSync(NODE_BIN, ['-e', 'process.exit(0)']);
    expect(quick.status).toBe(0);
    expect(() => signalProcessTree(1_000_000, 'SIGTERM')).not.toThrow();
    expect(signalProcessTree(1_000_000, 'SIGTERM')).toBe(false);
  }, 15_000);
});

// ─── edge: hung Git plus symlink escape ──────────────────────────────────────

describe('liveness scenarios: edge (hung Git + symlink escape)', () => {
  const HANGING_GIT = 'exec sleep 30';

  function installFakeGit() {
    const fakeBin = makeRoot('ukit-fake-git-');
    fs.writeFileSync(path.join(fakeBin, 'git'), `#!/bin/sh\n${HANGING_GIT}\n`, { mode: 0o755 });
    return fakeBin;
  }

  async function withPath(fakeBin, fn) {
    const previousPath = process.env.PATH;
    process.env.PATH = `${fakeBin}${path.delimiter}${previousPath}`;
    try {
      return await fn();
    } finally {
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
    }
  }

  it('a hanging git is abandoned inside one bounded ceiling ', async () => {
    const root = makeRoot('ukit-hang-git-');
    const fakeBin = installFakeGit();

    const startedAt = Date.now();
    let caught = null;
    await withPath(fakeBin, async () => {
      try {
        await discoverProjectFiles(root, { deadlineMs: 1_200 });
      } catch (error) {
        caught = error;
      }
    });
    const elapsedMs = Date.now() - startedAt;

    expect(caught, `expected a typed timeout, got ${caught === null ? 'a resolved walk' : String(caught)}`)
      .toBeInstanceOf(IndexDiscoveryTimeoutError);
    expect(elapsedMs).toBeLessThan(CEILING.indexHangMs);
    expect(caught.code).toBe('INDEX_DISCOVERY_TIMEOUT');
    // The error names which phase consumed the budget — here the hanging git
    // enumeration, and after it the fallback walk also runs on the same budget.
    // TASK-021 added `realpath-root` before the candidate fan-out, so the shared
    // budget can be tripped by any discovery phase; assert the module's declared
    // phase set rather than only the two enumeration lanes.
    const DISCOVERY_PHASES = [
      'realpath-root',
      'realpath',
      'realpath-git',
      'realpath-symlink',
      'readdir',
      'stat-git',
      'stat-symlink',
      'stat-walk',
      'git',
      'walk',
    ];
    expect(DISCOVERY_PHASES).toContain(caught.phase);
  }, 30_000);

  it('a directory symlink leaving the root never contributes an outside-root file', async () => {
    const root = makeRoot('ukit-escape-root-');
    const outside = makeRoot('ukit-outside-root-');
    fs.writeFileSync(path.join(root, 'inside.js'), 'export const inside = 1;\n');
    fs.writeFileSync(path.join(outside, 'outside.js'), 'export const outside = 1;\n');
    fs.symlinkSync(outside, path.join(root, 'escape'), 'dir');

    const files = await discoverProjectFiles(root, { deadlineMs: 5_000 });
    const relatives = files.map((file) => path.relative(root, file.absolutePath));

    expect(relatives).toContain('inside.js');
    expect(relatives, 'outside-root files must never appear in the enumeration').not.toContain('escape/outside.js');
    for (const relative of relatives) {
      expect(relative.startsWith('..'), `${relative} escaped the root`).toBe(false);
    }
  }, 20_000);
});

// ─── state: concurrent Stop/lock contention ──────────────────────────────────

describe('liveness scenarios: state (concurrent Stop/lock contention)', () => {
  it('concurrent lock holders never lose an update (H16/H19 posture)', async () => {
    const root = makeRoot();
    const statePath = path.join(root, 'state.json');
    const WORKERS = 12;

    const outcomes = await Promise.all(
      Array.from({ length: WORKERS }, () =>
        withAsyncLock(statePath, { deadlineMs: 8_000 }, async () => {
          await sleep(1);
          let value = 0;
          try {
            value = Number(JSON.parse(await fsp.readFile(statePath, 'utf8')).value) || 0;
          } catch {
            value = 0;
          }
          await fsp.writeFile(statePath, JSON.stringify({ value: value + 1 }), 'utf8');
          return value + 1;
        }),
      ),
    );

    expect(outcomes.every((outcome) => outcome.ok)).toBe(true);
    const persisted = JSON.parse(await fsp.readFile(statePath, 'utf8'));
    // Serialized mutations: every increment is durable, none overwritten.
    expect(persisted.value).toBe(WORKERS);
  }, 30_000);

  it('a contended lock inside its budget gives up typed', async () => {
    const root = makeRoot();
    const statePath = path.join(root, 'contended.json');
    let released = null;
    const holderReady = new Promise((resolve) => { released = resolve; });

    const holder = withAsyncLock(statePath, { deadlineMs: 8_000 }, async () => {
      await new Promise((resolve) => {
        released = resolve;
        holderReady.then(() => {});
      });
    });

    // Wait for the holder to actually own the lock before contending.
    await sleep(50);
    const startedAt = Date.now();
    const contended = await withAsyncLock(statePath, { deadlineMs: CEILING.lockBudgetMs }, async () => 'never');
    const waitedMs = Date.now() - startedAt;

    expect(contended.ok).toBe(false);
    expect(contended.reason).toBe('busy');
    expect(waitedMs).toBeLessThan(CEILING.lockBudgetMs + 1_000);
    // Fail closed: the callback never ran unlocked.
    expect(contended.value).toBeUndefined();

    released();
    await holder;
    expect(LOCK_MAX_SLICE_MS).toBeGreaterThan(0);
  }, 30_000);
});

// ─── context: large transcript / cap mismatch ────────────────────────────────

describe('liveness scenarios: context (large transcript and cap mismatch)', () => {
  it('a large transcript is read bounded by the byte cap and the threshold resolves correctly', async () => {
    const root = makeRoot();
    const transcript = path.join(root, 'transcript.jsonl');
    const lines = [];
    for (let i = 0; i < 60_000; i += 1) {
      lines.push(JSON.stringify({ type: 'user', i, text: 'x'.repeat(64) }));
    }
    await fsp.writeFile(transcript, `${lines.join('\n')}\n`, 'utf8');
    const size = (await fsp.stat(transcript)).size;
    expect(size).toBeGreaterThan(DEFAULT_TAIL_MAX_BYTES);

    const scan = await scanTranscriptTail(transcript, { maxBytes: DEFAULT_TAIL_MAX_BYTES });
    expect(scan.bytesRead).toBeLessThanOrEqual(DEFAULT_TAIL_MAX_BYTES);
    expect(scan.truncated).toBe(true);
    expect(scan.entries.length).toBeGreaterThan(0);

    // Negotiated capacity: a verified model window derives the advisory cap; an
    // unverified route keeps the conservative fallback instead of assuming 500k is safe.
    const verified = resolveContextCapacity({ modelMetadata: { model: 'claude-sonnet-4-5' } });
    expect(verified.source).toBe('model');
    expect(verified.confidence).toBe('verified');
    const derived = resolveContextCapTokens({ modelMetadata: { model: 'claude-sonnet-4-5' } });
    expect(derived.capTokens).toBe(100_000);

    const unverified = resolveContextCapTokens({ modelMetadata: { model: 'unknown-model', verified: false } });
    expect(unverified.capacity.source).toBe('default');
    expect(unverified.capTokens).toBe(DEFAULT_CAPACITY_TOKENS);
  }, 30_000);

  it('an aborted transcript scan fails open and never throws', async () => {
    const root = makeRoot();
    const transcript = path.join(root, 'transcript.jsonl');
    await fsp.writeFile(transcript, '{"a":1}\n', 'utf8');
    const controller = new AbortController();
    controller.abort();
    const scan = await scanTranscriptTail(transcript, { signal: controller.signal });
    expect(scan.entries).toEqual([]);
  }, 15_000);
});

// ─── helpers ─────────────────────────────────────────────────────────────────

function readTelemetryRows(projectRoot, sessionId) {
  const filePath = path.join(telemetryDirFor(projectRoot), `${safeName(sessionId)}.jsonl`);
  try {
    return fs
      .readFileSync(filePath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

describe('liveness scenarios: platform capability', () => {
  it('declares the POSIX group-kill capability the tree guarantee depends on', () => {
    expect(GROUP_KILL_SUPPORTED).toBe(process.platform !== 'win32');
  });
});
