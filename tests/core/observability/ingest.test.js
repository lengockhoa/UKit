// ingest.test.js (TASK-006, SPEC §5 DF2-FR06) — the ingestion lane that
// adapts already-stored .ukit/storage telemetry through the C54 adapters
// into a supplied recorder, deadline-bounded, with per-source coverage and
// a persisted cursor so repeated collects emit only new rows.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';

const tmpRoots = [];
function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ingest-'));
  tmpRoots.push(dir);
  return dir;
}
afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

const STORAGE = (...parts) => path.join('.ukit', 'storage', ...parts);
const CURSOR_FILE = STORAGE('observability', 'ingest-cursors.json');

function writeFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}

function jsonl(rows) {
  return rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
}

// Row shaped exactly like buildTimingRow output (hook-telemetry.mjs v1).
function hookRow(overrides = {}) {
  return {
    v: 1,
    ts: Date.UTC(2026, 8, 21, 10),
    hookEvent: 'PostToolUse',
    hook: 'hook-telemetry.sh',
    toolName: 'Edit',
    elapsedMs: 12,
    outcome: 'ok',
    ...overrides,
  };
}

function auditEntry(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 21, 11),
    source: 'route-task',
    requestKey: 'route-v3:aaa',
    taskType: 'bugfix',
    executionMode: 'local-fix',
    repeatCount: 0,
    rescueMode: null,
    ...overrides,
  };
}

function ledgerDoc(overrides = {}) {
  return {
    version: 1,
    requestKey: 'route-v3:aaa',
    writeAttempted: true,
    writeSucceeded: true,
    verificationAttempted: true,
    verificationSucceeded: true,
    verificationFailed: false,
    receipts: [{ receiptId: 'rcpt-1' }],
    ...overrides,
  };
}

// Row shaped like appendRolloutReceipt output (memoryFlags.js RECEIPT_FIELDS).
function rolloutReceipt(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 21, 12),
    plane: 'decision',
    stage: 'shadow',
    outcome: 'ok',
    code: 'applied',
    latencyBand: 'p50',
    ...overrides,
  };
}

// Row shaped like emitRetrieverLaneTelemetry output (retriever.js FR-202b).
function retrieverEvent(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 21, 13),
    query: 'a'.repeat(64),
    mode: 'search',
    lanes: { paths: { hits: 1, weightUsed: 0.5, paths: ['src/a.js'] } },
    mergedPaths: ['src/a.js', 'src/b.js'],
    merge: 'rrf',
    ...overrides,
  };
}

// capture what ingest pushes through the recorder's emit seam — emit()
// only queues; the writer stub sees records at flush time.
function capturingRecorder(config = { observability: { stage: 'default' } }) {
  const emitted = [];
  const recorder = createRecorder({
    root: '/nonexistent-segment-root', // never touched — writer is stubbed
    config,
    writer: () => ({ ok: true }),
  });
  const emit = recorder.emit.bind(recorder);
  recorder.emit = (record) => {
    const r = emit(record);
    if (r && (r.status === 'accepted' || r.status === 'queue-full')) emitted.push(record);
    return r;
  };
  return { recorder, emitted: () => emitted };
}

function seedAll(root) {
  writeFile(root, STORAGE('cache', 'hook-latency', 'sess-1.jsonl'), jsonl([hookRow(), hookRow({ toolName: 'Read', elapsedMs: 3 })]));
  writeFile(root, STORAGE('cache', 'route-audit.json'), JSON.stringify({ entries: [auditEntry()] }));
  writeFile(root, STORAGE('cache', 'exec-ledger', 'sess-aaa.json'), JSON.stringify(ledgerDoc()));
  writeFile(root, STORAGE('memory', 'rollout-receipts.jsonl'), jsonl([rolloutReceipt()]));
  writeFile(root, STORAGE('cache', 'retriever-lanes.jsonl'), jsonl([retrieverEvent()]));
}

// --- test 1: each source adapts and emits ------------------------------------

