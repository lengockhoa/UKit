// record-execution.mjs — C40 TASK-004 dual-mode port of record-execution.sh
// (SPEC §FR-004, §8): persist session-scoped source/write/verification receipts
// through ukit/runtime/execution-ledger.mjs.
//
//   * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
//     projectRoot, env, deadlineMs, signal } -> { code, stdout, stderr }.
//     ADVISORY: always code 0. A missing/failed runtime announces the same
//     "runtime script failed — run: ukit install" systemMessage the .sh emits —
//     loud, never a silent pass. In-proc mode collapses the .sh's separate
//     "missing" vs "failed" branches into the "failed" message (an import that
//     cannot find the module IS a failed runtime; deliberate parity note).
//   * `isDirectRun()` CLI mode — the .sh thin wrapper execs
//     `node record-execution.mjs` with the env contract INPUT_FILE,
//     PROJECT_ROOT, UKIT_HOOK_DEADLINE_MS, UKIT_HARNESS (`--record` accepted
//     for symmetry with the ledger's own CLI).
//
// Sweep-failure routing (FR-004): while this step runs it installs
// setLedgerMessageEmitter so a sampled exec-ledger dir-sweep failure lands in
// the returned stdout instead of fd 1 (which would corrupt the runner's
// verdict channel). The emitter is always reset in `finally`.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const hookFailClosed = false;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LEDGER_PATH = path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'execution-ledger.mjs');

// Byte-pinned parity with the .sh's `STATUS != 0` branch.
const RUNTIME_FAILED =
  '{"systemMessage":"UKit record execution: runtime script failed — run: ukit install"}\n';

function parsePayload(rawInput) {
  try {
    const parsed = JSON.parse(rawInput);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// Goal-loop claim release: the delegation guard acquired a per-task claim on PreToolUse; the
// tool result (success OR failure) hands the task back so it is retryable/recoverable.
// Owner-checked inside releaseTaskClaim; any error is swallowed (TTL expiry is the backstop).
async function releaseDelegatedClaims(payload, projectRoot) {
  try {
    const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'resumable-run.mjs')).href);
    // Lease renewal: any tool event of the owning session proves its delegated agent is alive.
    if (typeof mod.renewSessionClaims === 'function' && payload.session_id) {
      await mod.renewSessionClaims(projectRoot, String(payload.session_id));
    }
    if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return;
    try {
      const dispatch = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'plan-dispatch.mjs')).href);
      const subtaskId = dispatch.subtaskIdFromInput(payload.tool_input);
      if (subtaskId) {
        const r = payload.tool_response ?? payload.tool_output ?? payload.tool_result ?? {};
        const failed = [payload.is_error, r?.is_error, r?.isError, payload.tool_response?.isError].some((v) => v === true);
        await dispatch.completeSubtask(projectRoot, subtaskId, { success: !failed });
      }
    } catch { /* advisory */ }
    const owner = mod.delegatedClaimOwner(payload);
    if (!owner) return;
    for (const { taskId } of mod.delegatedClaimTargets(payload.tool_input)) {
      await mod.releaseTaskClaim(projectRoot, taskId, { owner });
    }
  } catch { /* advisory */ }
}

