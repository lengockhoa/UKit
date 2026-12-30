// @test-size small
// Proves stored findings are reused while their evidence is unchanged and re-evaluated once it changes, for active state
// restore with worker cancel + owner fence (V5-04:219) and operation ownership reconciliation (V5-09:097). 2 cases.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { send, cli, lib, restore } from '../../mission/w84MissionJourneyHarness.js';
import { setPlan, startJob, endJob, readPlan, _planFoldFile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const PROMPT = 'Must add a CSV export button to the reports page.';
async function planned() {
  const c = await setup();
  await send(c, PROMPT);
  await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'A', title: 'build' }] });
  return c;
}
const foldSnap = (c) => { const f = _planFoldFile(c.projectRoot, c.missionId); return { bytes: fs.readFileSync(f, 'utf8'), mtime: fs.statSync(f).mtimeMs }; };

describe('findings from unchanged evidence are reused; changed evidence forces re-evaluation', () => {
  it('[V5-04:219] an unchanged worker cancel, owner fence, and active state restore reuses the stored finding and a changed input forces re-evaluation', async () => {
    const c = await planned();
    expect(await acquireController({ ...lib(c), sessionKey: c.sessionKey, ttlMs: 60_000 })).toMatchObject({ ok: true, generation: 1 });
    expect((await startJob({ ...lib(c), jobId: 'w1', kind: 'worker', owner: c.sessionKey, sessionKey: c.sessionKey })).ok).toBe(true);
    const first = await restore(c);
    expect(first.deduped).toBe(false);
    expect(first.text).toContain('job w1 worker running');
    expect(first.text).toContain('next (await-job): await w1');
    // Unchanged state: the stored restore is reused (same hash), not re-rendered.
    const again = await restore(c);
    expect(again).toMatchObject({ deduped: true, hash: first.hash });
    expect(again.text).toContain('context unchanged since last restore');
    // Owner fence: another session cannot take the held controller, so the active state is unchanged and still reused.
    expect(await acquireController({ ...lib(c), sessionKey: 's2', ttlMs: 60_000 })).toMatchObject({ ok: false, reason: 'controller-held', holder: { owner: c.sessionKey, generation: 1 } });
    expect(await restore(c)).toMatchObject({ deduped: true, hash: first.hash });
    // Changed input: the owner cancels the worker -> the restore is re-evaluated and no longer awaits it.
    expect((await endJob({ ...lib(c), jobId: 'w1', outcome: 'cancelled', sessionKey: c.sessionKey })).ok).toBe(true);
    const after = await restore(c);
    expect(after.deduped).toBe(false);
    expect(after.hash).not.toBe(first.hash);
    expect(after.text).not.toContain('job w1 worker running');
    expect(after.text).toContain('next (milestone): Start A: build');
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ jobId: 'w1', status: 'cancelled', owner: c.sessionKey });
  });

  it('[V5-09:097] an unchanged operation ownership and reconciliation reuses the stored finding and a changed input forces re-evaluation', async () => {
    const c = await planned();
    expect((await startJob({ ...lib(c), jobId: 'w1', kind: 'worker', owner: c.sessionKey, sessionKey: c.sessionKey })).ok).toBe(true);
    expect(await cli(c, 'plan', 'reconcile', '--live-jobs', 'w1')).toContain('reconciled, no mismatch');
    const s0 = foldSnap(c);
    expect(JSON.parse(s0.bytes).state.jobs[0]).toMatchObject({ jobId: 'w1', status: 'running', owner: c.sessionKey, by: { session: c.sessionKey } });
    // Unchanged plan evidence (only the CLI's own `cli.command` audit receipts were appended since): the stored fold is
    // reused (not rebuilt or rewritten) and the finding is the same.
    const receipts = () => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'cli.command').length;
    const r0 = receipts();
    expect(await cli(c, 'plan', 'reconcile', '--live-jobs', 'w1')).toContain('reconciled, no mismatch');
    expect(receipts()).toBe(r0 + 1);
    expect(foldSnap(c)).toEqual(s0);
    // Changed input (host liveness): the owned job is re-evaluated as not live, with the bounded recovery action.
    const dead = await cli(c, 'plan', 'reconcile', '--live-jobs', 'other');
    expect(dead).toContain('job w1 (worker) recorded running but not live in this host');
    expect(dead).toContain('ukit mission plan job end w1 failure (suspended)');
    // Changed input (new journal event): the fold is re-evaluated and rewritten to the new sequence.
    expect((await endJob({ ...lib(c), jobId: 'w1', outcome: 'success', owner: c.sessionKey, sessionKey: c.sessionKey })).ok).toBe(true);
    expect(await cli(c, 'plan', 'reconcile', '--live-jobs', 'other')).toContain('reconciled, no mismatch');
    const s1 = JSON.parse(foldSnap(c).bytes);
    expect(s1.seq).toBeGreaterThan(JSON.parse(s0.bytes).seq);
    expect(s1.state.jobs[0]).toMatchObject({ jobId: 'w1', status: 'success', owner: c.sessionKey });
  });
});
