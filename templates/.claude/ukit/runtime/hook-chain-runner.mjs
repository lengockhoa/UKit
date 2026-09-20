#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
// TASK-016: children run through the process-tree runner instead of bare
// spawnSync — a timed-out child is TERM→KILLed as a whole POSIX process group,
// so a bash wrapper can no longer orphan the Node grandchildren it spawned.
import { runHookProcess } from './hook-process.mjs';
// TASK-019: chain rows and direct-hook rows share one versioned schema and one
// append API (hook-telemetry.mjs) — including safeName for session files.
import { appendTelemetryRow, TELEMETRY_VERSION } from './hook-telemetry.mjs';
// TASK-018 review fix round 1: the chain budget is resolved by ONE shared module
// so the runner's inner deadline and the bridge's outer pi.exec timeout can never
// disagree. Kept as a per-run resolution (not module constants) so an operator's
// env change is honored without a reimport.
import {
  resolveChainBudgetMs,
  resolveChainChildBudgetMs,
} from './hook-chain-budget.mjs';

const FAIL_CLOSED_SCRIPTS = new Set([
  'protect-files.sh',
  'stale-spec-guard.sh',
  'handoff-model-guard.sh',
  'context-hardcap-gate.sh',
  'block-dangerous.sh',
]);

const MAX_BUFFER_BYTES = 2 * 1024 * 1024;

// TASK-018 failure taxonomy (chain level; distinct from hook-process.mjs's
// process-level kinds). Overflow, timeout, signal, and exit-code failures are
// distinct values so downstream consumers never have to guess:
//   'ok'               — child exited 0 on its own
//   'exit-code'        — child exited non-zero on its own (a verdict, possibly a block)
//   'output-overflow'  — captured output exceeded maxBuffer; the tree was culled
//   'timeout'          — this runner killed the child at its deadline
//   'signal'           — the child died from a signal this runner did not send
//   'error'            — the child never spawned (ENOENT and friends)
//   'budget-exhausted' — the script never ran: the chain total budget was spent
function chainFailureKind(processResult) {
  switch (processResult?.failureKind) {
    case 'overflow':
      return 'output-overflow';
    case 'deadline':
      return 'timeout';
    case 'signal':
      return 'signal';
    case 'error':
      return 'error';
    default:
      return (processResult?.code ?? 1) === 0 ? 'ok' : 'exit-code';
  }
}

function recordTiming(projectRoot, payload, timing) {
  // Timing telemetry is advisory and must never delay or block a tool call;
  // appendTelemetryRow carries the same posture (and the per-session cap).
  appendTelemetryRow(projectRoot, payload?.session_id, timing);
}

async function run(payloadText, scriptPaths) {
  const payload = JSON.parse(payloadText || '{}');
  const firstScript = scriptPaths[0] || '';
  const projectRoot = firstScript
    ? path.resolve(path.dirname(firstScript), '../..')
    : (payload.cwd || process.cwd());
  const startedAt = Date.now();
  // The chain budget must always be able to run EVERY child at its full per-child
  // budget — a fixed total silently starves later scripts once a chain grows
  // (UserPromptSubmit now carries 4 hooks). The floor keeps short chains at 10s,
  // and TASK-018's explicit ceiling stops the per-chain growth from running away.
  // Resolved per run (not at import) so an env change takes effect immediately.
  const childBudgetMs = resolveChainChildBudgetMs();
  const totalBudgetMs = resolveChainBudgetMs(scriptPaths.length);
  const deadline = startedAt + totalBudgetMs;
  const results = [];
  let budgetExhausted = false;

  for (const scriptPath of scriptPaths) {
    const scriptName = path.basename(scriptPath);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      results.push({
        scriptName,
        code: 1,
        stdout: '',
        stderr: `hook chain exceeded its ${totalBudgetMs}ms total budget`,
        failureKind: 'budget-exhausted',
        killed: true,
        elapsedMs: 0,
      });
      budgetExhausted = true;
      break;
    }

    const childStartedAt = Date.now();
    const result = await runHookProcess({
      command: scriptPath,
      args: [],
      input: payloadText,
      deadlineMs: Math.min(childBudgetMs, remainingMs),
      maxBuffer: MAX_BUFFER_BYTES,
      cwd: projectRoot,
      // TASK-223 (HK-401): mark chain-spawned children so their structured
      // permission decisions keep the omp contract (stdout parsed on exit 2).
      // Direct Claude Code invocations carry no marker and exit 0 instead —
      // a non-zero exit there discards stdout, killing the decision JSON.
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: projectRoot,
        UKIT_HOOK_CHAIN_RUNNER: '1',
      },
    });
    const failureKind = chainFailureKind(result);
    const code = Number.isFinite(result.code) ? result.code : 1;
    // `killed` keeps its old meaning for the bridge: the child was stopped before
    // a natural exit. The DISTINCT cause lives in failureKind — an overflowing
    // child is no longer reported as a generic kill or a timeout.
    const killed =
      failureKind === 'output-overflow' ||
      failureKind === 'timeout' ||
      failureKind === 'signal';
    results.push({
      scriptName,
      code,
      // TASK-018: an overflowed child's capture is truncated mid-stream and may
      // embed anything (secrets included) — it never leaves this process. The
      // emitting hook should keep its own output bounded; this is the backstop.
      stdout: failureKind === 'output-overflow' ? '' : (result.stdout || ''),
      stderr: result.stderr || '',
      failureKind,
      killed,
      elapsedMs: Date.now() - childStartedAt,
    });

    if (code === 2 || killed || (code !== 0 && FAIL_CLOSED_SCRIPTS.has(scriptName))) {
      break;
    }
  }

  const elapsedMs = Date.now() - startedAt;
  // TASK-019: versioned rows shared with direct hooks. `outcome` reuses this
  // runner's own failure taxonomy — the aggregate of the worst child result —
  // so consumers never re-measure or guess across the two hook paths.
  const firstFailure = results.find((result) => result.failureKind !== 'ok');
  recordTiming(projectRoot, payload, {
    v: TELEMETRY_VERSION,
    ts: Date.now(),
    hook: 'hook-chain-runner',
    elapsedMs,
    outcome: budgetExhausted ? 'budget-exhausted' : (firstFailure?.failureKind ?? 'ok'),
    hookEvent: payload?.hook_event_name || null,
    toolName: payload?.tool_name || null,
    toolUseId: payload?.tool_use_id || null,
    elapsedMs,
    budgetMs: totalBudgetMs,
    budgetExhausted,
    scripts: results.map(({ scriptName, code, killed, failureKind, elapsedMs: scriptElapsedMs }) => ({
      scriptName,
      code,
      killed,
      failureKind,
      elapsedMs: scriptElapsedMs,
    })),
  });

  return { results, elapsedMs, budgetMs: totalBudgetMs, budgetExhausted };
}

try {
  const [, , payloadArg = '{}', ...scriptPaths] = process.argv;
  // The bridge passes the payload as a temp file (`@path`) when it can: argv is capped
  // (~256KB per arg on macOS) and PostToolUse Bash payloads embed whole tool outputs.
  // A leading '@' cannot occur in raw JSON, so the two forms are unambiguous.
  let payloadText = payloadArg;
  if (payloadArg.startsWith('@')) {
    try {
      payloadText = fs.readFileSync(payloadArg.slice(1), 'utf8');
    } catch {
      payloadText = '{}';
    }
  }
  process.stdout.write(JSON.stringify(await run(payloadText, scriptPaths)));
} catch (error) {
  process.stdout.write(JSON.stringify({
    results: [],
    wrapperError: error?.message || String(error),
  }));
  process.exitCode = 1;
}
