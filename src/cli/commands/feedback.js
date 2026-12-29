// `ukit feedback` — manual wrong-route label capture (SPEC C32 §3c).
//
// `ukit feedback "<text>" [--target <file>]` appends
// `{ts, text, targetFile?, sessionId?}` to
// `.ukit/storage/cache/feedback-manual.jsonl` and prints `feedback recorded`.
// `sessionId` = UKIT_SESSION_ID env only (SessionEnd hook exports it) — omitted
// when unset. `--list` prints a byKind roll-up via collectFeedbackEvents and
// never writes. Missing/empty text or unknown flag → usage on stderr, exit 1.
//
// DF2-FR13 (TASK-013): a successful write also emits one `outcome.observed`
// record (kind 'user-correction', verdict 'rejected') through the recorder —
// the write-time emit seam: the ingest lane does NOT read the manual file
// (SPEC §14). Best-effort only: observability stage off → silent skip, and
// any emit failure is swallowed — telemetry never changes the feedback UX.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { typedPath } from '../../core/projectRoot.js';
import { collectFeedbackEvents } from '../../diagnostics/feedbackEvents.js';
import { inspectRuntimeConfig } from '../../core/runtimeConfig.js';
import { resolveStage } from '../../core/observability/emit/config.js';
import { getRecorder, segmentsRoot } from '../../core/observability/emit/lifecycle.js';
import { recordOutcome } from '../../core/observability/evaluation/outcomes.js';

const HELP_FLAGS = new Set(['--help', '-h']);

function printUsage(stream = console.log) {
  stream('Usage: ukit feedback "<text>" [--target <file>]');
  stream('       ukit feedback --list');
  stream('');
  stream('Record a manual wrong-route correction label, or inspect collected');
  stream('feedback events (rescue / re-route / repeat-stall / user-correction).');
}

async function appendManualLine(projectRoot, record) {
  const filePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, JSON.stringify(record) + '\n');
}

// Outcome-emit latency bound: a one-shot CLI has no lifecycle loop, so the
// record must be flushed inline to reach the segment file — bounded so the
// telemetry path can never stall the command.
const OUTCOME_FLUSH_DEADLINE_MS = 1_000;

async function loadOutcomeConfig(projectRoot) {
  try {
    const inspection = await inspectRuntimeConfig(projectRoot, { homeDir: os.homedir() });
    return inspection && inspection.config && typeof inspection.config === 'object'
      ? inspection.config
      : {};
  } catch {
    return {};
  }
}

// One logical event → one record: emit at write-time only. `manualRecord` is
// the line just appended; only its sessionId leaves the process as an
// envelope join key + opaque evidence ref — the feedback text stays in the
// manual file, never in a payload.
async function emitFeedbackOutcome(projectRoot, config, manualRecord) {
  try {
    const resolved = config ?? (await loadOutcomeConfig(projectRoot));
    if (resolveStage(resolved) === 'off') return;
    const recorder = getRecorder({ projectRoot, config: resolved });
    const sessionId = typeof manualRecord?.sessionId === 'string' && manualRecord.sessionId
      ? manualRecord.sessionId
      : undefined;
    recordOutcome({
      recorder,
      verdict: 'rejected', // a manual wrong-route label rejects the routed pick
      kind: 'user-correction',
      source: 'ukit-feedback',
      sessionId,
      evidenceRefs: sessionId ? [`session:${sessionId}`] : [],
    });
    // The segment store's appendRecord resolves the parent dir by realpath,
    // which ENOENTs when no lifecycle has provisioned it yet (fresh project,
    // one-shot CLI). Provision the recorder root inline — production does the
    // same via startLifecycle's crash capture.
    await fs.mkdir(segmentsRoot(projectRoot), { recursive: true });
    await recorder.flush({ deadlineMs: OUTCOME_FLUSH_DEADLINE_MS });
  } catch (err) {
    if (process.env.UKIT_DEBUG_OUTCOME) console.error('outcome emit failed:', err);
    // best-effort by contract — outcome telemetry never breaks feedback
  }
}

export async function runFeedback({ projectRoot, cwd = projectRoot, argv = [], config } = {}) {
  const args = argv ?? [];

  // A leading `help` asks for usage; later in an unquoted label it is just a word.
  if (args.some((a) => HELP_FLAGS.has(a)) || args[0] === 'help') {
    printUsage();
    return;
  }

  if (args.includes('--list')) {
    const result = await collectFeedbackEvents(projectRoot);
    console.log('feedback-events');
    console.log(`  audit rows: ${result.auditRowsScanned}  ledgers: ${result.ledgersScanned}`);
    for (const [kind, count] of Object.entries(result.byKind)) {
      console.log(`  ${kind}: ${count}`);
    }
    for (const event of result.events.slice(0, 5)) {
      console.log(`  - ${event.kind} · ${event.detail}`);
    }
    return;
  }

  const textParts = [];
  let targetFile;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--target' || arg.startsWith('--target=')) {
      // Both `--target <file>` and `--target=<file>` (the form every other ukit command accepts).
      if (arg === '--target') {
        targetFile = args[i + 1];
        i += 1;
      } else {
        targetFile = arg.slice('--target='.length) || undefined;
      }
      if (typeof targetFile !== 'string' || targetFile.startsWith('--')) {
        console.error('Missing value for --target.');
        printUsage(console.error);
        process.exitCode = 1;
        return;
      }
      continue;
    }
    if (arg.startsWith('--')) {
      console.error(`Unknown flag: ${arg}`);
      printUsage(console.error);
      process.exitCode = 1;
      return;
    }
    textParts.push(arg);
  }
  if (textParts[0] === 'help') { // `--target <file> help`
    printUsage();
    return;
  }
  // Unquoted multi-word labels (`ukit feedback wrong route picked`) arrive as separate argv entries.
  const text = textParts.length > 0 ? textParts.join(' ') : null;

  if (!text || !text.trim()) {
    console.error('Missing feedback text.');
    printUsage(console.error);
    process.exitCode = 1;
    return;
  }

  const record = { ts: Date.now(), text: text.trim() };
  if (typeof targetFile === 'string' && targetFile) record.targetFile = typedPath(targetFile, cwd, projectRoot);
  const sessionId = process.env.UKIT_SESSION_ID;
  if (sessionId) record.sessionId = sessionId;

  try {
    await appendManualLine(projectRoot, record);
  } catch (error) {
    console.error(`Failed to record feedback: ${error?.message ?? error}`);
    process.exitCode = 1;
    return;
  }
  console.log('feedback recorded');

  // DF2-FR13: land the outcome signal after the UX line is printed so the
  // emit path can never stand between the user and the confirmation.
  await emitFeedbackOutcome(projectRoot, config, record);
}
