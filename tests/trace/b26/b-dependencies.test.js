// @test-size small
// Lane B family 4: the dependencies that gate an effect are named by the product and must be resolved before it runs
// (publish guard, controller claim on a real git checkout, isolated writer path ownership). 3 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, git, gitInit, mkRoot, setup } from './_laneB-helpers.js';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { recordSessionBase, claimWorktree, isolatedWorktreeOf } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { dispatchStart, dispatchEnd } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const writePkg = (root, tag) => fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', publishConfig: { tag } }));

describe('lane B dependencies before an effect', () => {
  it('[V5-03:070] publish guard names owner steering, the default gates and the repository channel policy as prerequisites', async () => {
    // repository policy unresolved: package.json publishConfig.tag is empty, so the publish channel is unknown
    const c = setup('s1'); writePkg(c.projectRoot, '');
    const s = (...a) => cli(c.projectRoot, 's1', ...a);
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship 1.0.0', milestones: [{ id: 'A', title: 'release' }] });
    // no candidate version yet: the plan's candidate is the first named prerequisite
    let g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - release gate unmet \(not-eligible; missing: plan\)/);
    expect((await s('plan', 'candidate', 'cand-1', '1.0.0')).exitCode).toBe(0);
    // established defaults: with no project-specific gates the default release gates are named
    g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - release gate unmet \(not-eligible; missing: release-verify, review\)/);
    expect((await s('plan', 'evidence', 'release-verify', 'rv-1')).exitCode).toBe(0);
    g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/missing: review\)/);
    expect((await s('plan', 'evidence', 'review', 'rev-1')).exitCode).toBe(0);
    // gates met, repository policy still unresolved: the channel is the remaining named prerequisite
    g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - effective publish channel cannot be verified/);
    // resolve the repository policy: the package declares its channel
    writePkg(c.projectRoot, 'next');
    g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(0);
    expect(g.out).toMatch(/mission guard: allowed \(publish command; no STOP, gates met\)/);
    // owner steering: a structured owner STOP record outranks every met gate until the owner lifts it
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 's1', text: 'dừng lại', ownerStop: true });
    g = await s('guard', 'npm', 'publish');
    expect(g.exitCode).toBe(1);
    expect(g.out).toMatch(/REFUSED - owner STOP is in effect/);
  });

  it('[V5-08:192] controller acquire refuses an unproven checkout, a foreign project and another task until each is resolved', async () => {
    const root = mkRoot(); gitInit(root);
    const c = setup('s1', root);
    const other = mkRoot();
    const wt = path.join(mkRoot(), 'wt-feature');
    git(root, 'worktree', 'add', '-q', '-b', 'feature', wt);
    const acquire = (...a) => cli(root, 's1', 'controller', 'acquire', ...a);
    // project identity: a claim for another repository is refused and no lease is written
    let r = await acquire('--project', other);
    expect(r.exitCode).toBe(1);
    expect(r.out).toMatch(/controller acquire refused \(identity-mismatch: project - claimed .* mission repository is /);
    // owner scope: a claim for another task (mission) is refused
    r = await acquire('--task', 'M-someone-else');
    expect(r.out).toMatch(/identity-mismatch: task - claimed M-someone-else, mission is /);
    // current checkout: a real linked git worktree this session never claimed is refused, naming why
    r = await acquire('--worktree', wt);
    expect(r.out).toMatch(/identity-mismatch: worktree - .*wt-feature is not a provable worktree of this session \(unclaimed\)/);
    expect(controllerStatus(root, c.missionId).held).toBe(false);
    // resolve the checkout dependency: record the session base and claim the worktree, then every claim matches
    expect(recordSessionBase(root, 's1')).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(claimWorktree({ projectRoot: root, sessionKey: 's1', missionId: c.missionId, worktree: wt })).toMatchObject({ claimed: true });
    r = await acquire('--task', c.missionId, '--project', root, '--worktree', wt);
    expect(r.exitCode).toBe(0);
    expect(r.out).toMatch(/controller acquire ok \(generation 1\)/);
    expect(controllerStatus(root, c.missionId)).toMatchObject({ held: true, owner: 's1', generation: 1 });
  });

  it('[V5-04:131] a writer on a shared path waits for the named owning dispatch; its own claimed isolated worktree does not', async () => {
    const root = mkRoot(); gitInit(root);
    const c = setup('s1', root);
    const wt = path.join(mkRoot(), 'wt-iso');
    git(root, 'worktree', 'add', '-q', '-b', 'iso', wt);
    recordSessionBase(root, 's1');
    claimWorktree({ projectRoot: root, sessionKey: 's1', missionId: c.missionId, worktree: wt });
    const base = { projectRoot: root, missionId: c.missionId, sessionKey: 's1', engine: 'claude' };
    const first = await dispatchStart({ ...base, toolUseId: 'w-1', description: 'edit a', files: ['src/a.js'] });
    expect(first.ok).toBe(true);
    // same main tree, same path: refused with the owning dispatch and the contended path named
    const blocked = await dispatchStart({ ...base, toolUseId: 'w-2', description: 'edit a too', files: ['src/a.js'] });
    expect(blocked).toMatchObject({ fileConflict: true, owner: 'w-1', file: 'src/a.js', jobStarted: false, jobReason: 'file-conflict' });
    // a writer launched from its own claimed, git-verified worktree owns its own copy of the path
    const iso = isolatedWorktreeOf({ projectRoot: root, sessionKey: 's1', cwd: wt });
    expect(iso).toBe(fs.realpathSync(wt));
    const isolatedRun = await dispatchStart({ ...base, toolUseId: 'w-3', description: 'edit a isolated', files: ['src/a.js'], isolated: iso, worktree: wt });
    expect(isolatedRun.ok).toBe(true);
    expect(isolatedRun.fileConflict).toBeUndefined();
    // resolve the dependency: once the owner ends, the shared-tree writer is admitted
    expect((await dispatchEnd({ projectRoot: root, missionId: c.missionId, toolUseId: 'w-1', sessionKey: 's1' })).ok).toBe(true);
    const after = await dispatchStart({ ...base, toolUseId: 'w-4', description: 'edit a again', files: ['src/a.js'] });
    expect(after.ok).toBe(true);
    expect(after.fileConflict).toBeUndefined();
  });
});
