// Wave 8 (N=3) V5-08: project identity and handoff isolation. A mission records the project root it was created in, so a
// restore in a copied or relocated tree (or a store reused by another project) reconciles before any write; the original
// tree, and older stores without a recorded root, keep restoring without that warning.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, mkRoot } from './_wp3-helpers.js';
import { ensureMission, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const RECONCILE = 'RECONCILE BEFORE MUTATING';
const activeFile = (root) => path.join(root, '.ukit', 'storage', 'mission', 'active.json');
const restore = (root, missionId, git = {}, sessionKey = 's1') => renderRestore({ projectRoot: root, missionId, sessionKey, git });
const copyTree = (src) => { const dst = path.join(mkRoot(), 'copy'); fs.cpSync(src, dst, { recursive: true }); return dst; };
const cli = async (root, sessionKey, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e.x', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

describe('the mission records the project it belongs to', () => {
  // V5-08 #400
  it('a newly created mission stores the real path of its project root in active.json', async () => {
    const c = await setup();
    expect(fs.existsSync(activeFile(c.projectRoot))).toBe(true);
    expect(readActive(c.projectRoot).repoRoot).toBe(fs.realpathSync(c.projectRoot));
  });

  // V5-08 #395
  it('an existing mission is not re-bound: a second session keeps the first recorded root', async () => {
    const c = await setup();
    const before = readActive(c.projectRoot).repoRoot;
    const r = ensureMission({ projectRoot: c.projectRoot, sessionKey: 's2' });
    expect(r).toMatchObject({ missionId: c.missionId, created: false });
    expect(readActive(c.projectRoot).repoRoot).toBe(before);
  });
});

describe('restore in a copied or relocated tree reconciles before writing', () => {
  // V5-08 #198
  it('a copied project reports that the repository root differs, before the mission text', async () => {
    const c = await setup();
    await feed(c, 'Implement the export button for the report page.');
    const copy = copyTree(c.projectRoot);
    const r = await restore(copy, c.missionId, { repoRoot: copy });
    expect(r.mismatches).toEqual(['repository root differs from mission repository']);
    const first = r.text.split('\n')[0];
    expect(first.startsWith(`${RECONCILE}: repository root differs from mission repository`)).toBe(true);
    expect(first).toContain('Re-verify state (git status, task ownership) before any write');
  });

  // V5-08 #391
  it('the expected observation is exact: no git root but a moved project root names the project root', async () => {
    const c = await setup();
    const copy = copyTree(c.projectRoot);
    const r = await restore(copy, c.missionId, {});
    expect(r.mismatches).toEqual(['project root differs from mission repository']);
  });

  // V5-08 #392
  it('the original tree restores the same mission with no reconcile line and keeps its objective', async () => {
    const c = await setup();
    await feed(c, 'Implement the export button for the report page.');
    const r = await restore(c.projectRoot, c.missionId, { repoRoot: c.projectRoot });
    expect(r.mismatches).toEqual([]);
    expect(r.text).not.toContain(RECONCILE);
    expect(r.text).toContain('export button');
  });

  // V5-08 #381
  it('a symlinked path to the same project is the same project, not a foreign one', async () => {
    const c = await setup();
    const link = path.join(mkRoot(), 'link');
    fs.symlinkSync(c.projectRoot, link);
    const r = await restore(link, c.missionId, { repoRoot: link });
    expect(r.mismatches).toEqual([]);
  });

  // V5-08 #390
  it('an older store without a recorded root has no root check: the boundary is the store version, not the tree', async () => {
    const c = await setup();
    const a = JSON.parse(fs.readFileSync(activeFile(c.projectRoot), 'utf8'));
    delete a.repoRoot;
    fs.writeFileSync(activeFile(c.projectRoot), JSON.stringify(a));
    const copy = copyTree(c.projectRoot);
    expect((await restore(copy, c.missionId, { repoRoot: copy })).mismatches).toEqual([]);
  });

  // V5-08 #397
  it('the remote check is inapplicable until a remote is recorded: a differing remote alone yields no mismatch', async () => {
    const c = await setup();
    expect((await restore(c.projectRoot, c.missionId, { repoRoot: c.projectRoot, remoteHash: 'r-other' })).mismatches).toEqual([]);
    const a = JSON.parse(fs.readFileSync(activeFile(c.projectRoot), 'utf8'));
    fs.writeFileSync(activeFile(c.projectRoot), JSON.stringify({ ...a, remoteHash: 'r-mine' }));
    expect((await restore(c.projectRoot, c.missionId, { repoRoot: c.projectRoot, remoteHash: 'r-other' })).mismatches).toEqual(['git remote differs from mission remote']);
  });

  // V5-08 #399
  it('a root mismatch combines with a moved HEAD since the checkpoint into one reconcile line', async () => {
    const c = await setup();
    await writeCheckpoint({ projectRoot: c.projectRoot, missionId: c.missionId, trigger: 'manual', git: { head: 'aaaaaaa111', branch: 'main' } });
    const copy = copyTree(c.projectRoot);
    const r = await restore(copy, c.missionId, { repoRoot: copy, head: 'bbbbbbb222', branch: 'main' });
    expect(r.mismatches).toEqual(['repository root differs from mission repository', 'HEAD moved since checkpoint (aaaaaaa -> bbbbbbb)']);
    expect(r.text.split('\n').filter((l) => l.startsWith(RECONCILE))).toHaveLength(1);
  });

  // V5-08 #198
  it('a session bound to another mission is reported, so a reused store never restores the wrong task silently', async () => {
    const c = await setup();
    const a = JSON.parse(fs.readFileSync(activeFile(c.projectRoot), 'utf8'));
    a.sessions.s1 = { ...(a.sessions.s1 || {}), missionId: 'M-other' };
    fs.writeFileSync(activeFile(c.projectRoot), JSON.stringify(a));
    const r = await restore(c.projectRoot, c.missionId, { repoRoot: c.projectRoot });
    expect(r.mismatches).toEqual(['session s1 is bound to M-other']);
  });
});

describe('the Codex CLI restore path uses the same identity check', () => {
  // V5-08 #394
  it('ukit mission restore in a copied git tree prints the reconcile line; in the original it does not', async () => {
    const c = await setup();
    await feed(c, 'Implement the export button for the report page.');
    git(c.projectRoot, 'init', '-q');
    git(c.projectRoot, 'commit', '-q', '--allow-empty', '-m', 'a');
    const orig = await cli(c.projectRoot, 's1', 'restore');
    expect(orig).toContain(`[mission ${c.missionId}]`);
    expect(orig).not.toContain(RECONCILE);
    const copy = copyTree(c.projectRoot);
    const moved = await cli(copy, 's1', 'restore');
    expect(moved).toContain(`${RECONCILE}: repository root differs from mission repository`);
    expect(moved).toContain(`[mission ${c.missionId}]`);
  });
});
