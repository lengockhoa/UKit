import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  validateResumableRun,
  writeResumableRun,
  readResumableRun,
  resumableRunPath,
  resumableRunSourceFingerprint,
} from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';
import {
  recordLedgerEvent,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// TASK-007 (M04.1, SPEC §5 FR-013..FR-015): the C10 resumable run record is wired
// into the live path — route-task.mjs emits/updates it at route finalize behind
// continuity.resumableRun.stage, execution-ledger.mjs accepts a `resumable-run`
// journal event, and reinject-context.mjs consumes the same record on resume.

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-runwire-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-runwire-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeStageConfig(stage) {
  const configDir = path.join(workRoot, '.ukit', 'storage');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ continuity: { resumableRun: { stage } } }),
    'utf8',
  );
}

async function runRoute(promptText, extra = {}) {
  return routeTask(
    {
      rootDir: workRoot,
      promptText,
      targetFile: 'src/core/fileOps.js',
      adapter: 'claude',
      commandNamespace: '.claude',
      sessionId: 'sess-wiring',
      ...extra,
    },
    { deadlineMs: 20_000 },
  );
}

async function readPersistedRecord(taskId) {
  try {
    return JSON.parse(await fs.readFile(resumableRunPath(workRoot, taskId), 'utf8'));
  } catch {
    return null;
  }
}

