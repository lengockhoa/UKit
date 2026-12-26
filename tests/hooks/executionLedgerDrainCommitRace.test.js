import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// TASK-027 fix round 2 — the drain-side journal commit must hold the journal-local lock.
//
// drainJournal's commit used to do readFile(journal) -> prefix-check -> writeTextAtomic
// or fs.rm while holding ONLY the main ledger lock. appendJournalRecord serializes
// producers under a journal-local withAsyncLock, but the commit never joined it — so an
// acknowledged `journaled: true` append landing between the commit's readFile and its
// rm/rename was silently overwritten or deleted. This test forces exactly that window:
// it snapshot-stalls the commit's journal re-read, lets the racing producer append and
// return `journaled`, then releases the stalled read so the commit observes the stale
// prefix. Pre-fix the appended record is destroyed; post-fix the journal-local lock
// serializes the two critical sections and the record always survives.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

// Gate: while armed, the Nth readFile of the armed journal path snapshots the file and
// then stalls inside the read — widening the commit's read->rm window so a racing
// append deterministically lands inside it.
const journalReadGate = {
  armedPath: null,
  stallReadIndex: -1,
  stallMs: 0,
  seen: 0,
  stalledReads: 0,
};

// Lock directories the code under test has tried to take (async-lock acquires with mkdir).
const lockAttempts = new Set();

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  const wrapped = {
    ...actual,
    mkdir: async (...args) => {
      lockAttempts.add(String(args[0]));
      return actual.mkdir(...args);
    },
    readFile: async (...args) => {
      const target = String(args[0]);
      if (journalReadGate.armedPath === target) {
        journalReadGate.seen += 1;
        if (journalReadGate.seen === journalReadGate.stallReadIndex) {
          const snapshot = await actual.readFile(...args);
          journalReadGate.stalledReads += 1;
          await new Promise((resolve) => setTimeout(resolve, journalReadGate.stallMs));
          return snapshot;
        }
      }
      return actual.readFile(...args);
    },
  };
  return { ...wrapped, default: wrapped };
});

