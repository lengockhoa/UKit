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
import crypto from 'node:crypto';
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

// The run's current cycle (RUN.md `Cycle:`, normalized `cycle-NN`), passed to lease renewal so
// a PREVIOUS cycle's ghost claim on a reused task id is never refreshed by this session's
// activity — it expires by TTL instead of blocking the new cycle forever. No RUN.md or an
// unparseable Cycle → null: legacy cycle-blind renewal (fail-safe, narrower of the two scopes).
async function currentRunCycle(mod, projectRoot) {
  try {
    if (typeof mod.normalizeClaimCycle !== 'function') return null;
    const runText = await fsp.readFile(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    return mod.normalizeClaimCycle((String(runText).match(/^Cycle:[^\S\r\n]*(.*)$/m) || [])[1] || '');
  } catch {
    return null;
  }
}

// Bump when release semantics change: a cursor written by older code may have scanned past a
// notification it could not act on, so a version mismatch forces a cold rescan.
const CURSOR_VERSION = 2;

// Goal-loop claim release: PreToolUse acquires per-task authority. Synchronous results or
// host-authenticated async completions hand it back; launch acknowledgements retain it.
// Original grant fences prevent successor release; missing events leave termination unconfirmed.
async function releaseDelegatedClaims(payload, projectRoot) {
  try {
    const mod = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'resumable-run.mjs')).href);
    // Only Claude host queue entries with original tool identity authorize async release,
    // never quoted prompt/tool-result text. Reconcile on later parent events if delivery
    // raced transcript persistence. Missing transcripts leave worker termination unconfirmed.
    if (payload.transcript_path && !payload.agent_id && !payload.agent_type) {
      let transcript = '';
      let progress = null;
      const subtaskLaunches = new Map();
      let handle;
      try {
        handle = await fsp.open(payload.transcript_path, 'r');
        const stat = await handle.stat();
        const size = stat.size;
        const window = 1024 * 1024;
        const cacheKey = crypto.createHash('sha256').update(`${payload.session_id}\0${path.resolve(payload.transcript_path)}`).digest('hex');
        const cachePath = path.join(projectRoot, '.ukit/storage/cache/delegation-transcripts', `${cacheKey}.json`);
        let previous;
        try { previous = JSON.parse(await fsp.readFile(cachePath, 'utf8')); } catch { /* cold scan */ }
        const valid = previous?.v === CURSOR_VERSION && previous?.dev === stat.dev && previous?.ino === stat.ino
          && previous?.size <= size && Number.isSafeInteger(previous?.before)
          && previous.before >= 0 && previous.before <= size;
        // Alternate fresh-tail scans with bounded historical backfill. Only complete
        // lines authorize release; overlap protects the line at each window boundary.
        if (valid && Array.isArray(previous.launches)) {
          for (const pair of previous.launches.slice(0, 4096)) {
            if (Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === 'string')) subtaskLaunches.set(...pair);
          }
        }
        const grewPastTail = valid && size - (previous.tailSize ?? previous.size) > window;
        const end = valid && !grewPastTail && previous.backfill && previous.before > 0 ? previous.before : size;
        const start = Math.max(0, end - window);
        const buffer = Buffer.alloc(Math.min(size - start, end - start + 65536));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
        const bytes = buffer.subarray(0, bytesRead);
        const first = start ? bytes.indexOf(10) + 1 : 0;
        const last = bytes.lastIndexOf(10);
        transcript = first > 0 || !start ? bytes.subarray(first, last + 1).toString('utf8') : '';
        progress = { cachePath, value: { v: CURSOR_VERSION, dev: stat.dev, ino: stat.ino, size,
          tailSize: end === size ? size : (previous.tailSize ?? previous.size),
          before: end === size ? (valid && !grewPastTail ? previous.before : start) : start,
          backfill: end === size } };
      } catch { /* unavailable */ }
      finally { await handle?.close().catch(() => {}); }
      // OMP async-result exposes reusable jobId names, not the original toolCallId.
      // A late/duplicate delivery cannot be joined safely; retain the unresolved grant.
      const dispatch = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'plan-dispatch.mjs')).href).catch(() => null);
      let learnedLaunch = false;
      for (const line of transcript.split('\n')) {
        let entry;
        try { entry = JSON.parse(line); } catch { continue; }
        if (payload.ukit_harness === 'omp') continue;
        if (entry.type === 'assistant' && Array.isArray(entry.message?.content)) {
          for (const tool of entry.message.content) {
            if (tool.type !== 'tool_use' || !['Agent', 'Task'].includes(tool.name) || !tool.id) continue;
            const subtaskId = dispatch?.subtaskIdFromInput(tool.input);
            if (subtaskId && !subtaskLaunches.has(tool.id)) {
              subtaskLaunches.set(tool.id, subtaskId);
              learnedLaunch = true;
            }
          }
        }
        if (entry.type !== 'queue-operation' || entry.operation !== 'enqueue' || typeof entry.content !== 'string'
          || !entry.content.trimStart().startsWith('<task-notification>')) continue;
        for (const block of entry.content.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
          const id = block[1].match(/<tool-use-id>([^<>]+)<\/tool-use-id>/)?.[1]?.trim();
          const status = block[1].match(/<status>(completed|failed|killed)<\/status>/)?.[1];
          if (id && status) {
            await mod.releaseCompletedDelegation(projectRoot, id, payload.session_id);
            const subtaskId = subtaskLaunches.get(id);
            if (subtaskId) await dispatch.completeSubtask(projectRoot, subtaskId, {
              success: status === 'completed', toolUseId: id, sessionId: payload.session_id, authenticated: true,
            });
          }
        }
      }
      // This cursor is scan progress only, never release authority. Publish after
      // processing so an interrupted hook replays rather than skips handbacks.
      if (progress) {
        // An older launch may be discovered after its notification was scanned.
        // Replay bounded windows with the newly learned map; never cache a status
        // as authority or synthesize a terminal event from a launch alone.
        if (learnedLaunch) {
          progress.value.before = Math.max(0, progress.value.size - 1024 * 1024);
          progress.value.backfill = true;
        }
        progress.value.launches = [...subtaskLaunches].slice(-4096);
        await fsp.mkdir(path.dirname(progress.cachePath), { recursive: true });
        const temporary = `${progress.cachePath}.${crypto.randomUUID()}.tmp`;
        try {
          await fsp.writeFile(temporary, JSON.stringify(progress.value));
          await fsp.rename(temporary, progress.cachePath);
        } finally { await fsp.unlink(temporary).catch(() => {}); }
      }
    }
    // Parent activity renews leases only within the bounded recovery window.
    if (typeof mod.renewSessionClaims === 'function' && payload.session_id) {
      await mod.renewSessionClaims(projectRoot, String(payload.session_id), {
        cycle: await currentRunCycle(mod, projectRoot),
      });
    }
    if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return;
    // Async Agent's only PostToolUse is a launch receipt, not a worker handback.
    const response = payload.tool_response ?? payload.tool_output ?? payload.tool_result;
    if (response?.backgroundTaskId || (response?.agentId && response?.status === 'running')
      || (response?.async?.type === 'task' && response?.async?.state === 'running')
      || /^\s*Async agent launched successfully/i.test(typeof response === 'string' ? response : response?.output ?? response?.stdout ?? '')) return;
    // Worker handback: record the worker's own observed model on the dispatch record (advisory).
    try {
      const agentId = response?.agentId;
      const state = JSON.parse(await fsp.readFile(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
      if (state?.requestKey) {
        const rec = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'dispatch-record.mjs')).href);
        await rec.recordWorkerObservedModel(projectRoot, { requestKey: state.requestKey, parentTranscriptPath: payload.transcript_path, agentId });
      }
    } catch { /* advisory */ }
    try {
      const dispatch = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'plan-dispatch.mjs')).href);
      const subtaskId = dispatch.subtaskIdFromInput(payload.tool_input);
      if (subtaskId) {
        const r = payload.tool_response ?? payload.tool_output ?? payload.tool_result ?? {};
        const failed = [payload.is_error, r?.is_error, r?.isError, payload.tool_response?.isError].some((v) => v === true);
        await dispatch.completeSubtask(projectRoot, subtaskId, { success: !failed, toolUseId: payload.tool_use_id, sessionId: payload.session_id });
      }
    } catch { /* advisory */ }
    const owner = mod.delegatedClaimOwner(payload);
    if (!owner) return;
    // PreToolUse may resolve an ambiguous multi-id prompt against INDEX. At result time
    // the index can have changed: resolve against this delegation's acquired claims instead.
    // releaseTaskClaim rechecks owner + cycle under its lock (this snapshot grants no authority).
    let claims = {};
    try {
      claims = JSON.parse(await fsp.readFile(mod.taskClaimsPath(projectRoot), 'utf8'))?.claims || {};
    } catch { /* unambiguous targets can still release normally */ }
    const targets = mod.delegatedClaimTargets(payload.tool_input, {
      isKnownTask: (id) => claims[id]?.owner === owner,
    });
    if (targets.length) await mod.releaseCompletedDelegation(projectRoot, payload.tool_use_id, payload.session_id);
  } catch { /* advisory */ }
}