// Shared advisory body for both modes. `rawInput` that fails to parse is a
// silent pass — identical to the .sh piping garbage into `node … --record`,
// which JSON.parse-falls back to `{}` and early-returns on the missing
// tool_name.
async function record({ rawInput, projectRoot, env, signal, deadlineMs }) {
  const payload = parsePayload(rawInput) ?? {};
  await releaseDelegatedClaims(payload, projectRoot);
  // Failed native invocations retain their real identity and never mint success evidence.
  const ledgerPath = env.UKIT_EXECUTION_LEDGER_PATH || DEFAULT_LEDGER_PATH;
  let ledger;
  try {
    ledger = await import(pathToFileURL(ledgerPath).href);
  } catch {
    return { code: 0, stdout: RUNTIME_FAILED, stderr: '' };
  }
  if (typeof ledger.recordExecutionReceipt !== 'function') {
    return { code: 0, stdout: RUNTIME_FAILED, stderr: '' };
  }

  const emitted = [];
  const emit = (line) => emitted.push(line);
  if (typeof ledger.setLedgerMessageEmitter === 'function') {
    ledger.setLedgerMessageEmitter(emit);
  }
  let receiptResult = null;
  try {
    receiptResult = await ledger.recordExecutionReceipt({
      projectRoot,
      payload,
      toolName: payload.tool_name,
      harness: env.UKIT_HARNESS || 'claude-code',
      signal,
      deadlineMs,
    });
  } catch {
    return { code: 0, stdout: RUNTIME_FAILED, stderr: '' };
  } finally {
    if (typeof ledger.setLedgerMessageEmitter === 'function') {
      ledger.setLedgerMessageEmitter(null);
    }
  }
  // TASK-005 (FR-005): a committed completion receipt (write/verification
  // terminal fields) emits `outcome.observed` — the ledger minted the
  // descriptor inside its lock, this hook emits it here so the telemetry
  // write never delays the ledger lock. Fire-and-forget: a failed emit
  // returns null and must not touch the advisory exit.
  if (receiptResult?.value?.outcome && typeof ledger.emitTerminalOutcome === 'function') {
    try {
      await ledger.emitTerminalOutcome({
        projectRoot,
        outcome: receiptResult.value.outcome,
        payload,
        harness: env.UKIT_HARNESS || 'claude-code',
        env,
        deadlineMs: Number.isFinite(deadlineMs) ? Math.min(250, deadlineMs) : 250,
      });
    } catch { /* telemetry never blocks the receipt */ }
  }
  // C100 O4: advisory repeated-read note. Own try/catch inside; a failure here is a silent no-op.
  // Dynamic import: a tree without read-advisory.mjs (pre-install) must not break receipt recording.
  if (payload.tool_name === 'Read') {
    try {
      const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'read-advisory.mjs')).href);
      const advisory = mod.readAdvisoryMessage({ payload, projectRoot, env });
      if (advisory) emitted.push(`${JSON.stringify({ systemMessage: advisory })}\n`);
    } catch { /* advisory only */ }
  }
  return { code: 0, stdout: emitted.join(''), stderr: '' };
}

// --- SPEC §8 chain-step entry ------------------------------------------------
export async function runHook(ctx) {
  const env = (ctx && ctx.env) || {};
  const projectRoot = (ctx && ctx.projectRoot) || env.PROJECT_ROOT || process.cwd();
  let rawInput;
  try {
    rawInput =
      typeof (ctx && ctx.payloadText) === 'string' && ctx.payloadText.length > 0
        ? ctx.payloadText
        : JSON.stringify((ctx && ctx.payload) ?? {});
  } catch {
    rawInput = '{}';
  }
  return record({
    rawInput,
    projectRoot,
    env,
    signal: ctx && ctx.signal,
    deadlineMs: ctx && ctx.deadlineMs,
  });
}

// --- direct-run CLI mode (the .sh thin wrapper's target) ---------------------
export function isDirectRun() {
  try {
    const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return invoked === self;
  } catch {
    return false;
  }
}

async function main() {
  const env = process.env;
  // The .sh wrapper exports UKIT_HOOK_DEADLINE_MS but this entry point never
  // armed it: a wedged ledger import or stalled read hung the hook until the
  // host killed it — a silent pass for a receipt that was never recorded.
  // Deadline expiry is a failed runtime: emit the same loud line the .sh
  // prints for a non-zero node exit (advisory posture kept: exit 0).
  const HOOK_DEADLINE_MS = Number.parseInt(env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  const timer = setTimeout(() => {
    try { process.stdout.write(RUNTIME_FAILED); } catch {}
    process.exit(0);
  }, HOOK_DEADLINE_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();

  let rawInput = '';
  try {
    rawInput = await fsp.readFile(env.INPUT_FILE || '', 'utf8');
  } catch {
    // No staged payload — silent advisory pass, same as an unreadable INPUT.
  }
  const projectRoot = env.PROJECT_ROOT || process.cwd();
  const verdict = await record({ rawInput, projectRoot, env, deadlineMs: HOOK_DEADLINE_MS });
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  process.exit(0);
}

if (isDirectRun()) {
  main().catch(() => {
    // Advisory hook: even a catastrophic error exits 0 with the loud message.
    try {
      process.stdout.write(RUNTIME_FAILED);
    } catch { /* stdout already gone */ }
    process.exit(0);
  });
}
