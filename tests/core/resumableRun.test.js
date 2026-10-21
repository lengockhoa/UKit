import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  suspendResumableRun,
  validateResumableRun,
  writeResumableRun,
  readResumableRun,
  invalidateResumableRun,
  resumableRunPath,
  resumableRunSourceFingerprint,
} from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

// TASK-006 (M04.1, SPEC §5 FR-012..FR-014): the C10 compact resumable run record —
// bounded, redacted, atomically persisted under .ukit/storage/runs/, with
// source/index freshness and selective invalidation.

let projectRoot;

function validRecord(overrides = {}) {
  return {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId: 'task-006-demo',
    taskBoundary: 'boundary-1',
    route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'standard', contractVersion: 'cv1' },
    budget: { policyVersion: 'pv1', consumed: 1200, remaining: 800 },
    workflow: {
      workflowId: 'wf-1',
      workflowVersion: 'wv1',
      phase: 'implement',
      completedBlocks: ['scope', 'plan'],
    },
    invariants: ['never force-push'],
    hypotheses: ['h1: lock contention caused the lost receipt'],
    decisions: ['d1: persist via tmp+rename'],
    evidenceRefs: ['receipt:write:src/x.js', 'receipt:verify:yarn-test'],
    escalationHistory: [],
    unresolvedFailures: [],
    nextAction: 'run the verification suite',
    sourceSnapshot: { source: 'sha-src-1', index: 'sha-idx-1', config: 'sha-cfg-1' },
    ...overrides,
  };
}

async function writeConfig(stage = 'shadow') {
  const configDir = path.join(projectRoot, '.ukit', 'storage');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ continuity: { resumableRun: { stage } } }),
    'utf8',
  );
}

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-resumable-run-'));
  await writeConfig('shadow');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(projectRoot, { recursive: true, force: true });
});

describe('writeJsonAtomic EXDEV publish (TASK-014)', () => {
  // Mirror of fileOps.writeFileAtomic: on EXDEV the record copies up to a
  // sibling `<target>.exdev-*` temp on the destination mount and publishes via
  // a second rename — never a direct copy onto the live record.
  it('copy-up + same-layer rename publishes the record after a first EXDEV', async () => {
    const record = validRecord();
    const target = resumableRunPath(projectRoot, record.taskId);

    const realRename = fs.rename;
    const realCopyFile = fs.copyFile;
    const renameCalls = [];
    const copyDests = [];
    vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      renameCalls.push([String(from), String(to)]);
      if (String(from).includes('.tmp-')) {
        const error = new Error('EXDEV: cross-device link not permitted');
        error.code = 'EXDEV';
        throw error;
      }
      return realRename(from, to);
    });
    vi.spyOn(fs, 'copyFile').mockImplementation(async (from, to) => {
      copyDests.push(String(to));
      return realCopyFile(from, to);
    });

    const write = await writeResumableRun(projectRoot, record);
    expect(write.ok).toBe(true);

    // Publish path: tmp → target failed EXDEV; sibling .exdev-* → target landed.
    const publishRenames = renameCalls.filter(([, to]) => to === target);
    expect(publishRenames).toHaveLength(2);
    expect(publishRenames[1][0]).toContain('.exdev-');
    expect(path.dirname(publishRenames[1][0])).toBe(path.dirname(target));
    expect(copyDests).toEqual([publishRenames[1][0]]);

    const persisted = JSON.parse(await fs.readFile(target, 'utf8'));
    expect(persisted.taskId).toBe(record.taskId);
    expect(persisted.nextAction).toBe('run the verification suite');

    const siblings = await fs.readdir(path.dirname(target));
    expect(siblings.filter((name) => name.includes('.tmp-') || name.includes('.exdev-'))).toEqual([]);
  });
});