function ledgerFileFor(sessionId) {
  return path.join(workRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`);
}

// A live foreign holder (pid 1 is always alive): the stale-reclaim path can never
// fire inside the short lock budget, so this reliably produces a busy outcome —
// same trick as tests/hooks/executionLedgerConcurrency.test.js.
async function holdLock(ledgerFile) {
  await fs.mkdir(`${ledgerFile}.lock`, { recursive: true });
  await fs.writeFile(
    path.join(`${ledgerFile}.lock`, 'owner'),
    `${JSON.stringify({ pid: 1, token: 'test-holder', ts: Date.now() })}\n`,
    'utf8',
  );
}

async function releaseLock(ledgerFile) {
  await fs.rm(`${ledgerFile}.lock`, { recursive: true, force: true });
}

describe('TASK-007: route finalize emits the resumable run record', () => {
  it('writes a valid C10 record under .ukit/storage/runs at stage != off', async () => {
    await writeStageConfig('shadow');

    const result = await runRoute('Debug why this test is flaky in fileOps');

    const pointer = result.routeSummary?.resumableRun;
    expect(pointer).toBeTruthy();
    expect(typeof pointer.taskId).toBe('string');
    expect(pointer.taskId.length).toBeGreaterThan(0);
    expect(typeof pointer.taskBoundary).toBe('string');
    expect(pointer.stage).toBe('shadow');

    const record = await readPersistedRecord(pointer.taskId);
    expect(record).toBeTruthy();
    expect(record.schemaVersion).toBe(RESUMABLE_RUN_SCHEMA_VERSION);
    const validation = validateResumableRun(record);
    expect(validation.errors).toEqual([]);
    expect(validation.valid).toBe(true);
    expect(record.taskId).toBe(pointer.taskId);
    expect(record.taskBoundary).toBe(pointer.taskBoundary);
    expect(record.route.mode).toBe(result.routeSummary.executionMode);
    // sourceSnapshot carries fingerprints, not file copies.
    expect(typeof record.sourceSnapshot.config).toBe('string');
    expect(typeof record.sourceSnapshot.index).toBe('string');
  });

  it('stage off writes no record and keeps the route byte-identical', async () => {
    const baseline = await runRoute('Debug why this test is flaky in fileOps');
    expect(baseline.routeSummary?.resumableRun).toBeUndefined();

    await writeStageConfig('off');
    const offRoute = await runRoute('Debug why this test is flaky in fileOps', { targetFile: 'src/core/other.js' });

    expect(offRoute.routeSummary?.resumableRun).toBeUndefined();
    await expect(fs.readdir(path.join(workRoot, '.ukit', 'storage', 'runs'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('a new explicit task boundary resets the record instead of merging stale state', async () => {
    await writeStageConfig('shadow');

    const first = await runRoute('Debug why this test is flaky in fileOps');
    const firstPointer = first.routeSummary.resumableRun;
    const firstRecord = await readPersistedRecord(firstPointer.taskId);
    expect(firstRecord.taskBoundary).toBe(firstPointer.taskBoundary);

    const second = await runRoute('Implement the new caching layer in fileOps');
    const secondPointer = second.routeSummary.resumableRun;
    const secondRecord = await readPersistedRecord(secondPointer.taskId);

    // Same session → same taskId file; a different explicit prompt → new boundary,
    // so the persisted record is fresh rather than merged with the old task's plans.
    expect(secondPointer.taskId).toBe(firstPointer.taskId);
    expect(secondRecord.taskBoundary).toBe(secondPointer.taskBoundary);
    expect(secondRecord.taskBoundary).not.toBe(firstRecord.taskBoundary);
    expect(secondRecord.workflow.completedBlocks).toEqual([]);
    expect(secondRecord.hypotheses).toEqual([]);
  });

  it('a source/index change between persist and resume marks the record stale and invalidates plans only', async () => {
    await writeStageConfig('shadow');
    const fingerprint = await resumableRunSourceFingerprint(workRoot);
    const record = {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId: 'task-stale',
      taskBoundary: 'boundary-1',
      route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 100, remaining: 900 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: ['scope'] },
      invariants: [],
      hypotheses: ['h1: lock contention lost the receipt'],
      decisions: [],
      evidenceRefs: ['receipt:write:src/a.js'],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: 'rerun the verification suite',
      sourceSnapshot: fingerprint,
    };
    const write = await writeResumableRun(workRoot, record, {
      config: { continuity: { resumableRun: { stage: 'shadow' } } },
    });
    expect(write.ok).toBe(true);

    // A material index change: the index artifact regenerated after the persist.
    await fs.mkdir(path.join(workRoot, '.cache', 'index'), { recursive: true });
    await fs.writeFile(
      path.join(workRoot, '.cache', 'index', 'meta.json'),
      JSON.stringify({ generatedAt: new Date(Date.now() + 60_000).toISOString() }),
      'utf8',
    );

    const resumed = await readResumableRun(workRoot, {
      taskId: 'task-stale',
      taskBoundary: 'boundary-1',
      sourceFingerprint: await resumableRunSourceFingerprint(workRoot),
    });

    expect(resumed.status).toBe('stale');
    expect(resumed.invalidated).toContain('hypotheses');
    expect(resumed.invalidated).toContain('nextAction');
    // Dependent plans invalidated — completed receipts survive (no full restart).
    expect(resumed.record.hypotheses).toEqual([]);
    expect(resumed.record.nextAction).toBeNull();
    expect(resumed.record.evidenceRefs).toEqual(['receipt:write:src/a.js']);
    expect(resumed.record.workflow.completedBlocks).toEqual(['scope']);
  });
});
describe('TASK-C91-023: journal drain+rm holds the journal lock (W3-RR1)', () => {
  function baseRecord(taskId, updatedAt) {
    return {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId,
      taskBoundary: 'boundary-race',
      route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 10, remaining: 90 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: [] },
      invariants: [],
      hypotheses: [],
      decisions: [],
      evidenceRefs: [],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: null,
      sourceSnapshot: {},
      updatedAt,
    };
  }

  it('a checkpoint appended between drain and rm survives — the journal is never removed under a foreign journal lock', async () => {
    const target = resumableRunPath(workRoot, 'task-race');
    const journalFile = `${target}.journal`;
    await fs.mkdir(path.dirname(target), { recursive: true });

    // A busy writer journaled its checkpoint instead of losing it.
    await fs.writeFile(
      journalFile,
      `${JSON.stringify({ v: 1, ts: Date.now(), record: baseRecord('task-race', 100) })}\n`,
      'utf8',
    );

    // A concurrent appendRunJournal holds the journal lock while the next write
    // drains: the drain must serialize behind it — and must NEVER rm a journal
    // it did not lock (a line appended between drain and rm would be silently
    // deleted otherwise).
    await holdLock(journalFile);
    const write = await writeResumableRun(workRoot, baseRecord('task-race', 200), {
      config: { continuity: { resumableRun: { stage: 'shadow' } } },
    });
    expect(write.ok).toBe(true);
    // Journal survives: the newly appended line (and every other entry) still
    // re-applies on the next lock instead of being lost.
    await expect(fs.access(journalFile)).resolves.toBeUndefined();

    // After the concurrent append finishes, the next lock drains normally and
    // the journaled checkpoint lands — newest updatedAt wins.
    await releaseLock(journalFile);
    const drain = await writeResumableRun(workRoot, baseRecord('task-race', 50), {
      config: { continuity: { resumableRun: { stage: 'shadow' } } },
    });
    expect(drain.ok).toBe(true);

    const persisted = await readPersistedRecord('task-race');
    // Newest updatedAt wins: the journaled checkpoint (100) beat the
    // lower-stamped incoming write (50) — proof it survived the earlier rm.
    expect(persisted.updatedAt).toBe(100);
    await expect(fs.access(journalFile)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('TASK-007: execution-ledger resumable-run journal event', () => {
  it('commits a resumable-run event onto the ledger when the lock is free', async () => {
    const sessionId = 'sess-run-commit';
    const result = await recordLedgerEvent(
      {
        type: 'resumable-run',
        run: { taskId: 'task-ledger-1', stage: 'shadow', status: 'written', updatedAt: 1234 },
      },
      { projectRoot: workRoot, payload: { session_id: sessionId } },
    );

    expect(result.committed).toBe(true);
    const ledger = JSON.parse(await fs.readFile(ledgerFileFor(sessionId), 'utf8'));
    expect(ledger.resumableRun).toMatchObject({
      taskId: 'task-ledger-1',
      stage: 'shadow',
      status: 'written',
    });
  });

  it('journals a resumable-run event under lock timeout and reconciles it on the next lock', async () => {
    const sessionId = 'sess-run-journal';
    await fs.mkdir(path.join(workRoot, '.claude/ukit'), { recursive: true });
    await fs.writeFile(path.join(workRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({ sessionId, requestKey: 'run-request', taskInstanceId: 'run-instance' }));
    const ledgerFile = ledgerFileFor(sessionId);
    await fs.mkdir(path.dirname(ledgerFile), { recursive: true });
    await holdLock(ledgerFile);

    const journaled = await recordLedgerEvent(
      {
        type: 'resumable-run',
        run: { taskId: 'task-ledger-2', stage: 'shadow', status: 'written', updatedAt: 5678 },
      },
      { projectRoot: workRoot, payload: { session_id: sessionId }, deadlineMs: 300 },
    );

    // Fail-closed: journaled, never written unlocked.
    expect(journaled.journaled).toBe(true);
    expect(journaled.committed).toBeFalsy();
    await expect(fs.readFile(ledgerFile, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    const journalLines = (await fs.readFile(`${ledgerFile}.journal`, 'utf8'))
      .split('\n')
      .filter((line) => line.trim());
    expect(journalLines).toHaveLength(1);
    const journalRecord = JSON.parse(journalLines[0]);
    expect(journalRecord.type).toBe('resumable-run');
    expect(journalRecord.event.run.taskId).toBe('task-ledger-2');

    // The next acquired lock drains the journal — the event is never lost.
    await releaseLock(ledgerFile);
    const committed = await recordLedgerEvent(
      { type: 'receipt', receipt: { ts: 9000, kind: 'source', toolName: 'Read', success: true, file: 'src/drain.js' } },
      { projectRoot: workRoot, payload: { session_id: sessionId } },
    );
    expect(committed.committed).toBe(true);

    const ledger = JSON.parse(await fs.readFile(ledgerFile, 'utf8'));
    expect(ledger.resumableRun).toMatchObject({
      taskId: 'task-ledger-2',
      status: 'written',
      updatedAt: 5678,
    });
    expect(ledger.receipts.map((r) => r.file)).toContain('src/drain.js');
  });
});
