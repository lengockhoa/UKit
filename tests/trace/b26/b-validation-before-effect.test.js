// @test-size small
// Lane B family 5: candidate drift and owner steering are validated at the side-effect boundary (publish guard, job
// start, dispatch admission) before the effect runs; read-only commands are not gated. 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, setup } from './_laneB-helpers.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);

describe('lane B validation before a downstream effect', () => {
  it('[V5-08:157] candidate drift and owner STOP are checked at the publish guard, job start and dispatch admission, before the effect', async () => {
    const c = setup('s1');
    fs.writeFileSync(path.join(c.projectRoot, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', publishConfig: { tag: 'latest' } }));
    const s = (...a) => cli(c.projectRoot, 's1', ...a);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship', milestones: [{ id: 'A', title: 'release' }] });
    await s('plan', 'candidate', 'cand-1', '1.0.0');
    await s('plan', 'evidence', 'release-verify', 'rv-1');
    await s('plan', 'evidence', 'review', 'rev-1');
    expect((await s('guard', 'npm', 'publish')).exitCode).toBe(0);
    // candidate drift: the evidence bound to cand-1 goes stale and the publish guard refuses before publishing cand-2
    expect((await s('plan', 'candidate', 'cand-2', '1.0.0')).exitCode).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).evidence.map((e) => [e.kind, e.candidate, e.stale])).toEqual([['release-verify', 'cand-1', true], ['review', 'cand-1', true]]);
    let g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - release gate unmet \(not-eligible; missing: release-verify, review\)/);
    await s('plan', 'evidence', 'release-verify', 'rv-2');
    await s('plan', 'evidence', 'review', 'rev-2');
    expect((await s('guard', 'npm', 'publish')).exitCode).toBe(0);
    // owner steering: with a standing owner STOP the side-effect points refuse before anything runs ...
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'dừng', ownerStop: true });
    g = await s('guard', 'git', 'push');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - owner STOP is in effect/);
    const job = await s('plan', 'job', 'start', 'j-1', 'verify');
    expect(job.exitCode).toBe(1);
    expect(job.out).toMatch(/refused: owner STOP is in effect for this task/);
    expect(readPlan(c.projectRoot, c.missionId).jobs).toEqual([]);
    const d = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', toolUseId: 'bg-1', background: true, description: 'long run' });
    expect(d).toMatchObject({ jobStarted: false, jobReason: 'owner-stop' });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.start')).toEqual([]);
    // ... while a read-only command is not a downstream effect and is not gated
    expect((await s('guard', 'git', 'status')).exitCode).toBe(0);
  });
});
