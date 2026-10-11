import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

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
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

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

// Same key derivation as the ledger's monotone evidence bank (sha256, 16 hex chars), so
// the test can assert a reconciled write target is still banked after the receipt window
// has churned.
function bankKey(target) {
  return crypto.createHash('sha256').update(String(target)).digest('hex').slice(0, 16);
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

  it('regression: a >128-event contention burst preserves every unreconciled receipt', { timeout: 20_000 }, async () => {
    const sessionId = 'sess-journal-burst-over-cap';
    const ledgerFile = ledgerFileFor(sessionId);
    const capacity = 128;
    const burstSize = 4;
    // One slot short of the cap: the burst journals the 128th record and then overflows,
    // reproducing the reviewer's "events past 128 while the lock stays contended" regime.
    const backlogSize = capacity - 1;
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

    // Backlog: capacity-many valid, still-unreconciled receipts — every one distinct
    // evidence. Parsed by the real drain protocol exactly like a genuine journal.
    const backlog = Array.from({ length: backlogSize }, (_, index) => ({
      v: 1,
      eventId: `burst-backlog-${index}`,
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
          toolUseId: `backlog-id-${index}`,
          success: true,
          file: `src/file-${index}.js`,
        },
        vibecode: false,
      },
    }));
    fs.writeFileSync(journalFileFor(ledgerFile), `${backlog.map((entry) => JSON.stringify(entry)).join('\n')}\n`);
    // A lock starved past the cap: the burst can only journal (or backpressure), never
    // reconcile, so this is the exact regime the reviewer's finding described.
    holdLock(ledgerFile);

    const burst = await Promise.all(
      Array.from({ length: burstSize }, (_, index) => record(
        sessionId,
        'Edit',
        { file_path: `src/burst-${index}.js` },
        `burst-id-${index}`,
        { output: 'done' },
      )),
    );

    // Every burst attempt resolves to an explicit outcome — committed, journaled, or an
    // explicit fail-closed rejection. Never an undefined/silent drop.
    for (const result of burst) {
      expect(typeof result.eventId).toBe('string');
      expect(result.committed === true || result.journaled === true || result.rejected === true).toBe(true);
    }

    // The finding: a burst past the record cap must not rewrite the unlocked journal and
    // delete its prefix. Every backlog receipt must still be present — retained for the
    // next lock holder, or explicitly accounted for. None may silently vanish.
    const retainedLines = journalRecords(ledgerFile).map((line) => JSON.parse(line));
    const retainedIds = new Set(retainedLines.map((entry) => entry.eventId));
    expect(backlog.filter((entry) => !retainedIds.has(entry.eventId)).map((entry) => entry.eventId)).toEqual([]);

    // Boundary behaviour at the producer cap: exactly the one free slot absorbs a burst
    // event; the rest are explicitly rejected under backpressure. The journal never
    // exceeds MAX_JOURNAL_RECORDS — it is never rewritten to make room (pre-fix, the
    // rewrite kept only the newest half and deleted the prefix).
    expect(retainedLines.length).toBeLessThanOrEqual(capacity);
    expect(burst.filter((result) => result.journaled)).toHaveLength(capacity - backlogSize);
    expect(burst.filter((result) => result.rejected)).toHaveLength(burstSize - (capacity - backlogSize));
    expect(burst.filter((result) => result.rejected).every((result) => result.reason === 'journal-full')).toBe(true);

    // Burst events that reported `journaled` must be in the journal too (their own record
    // was accepted); events rejected under backpressure are explicitly absent by design.
    const journaledBurstFiles = [];
    for (const result of burst) {
      if (!result.journaled) continue;
      const line = retainedLines.find((entry) => entry.eventId === result.eventId);
      expect(line).toBeTruthy();
      journaledBurstFiles.push(line.event.receipt.file);
    }

    // Release and reconcile under the next acquired lock. The monotone evidence bank is
    // never evicted by recency, so it is the loss-proof record of what actually landed.
    releaseLock(ledgerFile);
    const drained = await record(sessionId, 'Bash', { command: 'yarn test' }, 'burst-drain', { output: 'pass', exitCode: 0 });
    expect(drained.committed).toBe(true);

    const ledger = readLedger(ledgerFile);
    const banked = ledger.bankedWrites || {};
    // Not one of the 128 backlog receipts was silently dropped (pre-fix: events 0-63 gone).
    expect(backlog.filter((entry) => banked[bankKey(entry.event.receipt.file)] !== true).map((entry) => entry.eventId))
      .toEqual([]);
    for (const file of journaledBurstFiles) {
      expect(banked[bankKey(file)]).toBe(true);
    }
    expect(ledger.journalQuarantined || 0).toBe(0);
    expect(journalRecords(ledgerFile)).toHaveLength(0);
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

describe('TASK-003 F-4: journal-full still advances the continuation counter', () => {
  // F-4: at MAX_JOURNAL_RECORDS=128 every continuation event was rejected, so
  // MAX_CONTINUATIONS=6 fired several bounces late (or never, while the lock stayed
  // contended). The counter is STATE, not a journal row — a journal-full continuation
  // must still land in a sidecar the evaluator merges.
  const SESSION = 'sess-journal-full-continuation';

  function fillJournal(ledgerFile) {
    const records = Array.from({ length: 128 }, (_, index) => ({
      v: 1,
      eventId: `backlog-${index}`,
      ts: index + 1,
      sessionKey: SESSION,
      sessionId: SESSION,
      requestKey: 'req-1',
      promptKey: null,
      type: 'receipt',
      event: {
        receipt: { ts: index + 1, kind: 'write', toolName: 'Edit', toolUseId: `id-${index}`, success: true, file: `src/f-${index}.js` },
        vibecode: false,
      },
    }));
    fs.writeFileSync(journalFileFor(ledgerFile), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  }

  it('regression: a journal-full continuation still reaches MAX_CONTINUATIONS', { timeout: 20_000 }, async () => {
    const { incrementContinuation, markNotified, readExecutionLedger, evaluateCompletion } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      version: 1,
      sessionKey: SESSION,
      sessionId: SESSION,
      requestKey: 'req-1',
      continuationRequestKey: 'req-1',
      continuationCount: 5, // one tick short of the cap
      noProgressCount: 0,
      receipts: [],
      updatedAt: 1,
      lastContinuationAt: 1,
    }));
    fillJournal(ledgerFile);
    holdLock(ledgerFile); // live foreign owner → every ledger acquisition is busy

    const payload = { session_id: SESSION };

    // The 6th continuation cannot journal (full) and cannot commit (busy) — but the
    // counter must still advance so the cap fires on time.
    const sixth = await incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 });
    expect(sixth.committed).toBeFalsy();
    expect(sixth.journaled).toBeFalsy();

    const merged = await readExecutionLedger(realRoot, payload);
    expect(merged.continuationCount).toBe(6);

    // The evaluator sees the capped count: final notice first...
    const notice = evaluateCompletion({ state: ROUTE_STATE, ledger: merged });
    expect(notice.continue).toBe(true);
    expect(notice.finalNotice).toBe(true);

    // ...then the notified tick (also journal-full) must land too...
    await markNotified(realRoot, payload, null, { deadlineMs: 60 });
    const afterNotice = await readExecutionLedger(realRoot, payload);
    expect(afterNotice.notified).toBe(true);

    // ...so the very next stop releases capped instead of bouncing forever.
    const capped = evaluateCompletion({ state: ROUTE_STATE, ledger: afterNotice });
    expect(capped.continue).toBe(false);
    expect(capped.capped).toBe(true);
  });

  it('the next acquired lock folds sidecar ticks into the ledger and clears the sidecar', { timeout: 20_000 }, async () => {
    const { incrementContinuation, readExecutionLedger } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      version: 1,
      sessionKey: SESSION,
      sessionId: SESSION,
      requestKey: 'req-1',
      continuationRequestKey: 'req-1',
      continuationCount: 5,
      receipts: [],
      updatedAt: 1,
      lastContinuationAt: 1,
    }));
    fillJournal(ledgerFile);
    holdLock(ledgerFile);

    const payload = { session_id: SESSION };
    await incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 });
    expect((await readExecutionLedger(realRoot, payload)).continuationCount).toBe(6);

    // Lock frees: the next committed event must persist the sidecar count into the
    // main ledger (not lose it, not double it) and remove the sidecar.
    releaseLock(ledgerFile);
    const drained = await record(SESSION, 'Bash', { command: 'yarn test' }, 'id-fold', { output: 'pass', exitCode: 0 });
    expect(drained.committed).toBe(true);

    const ledger = readLedger(ledgerFile);
    expect(ledger.continuationCount).toBe(6);
    expect(fs.existsSync(`${ledgerFile}.continuations.json`)).toBe(false);
  });

  it('regression: a notified sidecar tick on an unchanged base stamp still merges — no infinite finalNotice', { timeout: 20_000 }, async () => {
    const { markNotified, readExecutionLedger, evaluateCompletion } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    // Ledger already at the cap with a committed continuation stamp T. The
    // notified tick inherits T as its base — pre-fix the sidecar wrote
    // lastContinuationAt=T, the merge gate (sidecarAt > ledgerAt) skipped it,
    // and every stop re-emitted finalNotice forever under contention.
    fs.writeFileSync(ledgerFile, JSON.stringify({
      version: 1,
      sessionKey: SESSION,
      sessionId: SESSION,
      requestKey: 'req-1',
      continuationRequestKey: 'req-1',
      continuationCount: 6,
      noProgressCount: 0,
      receipts: [],
      updatedAt: 1700000000000,
      lastContinuationAt: 1700000000000,
    }));
    fillJournal(ledgerFile);
    holdLock(ledgerFile);

    const payload = { session_id: SESSION };
    const notified = await markNotified(realRoot, payload, null, { deadlineMs: 60 });
    expect(notified.counted).toBe(true);

    const merged = await readExecutionLedger(realRoot, payload);
    expect(merged.notified).toBe(true);
    expect(merged.continuationCount).toBe(6);

    const decision = evaluateCompletion({ state: ROUTE_STATE, ledger: merged });
    expect(decision.continue).toBe(false);
    expect(decision.capped).toBe(true);
    expect(decision.finalNotice).toBeUndefined();
  });

  it('regression: sidecar ticks on a missing main ledger are visible and survive the next commit', { timeout: 20_000 }, async () => {
    const { incrementContinuation, readExecutionLedger } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    // No main ledger file at all: pre-fix mergeContinuationSidecar returned null
    // (ticks invisible to evaluators) and the next committed write deleted the
    // sidecar unread — the tick was permanently lost and the cap fired late.
    fillJournal(ledgerFile);
    holdLock(ledgerFile);

    const payload = { session_id: SESSION };
    const tick = await incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 });
    expect(tick.counted).toBe(true);

    const merged = await readExecutionLedger(realRoot, payload);
    expect(merged).not.toBeNull();
    expect(merged.continuationCount).toBe(1);

    // Lock frees: the next committed write must fold the sidecar count into the
    // main ledger instead of deleting the sidecar unread.
    releaseLock(ledgerFile);
    const drained = await record(SESSION, 'Bash', { command: 'yarn test' }, 'id-fold-missing', { output: 'pass', exitCode: 0 });
    expect(drained.committed).toBe(true);

    const ledger = readLedger(ledgerFile);
    expect(ledger.continuationCount).toBe(1);
    expect(fs.existsSync(`${ledgerFile}.continuations.json`)).toBe(false);
  });

  it('edge:concurrent — two continuations ticking the same sidecar both persist (W3-LED1)', { timeout: 20_000 }, async () => {
    const { incrementContinuation, readExecutionLedger } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fillJournal(ledgerFile);
    holdLock(ledgerFile); // main lock busy → every tick takes the sidecar path

    const payload = { session_id: SESSION };
    // Two racing ticks on the same sidecar: an unlocked read-merge-write lets
    // the second overwrite the first (lost tick). Under the sidecar lock both
    // must land.
    const [first, second] = await Promise.all([
      incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 }),
      incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 }),
    ]);

    expect(first.counted).toBe(true);
    expect(second.counted).toBe(true);
    const merged = await readExecutionLedger(realRoot, payload);
    expect(merged.continuationCount).toBe(2);
  });

  it('regression: the sidecar RMW fails closed under a foreign sidecar lock — no unlocked write', { timeout: 20_000 }, async () => {
    const { incrementContinuation, readExecutionLedger } =
      await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const ledgerFile = ledgerFileFor(SESSION);
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fillJournal(ledgerFile);
    holdLock(ledgerFile); // main lock busy → tick takes the sidecar path

    const payload = { session_id: SESSION };

    // A racing holder has the sidecar RMW mid-flight: a second tick must fail
    // closed instead of clobbering the holder's read-merge-write window.
    const sidecarFile = `${ledgerFile}.continuations.json`;
    holdLock(sidecarFile);
    const second = await incrementContinuation(realRoot, payload, null, 'req-1', null, { deadlineMs: 60 });
    expect(second.counted).toBeFalsy();
    expect(second.rejected).toBe(true);

    // The holder's own tick landed and survives — the rejected write never
    // touched the sidecar.
    releaseLock(sidecarFile);
    const merged = await readExecutionLedger(realRoot, payload);
    expect(merged?.continuationCount ?? 0).toBe(0);
  });
});
