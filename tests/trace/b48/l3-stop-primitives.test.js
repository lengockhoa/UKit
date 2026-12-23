// @test-size medium
// Which shipped primitive UKit uses to cancel workers, to keep a controller out and to restore the active state: the stored
// comparison (docs/release/evidence/v5-b48-l3-stop-primitives.json), its decision and the same drives on this checkout. Cases: 5
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { dispatchStart, foldCached } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { decide, decideRestore, JOBS, measure, RESTORE_RULE, RULE } from './_l3-stop-primitives.mjs';

const R = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-stop-primitives.json', import.meta.url), 'utf8'));
const CHOSEN = Object.fromEntries(Object.entries(JOBS).map(([k, j]) => [k, j.current]));

describe('cancel, fence and restore primitives compared', { timeout: 180000 }, () => {
  let now;
  beforeAll(async () => { now = await measure({ samples: 2, long: 300 }); }, 180000);

  it('V5-04:216 the record holds repeated samples of real alternatives on the same work, and its decision is what the rule gives for them', () => {
    expect(R.rule).toBe(RULE); expect(R.commit).toMatch(/^[0-9a-f]{40}$/); expect(Object.keys(R.jobs)).toEqual(Object.keys(JOBS));
    for (const [job, j] of Object.entries(R.jobs)) {
      const options = Object.values(j.options); expect(options.length, job).toBeGreaterThanOrEqual(2);
      for (const o of options) { expect(o.ms, job).toHaveLength(15); expect(o.facts, job).toHaveLength(15); expect(Math.min(...o.ms)).toBeGreaterThan(0); }
      const again = decide(job, j.options); expect([again.choice, again.why, again.missed], job).toEqual([j.decision.choice, j.decision.why, j.decision.missed]);
    }
    for (const job of Object.keys(JOBS).slice(0, 3)) expect(R.jobs[job].decision.choice, job).toBe(CHOSEN[job]);
    expect(R.restoreRule).toBe(RESTORE_RULE); expect(R.restore.choice).toBe('snapshot-and-tail'); expect(decideRestore(R.jobs).choice).toBe('snapshot-and-tail');
    expect(R.jobs['restore-long-log'].events).toBeGreaterThan(20 * R.jobs['restore-short-log'].events);
  });
  it('V5-04:216 the times decide where several options do the job: the forced disk write of before lost, and the rule can choose any', () => {
    for (const job of ['restore-short-log', 'restore-long-log']) {
      const { options, decision: { missed, stat } } = R.jobs[job]; expect(missed, job).toEqual({ 'snapshot-and-tail': [], 'whole-log': [], 'snapshot-forced-to-disk': [] });
      const [now_, before] = [stat['snapshot-and-tail'], stat['snapshot-forced-to-disk']]; expect(before.median - now_.median, job).toBeGreaterThan(Math.max(before.spread, now_.spread));
      const swapped = { 'snapshot-and-tail': options['snapshot-forced-to-disk'], 'snapshot-forced-to-disk': options['snapshot-and-tail'] };
      expect(decide(job, swapped), job).toMatchObject({ choice: 'snapshot-forced-to-disk', why: 'faster by more than the spread' });
    }
    const { options } = R.jobs['restore-long-log'];
    const broken = { ...options, 'snapshot-and-tail': { ...options['snapshot-and-tail'], facts: options['snapshot-and-tail'].facts.map((f, i) => (i === 7 ? { ...f, sameState: false } : f)) } };
    expect(decideRestore({ ...R.jobs, 'restore-long-log': { options: broken } }).choice).toBe('whole-log'); // one wrong state in fifteen reads is enough
  });
  it('V5-04:216 reading the state after news saves the snapshot without waiting for the disk, while the event itself is forced to it', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-sync-')); const sync = vi.spyOn(fs, 'fsyncSync');
    try {
      const m = { projectRoot, missionId: ensureMission({ projectRoot, sessionKey: 'S' }).missionId }; const file = path.join(projectRoot, '.ukit/storage/mission', m.missionId, 'goal-fold.json');
      sync.mockClear(); await dispatchStart({ ...m, sessionKey: 'S', engine: 'claude', toolUseId: 'w0', description: 'w0', background: true, criticalFreeMb: 0 }); expect(sync.mock.calls.length).toBeGreaterThan(0);
      fs.rmSync(file, { force: true }); sync.mockClear();
      expect(foldCached(projectRoot, m.missionId, 'S').dispatches).toHaveLength(1); expect(sync).not.toHaveBeenCalled(); expect(JSON.parse(fs.readFileSync(file, 'utf8')).seq).toBeGreaterThan(0);
    } finally { sync.mockRestore(); fs.rmSync(projectRoot, { recursive: true, force: true }); }
  });
  it('V5-04:216 on this checkout every chosen primitive still meets its obligations, and each other one misses what the record says', () => {
    for (const [job, j] of Object.entries(now)) { for (const [k, missed] of Object.entries(j.decision.missed)) expect(missed, `${job} ${k}`).toEqual(R.jobs[job].decision.missed[k]); expect(j.decision.missed[CHOSEN[job]], job).toEqual([]); }
  });
  it('V5-04:216 ending each worker is refused for lost results and unfenced launches, and one fence cannot do the work of the other', () => {
    const missed = (job, k) => R.jobs[job].decision.missed[k];
    expect(missed('cancel-workers', 'end-each-worker')).toEqual(['newLaunchRefused', 'lateResultKept']);
    expect(missed('cancel-workers', 'mark-stopped-and-end-each')).toEqual(['lateResultKept']);
    expect(missed('keep-out-stopped-owner', 'lease-generation')).toEqual(['ownerLaunchRefused']);
    expect(missed('keep-out-replaced-controller', 'stopped-flag')).toEqual(['oldCannotReopenItself']);
  });
});
