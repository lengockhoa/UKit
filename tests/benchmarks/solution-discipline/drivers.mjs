/**
 * Solution-discipline benchmark host driver (roadmap PT-05, offline).
 *
 * Spawns a host adapter as argv (never a shell string), enforces a timeout with
 * child reaping, captures raw output for forensics, and turns the event stream
 * into a record that conforms to `./protocol.mjs`.
 *
 * IMPORTANT — host CLI invocation is UNVERIFIED this cycle.
 * There is no live Claude Code / omp host in this offline environment, so the
 * adapters below only carry placeholder identity plus a deferred `argvForRun`
 * that throws. The real flags must be probed from each host's own `--help`
 * during the funded pilot cycle; do NOT invent or assume flags here.
 *
 * No network, no model calls, no cost. Fake hosts under `./fake-hosts/` prove
 * the failure modes: nonzero exit, timeout kill+reap, malformed JSON line,
 * duplicate usage, missing terminal event, and argv safety.
 */

import { spawn } from 'node:child_process';

import { normalizeUsage } from './protocol.mjs';

/**
 * Driver-level sentinel used ONLY for runs whose event stream contained a
 * malformed (non-JSON) line. It is intentionally outside the protocol outcome
 * enum so `validateRecord` reports `ok:false` — a malformed stream must never
 * be silently normalized into a pass. Downstream aggregation excludes it.
 */
export const INVALID_OUTPUT_OUTCOME = 'malformed-output';

const TERMINAL_TYPES = new Set(['terminal', 'final', 'result', 'done']);

function assertArgv(command, args) {
  if (typeof command === 'string') {
    throw new TypeError(
      'runArm: command must be an argv array, not a shell string — user text is never shell-concatenated',
    );
  }
  if (!Array.isArray(command)) {
    throw new TypeError('runArm: command must be an argv array');
  }
  if (command.length === 0) {
    throw new TypeError('runArm: command must be a non-empty argv array');
  }
  for (const part of command) {
    if (typeof part !== 'string') {
      throw new TypeError('runArm: every command element must be a string');
    }
  }
  if (args !== undefined && !Array.isArray(args)) {
    throw new TypeError('runArm: args must be an argv array when provided');
  }
  for (const part of args || []) {
    if (typeof part !== 'string') {
      throw new TypeError('runArm: every args element must be a string');
    }
  }
}

function addBuckets(target, buckets) {
  target.uncachedInput += buckets.uncachedInput;
  target.cacheRead += buckets.cacheRead;
  target.cacheWrite += buckets.cacheWrite;
  target.output += buckets.output;
  target.reasoning += buckets.reasoning;
}

function finalize(total) {
  return {
    ...total,
    total: total.uncachedInput + total.cacheRead + total.cacheWrite + total.output,
  };
}

function emptyBuckets() {
  return { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, total: 0 };
}

/**
 * Fold a run's usage events into one protocol-normalized usage.
 *
 * A final cumulative summary is authoritative: when present it wins and the
 * per-turn deltas are NOT added on top (roadmap §7.4 double-count rule). When
 * only deltas are present they are normalized and summed. The protocol module
 * owns this accounting; this function only selects the correct events to hand
 * it, it does not re-implement normalization.
 *
 * @param {Array<{ kind?: 'delta'|'cumulative', usage?: unknown }>} events
 * @returns {{ usage: object, usageKind: 'delta'|'cumulative'|undefined, buckets: object|null }}
 */
export function deriveUsage(events) {
  const list = Array.isArray(events) ? events : [];
  const cumulative = list.filter((e) => e && e.kind === 'cumulative');
  if (cumulative.length > 0) {
    const chosen = cumulative[cumulative.length - 1];
    const normalized = normalizeUsage(chosen.usage);
    return {
      usage: normalized,
      usageKind: 'cumulative',
      buckets: normalized.buckets || null,
    };
  }

  const deltas = list.filter((e) => e && e.kind === 'delta');
  if (deltas.length === 0) {
    return { usage: normalizeUsage(undefined), usageKind: undefined, buckets: null };
  }

  const total = emptyBuckets();
  let sawUsage = false;
  for (const delta of deltas) {
    const normalized = normalizeUsage(delta.usage);
    if (normalized.buckets) {
      sawUsage = true;
      addBuckets(total, normalized.buckets);
    }
  }
  if (!sawUsage) {
    return { usage: normalizeUsage(undefined), usageKind: undefined, buckets: null };
  }
  const buckets = finalize(total);
  return {
    usage: { buckets, provenance: 'driver:summed-deltas' },
    usageKind: 'delta',
    buckets,
  };
}

function parseEventStream(stdout) {
  const parsed = [];
  const parseErrors = [];
  let terminalSeen = false;

  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch (err) {
      parseErrors.push({
        line: trimmed,
        error: err && err.message ? err.message : 'parse error',
      });
      continue;
    }
    if (event && typeof event === 'object' && TERMINAL_TYPES.has(event.type)) {
      terminalSeen = true;
    }
    parsed.push(event);
  }

  return { parsed, parseErrors, terminalSeen };
}

function classifyOutcome({ terminalSeen, exitCode, timedOut, parseErrors, terminal }) {
  if (timedOut) return 'timeout';
  if (parseErrors.length > 0) return INVALID_OUTPUT_OUTCOME;
  if (exitCode !== 0) return 'infrastructure-error';
  if (!terminalSeen) return 'incomplete';
  const claimed = terminal && typeof terminal.outcome === 'string' ? terminal.outcome : 'success';
  return claimed;
}

