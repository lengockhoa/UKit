import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { evaluateStopReviewPolicy } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

// Advisory Stop-side writers (review-policy counters) must follow the route publication
// contract: they only annotate the committed publication they read, under the sidecar lock,
// and never restore a stale task, drop the revision, or write over pending state.

const SESSION = 'sess-coherence';
const PAYLOAD = { session_id: SESSION };
let root;
let shared;
let sidecar;

const route = (task, revision, extra = {}) => ({
  sessionId: SESSION,
  taskInstanceId: task,
  routeGeneration: task,
  routePersistenceRevision: revision,
  routeSummary: { executionMode: 'local-build', taskType: 'non-trivial', executionContract: { completionEvidence: ['write-evidence'] } },
  ...extra,
});
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-coherence-'));
  shared = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
  sidecar = path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${SESSION}.json`);
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

describe('advisory Stop writer vs route publication contract', () => {
  it('annotates a committed publication and preserves identity + revision', async () => {
    const committed = route('task-A', 'rev-1');
    write(shared, committed);
    write(sidecar, committed);
    expect(await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'block', payload: PAYLOAD })).not.toBeNull();
    const after = read(shared);
    expect(after).toMatchObject({ taskInstanceId: 'task-A', routePersistenceRevision: 'rev-1' });
    expect(after.routeSummary.lastReviewPolicy).toBeTruthy();
  });

  it('does not restore a stale task over a newer publication made while it was evaluating', async () => {
    const stale = route('task-OLD', 'rev-old');
    write(shared, stale);
    write(sidecar, stale);
    const read1 = new Promise((resolve) => {
      const original = fsp.readFile.bind(fsp);
      vi.spyOn(fsp, 'readFile').mockImplementation(async (file, ...rest) => {
        const out = await original(file, ...rest);
        if (String(file) === shared) resolve();
        return out;
      });
    });
    const fresh = route('task-NEW', 'rev-new');
    let evaluation;
    // Hold the sidecar lock (the lock every route writer takes) while the new publication lands.
    const held = await withAsyncLock(sidecar, {}, async () => {
      evaluation = evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'block', payload: PAYLOAD });
      await read1; // the evaluator has read the OLD snapshot
      write(shared, fresh);
      write(sidecar, fresh);
    });
    expect(held.ok).toBe(true);
    await evaluation;
    const after = read(shared);
    expect(after.taskInstanceId).toBe('task-NEW');
    expect(after.routePersistenceRevision).toBe('rev-new');
    expect(after.routeSummary.lastReviewPolicy).toBeUndefined();
  });

  it('writes nothing while the publication is pending (shared revision has no committed sidecar)', async () => {
    write(shared, route('task-A', 'rev-1'));
    write(sidecar, { sessionId: SESSION, taskInstanceId: 'task-A', routeGeneration: 'task-A', routePersistenceRevision: 'rev-1', routePublicationIncomplete: true });
    const before = fs.readFileSync(shared, 'utf8');
    await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'block', payload: PAYLOAD });
    expect(fs.readFileSync(shared, 'utf8')).toBe(before);
  });

  it('writes nothing when the shared slot is a snapshot flagged incomplete or its sidecar is corrupt', async () => {
    write(shared, route('task-A', 'rev-1', { routePublicationIncomplete: true }));
    write(sidecar, route('task-A', 'rev-1'));
    let before = fs.readFileSync(shared, 'utf8');
    await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'block', payload: PAYLOAD });
    expect(fs.readFileSync(shared, 'utf8')).toBe(before);

    write(shared, route('task-A', 'rev-1'));
    fs.writeFileSync(sidecar, '{not json');
    before = fs.readFileSync(shared, 'utf8');
    await evaluateStopReviewPolicy({ projectRoot: root, completionKind: 'block', payload: PAYLOAD });
    expect(fs.readFileSync(shared, 'utf8')).toBe(before);
  });
});
