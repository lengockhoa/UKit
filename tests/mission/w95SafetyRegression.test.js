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

const grantedPlan = async (tag, channel) => {
  const c = await setup(tag); const ctx = { projectRoot: c.projectRoot, missionId: c.missionId };
  await setPlan({ ...ctx, objective: 'ship', releaseGates: ['release-grant'], milestones: [{ id: 'm' }] });
  await setCandidate({ ...ctx, id: 'candidate', version: '1.0.0' });
  await grantRelease({ ...ctx, version: '1.0.0', channel });
  return c;
};
const guardCli = async (c, ...argv) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['guard', ...argv], sessionKey: c.sessionKey, log: (l) => out.push(l) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };

// V5-07 #471
it('a quoted literal tag is the effective channel: the matching grant allows it and a different grant refuses with the gate named', async () => {
  const c = await grantedPlan('quoted', 'next');
  const st = readPlan(c.projectRoot, c.missionId);
  for (const cmd of ['npm publish --tag "next"', "npm publish --tag='next'", 'npm publish --tag next']) expect(guardCommand(cmd, { st })).toEqual({ allowed: true, kind: 'publish' });
  expect(guardCommand('npm publish --tag "beta"', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
});

// V5-07 #471
it('a channel the command string cannot settle fails closed, with or without a plan', async () => {
  const c = await grantedPlan('unsettled', '');
  const st = readPlan(c.projectRoot, c.missionId);
  for (const cmd of ['npm publish --tag "$TAG"', 'npm_config_tag=next npm publish', 'npm publish --tag next --tag latest', 'npm publish --tag']) {
    expect(guardCommand(cmd, { st })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
    expect(guardCommand(cmd, {})).toMatchObject({ allowed: false, reason: 'channel-unverified' });
  }
  expect(guardCommand('npm publish', { st, configChannel: false })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
  expect(guardCommand('npm publish', { configChannel: false })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
  expect(guardCommand('npm publish', {})).toEqual({ allowed: true, kind: 'publish' });
});

// V5-07 #471
it('a configured default tag is the channel of an untagged publish: a latest grant does not cover it', async () => {
  const c = await grantedPlan('config', '');
  const st = readPlan(c.projectRoot, c.missionId);
  expect(guardCommand('npm publish', { st, configChannel: 'next' })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
  expect(guardCommand('npm publish', { st, configChannel: 'latest' })).toEqual({ allowed: true, kind: 'publish' });
  expect(guardCommand('npm publish --tag latest', { st, configChannel: 'next' })).toEqual({ allowed: true, kind: 'publish' });
});

// V5-07 #471
it('unmet non-channel gates stay named even when the channel is unverifiable', async () => {
  const c = await setup('diag'); const ctx = { projectRoot: c.projectRoot, missionId: c.missionId };
  await setPlan({ ...ctx, objective: 'ship', releaseGates: ['review', 'release-grant'], milestones: [{ id: 'm' }] });
  await setCandidate({ ...ctx, id: 'candidate', version: '1.0.0' });
  expect(guardCommand('npm publish --tag "$T"', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['review'] });
});

// V5-07 #471
it('Codex CLI: publishConfig.tag in package.json binds the untagged channel, and an explicit tag overrides it', async () => {
  const c = await grantedPlan('cli', '');
  fs.writeFileSync(path.join(c.projectRoot, 'package.json'), JSON.stringify({ name: 'x', publishConfig: { tag: 'next' } }));
  const refused = await guardCli(c, 'npm', 'publish');
  expect(refused.code).toBe(1);
  expect(refused.out).toContain('release gate unmet (not-eligible; missing: release-grant)');
  expect((await guardCli(c, 'npm', 'publish', '--tag', 'latest')).code).toBe(0);
  fs.writeFileSync(path.join(c.projectRoot, 'package.json'), JSON.stringify({ name: 'x', publishConfig: { tag: 7 } }));
  const bad = await guardCli(c, 'npm', 'publish');
  expect(bad.code).toBe(1);
  expect(bad.out).toMatch(/effective publish channel cannot be verified .*explicit literal --tag/);
});

// V5-07 #471
it('Codex CLI: an untagged yarn or pnpm publish fails closed because its default tag is not resolved here', async () => {
  const c = await grantedPlan('pm', '');
  for (const pm of ['yarn', 'pnpm']) expect((await guardCli(c, pm, 'publish')).code).toBe(1);
  expect((await guardCli(c, 'yarn', 'publish', '--tag', 'latest')).code).toBe(0);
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