const ROUTE_STATE = {
  requestKey: 'req-1',
  source: 'skill-router',
  routeSummary: {
    line: 'task=local-fix',
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

let realRoot;

function routeStatePath() {
  return path.join(realRoot, '.claude/ukit/skill-router-state.json');
}

function ledgerFileFor(sessionId) {
  return path.join(realRoot, '.ukit/storage/cache/exec-ledger', `${sessionId}.json`);
}

function journalFileFor(ledgerFile) {
  return `${ledgerFile}.journal`;
}

function readLedger(ledgerFile) {
  return JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
}

function journalEventIds(ledgerFile) {
  try {
    return fs
      .readFileSync(journalFileFor(ledgerFile), 'utf8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line).eventId);
  } catch {
    return [];
  }
}

// A live foreign holder (pid 1 is always alive): the stale-reclaim path can never fire
// inside the short lock budget, so this dir reliably produces a busy outcome.
function holdLock(target) {
  fs.mkdirSync(`${target}.lock`, { recursive: true });
  fs.writeFileSync(
    path.join(`${target}.lock`, 'owner'),
    `${JSON.stringify({ pid: 1, token: 'test-holder', ts: Date.now() })}\n`,
    'utf8',
  );
}

function releaseLock(target) {
  fs.rmSync(`${target}.lock`, { recursive: true, force: true });
}

function record(sessionId, toolName, toolInput, toolUseId, toolOutput = { output: 'ok' }) {
  fs.writeFileSync(routeStatePath(), JSON.stringify({ ...ROUTE_STATE, sessionId }));
  return recordExecutionReceipt({
    projectRoot: realRoot,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: toolName,
      session_id: sessionId,
      tool_use_id: toolUseId,
      tool_input: toolInput,
      tool_output: toolOutput,
    },
    harness: 'claude-code',
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  realRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-ledger-race-'));
  fs.mkdirSync(path.join(realRoot, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(routeStatePath(), JSON.stringify(ROUTE_STATE));
  journalReadGate.armedPath = null;
  journalReadGate.stallReadIndex = -1;
  journalReadGate.stallMs = 0;
  journalReadGate.seen = 0;
  journalReadGate.stalledReads = 0;
  lockAttempts.clear();
});

afterEach(() => {
  journalReadGate.armedPath = null;
  fs.rmSync(realRoot, { recursive: true, force: true });
});

describe('TASK-027 drain-side journal commit vs racing append', () => {
  it('regression: an acknowledged journaled append racing the drain commit is never deleted', { timeout: 20_000 }, async () => {
    const sessionId = 'sess-drain-commit-race';
    const ledgerFile = ledgerFileFor(sessionId);
    const journalFile = journalFileFor(ledgerFile);
    const prior = {
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      receipts: [],
      writeSucceeded: false,
      bankedWrites: 0,
      updatedAt: 1,
    };
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify(prior));

    // One valid unreconciled record already sits in the journal, so the drainer's
    // commit path (fresh read -> rm) actually runs.
    const backlog = {
      v: 1,
      eventId: 'race-backlog-0',
      ts: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      promptKey: null,
      type: 'receipt',
      event: {
        receipt: {
          ts: 1,
          kind: 'write',
          toolName: 'Edit',
          toolUseId: 'race-backlog-id',
          success: true,
          file: 'src/backlog.js',
        },
        vibecode: false,
      },
    };
    fs.writeFileSync(journalFile, `${JSON.stringify(backlog)}\n`);

    // Producer W: hold the MAIN lock until its acquisition budget (~1.2s) expires so W
    // falls back to the journal path; hold the JOURNAL lock so W then parks on the
    // journal-local withAsyncLock — acknowledged only once its append lands.
    holdLock(ledgerFile);
    holdLock(journalFile);
    const writer = record(sessionId, 'Edit', { file_path: 'src/raced.js' }, 'id-raced', { output: 'done' });

    // W has given up the main lock once it asks for the journal lock. Watch for that request instead of
    // sleeping a fixed time: on a busy machine W starts late and would still get the released main lock.
    const parkStart = Date.now();
    while (!lockAttempts.has(`${journalFile}.lock`) && Date.now() - parkStart < 10_000) {
      await sleep(5);
    }
    expect(lockAttempts.has(`${journalFile}.lock`)).toBe(true);
    releaseLock(ledgerFile);

    // Arm the gate on the SECOND journal read: the drainer's drainJournal read is the
    // first; its commit's fresh-read is the second. The snapshot is taken BEFORE the
    // stall, so an append landing during the stall is invisible to the commit — the
    // exact read->rm window the round-2 finding describes.
    journalReadGate.armedPath = journalFile;
    journalReadGate.stallReadIndex = 2;
    journalReadGate.stallMs = 250;
    journalReadGate.seen = 0;
    journalReadGate.stalledReads = 0;

    const drainer = record(sessionId, 'Bash', { command: 'yarn test' }, 'id-drain-race', { output: 'pass', exitCode: 0 });

    // Pre-fix code ignores the journal lock in commit, so its fresh-read reaches the
    // gate while W is still parked on the journal lock: release the journal lock only
    // once the commit read is stalled, so W's acknowledged append lands squarely inside
    // the read->rm window. Post-fix the commit itself waits on the journal lock, so the
    // stall cannot begin while we hold it — fall through on the poll deadline instead.
    const pollStart = Date.now();
    while (journalReadGate.stalledReads < 1 && Date.now() - pollStart < 550) {
      await sleep(5);
    }
    releaseLock(journalFile);

    const [writerResult, drainerResult] = await Promise.all([writer, drainer]);

    // The producer was acknowledged as journaled: its record must exist somewhere —
    // still in the journal awaiting reconcile, or already applied into the ledger.
    expect(writerResult.journaled).toBe(true);
    expect(drainerResult.committed).toBe(true);

    // A subsequent acquire reconciles whatever the racing append left in the journal.
    const finalDrain = await record(sessionId, 'Read', { file_path: 'docs/MEMORY.md' }, 'id-final-race');
    expect(finalDrain.committed).toBe(true);

    const ledger = readLedger(ledgerFile);
    const survivingIds = new Set([
      ...journalEventIds(ledgerFile),
      ...(Array.isArray(ledger.journalSeen) ? ledger.journalSeen : []),
    ]);
    const ledgerToolUseIds = (ledger.receipts || []).map((receipt) => receipt.toolUseId);
    // The racing append (toolUseId id-raced) must not have vanished: pre-fix it was
    // appended between the commit's stale read and rm, then deleted with the file.
    expect(
      survivingIds.has(writerResult.eventId) || ledgerToolUseIds.includes('id-raced'),
      `journaled event ${writerResult.eventId} was lost: journal=${journalEventIds(ledgerFile)} seen=${ledger.journalSeen} receipts=${ledgerToolUseIds}`,
    ).toBe(true);
    // The backlog record reconciled normally.
    expect(ledgerToolUseIds).toContain('race-backlog-id');
  });
});
