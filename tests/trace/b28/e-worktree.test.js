// @test-size medium
// b28 lane E: worktree ownership over a REAL git repo with a REAL linked worktree (created with `git worktree add`).
// Proves: project-local ownership and references stay correct across worktrees (V5-06:106) and consolidation/cleanup
// preserves isolated project ownership — nothing removed, every claim kept with its reason, foreign claims never
// adopted (V5-17:187); the authorized checkout + admitted master binding names the mission and the master original
// stays in the owning project only (V5-15:248); and the claim failure injections recover exactly as documented —
// no-session-base, not-listed-by-git, foreign-session, removal, then a same-path re-claim rebinds (V5-15:249). 3 cases.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf } from '../b25/_e-helpers.js';
import { recordSessionBase, claimOwners, reportWorktrees, cleanupWorktrees, verifyWorktreeBinding, worktreeSnapshot, listedWorktrees } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const g = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
async function withRepo(session = 's1') {
  const root = mkRoot();
  g(root, ['init', '-q']);
  g(root, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'base']);
  const cli = cliAs(root, session);
  fs.writeFileSync(path.join(root, 'master.md'), 'Implement the CSV exporter in src/export.js.\n');
  expect((await cli('capture', '--master', 'master.md')).out).toContain('prompt captured');
  const base = recordSessionBase(root, session);
  expect(base).toBe(g(root, ['rev-parse', 'HEAD']));
  const wt = `${root}-wt`;
  const cleanupWt = () => { try { g(root, ['worktree', 'remove', '--force', wt]); } catch { /* already gone */ } try { fs.rmSync(wt, { recursive: true, force: true }); } catch { /* gone */ } };
  return { root, cli, mid: missionOf(root), wt, base, cleanupWt };
}

describe('b28 E: worktree ownership is project-local and survives consolidation', () => {
  it('[e-06-106][e-17-187] a real linked worktree claimed by its session binds with base/head/branch/mission; cleanup removes nothing and keeps it ownership-unproven; a foreign session cannot claim or adopt it', async () => {
    const c = await withRepo('s1');
    try {
      g(c.root, ['worktree', 'add', '-q', c.wt, '-b', 'wt-a']);
      expect(listedWorktrees(c.root)).toContain(fs.realpathSync(c.wt));
      // the claim is written into THIS project's store (project-local ownership across worktrees)
      expect((await c.cli('worktree', 'claim', c.wt)).out).toContain('worktree claimed');
      expect(fs.existsSync(path.join(c.root, '.ukit', 'storage', 'mission', 'worktrees.json'))).toBe(true);
      const snap = worktreeSnapshot({ projectRoot: c.root, sessionKey: 's1' });
      expect(snap).toHaveLength(1);
      expect(snap[0]).toMatchObject({ bound: true, reason: 'claimed-by-session', missionId: c.mid, base: c.base, branch: 'wt-a' });
      expect(snap[0].head).toBe(g(c.wt, ['rev-parse', 'HEAD']));
      // consolidation/cleanup: a claim proves association, not consent to destroy — kept with the exact reason
      for (const dry of [true, false]) {
        const r = cleanupWorktrees({ projectRoot: c.root, sessionKey: 's1', dryRun: dry });
        expect(r.removed).toEqual([]);
        expect(r.kept).toEqual([{ path: fs.realpathSync(c.wt), reason: 'ownership-unproven' }]);
      }
      expect((await c.cli('worktree', 'cleanup', '--json')).out).toContain('"removed":[]');
      expect(listedWorktrees(c.root)).toContain(fs.realpathSync(c.wt));
      // the claim owner is preserved and a foreign session neither claims nor adopts the worktree
      expect(claimOwners(c.root)).toEqual({ [fs.realpathSync(c.wt)]: 's1' });
      const s2 = cliAs(c.root, 's2');
      const foreign = await s2('worktree', 'claim', c.wt);
      expect(foreign.code).toBe(1);
      expect(foreign.out).toContain('worktree NOT claimed (foreign-session: s1)');
      expect(claimOwners(c.root)).toEqual({ [fs.realpathSync(c.wt)]: 's1' });
      expect(verifyWorktreeBinding({ projectRoot: c.root, sessionKey: 's2', worktree: c.wt })).toMatchObject({ worktree: null, reason: 'foreign-session' });
      // s2's cleanup touches nothing of s1's
      expect(cleanupWorktrees({ projectRoot: c.root, sessionKey: 's2' })).toEqual({ removed: [], kept: [] });
    } finally { c.cleanupWt(); }
  });
});

