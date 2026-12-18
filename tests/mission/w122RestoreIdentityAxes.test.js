// @test-size medium
// V5-18 #22: confirm current repository, worktree, branch, candidate identity and authorized working state.
// Restore compares each identity axis against what the mission recorded and names every axis that moved.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot } from './_wp3-helpers.js';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const activeFile = (root) => path.join(root, '.ukit', 'storage', 'mission', 'active.json');
const patchActive = (root, fn) => { const a = JSON.parse(fs.readFileSync(activeFile(root), 'utf8')); fs.writeFileSync(activeFile(root), JSON.stringify(fn(a) || a)); };
const restore = (c, git, sessionKey = 's1') => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey, git });
const base = { head: 'aaaaaaa111', branch: 'main' };

describe('restore confirms the working identity before any write', () => {
  // V5-18 #22
  it('an unchanged repository, branch and candidate head yield no reconcile line', async () => {
    const c = await setup();
    await writeCheckpoint({ projectRoot: c.projectRoot, missionId: c.missionId, trigger: 'manual', git: base });
    const r = await restore(c, { repoRoot: c.projectRoot, ...base });
    expect(r.mismatches).toEqual([]);
    expect(r.text).not.toContain('RECONCILE BEFORE MUTATING');
    expect(r.text).toContain('repo main@aaaaaaa');
  });

  // V5-18 #22
  it('a branch switch since the checkpoint is named with both branches', async () => {
    const c = await setup();
    await writeCheckpoint({ projectRoot: c.projectRoot, missionId: c.missionId, trigger: 'manual', git: base });
    const r = await restore(c, { repoRoot: c.projectRoot, head: base.head, branch: 'feature/x' });
    expect(r.mismatches).toEqual(['branch changed (main -> feature/x)']);
  });

  // V5-18 #22
  it('a moved candidate HEAD is named with short hashes and the restore text carries the reconcile instruction', async () => {
    const c = await setup();
    await writeCheckpoint({ projectRoot: c.projectRoot, missionId: c.missionId, trigger: 'manual', git: base });
    const r = await restore(c, { repoRoot: c.projectRoot, head: 'ccccccc999', branch: 'main' });
    expect(r.mismatches).toEqual(['HEAD moved since checkpoint (aaaaaaa -> ccccccc)']);
    expect(r.text.split('\n')[0]).toMatch(/^RECONCILE BEFORE MUTATING: HEAD moved since checkpoint .*Re-verify state \(git status, task ownership\) before any write/);
  });

  // V5-18 #22
  it('a different worktree root and a different git remote are each reported', async () => {
    const c = await setup();
    patchActive(c.projectRoot, (a) => { a.remoteHash = 'remote-A'; });
    const other = mkRoot();
    const r = await restore(c, { repoRoot: other, remoteHash: 'remote-B' });
    expect(r.mismatches).toEqual(['repository root differs from mission repository', 'git remote differs from mission remote']);
  });

  // V5-18 #22
  it('an authorized working state is the bound mission and session: a different active mission is reported', async () => {
    const c = await setup();
    patchActive(c.projectRoot, (a) => { a.activeMissionId = 'M-other'; });
    const r = await restore(c, { repoRoot: c.projectRoot });
    expect(r.mismatches).toEqual([`mission differs (active M-other, restoring ${c.missionId})`]);
  });

  // V5-18 #22
  it('every moved axis is listed together in one reconcile line, in a fixed order', async () => {
    const c = await setup();
    await writeCheckpoint({ projectRoot: c.projectRoot, missionId: c.missionId, trigger: 'manual', git: base });
    const r = await restore(c, { repoRoot: mkRoot(), head: 'ddddddd000', branch: 'other' });
    expect(r.mismatches).toEqual([
      'repository root differs from mission repository',
      'branch changed (main -> other)',
      'HEAD moved since checkpoint (aaaaaaa -> ddddddd)',
    ]);
    expect(r.text.split('\n').filter((l) => l.startsWith('RECONCILE BEFORE MUTATING'))).toHaveLength(1);
  });
});