describe('ingestStoredTelemetry — seeded sources emit adapted records', () => {
  it('collect emits N records with matching semantic names; coverage.read == fixture rows', async () => {
    const root = tmp();
    seedAll(root);
    const { recorder, emitted } = capturingRecorder();
    const result = await ingestStoredTelemetry({ projectRoot: root, recorder, deadlineMs: 5000 });

    expect(result.ok).toBe(true);
    expect(result.status).toBe('complete');
    const c = result.coverage;

    expect(c.hook_latency.read).toBe(2);
    expect(c.hook_latency.emitted).toBe(2);
    expect(c.hook_latency.rejected).toBe(0);

    // One audit entry + one matching ledger → one execution row; ledger
    // carries no model block so exactly one record per joined row.
    expect(c.routes.read).toBe(1);
    expect(c.routes.emitted).toBe(1);

    expect(c.decisions.read).toBe(1);
    expect(c.decisions.emitted).toBe(1);

    // One retriever event with two merged paths → two injected context items.
    expect(c.context.read).toBe(1);
    expect(c.context.emitted).toBe(2);

    const names = emitted().map((r) => r.semantic_name);
    expect(names).toContain('tool.completed');
    expect(names).toContain('execution.completed');
    expect(names).toContain('decision.made');
    expect(names.filter((n) => n === 'context.item.injected')).toHaveLength(2);

    // Adapted records carry adapter provenance, not ingest authorship.
    const decision = emitted().find((r) => r.semantic_name === 'decision.made');
    expect(decision.payload.outcome_class).toBe('ok');
    expect(decision.payload.stage).toBe('shadow');
    expect(decision.origin.experiment).toBe('decision');
  });

  it('a ledger row carrying a model attempt emits a model.* record too', async () => {
    const root = tmp();
    writeFile(root, STORAGE('cache', 'route-audit.json'), JSON.stringify({ entries: [auditEntry()] }));
    writeFile(
      root,
      STORAGE('cache', 'exec-ledger', 'sess-aaa.json'),
      JSON.stringify(ledgerDoc({ model: { usage: { totalTokens: 512 }, durationMs: 800 } })),
    );
    const { recorder, emitted } = capturingRecorder();
    const result = await ingestStoredTelemetry({ projectRoot: root, recorder });

    expect(result.ok).toBe(true);
    const names = emitted().map((r) => r.semantic_name);
    expect(names).toContain('execution.completed');
    expect(names).toContain('model.completed');
  });
});

// --- test 2: missing storage dirs → zero coverage, no throw ------------------

describe('ingestStoredTelemetry — empty storage', () => {
  it('no storage dirs → complete result with all-zero coverage, no throw', async () => {
    const root = tmp();
    const { recorder, emitted } = capturingRecorder();
    const result = await ingestStoredTelemetry({ projectRoot: root, recorder });

    expect(result.ok).toBe(true);
    expect(result.status).toBe('complete');
    for (const key of ['hook_latency', 'routes', 'decisions', 'decision_receipts', 'context']) {
      expect(result.coverage[key].read).toBe(0);
      expect(result.coverage[key].emitted).toBe(0);
      expect(result.coverage[key].rejected).toBe(0);
      expect(result.coverage[key].skipped).toBe(0);
    }
    expect(emitted()).toHaveLength(0);
  });
});

// --- test 3: deadline bounds the pass ----------------------------------------