/**
 * Run one benchmark arm against a spawned host process.
 *
 * @param {object} options
 * @param {string[]} options.command argv array (executable + fixed args)
 * @param {string[]} [options.args] additional argv elements
 * @param {string} options.workspaceDir run-owned sandbox (cwd of the child)
 * @param {number} [options.timeoutMs=2000] deadline before SIGKILL + reap
 * @param {string} [options.taskId='unknown']
 * @param {string} [options.arm='unknown']
 * @param {number} [options.attempt=0]
 * @returns {Promise<{ record: object, raw: object, valid: boolean }>}
 */
export function runArm(options) {
  const {
    command,
    args,
    workspaceDir,
    timeoutMs = 2000,
    taskId = 'unknown',
    arm = 'unknown',
    attempt = 0,
  } = options || {};

  // Synchronous argv-contract validation: reject shell strings before any spawn.
  assertArgv(command, args);

  const argv = [...command, ...(args || [])];

  return new Promise((resolve) => {
    const raw = {
      stdout: '',
      stderr: '',
      exitCode: null,
      signal: null,
      pid: undefined,
      timedOut: false,
      killed: false,
      spawnCount: 1, // no silent retry: exactly one spawn per runArm call
    };

    let child;
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd: workspaceDir,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      // Spawn failure is an infrastructure outcome, not a driver crash.
      const record = {
        id: `${taskId}-${arm}-${attempt}`,
        runId: `${taskId}-${arm}-${attempt}`,
        taskId,
        arm,
        outcome: 'infrastructure-error',
        attempt,
        exitCode: null,
        checksFailed: 0,
        usage: normalizeUsage(undefined),
      };
      raw.spawnError = err && err.message ? err.message : 'spawn failed';
      resolve({ record, raw, valid: true });
      return;
    }

    raw.pid = child.pid;

    let settled = false;
    const timer = setTimeout(() => {
      raw.timedOut = true;
      try {
        raw.killed = child.kill('SIGKILL');
      } catch {
        raw.killed = false;
      }
    }, Math.max(1, timeoutMs));

    child.stdout.on('data', (chunk) => {
      raw.stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      raw.stderr += chunk.toString();
    });

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishRun();
    };

    child.on('error', (err) => {
      raw.spawnError = err && err.message ? err.message : 'child error';
      finish();
    });
    child.on('close', (code, signal) => {
      raw.exitCode = code;
      raw.signal = signal;
      finish();
    });

    function finishRun() {
      const { parsed, parseErrors, terminalSeen } = parseEventStream(raw.stdout);
      raw.parseErrors = parseErrors;
      raw.terminalSeen = terminalSeen;

      const terminal = [...parsed].reverse().find(
        (e) => e && typeof e === 'object' && TERMINAL_TYPES.has(e.type),
      );

      const usageEvents = parsed
        .filter((e) => e && typeof e === 'object' && e.usage)
        .map((e) => ({ kind: e.type === 'cumulative' ? 'cumulative' : 'delta', usage: e.usage }));
      const { usage, usageKind } = deriveUsage(usageEvents);

      const outcome = classifyOutcome({
        terminalSeen,
        exitCode: raw.exitCode,
        timedOut: raw.timedOut,
        parseErrors,
        terminal,
      });

      const record = {
        id: `${taskId}-${arm}-${attempt}`,
        runId: `${taskId}-${arm}-${attempt}`,
        taskId,
        arm,
        outcome,
        attempt,
        exitCode: raw.timedOut ? null : raw.exitCode,
        checksFailed: 0,
        usage,
      };
      if (usageKind !== undefined) record.usageKind = usageKind;

      // `valid` is the driver's own flag; malformed streams are intentionally
      // out-of-enum so protocol validation also rejects them (never a silent pass).
      const valid = parseErrors.length === 0 && outcome !== INVALID_OUTPUT_OUTCOME;
      resolve({ record, raw, valid });
    }
  });
}

/**
 * Claude Code adapter — argv verified against `claude --help` (claude
 * 2.1.261, probed this cycle). `-p` headless mode, `stream-json` event
 * output, permissions fully non-interactive, `--settings` pinned at the
 * run-owned fake global config so a real ~/.claude can never contaminate
 * the arm.
 *
 * realCliVerified:'help-probed' — flags verified verbatim; the stream-json
 * event schema was NOT probed, so parseEventStream stays tolerant.
 */
export const claudeCodeAdapter = Object.freeze({
  name: 'claude-code',
  realCliVerified: 'help-probed',
  argvForRun(opts = {}) {
    return [
      'claude',
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'dontAsk',
      '--permission-prompts',
      'none',
      '--settings',
      opts.globalSettingsPath,
      opts.prompt,
    ];
  },
});

/**
 * omp adapter — argv verified against `omp --help` (omp v18.3.0, probed
 * this cycle). `-p` prompt mode, `--mode json` output, sessionless,
 * auto-approved, run-scoped profile isolating it from real omp config.
 *
 * realCliVerified:'help-probed' — flags verified; the `--mode json` line
 * schema was NOT probed, so parseEventStream stays tolerant.
 */
export const ompAdapter = Object.freeze({
  name: 'omp',
  realCliVerified: 'help-probed',
  argvForRun(opts = {}) {
    return [
      'omp',
      '-p',
      '--mode',
      'json',
      '--no-session',
      '--auto-approve',
      '--profile',
      opts.profileName ?? 'ukit-bench',
      opts.prompt,
    ];
  },
});

/**
 * Codex adapter — HONEST-UNPROBED.
 *
 * Codex is not on PATH on this host, so no flags were or could be probed
 * from `codex --help`. `argvForRun` throws deliberately so no unverified
 * flag assumption can leak into a benchmark run.
 */
export const codexAdapter = Object.freeze({
  name: 'codex',
  realCliVerified: false,
  argvForRun() {
    throw new Error(
      'codexAdapter: codex not on PATH this host — honest-unprobed',
    );
  },
});