describe('validateResumableRun', () => {
  it('accepts a complete C10 record', () => {
    const result = validateResumableRun(validRecord());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects arrays over their bounds and names the bound', () => {
    const record = validRecord({
      hypotheses: Array.from({ length: 9 }, (_, i) => `h${i}`),
      evidenceRefs: Array.from({ length: 25 }, (_, i) => `e${i}`),
    });
    const result = validateResumableRun(record);
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/hypotheses.*8/);
    expect(result.errors.join('\n')).toMatch(/evidenceRefs.*24/);
  });

  it('rejects records carrying prompt/secret-shaped fields and names the field', () => {
    const byKey = validateResumableRun(validRecord({ promptText: 'do the thing' }));
    expect(byKey.valid).toBe(false);
    expect(byKey.errors.join('\n')).toContain('promptText');

    const byValue = validateResumableRun(
      validRecord({ evidenceRefs: ['receipt', `sk-ant-${'x'.repeat(30)}`] }),
    );
    expect(byValue.valid).toBe(false);
    expect(byValue.errors.join('\n')).toContain('evidenceRefs');
  });
});

describe('writeResumableRun / readResumableRun', () => {
  it('round-trips a record as fresh and preserves route/workflow/nextAction/hypotheses', async () => {
    const record = validRecord();
    const write = await writeResumableRun(projectRoot, record);
    expect(write.ok).toBe(true);

    const read = await readResumableRun(projectRoot, {
      taskId: record.taskId,
      sourceFingerprint: { source: 'sha-src-1', index: 'sha-idx-1', config: 'sha-cfg-1' },
    });
    expect(read.status).toBe('fresh');
    expect(read.record.route).toEqual(record.route);
    expect(read.record.workflow).toEqual(record.workflow);
    expect(read.record.nextAction).toBe('run the verification suite');
    expect(read.record.hypotheses).toEqual(['h1: lock contention caused the lost receipt']);
  });

  it('reports absent when no record exists', async () => {
    const read = await readResumableRun(projectRoot, { taskId: 'never-written' });
    expect(read.status).toBe('absent');
    expect(read.record).toBeNull();
  });

  it('does not persist a record that fails validation', async () => {
    const record = validRecord({ promptText: 'leak me' });
    const write = await writeResumableRun(projectRoot, record);
    expect(write.ok).toBe(false);
    expect(write.reason).toBe('invalid');
    await expect(fs.stat(resumableRunPath(projectRoot, record.taskId))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('refuses to write while continuity.resumableRun.stage is off', async () => {
    await writeConfig('off');
    const write = await writeResumableRun(projectRoot, validRecord());
    expect(write.ok).toBe(false);
    expect(write.reason).toBe('stage-off');
  });
});

describe('freshness and selective invalidation', () => {
  it('marks the record stale on a changed source fingerprint and invalidates dependent plans only', async () => {
    const record = validRecord();
    await writeResumableRun(projectRoot, record);

    const read = await readResumableRun(projectRoot, {
      taskId: record.taskId,
      sourceFingerprint: { source: 'sha-src-CHANGED', index: 'sha-idx-1', config: 'sha-cfg-1' },
    });
    expect(read.status).toBe('stale');
    // dependent plans invalidated
    expect(read.record.hypotheses).toEqual([]);
    expect(read.record.nextAction).toBeNull();
    // completed receipts kept
    expect(read.record.evidenceRefs).toEqual(record.evidenceRefs);
    expect(read.record.workflow.completedBlocks).toEqual(['scope', 'plan']);
    expect(read.record.decisions).toEqual(record.decisions);
  });

  it('resets on a new explicit task boundary', async () => {
    const record = validRecord();
    await writeResumableRun(projectRoot, record);
    const read = await readResumableRun(projectRoot, {
      taskId: record.taskId,
      taskBoundary: 'boundary-2',
    });
    expect(read.status).toBe('absent');
  });

  it('degrades a corrupt record to invalid with one concrete warning and never throws', async () => {
    const record = validRecord();
    await writeResumableRun(projectRoot, record);
    const target = resumableRunPath(projectRoot, record.taskId);
    await fs.writeFile(target, '{"schemaVersion":1,"taskId":"task-006-demo",', 'utf8');

    const read = await readResumableRun(projectRoot, { taskId: record.taskId });
    expect(read.status).toBe('invalid');
    expect(read.record).toBeNull();
    expect(read.warnings).toHaveLength(1);
    expect(read.warnings[0]).toMatch(/JSON|parse|corrupt/i);
  });

  it('invalidateResumableRun clears only the targeted sections', async () => {
    const record = validRecord({ escalationHistory: ['esc-1'] });
    await writeResumableRun(projectRoot, record);

    const result = await invalidateResumableRun(projectRoot, record.taskId, ['plans']);
    expect(result.ok).toBe(true);
    expect(result.invalidated).toEqual(expect.arrayContaining(['hypotheses', 'nextAction']));

    const read = await readResumableRun(projectRoot, { taskId: record.taskId });
    expect(read.record.hypotheses).toEqual([]);
    expect(read.record.nextAction).toBeNull();
    expect(read.record.evidenceRefs).toEqual(record.evidenceRefs);
    expect(read.record.escalationHistory).toEqual(['esc-1']);
  });
});

describe('record ownership by exact taskId', () => {
  it('does not lend a sanitized-name neighbour record to a different taskId in the same boundary', async () => {
    await writeResumableRun(projectRoot, validRecord({
      taskId: 'TASK/1',
      taskBoundary: 'boundary-1',
      evidenceRefs: ['receipt:write:owner-only'],
    }));
    // 'TASK 1' and 'TASK/1' both sanitize to the same filename.
    expect(resumableRunPath(projectRoot, 'TASK 1')).toBe(resumableRunPath(projectRoot, 'TASK/1'));

    const borrowed = await readResumableRun(projectRoot, { taskId: 'TASK 1', taskBoundary: 'boundary-1' });
    expect(borrowed.status).toBe('absent');
    expect(borrowed.record).toBeNull();

    const unbounded = await readResumableRun(projectRoot, { taskId: 'TASK 1' });
    expect(unbounded.status).toBe('absent');
    expect(unbounded.record).toBeNull();

    const exact = await readResumableRun(projectRoot, { taskId: 'TASK/1', taskBoundary: 'boundary-1' });
    expect(exact.status).toBe('fresh');
    expect(exact.record.taskId).toBe('TASK/1');
  });

  it('does not lend a truncated-name neighbour record (shared 80-char prefix)', async () => {
    const prefix = `TASK-C9-${'x'.repeat(80)}`;
    const owner = `${prefix}-alpha`;
    const neighbour = `${prefix}-beta`;
    await writeResumableRun(projectRoot, validRecord({ taskId: owner, taskBoundary: 'boundary-1' }));
    expect(resumableRunPath(projectRoot, neighbour)).toBe(resumableRunPath(projectRoot, owner));

    const borrowed = await readResumableRun(projectRoot, { taskId: neighbour, taskBoundary: 'boundary-1' });
    expect(borrowed.status).toBe('absent');
    expect(borrowed.record).toBeNull();

    const exact = await readResumableRun(projectRoot, { taskId: owner, taskBoundary: 'boundary-1' });
    expect(exact.status).toBe('fresh');
    expect(exact.record.taskId).toBe(owner);
  });

  it('suspend for a sanitized-name neighbour starts clean instead of carrying prior evidence and failures', async () => {
    await writeResumableRun(projectRoot, validRecord({
      taskId: 'TASK/2',
      taskBoundary: 'boundary-1',
      evidenceRefs: ['receipt:verify:owner-only'],
      unresolvedFailures: ['owner-failure'],
    }));

    const result = await suspendResumableRun(projectRoot, {
      taskId: 'TASK 2',
      taskBoundary: 'boundary-1',
      phase: 'suspended',
    });
    expect(result.ok).toBe(true);
    expect(result.record.taskId).toBe('TASK 2');
    expect(result.record.evidenceRefs).toEqual([]);
    expect(result.record.unresolvedFailures).toEqual([]);
  });
});

describe('fail-closed lock discipline', () => {
  it('journals the mutation on lock timeout, never writes unlocked, and reconciles on the next lock', async () => {
    const record = validRecord({ nextAction: 'journaled-record' });
    const target = resumableRunPath(projectRoot, record.taskId);
    await fs.mkdir(path.dirname(target), { recursive: true });

    // Hold the record lock in-process so the write below can never reclaim it.
    let acquired = false;
    let releaseHold;
    const hold = withAsyncLock(
      target,
      { deadlineMs: 5000 },
      () =>
        new Promise((resolve) => {
          acquired = true;
          releaseHold = resolve;
        }),
    );
    while (!acquired) await new Promise((r) => setTimeout(r, 5));

    const busy = await writeResumableRun(projectRoot, record, { deadlineMs: 120 });
    expect(busy.ok).toBe(false);
    expect(busy.journaled).toBe(true);
    // never an unlocked write
    await expect(fs.stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
    // the mutation was journaled beside the record
    const journalText = await fs.readFile(`${target}.journal`, 'utf8');
    expect(journalText).toContain('journaled-record');

    releaseHold();
    await hold;

    // Next acquired lock reconciles the journal: the journaled record (newer
    // updatedAt) wins over an older incoming write.
    const staleIncoming = validRecord({ nextAction: 'older-incoming', updatedAt: 1 });
    const second = await writeResumableRun(projectRoot, staleIncoming);
    expect(second.ok).toBe(true);

    const read = await readResumableRun(projectRoot, { taskId: record.taskId });
    expect(read.status).toBe('fresh');
    expect(read.record.nextAction).toBe('journaled-record');
    await expect(fs.stat(`${target}.journal`)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

// TASK-C86-024 (BL-024, CENSUS PB-U20): the suspend half — an explicit
// checkpoint writes a record the pickup read consumes verbatim.
describe('suspendResumableRun (session-pickup suspend half)', () => {
  it('writes a consumable record with the checkpoint fields the playbook uses', async () => {
    const result = await suspendResumableRun(projectRoot, {
      taskId: 'task-suspend',
      taskBoundary: 'boundary-suspend',
      phase: 'implement',
      nextAction: 'run the verification suite',
      completedBlocks: ['scope', 'plan'],
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe('written');

    const resumed = await readResumableRun(projectRoot, {
      taskId: 'task-suspend',
      taskBoundary: 'boundary-suspend',
      sourceFingerprint: await resumableRunSourceFingerprint(projectRoot),
    });
    expect(resumed.status).toBe('fresh');
    expect(resumed.changed).toEqual([]);
    expect(resumed.record.workflow.phase).toBe('implement');
    expect(resumed.record.workflow.completedBlocks).toEqual(['scope', 'plan']);
    expect(resumed.record.nextAction).toBe('run the verification suite');
    expect(resumed.record.taskBoundary).toBe('boundary-suspend');
  });

  it('merges onto an existing record — prior phase lands in completedBlocks', async () => {
    const existing = validRecord({
      taskId: 'task-suspend-merge',
      nextAction: 'older action',
    });
    const seeded = await writeResumableRun(projectRoot, existing);
    expect(seeded.ok).toBe(true);

    const result = await suspendResumableRun(projectRoot, {
      taskId: 'task-suspend-merge',
      phase: 'verify',
      nextAction: 'rerun the failing spec',
    });
    expect(result.ok).toBe(true);

    const resumed = await readResumableRun(projectRoot, { taskId: 'task-suspend-merge' });
    expect(resumed.status).toBe('fresh');
    // Same merge semantics as route finalize: the completed phase lands in
    // completedBlocks; plans and receipts carry forward.
    expect(resumed.record.workflow.phase).toBe('verify');
    expect(resumed.record.workflow.completedBlocks)
      .toEqual(['scope', 'plan', 'implement']);
    expect(resumed.record.nextAction).toBe('rerun the failing spec');
    expect(resumed.record.hypotheses).toEqual(['h1: lock contention caused the lost receipt']);
    expect(resumed.record.taskBoundary).toBe(existing.taskBoundary);
  });

  it('is fail-closed on stage off — suspending writes nothing', async () => {
    await writeConfig('off');
    const result = await suspendResumableRun(projectRoot, {
      taskId: 'task-suspend-off',
      phase: 'implement',
      nextAction: 'never persisted',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('stage-off');
    await expect(
      fs.stat(resumableRunPath(projectRoot, 'task-suspend-off')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
