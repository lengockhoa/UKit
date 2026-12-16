// b21 lane 5: independent work advances while a genuine grant (owner approval) is still unresolved.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setPlan, startJob, endJob, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l5-wait-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('unresolved grant and independent progress', () => {
  it('[V5-15:361] while the owner grant for M2 is open the next step is the independent M1, an ungated wait blocks everything, and the grant resolving frees M2', async () => {
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const c = { projectRoot: root, missionId };
    await setPlan({ ...c, objective: 'ship export', milestones: [{ id: 'M1', title: 'write the CSV docs' }, { id: 'M2', title: 'publish to npm' }] });
    // the publish grant is pending (owner has not approved yet) and gates M2 only.
    expect((await startJob({ ...c, jobId: 'grant-publish', kind: 'approval-wait', blocks: 'M2', deadlineMs: 600_000 })).ok).toBe(true);
    const during = nextStep(readPlan(root, missionId));
    expect(during.kind).toBe('await-job');
    expect(during.jobs).toEqual([expect.objectContaining({ jobId: 'grant-publish', blocks: 'M2' })]);
    expect(during.ready).toEqual({ milestone: 'M1', action: 'Start M1: write the CSV docs' });
    // counterfactual: a second wait that names no milestone it gates makes nothing provably independent.
    expect((await startJob({ ...c, jobId: 'grant-any', kind: 'approval-wait', key: 'deploy-host', blocks: '', deadlineMs: 600_000 })).ok).toBe(true);
    expect(nextStep(readPlan(root, missionId)).ready).toBeUndefined();
    await endJob({ ...c, jobId: 'grant-any', outcome: 'cancelled' });
    // the grant resolves: M2 is no longer waiting.
    await endJob({ ...c, jobId: 'grant-publish', outcome: 'success', ref: 'owner approved' });
    const after = nextStep(readPlan(root, missionId));
    expect(after.kind).not.toBe('await-job');
  });
});
