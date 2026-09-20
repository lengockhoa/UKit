// `ukit feedback` — manual wrong-route label capture (SPEC C32 §3c).
//
// `ukit feedback "<text>" [--target <file>]` appends
// `{ts, text, targetFile?, sessionId?}` to
// `.ukit/storage/cache/feedback-manual.jsonl` and prints `feedback recorded`.
// `sessionId` = UKIT_SESSION_ID env only (SessionEnd hook exports it) — omitted
// when unset. `--list` prints a byKind roll-up via collectFeedbackEvents and
// never writes. Missing/empty text or unknown flag → usage on stderr, exit 1.

import fs from 'node:fs/promises';
import path from 'node:path';
import { collectFeedbackEvents } from '../../diagnostics/feedbackEvents.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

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

export async function runFeedback({ projectRoot, argv = [] }) {
  const args = argv ?? [];

  if (args.some((a) => HELP_FLAGS.has(a))) {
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

  let text = null;
  let targetFile;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--target') {
      targetFile = args[i + 1];
      i += 1;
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
    if (text == null) {
      text = arg;
    }
  }

  if (!text || !text.trim()) {
    console.error('Missing feedback text.');
    printUsage(console.error);
    process.exitCode = 1;
    return;
  }

  const record = { ts: Date.now(), text: text.trim() };
  if (typeof targetFile === 'string' && targetFile) record.targetFile = targetFile;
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
}