describe('b28 E: the admitted master stays bound to the owning project, not to a checkout', () => {
  it('[e-15-248] the claimed checkout names the owning mission; the master original lives only in the owning project; a separate project claims nothing and holds its own mission', async () => {
    const c = await withRepo('s1');
    try {
      g(c.root, ['worktree', 'add', '-q', c.wt, '-b', 'wt-a']);
      expect((await c.cli('worktree', 'claim', c.wt)).out).toContain('worktree claimed');
      // the binding carries the mission the admitted master was captured for
      const rows = reportWorktrees({ projectRoot: c.root, sessionKey: 's1' });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ worktree: fs.realpathSync(c.wt), reason: 'claimed-by-session', missionId: c.mid });
      // the master original is journaled in the owning project only — the checkout is not a second owner
      const prompts = listPrompts(c.root, c.mid);
      expect(prompts[0]).toMatchObject({ promptId: 'P-1' });
      expect(fs.existsSync(path.join(c.wt, '.ukit'))).toBe(false);
      // a SEPARATE project: no linked worktrees, no adopted claims, its own mission
      const root2 = mkRoot();
      g(root2, ['init', '-q']);
      g(root2, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'base']);
      const cli2 = cliAs(root2, 's1');
      fs.writeFileSync(path.join(root2, 'master.md'), 'Implement the CSV exporter in src/export.js.\n');
      await cli2('capture', '--master', 'master.md');
      expect(reportWorktrees({ projectRoot: root2, sessionKey: 's1' })).toEqual([]);
      expect(missionOf(root2)).not.toBe(c.mid);
      expect((await cli2('worktree', 'claim', c.wt)).out).toContain('not-listed-by-git');
    } finally { c.cleanupWt(); }
  });
});

describe('b28 E: claim failure injections and their exact recovery conditions', () => {
  it('[e-15-249] no-session-base and not-listed-by-git refuse the claim; a foreign claim and a removed worktree unbind with their reasons; re-adding the worktree at the same path and re-claiming rebinds with the base and changed files', async () => {
    const c = await withRepo('s1');
    try {
      // no base recorded for the asking session -> refused with the exact reason
      const s9 = cliAs(c.root, 's9');
      g(c.root, ['worktree', 'add', '-q', c.wt, '-b', 'wt-a']);
      const wtReal = fs.realpathSync(c.wt);
      expect((await s9('worktree', 'claim', c.wt)).out).toContain('worktree NOT claimed (no-session-base)');
      // a plain directory that git does not list is never claimed
      const plain = path.join(c.root, 'plain-dir');
      fs.mkdirSync(plain);
      expect((await c.cli('worktree', 'claim', plain)).out).toContain('worktree NOT claimed (not-listed-by-git)');
      // the real claim lands once the asking session is the base-recording one
      expect((await c.cli('worktree', 'claim', c.wt)).out).toContain('worktree claimed');
      expect(verifyWorktreeBinding({ projectRoot: c.root, sessionKey: 's1', worktree: c.wt })).toMatchObject({ worktree: fs.realpathSync(c.wt), reason: 'claimed-by-session' });
      // the asking session's own state is visible: a commit in the worktree shows up as a changed file since the base
      fs.writeFileSync(path.join(c.wt, 'export.js'), 'module.exports = {};\n');
      g(c.wt, ['add', '.']);
      g(c.wt, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'wt work']);
      const snap = worktreeSnapshot({ projectRoot: c.root, sessionKey: 's1' });
      expect(snap[0].changed).toEqual(['export.js']);
      expect(snap[0].dirty).toEqual([]);
      // removal is a material failure: the claim stays but the verdict is explicit, never silently bound
      g(c.root, ['worktree', 'remove', '--force', c.wt]);
      // after removal the path no longer resolves, so the verdict is read under the recorded (real) claim path
      expect(verifyWorktreeBinding({ projectRoot: c.root, sessionKey: 's1', worktree: wtReal })).toMatchObject({ worktree: null, reason: 'worktree-removed' });
      expect(cleanupWorktrees({ projectRoot: c.root, sessionKey: 's1' }).kept).toEqual([{ path: wtReal, reason: 'worktree-removed' }]);
      // recovery: re-adding at the same path from the recorded base and re-claiming rebinds the session
      g(c.root, ['worktree', 'add', '-q', c.wt, 'wt-a']);
      expect((await c.cli('worktree', 'claim', c.wt)).out).toContain('worktree claimed');
      const rebound = worktreeSnapshot({ projectRoot: c.root, sessionKey: 's1' });
      expect(rebound[0]).toMatchObject({ bound: true, reason: 'claimed-by-session', missionId: c.mid, base: c.base });
      expect(rebound[0].head).toBe(g(c.wt, ['rev-parse', 'HEAD']));
    } finally { c.cleanupWt(); }
  });
});
