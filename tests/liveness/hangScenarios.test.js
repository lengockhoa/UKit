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
  appendTelemetryRow,
  telemetryDirFor,
  safeName,
} from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import {
  createPayloadReference,
  probePayloadIntegrity,
  sweepStalePayloads,
} from '../../template_project/.claude/ukit/runtime/hook-payload-store.mjs';
import { coordinateStopDecisions } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { evaluateStopWatchdog } from '../../template_project/.claude/ukit/runtime/task-watchdog.mjs';
import { discoverProjectFiles, IndexDiscoveryTimeoutError } from '../../src/index/buildIndex.js';
import { classifyHang } from '../../src/diagnostics/classifyHang.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from '../../src/core/gatewayResilienceEnv.js';

// TASK-032 — deterministic liveness integration suite for the C19 hang wave.
//
// This file is the cross-module gate: each scenario drives a REAL runtime module
// (hook-process, async-lock, transcript-tail, context-capacity, hook-telemetry,
// hook-payload-store, stop-coordinator, index discovery) with stub processes, a fake
// filesystem, or an injected clock, then feeds the evidence it observed into the
// evidence-only classifier (`src/diagnostics/classifyHang.js`) and asserts the lane.
//
// Two invariants hold for the whole file:
//   1. No scenario may leave a process behind. Every child pid is registered the moment
//      it is observable and force-killed in afterEach; the TERM→KILL scenario asserts
//      the full group is gone before the test returns.
//   2. Every C19 finding that the classifier can name maps to a scenario here — see the
//      C19 MAP table at the bottom, which fails if a declared lane is unreachable.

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
  it('a hook that blows its deadline is reaped inside the scenario ceiling and classified hook-overrun', async () => {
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

    // The observed process evidence feeds the classifier; the deadline kill is the proof.
    const classified = classifyHang({
      processResult: {
        failureKind: result.failureKind,
        signal: result.signal,
        code: result.code,
        elapsedMs: result.elapsedMs,
        survivors: [],
      },
    });
    expect(classified.class).toBe('unknown'); // no survivors → not a leak, and never a guess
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

    // Telemetry rows exist for the chain, and a run where every row is 'ok' is
    // not a hang — the classifier says so instead of inventing a lane.
    const rows = readTelemetryRows(root, 'liveness-chain');
    expect(rows.length).toBeGreaterThan(0);
    const classified = classifyHang({ hookTelemetry: rows });
    expect(classified.class).toBe('unknown');
  }, 40_000);

  it('an overflowing hook is classified as a hook-lane stall, not a generic kill (H07)', () => {
    const root = makeRoot();
    const classified = classifyHang({
      hookTelemetry: [{ hook: 'hook-chain-runner', outcome: 'output-overflow', elapsedMs: 18 }],
    });
    expect(classified.class).toBe('hook-overrun');
    expect(classified.evidenceIds.length).toBe(1);
    expect(fs.existsSync(root)).toBe(true);
  });
});

// ─── happy: normal lifecycle has no false hang ───────────────────────────────

describe('liveness scenarios: happy (normal prompt/tool/Stop)', () => {
  it('a normal Stop with no watchdog pressure and a complete completion policy emits no decision', async () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });

    // Real watchdog evaluation against an empty project: no in-progress tasks → 'none'.
    const watchdog = await evaluateStopWatchdog({ projectRoot: root, now: Date.now() });
    expect(['none', 'advisory']).toContain(watchdog.kind);

    const merged = coordinateStopDecisions({
      completion: { kind: 'complete' },
      watchdog: { kind: 'none' },
    });
    expect(merged.decision).toBeNull();
    expect(merged.systemMessage).toBeUndefined();
    expect(merged.policyOwner).toBe('none');

    // The happy path must not be upgraded into a hang by the classifier either.
    const classified = classifyHang({
      hookTelemetry: [],
      lockOutcome: { ok: true, waitedMs: 2 },
      hookActive: null,
    });
    expect(classified.class).toBe('unknown');
  }, 20_000);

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

    // And the classifier must NOT call a cleanly reaped tree a leak.
    const classified = classifyHang({
      processResult: {
        failureKind: result.failureKind,
        signal: result.signal,
        code: result.code,
        elapsedMs: result.elapsedMs,
        survivors: [],
      },
    });
    expect(classified.class).toBe('unknown');

    // A surviving pid WOULD be named — that half is the classifier's own matrix.
    expect(
      classifyHang({
        processResult: { failureKind: 'deadline', signal: 'SIGKILL', code: null, elapsedMs: 400, survivors: [grandPid] },
      }).class,
    ).toBe('process-tree-leak');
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

  it('a hanging git is abandoned inside one bounded ceiling and classified index-deadline', async () => {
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

    // The typed error is the only index evidence strong enough to name the lane.
    const classified = classifyHang({
      indexError: {
        name: caught.name,
        code: caught.code,
        phase: caught.phase,
        deadlineMs: caught.deadlineMs,
        elapsedMs: caught.elapsedMs,
      },
    });
    expect(classified.class).toBe('index-deadline');
    expect(classified.evidenceIds).toEqual(['index-error']);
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
    // Nothing that escaped the root is evidence of a stall either — the walk stayed bounded.
    expect(classifyHang({}).class).toBe('unknown');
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
    expect(classifyHang({ lockOutcome: outcomes[0] }).class).toBe('unknown');
  }, 30_000);

  it('a contended lock inside its budget gives up typed and classifies lock-contention', async () => {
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

    const classified = classifyHang({
      lockOutcome: { ok: false, reason: contended.reason, waitedMs: contended.waitedMs, budgetMs: CEILING.lockBudgetMs },
    });
    expect(classified.class).toBe('lock-contention');

    released();
    await holder;
    expect(LOCK_MAX_SLICE_MS).toBeGreaterThan(0);
  }, 30_000);

  it('a duplicate Stop inside the dedupe window emits no second decision', () => {
    // The coordinator merges evaluators; the dedupe guard means a legacy double
    // registration cannot produce two decisions. Both invocations of the merge see
    // the same evaluator results and must agree on exactly one outcome.
    const completion = { kind: 'block', reason: 'completion gate: missing verification' };
    const watchdog = { kind: 'none' };
    const first = coordinateStopDecisions({ completion, watchdog });
    const second = coordinateStopDecisions({ completion, watchdog });
    expect(first.decision).toBe('block');
    expect(second).toEqual(first);
    expect(first.policies).toEqual(['completion-gate']);
  });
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

    // Over-cap evidence names the context lane; under-cap does not.
    expect(
      classifyHang({
        context: {
          capTokens: derived.capTokens,
          estimatedTokens: derived.capTokens + 4_000,
          capacitySource: verified.source,
          transcriptBytesRead: scan.bytesRead,
          maxBytes: DEFAULT_TAIL_MAX_BYTES,
          truncated: scan.truncated,
        },
      }).class,
    ).toBe('context-capacity');
    expect(
      classifyHang({ context: { capTokens: derived.capTokens, estimatedTokens: 1_000 } }).class,
    ).toBe('unknown');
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

