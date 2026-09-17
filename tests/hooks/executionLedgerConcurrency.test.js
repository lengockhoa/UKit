import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt } from '../../templates/.claude/ukit/runtime/execution-ledger.mjs';

// TASK-027 — preserve execution-ledger evidence on lock timeout.
//
// The ledger used to lock fail-OPEN: when the lock wait expired, the read-modify-write
// ran unlocked, so the most contended moments were exactly when receipts/evidence were
// lost or duplicated. The contract under test:
//   1. An expired/aborted lock acquisition NEVER mutates the main ledger.
//   2. The event is appended ONCE to a bounded per-session journal (<ledger>.journal).
//   3. The next caller that acquires the lock reconciles journaled events into the main
//      ledger (inside its own deadline), idempotently by eventId.
//   4. Journal protocol: route-scoped records, malformed lines quarantined (never
//      applied, never blocking valid records), torn trailing lines (crash mid-append)
//      quarantined too, and the main ledger stays parseable throughout.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'templates/.claude/ukit/runtime/execution-ledger.mjs');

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

function quarantineFileFor(ledgerFile) {
  return `${ledgerFile}.journal.quarantine`;
}

function readLedger(ledgerFile) {
  return JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
}

function journalRecords(ledgerFile) {
  try {
    return fs
      .readFileSync(journalFileFor(ledgerFile), 'utf8')
      .split('\n')
      .filter((line) => line.trim());
  } catch {
    return [];
  }
}

// A live foreign holder (pid 1 is always alive): the stale-reclaim path can never fire
// inside the short lock budget, so this dir reliably produces a busy outcome.
function holdLock(ledgerFile) {
  fs.mkdirSync(`${ledgerFile}.lock`, { recursive: true });
  fs.writeFileSync(
    path.join(`${ledgerFile}.lock`, 'owner'),
    `${JSON.stringify({ pid: 1, token: 'test-holder', ts: Date.now() })}\n`,
    'utf8',
  );
}

function releaseLock(ledgerFile) {
  fs.rmSync(`${ledgerFile}.lock`, { recursive: true, force: true });
}