// `text` for the model, beside what this step already says. Claude Code: one JSON document, because a second one next to
// hookSpecificOutput would make this step the owner of the verdict (hook-chain-runner). omp appends plain text.
function withContext(emitted, text, payload, env) {
  if (payload.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp') return `${emitted.join('')}${text}\n`;
  const messages = emitted.flatMap((line) => { try { return [JSON.parse(line).systemMessage]; } catch { return []; } }).filter(Boolean);
  return `${JSON.stringify({
    ...(messages.length ? { systemMessage: messages.join('\n') } : {}),
    hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text },
  })}\n`;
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
  const response = payload.tool_response ?? payload.tool_output ?? payload.tool_result;
  if (response?.async?.type === 'task' && response?.async?.state === 'running') {
    emitted.push(`${JSON.stringify({ systemMessage: 'UKit: OMP async completion has no launch-unique identity; termination remains unconfirmed. TTL is not proof of worker death; successor dispatch waits for a verified terminal handback, never reusable jobId release.' })}\n`);
  }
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
  // Long runs of reads and commands in the main conversation: one line that suggests a subagent for the rest.
  try {
    const runs = await import(pathToFileURL(path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'read-runs.mjs')).href);
    if (payload.hook_event_name === 'UserPromptSubmit') runs.startOver({ payload, projectRoot });
    else {
      const advice = runs.delegationAdvice({ payload, projectRoot });
      if (advice) return { code: 0, stdout: withContext(emitted, advice, payload, env), stderr: '' };
    }
  } catch { /* advice only */ }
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