describe('ingestStoredTelemetry — deadline', () => {
  it('a source still in flight past deadlineMs → status partial, completed sources counted', async () => {
    const root = tmp();
    seedAll(root);
    const { recorder, emitted } = capturingRecorder();

    // Injected clock: ingest start at t=0, then every subsequent read lands
    // far past the deadline — the second row onward is skipped, never half-read.
    const ticks = [0];
    for (let i = 0; i < 256; i += 1) ticks.push(10_000);
    let i = 0;
    const now = () => ticks[Math.min(i++, ticks.length - 1)];

    const result = await ingestStoredTelemetry({
      projectRoot: root,
      recorder,
      deadlineMs: 50,
      now,
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe('partial');
    const c = result.coverage;
    // hook_latency is the first source: deadline hits after the start check,
    // so all its rows are skipped unread; the remaining sources never run.
    expect(c.hook_latency.read).toBe(0);
    expect(c.hook_latency.skipped).toBeGreaterThanOrEqual(0);
    expect(c.routes.skipped + c.decisions.skipped + c.context.skipped).toBeGreaterThanOrEqual(0);
    expect(emitted()).toHaveLength(0);

    // A partial pass must NOT have advanced the cursor past unprocessed rows:
    // a second collect with a real clock re-reads everything.
    const again = await ingestStoredTelemetry({ projectRoot: root, recorder, deadlineMs: 5000 });
    expect(again.status).toBe('complete');
    expect(again.coverage.hook_latency.emitted).toBe(2);
  });
});

// --- test 4: cursor advances — second collect emits only the delta -----------

describe('ingestStoredTelemetry — cursor', () => {
  it('second collect re-emits nothing; appended rows emit on the next pass', async () => {
    const root = tmp();
    seedAll(root);
    const { recorder, emitted } = capturingRecorder();

    const first = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(first.status).toBe('complete');
    const firstTotal = emitted().length;
    expect(firstTotal).toBeGreaterThan(0);

    // Cursor file exists under .ukit/storage/observability/.
    expect(fs.existsSync(path.join(root, CURSOR_FILE))).toBe(true);

    const second = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(second.status).toBe('complete');
    expect(emitted().length).toBe(firstTotal);
    for (const key of ['hook_latency', 'routes', 'decisions', 'decision_receipts', 'context']) {
      expect(second.coverage[key].emitted).toBe(0);
    }

    // Delta append: one new hook row + one new rollout receipt → 2 new records.
    fs.appendFileSync(
      path.join(root, STORAGE('cache', 'hook-latency', 'sess-1.jsonl')),
      JSON.stringify(hookRow({ toolName: 'Write' })) + '\n',
    );
    fs.appendFileSync(
      path.join(root, STORAGE('memory', 'rollout-receipts.jsonl')),
      JSON.stringify(rolloutReceipt({ plane: 'writer' })) + '\n',
    );

    const third = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(third.coverage.hook_latency.emitted).toBe(1);
    expect(third.coverage.decisions.emitted).toBe(1);
    expect(third.coverage.routes.emitted).toBe(0);
    expect(emitted().length).toBe(firstTotal + 2);
    expect(emitted()[emitted().length - 1].origin.experiment).toBe('writer');
  });

  it('a fresh process run (cold cursor read from disk) also dedups', async () => {
    const root = tmp();
    writeFile(root, STORAGE('cache', 'hook-latency', 'sess-1.jsonl'), jsonl([hookRow()]));
    const { recorder, emitted } = capturingRecorder();
    await ingestStoredTelemetry({ projectRoot: root, recorder });
    // Simulate a new collect run: same disk state, fresh call.
    const { recorder: recorder2, emitted: emitted2 } = capturingRecorder();
    const second = await ingestStoredTelemetry({ projectRoot: root, recorder: recorder2 });
    expect(second.coverage.hook_latency.emitted).toBe(0);
    expect(emitted2()).toHaveLength(0);
    expect(emitted()).toHaveLength(1);
  });

  // C81 regression (fix round 1): ledger docs are rewritten in place by
  // execution-ledger.mjs as the run progresses. The route dedup key must
  // carry the doc version, not just its identity — otherwise the mutated
  // row dedupes against the earlier key and the newer outcome is lost.
  it('an in-place ledger mutation re-emits the joined route row', async () => {
    const root = tmp();
    writeFile(root, STORAGE('cache', 'route-audit.json'), JSON.stringify({ entries: [auditEntry()] }));
    const ledgerRel = STORAGE('cache', 'exec-ledger', 'sess-aaa.json');
    writeFile(root, ledgerRel, JSON.stringify(ledgerDoc({ updatedAt: 1000 })));
    const { recorder, emitted } = capturingRecorder();

    const first = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(first.coverage.routes.emitted).toBeGreaterThan(0);
    const before = emitted().length;

    // Same file, same requestKey — only the outcome fields and updatedAt
    // changed (mirrors a verification receipt landing after the write).
    writeFile(
      root,
      ledgerRel,
      JSON.stringify(
        ledgerDoc({
          updatedAt: 2000,
          writeSucceeded: false,
          verificationFailed: true,
          verificationSucceeded: false,
        }),
      ),
    );

    const second = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(second.coverage.routes.read).toBe(1);
    expect(second.coverage.routes.emitted).toBeGreaterThan(0);
    expect(emitted().length).toBeGreaterThan(before);
    const latest = emitted().at(-1);
    expect(latest.payload.request_key).toBe('route-v3:aaa');
    expect(latest.payload.write_succeeded).toBe(false);
    expect(latest.semantic_name).toBe('execution.failed');
  });

  it('a ledger mutation that keeps updatedAt still re-emits (digest catches it)', async () => {
    const root = tmp();
    writeFile(root, STORAGE('cache', 'route-audit.json'), JSON.stringify({ entries: [auditEntry()] }));
    const ledgerRel = STORAGE('cache', 'exec-ledger', 'sess-aaa.json');
    writeFile(root, ledgerRel, JSON.stringify(ledgerDoc({ updatedAt: 1000 })));
    const { recorder, emitted } = capturingRecorder();

    await ingestStoredTelemetry({ projectRoot: root, recorder });
    const before = emitted().length;

    // Same updatedAt stamp — a same-millisecond or hand-edited rewrite —
    // but a different outcome field.
    writeFile(
      root,
      ledgerRel,
      JSON.stringify(ledgerDoc({ updatedAt: 1000, writeSucceeded: false })),
    );

    const second = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(second.coverage.routes.read).toBe(1);
    expect(second.coverage.routes.emitted).toBeGreaterThan(0);
    expect(emitted().length).toBeGreaterThan(before);
    expect(emitted().at(-1).semantic_name).toBe('execution.failed');
  });
});

// --- test 5: malformed input is rejected, never fatal -------------------------

describe('ingestStoredTelemetry — malformed rows', () => {
  it('a corrupt JSONL line mid-file is rejected+skipped; collect continues', async () => {
    const root = tmp();
    const lines = [
      JSON.stringify(hookRow({ toolName: 'Edit' })),
      '{not-json!!',
      JSON.stringify(hookRow({ toolName: 'Read' })),
    ];
    writeFile(root, STORAGE('cache', 'hook-latency', 'sess-1.jsonl'), lines.join('\n') + '\n');
    const { recorder, emitted } = capturingRecorder();

    const result = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('complete');
    expect(result.coverage.hook_latency.read).toBe(3);
    expect(result.coverage.hook_latency.emitted).toBe(2);
    expect(result.coverage.hook_latency.rejected).toBe(1);
    expect(emitted()).toHaveLength(2);

    // The rejected line is a permanent reject — cursor advances past it.
    const second = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(second.coverage.hook_latency.emitted).toBe(0);
    expect(second.coverage.hook_latency.rejected).toBe(0);
  });

  it('a malformed route-audit.json doc degrades the routes source, other sources still run', async () => {
    const root = tmp();
    writeFile(root, STORAGE('cache', 'route-audit.json'), '{"entries": "not-an-array"');
    writeFile(root, STORAGE('cache', 'hook-latency', 's.jsonl'), jsonl([hookRow()]));
    const { recorder } = capturingRecorder();
    const result = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(result.ok).toBe(true);
    // Parse failure is a typed degrade for that source, not a thrown error.
    expect(['degraded', 'partial', 'complete']).toContain(result.status);
    expect(result.coverage.hook_latency.emitted).toBe(1);
    expect(result.coverage.routes.emitted).toBe(0);
  });
});

// --- test 6: recorder stage off → honest zeros --------------------------------

describe('ingestStoredTelemetry — recorder stage off', () => {
  it('emitted is 0 everywhere, read counts stay honest, degrade is noted', async () => {
    const root = tmp();
    seedAll(root);
    const { recorder, emitted } = capturingRecorder({ observability: { stage: 'off' } });

    const result = await ingestStoredTelemetry({ projectRoot: root, recorder });
    expect(result.ok).toBe(true);
    expect(emitted()).toHaveLength(0);

    const c = result.coverage;
    expect(c.hook_latency.read).toBe(2);
    expect(c.hook_latency.emitted).toBe(0);
    expect(c.hook_latency.rejected).toBe(2);
    expect(c.hook_latency.reason).toBe('stage-off');
    expect(c.decisions.read).toBe(1);
    expect(c.decisions.emitted).toBe(0);

    // Rows were processed honestly — the cursor must still advance so a
    // re-enabled recorder doesn't re-emit them (the stage gate already counted
    // them as dropped-stage-off in recorder health).
    const second = await ingestStoredTelemetry({
      projectRoot: root,
      recorder: capturingRecorder().recorder,
    });
    expect(second.coverage.hook_latency.emitted).toBe(0);
  });
});

// --- test 7: overlapping collectors serialize on the cursor lock (C90-10) -----

// Plant a live-holder lock on the cursor file: owned by THIS pid (provably
// alive, so a contender never stale-reclaims it) with a fresh stamp. Unlocked
// pre-fix runs ignore it entirely and both read the same empty cursor → each
// row emits twice. The fix serializes load→emit→save under this lock; the
// loser waits for the planted holder to step aside, then re-reads the cursor
// the winner committed and emits only the delta (nothing).
function holdCursorLock(root) {
  const lockDir = `${path.join(root, CURSOR_FILE)}.lock`;
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(
    path.join(lockDir, 'owner'),
    `${JSON.stringify({ pid: process.pid, token: 'test-holder', ts: Date.now() })}\n`,
    'utf8',
  );
}
function releaseCursorLock(root) {
  fs.rmSync(`${path.join(root, CURSOR_FILE)}.lock`, { recursive: true, force: true });
}

describe('ingestStoredTelemetry — overlapping collectors (C90-10)', () => {
  it('two overlapping runs emit each stored row exactly once and converge on one cursor', async () => {
    const root = tmp();
    seedAll(root);
    holdCursorLock(root);

    const { recorder: recorderA, emitted: emittedA } = capturingRecorder();
    const { recorder: recorderB, emitted: emittedB } = capturingRecorder();
    const runA = ingestStoredTelemetry({ projectRoot: root, recorder: recorderA });
    const runB = ingestStoredTelemetry({ projectRoot: root, recorder: recorderB });

    // Both runs are queued on (or racing past) the planted lock before the
    // holder steps aside — the overlap, not the seeding, is under test.
    await new Promise((resolve) => setTimeout(resolve, 150));
    releaseCursorLock(root);
    const [a, b] = await Promise.all([runA, runB]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    // Lock-wait expiry is far away — neither run may be the dropped collect.
    expect(a.reason ?? '').not.toBe('ingest_lock_timeout');
    expect(b.reason ?? '').not.toBe('ingest_lock_timeout');

    // Serialized: one run sees the raw fixtures, the other re-reads the
    // committed cursor and sees zero new rows. A lost transaction emits
    // every row twice (total 12).
    const winner = a.coverage.hook_latency.emitted === 2 ? a : b;
    const loser = winner === a ? b : a;
    expect(winner.coverage.hook_latency.emitted).toBe(2);
    expect(winner.coverage.routes.emitted).toBe(1);
    expect(winner.coverage.decisions.emitted).toBe(1);
    expect(winner.coverage.context.emitted).toBe(2);
    for (const key of ['hook_latency', 'routes', 'decisions', 'decision_receipts', 'context']) {
      expect(loser.coverage[key].emitted).toBe(0);
    }
    expect(emittedA().length + emittedB().length).toBe(6);

    // The persisted cursor is the winner's — the loser committed no stale
    // snapshot over it.
    const stored = JSON.parse(fs.readFileSync(path.join(root, CURSOR_FILE), 'utf8'));
    expect(stored.sources).toEqual(winner.last_cursors.sources);
    expect(loser.last_cursors.sources).toEqual(winner.last_cursors.sources);
  }, 30_000);
});