function record(sessionId, toolName, toolInput, toolUseId, toolOutput = { output: 'ok' }) {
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

beforeEach(() => {
  realRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-ledger-conc-'));
  fs.mkdirSync(path.join(realRoot, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(routeStatePath(), JSON.stringify(ROUTE_STATE));
  // The module under test resolves its sibling imports relative to the repo templates
  // dir; assert the pair it ships with actually exists so a missing runtime file fails
  // loudly here instead of as a confusing import error.
  expect(fs.existsSync(ledgerScript)).toBe(true);
});

afterEach(() => {
  fs.rmSync(realRoot, { recursive: true, force: true });
});

describe('TASK-027 ledger lock-timeout journal protocol', () => {
  it('regression: lock timeout during an evidence write leaves main state untouched and journals the event once', { timeout: 15_000 }, async () => {
    const sessionId = 'sess-timeout';
    const ledgerFile = ledgerFileFor(sessionId);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    const prior = {
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      writeSucceeded: false,
      verificationSucceeded: false,
      receipts: [{ ts: 1, kind: 'write', success: false, toolName: 'Edit' }],
      continuationCount: 1,
      updatedAt: 1,
    };
    fs.writeFileSync(ledgerFile, JSON.stringify(prior));
    holdLock(ledgerFile);

    const startedAt = Date.now();
    const result = await record(sessionId, 'Edit', { file_path: 'src/a.js' }, 'id-timeout', { output: 'done' });
    const elapsedMs = Date.now() - startedAt;

    // Fail-closed envelope: the event was journaled, not committed.
    expect(result.journaled).toBe(true);
    expect(result.committed).toBeFalsy();
    expect(typeof result.eventId).toBe('string');
    expect(result.eventId.length).toBeGreaterThan(0);

    // Well inside the hook-chain child budget (4s) under the 1.2s fail-closed slice.
    expect(elapsedMs).toBeLessThan(4000);

    // Main state untouched: no unlocked read-modify-write happened.
    expect(readLedger(ledgerFile)).toEqual(prior);

    // Journaled exactly once, route-scoped, with safe receipt metadata.
    const lines = journalRecords(ledgerFile);
    expect(lines).toHaveLength(1);
    const journalRecord = JSON.parse(lines[0]);
    expect(journalRecord.eventId).toBe(result.eventId);
    expect(journalRecord.type).toBe('receipt');
    expect(journalRecord.sessionKey).toBe(sessionId);
    expect(journalRecord.sessionId).toBe(sessionId);
    expect(journalRecord.event.receipt.kind).toBe('write');
    expect(journalRecord.event.receipt.file).toBe('src/a.js');
    expect(journalRecord.event.receipt.toolUseId).toBe('id-timeout');
    // Journal records carry metadata only — never tool output bodies.
    expect(journalRecord.event.receipt).not.toHaveProperty('error');
    expect(journalRecord.event.receipt).not.toHaveProperty('output');

    // Reconciliation under the next acquired lock, within that caller's call.
    releaseLock(ledgerFile);
    const drained = await record(sessionId, 'Bash', { command: 'yarn test' }, 'id-drain', { output: 'pass', exitCode: 0 });
    expect(drained.committed).toBe(true);
    const ledger = readLedger(ledgerFile);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.receipts.filter((receipt) => receipt.toolUseId).map((receipt) => receipt.toolUseId))
      .toEqual(['id-timeout', 'id-drain']);
    expect(journalRecords(ledgerFile)).toHaveLength(0);
  });

  it('happy: an uncontended write commits directly and the journal stays empty', async () => {
    const sessionId = 'sess-happy';
    const ledgerFile = ledgerFileFor(sessionId);

    const result = await record(sessionId, 'Edit', { file_path: 'src/a.js' }, 'id-happy', { output: 'done' });

    expect(result.committed).toBe(true);
    expect(result.journaled).toBeFalsy();
    expect(typeof result.eventId).toBe('string');

    const ledger = readLedger(ledgerFile);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.receipts).toHaveLength(1);
    expect(ledger.receipts[0].toolUseId).toBe('id-happy');
    expect(fs.existsSync(journalFileFor(ledgerFile))).toBe(false);
  });

  it('edge: 16 concurrent writers reconcile without evidence loss or duplication', { timeout: 20_000 }, async () => {
    const sessionId = 'sess-race-16';
    const ledgerFile = ledgerFileFor(sessionId);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    holdLock(ledgerFile);

    // All 16 writers hit the busy lock, exhaust their budget, and journal concurrently.
    const writers = Array.from({ length: 16 }, (_, index) => {
      const kind = index % 3;
      if (kind === 0) return record(sessionId, 'Edit', { file_path: `src/file-${index}.js` }, `id-${index}`, { output: 'done' });
      if (kind === 1) return record(sessionId, 'Read', { file_path: `src/file-${index}.js` }, `id-${index}`);
      return record(sessionId, 'Bash', { command: `yarn test file-${index}` }, `id-${index}`, { output: 'pass', exitCode: 0 });
    });
    const results = await Promise.all(writers);
    expect(results).toHaveLength(16);
    for (const result of results) {
      expect(result.journaled).toBe(true);
      expect(result.committed).toBeFalsy();
    }
    expect(journalRecords(ledgerFile)).toHaveLength(16);
    const journaledIds = journalRecords(ledgerFile).map((line) => JSON.parse(line).eventId);
    expect(new Set(journaledIds).size).toBe(16);

    // Release; the next acquired lock reconciles all 16 journaled events.
    releaseLock(ledgerFile);
    const drained = await record(sessionId, 'Read', { file_path: 'docs/MEMORY.md' }, 'id-final');
    expect(drained.committed).toBe(true);

    const ledger = readLedger(ledgerFile);
    expect(ledger.receipts).toHaveLength(17);
    const toolUseIds = ledger.receipts.map((receipt) => receipt.toolUseId);
    expect(new Set(toolUseIds).size).toBe(17);
    for (let index = 0; index < 16; index += 1) {
      expect(toolUseIds).toContain(`id-${index}`);
    }
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.sourceSucceeded).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
    // Dedupe memory is bounded and carries every applied journal event exactly once.
    expect(ledger.journalSeen).toHaveLength(16);
    expect(new Set(ledger.journalSeen).size).toBe(16);
    expect(journalRecords(ledgerFile)).toHaveLength(0);
  });

  it('overflow: a full journal rejects new evidence without deleting unreconciled records', { timeout: 15_000 }, async () => {
    const sessionId = 'sess-journal-overflow';
    const ledgerFile = ledgerFileFor(sessionId);
    const prior = {
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      receipts: [],
      writeSucceeded: false,
      continuationCount: 0,
      updatedAt: 1,
    };
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify(prior));

    // Fill the bounded journal with valid, still-unreconciled evidence without spending
    // 128 lock-timeout slices. Every record is parseable by the real drain protocol.
    const capacity = 128;
    const records = Array.from({ length: capacity }, (_, index) => ({
      v: 1,
      eventId: `journal-${index}`,
      ts: index + 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      promptKey: null,
      type: 'receipt',
      event: {
        receipt: {
          ts: index + 1,
          kind: 'write',
          toolName: 'Edit',
          toolUseId: `id-${index}`,
          success: true,
          file: `src/file-${index}.js`,
        },
        vibecode: false,
      },
    }));
    fs.writeFileSync(journalFileFor(ledgerFile), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
    holdLock(ledgerFile);

    const result = await record(
      sessionId,
      'Edit',
      { file_path: 'src/overflow.js' },
      'id-overflow',
      { output: 'done' },
    );

    // Bounded backpressure is fail-closed: retain every existing unreconciled record and
    // explicitly reject the new event rather than silently dropping the journal prefix.
    expect(result.rejected).toBe(true);
    expect(result.journaled).toBeFalsy();
    expect(result.reason).toBe('journal-full');
    expect(readLedger(ledgerFile)).toEqual(prior);
    const retained = journalRecords(ledgerFile);
    expect(retained).toHaveLength(capacity);
    const retainedIds = retained.map((line) => JSON.parse(line).eventId);
    expect(new Set(retainedIds)).toEqual(new Set(records.map((record) => record.eventId)));
    expect(retained.some((line) => line.includes('id-overflow'))).toBe(false);
  });

  it('edge: concurrent journal admission never exceeds the bounded producer capacity', { timeout: 20_000 }, async () => {
    const sessionId = 'sess-journal-admission-race';
    const ledgerFile = ledgerFileFor(sessionId);
    const capacity = 128;
    const prior = {
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      receipts: [],
      writeSucceeded: false,
      continuationCount: 0,
      updatedAt: 1,
    };
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify(prior));

    // Leave one journal slot and make every producer contend for that same slot. The
    // journal-local admission lock must serialize the read/check/append sequence.
    const records = Array.from({ length: capacity - 1 }, (_, index) => ({
      v: 1,
      eventId: `admission-${index}`,
      ts: index + 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      promptKey: null,
      type: 'receipt',
      event: {
        receipt: {
          ts: index + 1,
          kind: 'write',
          toolName: 'Edit',
          toolUseId: `admission-id-${index}`,
          success: true,
          file: `src/admission-${index}.js`,
        },
        vibecode: false,
      },
    }));
    fs.writeFileSync(journalFileFor(ledgerFile), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
    holdLock(ledgerFile);

    const results = await Promise.all(
      Array.from({ length: 16 }, (_, index) => record(
        sessionId,
        'Edit',
        { file_path: `src/race-${index}.js` },
        `race-id-${index}`,
        { output: 'done' },
      )),
    );

    expect(results.filter((result) => result.journaled)).toHaveLength(1);
    expect(results.filter((result) => result.rejected)).toHaveLength(15);
    expect(results.every((result) => result.eventId)).toBe(true);
    const retained = journalRecords(ledgerFile);
    expect(retained).toHaveLength(capacity);
    expect(new Set(retained.slice(0, capacity - 1).map((line) => JSON.parse(line).eventId)))
      .toEqual(new Set(records.map((record) => record.eventId)));
    expect(retained.slice(capacity - 1).some((line) => line.includes('race-id-'))).toBe(true);
  });

  it('edge: a malformed journal record is quarantined and reported while valid records continue', async () => {
    const sessionId = 'sess-malformed';
    const ledgerFile = ledgerFileFor(sessionId);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });

    // Produce one genuine journaled record via the timeout path.
    holdLock(ledgerFile);
    const journaled = await record(sessionId, 'Edit', { file_path: 'src/a.js' }, 'id-j1', { output: 'done' });
    expect(journaled.journaled).toBe(true);
    releaseLock(ledgerFile);

    // Corrupt the journal the way a crash or a bad writer would: one garbage line and
    // one torn (truncated) JSON line.
    fs.appendFileSync(journalFileFor(ledgerFile), 'not-json at all\n');
    fs.appendFileSync(journalFileFor(ledgerFile), '{"v":1,"eventId":"torn"\n');

    const drained = await record(sessionId, 'Bash', { command: 'yarn test' }, 'id-drain', { output: 'pass', exitCode: 0 });
    expect(drained.committed).toBe(true);
    expect(drained.quarantined).toBe(2);

    // Valid record applied; malformed ones quarantined, never applied.
    const ledger = readLedger(ledgerFile); // parses
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.receipts.map((receipt) => receipt.toolUseId)).toEqual(['id-j1', 'id-drain']);
    expect(ledger.journalQuarantined).toBe(2);

    const quarantine = fs.readFileSync(quarantineFileFor(ledgerFile), 'utf8');
    expect(quarantine).toContain('not-json at all');
    expect(quarantine).toContain('{"v":1,"eventId":"torn"');

    // Journal fully consumed; a later drain does not duplicate the applied records.
    expect(journalRecords(ledgerFile)).toHaveLength(0);
    const again = await record(sessionId, 'Read', { file_path: 'docs/MEMORY.md' }, 'id-again');
    expect(again.committed).toBe(true);
    const afterAgain = readLedger(ledgerFile);
    expect(afterAgain.receipts.filter((receipt) => receipt.toolUseId === 'id-j1')).toHaveLength(1);
    expect(afterAgain.receipts).toHaveLength(3);
  });

  it('crash: a writer that exits before the rename leaves the prior main ledger parseable', async () => {
    const sessionId = 'sess-crash';
    const ledgerFile = ledgerFileFor(sessionId);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    const prior = {
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'req-1',
      writeSucceeded: false,
      receipts: [{ ts: 1, kind: 'write', success: true, toolName: 'Edit' }],
      continuationCount: 2,
      updatedAt: 1,
    };
    fs.writeFileSync(ledgerFile, JSON.stringify(prior));
    expect(() => JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))).not.toThrow();

    // The exact on-disk debris a killed writer leaves between writeFile and rename: an
    // orphan temp file holding a partial new state. It must be ignored — never read as
    // ledger state, never block later writes.
    const orphanTemp = `${ledgerFile}.999-7-crashedwriter.tmp`;
    fs.writeFileSync(orphanTemp, '{"version":1,"writeSucceeded":true,"TRUNC');

    const result = await record(sessionId, 'Bash', { command: 'yarn test' }, 'id-crash', { output: 'pass', exitCode: 0 });
    expect(result.committed).toBe(true);

    const ledger = readLedger(ledgerFile); // parseable after the interrupted-write debris
    expect(ledger.continuationCount).toBe(2); // prior state carried, not clobbered
    expect(ledger.receipts.filter((receipt) => receipt.toolUseId).map((receipt) => receipt.toolUseId))
      .toEqual(['id-crash']);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(fs.existsSync(orphanTemp)).toBe(true);
  });
});
