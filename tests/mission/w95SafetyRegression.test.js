// @test-size medium
import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { recordSessionBase, claimWorktree, cleanupWorktrees } from '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { guardCommand, setPlan, setCandidate, grantRelease, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); cleanRoots(); process.exitCode = 0; });

// V5-04 #327
it('claiming a preexisting clean worktree never authorizes removal', () => {
  const repo = makeGitRepo('w95-safety-');
  try {
    repo.commitFile('app.js', 'user work', 'base');
    const wt = `${repo.root}-existing`; dirs.push(wt);
    repo.git(['worktree', 'add', '-q', '-b', 'existing', wt]);
    recordSessionBase(repo.root, 'session');
    expect(claimWorktree({ projectRoot: repo.root, sessionKey: 'session', worktree: wt }).claimed).toBe(true);
    expect(cleanupWorktrees({ projectRoot: repo.root, sessionKey: 'session' })).toMatchObject({ removed: [], kept: [{ reason: 'ownership-unproven' }] });
    expect(fs.readFileSync(path.join(wt, 'app.js'), 'utf8')).toBe('user work');
  } finally { repo.cleanup(); }
});

// V5-07 #471
it('a string guard refuses publish when the effective npm channel cannot be verified', async () => {
  const c = await setup('safe'); const ctx = { projectRoot: c.projectRoot, missionId: c.missionId };
  await setPlan({ ...ctx, objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'm' }] });
  await setCandidate({ ...ctx, id: 'candidate', version: '1.0.0' });
  await grantRelease({ ...ctx, version: '1.0.0' });
  const st = readPlan(c.projectRoot, c.missionId);
  for (const command of ['npm publish', 'npm publish --tag "next"', 'npm_config_tag=next npm publish', 'npm publish --tag=latest']) {
    expect(guardCommand(command, { st })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
  }
});

// V5-07 #464
it('release recording does not attribute an unrelated checkout HEAD to the candidate', async () => {
  const c = await setup('provenance'); const ctx = { projectRoot: c.projectRoot, missionId: c.missionId };
  await setPlan({ ...ctx, objective: 'ship', milestones: [{ id: 'm' }] });
  await setCandidate({ ...ctx, id: 'other-candidate', version: '1.0.0' });
  execFileSync('git', ['init', '-q', c.projectRoot]);
  fs.writeFileSync(path.join(c.projectRoot, 'unrelated'), 'user data');
  execFileSync('git', ['-C', c.projectRoot, 'add', 'unrelated']);
  execFileSync('git', ['-C', c.projectRoot, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'unrelated']);
  await runMission({ projectRoot: c.projectRoot, argv: ['plan', 'release', '1.0.0'], sessionKey: c.sessionKey, log: () => {} });
  const release = readPlan(c.projectRoot, c.missionId)?.releases[0];
  expect(release?.gitHead).toBe('');
  expect(release?.gitTags).toEqual([]);
});