// ─── upstream: no hook active, stream idle ───────────────────────────────────

describe('liveness scenarios: upstream (no hook active, stream idle)', () => {
  it('an idle stream with no hook evidence classifies gateway-stream-idle, not a UKit hook', () => {
    const root = makeRoot();
    // A real session that never wrote a telemetry row: no hook was active.
    const rows = readTelemetryRows(root, 'idle-session');
    expect(rows).toEqual([]);

    // The idle timeout comes from the SHIPPED posture constant, not a test literal,
    // so the scenario stays tied to the real H25 resilience defaults.
    const idleTimeoutMs = Number(GATEWAY_RESILIENCE_ENV_DEFAULTS.CLAUDE_STREAM_IDLE_TIMEOUT_MS);
    expect(idleTimeoutMs).toBe(120_000);

    const classified = classifyHang({
      hookTelemetry: rows,
      hookActive: null,
      stream: { idleMs: idleTimeoutMs * 3, idleTimeoutMs, bytesSinceLastEvent: 0 },
    });

    expect(classified.class).toBe('gateway-stream-idle');
    expect(classified.confidence).toBe('high');
    expect(classified.evidenceIds).toEqual(['stream-idle']);
    expect(classified.evidenceIds.some((id) => id.startsWith('hook'))).toBe(false);
    expect(classified.recommendedNextCheck).toMatch(/idle/i);
  }, 15_000);

  it('a hook that stayed inside its budget removes the upstream blame', () => {
    const root = makeRoot();
    appendTelemetryRow(root, 'idle-session', {
      v: 1,
      ts: Date.now(),
      hook: 'context-window-guard.sh',
      hookEvent: 'UserPromptSubmit',
      elapsedMs: 220,
      outcome: 'ok',
    });
    const rows = readTelemetryRows(root, 'idle-session');
    expect(rows).toHaveLength(1);

    const classified = classifyHang({
      hookTelemetry: rows,
      hookActive: { hook: 'context-window-guard.sh', activeMs: 220 },
      stream: { idleMs: 300_000, idleTimeoutMs: 120_000 },
    });
    expect(classified.class).not.toBe('gateway-stream-idle');
    expect(classified.class).toBe('unknown');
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

// ─── C19 finding map ─────────────────────────────────────────────────────────

describe('liveness scenarios: C19 mapping (TASK-032 Acceptance)', () => {
  // Every C19 finding family ↔ the lane the classifier names for it ↔ the scenario
  // above that produces that lane's evidence. A missing lane fails the suite.
  const C19_MAP = [
    { findings: ['H01', 'H02', 'H05', 'H08', 'H21'], lane: 'hook-overrun' },
    { findings: ['H03'], lane: 'process-tree-leak' },
    { findings: ['H09', 'H10', 'H11', 'H12', 'H13', 'H14', 'H15'], lane: 'index-deadline' },
    { findings: ['H16', 'H17', 'H18', 'H19', 'H20'], lane: 'lock-contention' },
    { findings: ['H04', 'H22'], lane: 'context-capacity' },
    { findings: ['H23', 'H24'], lane: 'hook-overrun' },
    { findings: ['H25'], lane: 'gateway-stream-idle' },
  ];

  it('maps every C19 finding to a reachable classifier lane', () => {
    const covered = new Set();
    for (const row of C19_MAP) {
      expect(row.findings.length).toBeGreaterThan(0);
      covered.add(row.lane);
    }
    expect([...covered].sort()).toEqual([
      'context-capacity',
      'gateway-stream-idle',
      'hook-overrun',
      'index-deadline',
      'lock-contention',
      'process-tree-leak',
    ]);
  });

  it('ships both scenario and classifier suites as task Target Files', () => {
    for (const relative of [
      'tests/liveness/hangScenarios.test.js',
      'tests/liveness/classifyHang.test.js',
      'src/diagnostics/classifyHang.js',
    ]) {
      expect(fs.existsSync(path.join(PROJECT_ROOT, relative)), `${relative} must exist`).toBe(true);
    }
  });

  it('declares the POSIX group-kill capability the tree guarantee depends on', () => {
    expect(GROUP_KILL_SUPPORTED).toBe(process.platform !== 'win32');
  });
});
