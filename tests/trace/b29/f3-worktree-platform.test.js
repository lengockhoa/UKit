// @test-size small
// b29 lane F3: known supported platform/host differences are preserved at the supported isolated-writer /
// path-ownership boundary (V5-04:133: real git worktrees, win32 case-folding vs posix case sensitivity,
// foreign-session ownership refusal, cleanup never removes) and at the current-checkout / project-identity /
// owner-scope boundary (V5-08:194: realpath project identity across a host symlink alias, HEAD-descendant
// checkout binding, run-cursor scope validation, one exclusive allocation intent).
// Cases: 4
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  bindSessionWorktree,
  claimOwners,
  claimWorktree,
  cleanupWorktrees,
  isolatedWorktreeOf,
  recordSessionBase,
  verifyWorktreeBinding,
} from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { allocateTaskWorktree, allocationPolicy } from '../../../template_project/.claude/ukit/runtime/worktree-allocation.mjs';

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const mkRepo = () => {
  const proj = mkTmp('ukit-b29f3-repo-');
  git(proj, ['init', '-q']);
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'init']);
  return proj;
};
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const CURSOR = [
  '# RUN',
  '',
  'Cycle: 3',
  'Worktree-Policy: existing-only',
  'Worktree-Allow: TASK-007 handoff/task-007 .worktrees/task-007 auth-ref-1',
  'TaskScope: cycle-3/TASK-007 = plan:m1',
  '',
].join('\n');

const addWorktree = (proj, name, branch) => {
  const wt = path.join(path.dirname(fs.realpathSync(proj)), `${name}-${path.basename(proj)}`);
  git(proj, ['worktree', 'add', '-q', '-b', branch, wt]);
  return wt;
};

describe('b29 F3: platform differences preserved at worktree writer/ownership and checkout/identity/scope boundaries', () => {
  it('[V5-04:133] real isolated worktree: claim binds the asking session, a foreign session is refused, cwd-inside resolves the isolated writer, cleanup never removes', () => {
    const proj = mkRepo();
    const head = git(proj, ['rev-parse', 'HEAD']);
    expect(recordSessionBase(proj, 'sess-A')).toBe(head); // the base is the real main-checkout HEAD
    const wt = addWorktree(proj, 'wtA', 'b29f3a');
    const realWt = fs.realpathSync(wt);
    const claim = claimWorktree({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt });
    expect(claim.claimed).toBe(true);
    expect(claim.base).toBe(head);
    // path ownership: a second session cannot take the same path
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-B', worktree: wt }))
      .toMatchObject({ claimed: false, reason: 'foreign-session', owner: 'sess-A' });
    // a real directory that git does not list as a linked worktree is never claimed
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-A', worktree: proj }))
      .toMatchObject({ claimed: false, reason: 'not-listed-by-git' });
    // supported isolated writer: this session's claimed, git-verified worktree containing cwd
    const sub = path.join(wt, 'deep', 'dir');
    fs.mkdirSync(sub, { recursive: true });
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-A', cwd: sub })).toBe(realWt);
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-B', cwd: sub })).toBeNull(); // owner scope
    const wt2 = addWorktree(proj, 'wtB', 'b29f3b');
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-A', cwd: wt2 })).toBeNull(); // unclaimed listing is never adopted
    // claims prove association, never authority to destroy
    const cleanup = cleanupWorktrees({ projectRoot: proj, sessionKey: 'sess-A' });
    expect(cleanup.removed).toEqual([]);
    expect(cleanup.kept).toHaveLength(1);
    expect(cleanup.kept[0]).toMatchObject({ path: realWt, reason: 'ownership-unproven' });
    expect(claimOwners(proj)[realWt]).toBe('sess-A');
  });

  it('[V5-04:133] path ownership stays case-sensitive on posix: a differently-cased claim key never matches a cwd and holds no binding; the canonical spelling does', () => {
    const proj = mkRepo();
    recordSessionBase(proj, 'sess-A');
    const wt = addWorktree(proj, 'wtC', 'b29f3c');
    const realWt = fs.realpathSync(wt);
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt }).claimed).toBe(true);
    const base = path.basename(realWt);
    const base2 = base[0] === base[0].toLowerCase() ? base[0].toUpperCase() + base.slice(1) : base[0].toLowerCase() + base.slice(1);
    const caseKey = path.join(path.dirname(realWt), base2);
    expect(caseKey).not.toBe(realWt);
    const f = path.join(proj, '.ukit/storage/mission/worktrees.json');
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    d.claims = { [caseKey]: d.claims[realWt] };
    fs.writeFileSync(f, JSON.stringify(d));
    const sub = path.join(wt, 'in');
    fs.mkdirSync(sub, { recursive: true });
    // posix rule preserved: a different-case spelling is a different path — no ownership match, no binding
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-A', cwd: sub })).toBeNull();
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-A', worktree: caseKey })).toMatchObject({ worktree: null, reason: 'worktree-removed' }); // git lists only the canonical spelling
    // the canonical spelling keeps the binding: the platform difference never breaks the supported path
    d.claims = { [realWt]: d.claims[caseKey] };
    fs.writeFileSync(f, JSON.stringify(d));
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-A', cwd: sub })).toBe(realWt);
  });

  it('[V5-08:194] allocation binds to the current checkout HEAD, the realpath project identity (also through a host symlink alias) and the run-cursor owner scope', async () => {
    const proj = mkRepo();
    fs.mkdirSync(path.join(proj, 'docs', 'AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'docs', 'AI_HANDOFF', 'RUN.md'), CURSOR);
    const head = git(proj, ['rev-parse', 'HEAD']);
    // owner scope lives in the run cursor, not in a flag: scope validation failures first
    expect(() => allocationPolicy(CURSOR, 'TASK-abc')).toThrow(/invalid task id/);
    expect(() => allocationPolicy(CURSOR.replace('Worktree-Allow: TASK-007', 'Worktree-Allow: TASK-009'), 'TASK-007')).toThrow(/not authorized/);
    expect(() => allocationPolicy(CURSOR.replace('TaskScope: cycle-3/TASK-007', 'TaskScope: cycle-4/TASK-007'), 'TASK-007')).toThrow(/outside frozen scope/);
    expect(() => allocationPolicy(CURSOR.replace('Worktree-Allow: TASK-007 handoff/task-007', 'Worktree-Allow: TASK-007 handoff/task-008'), 'TASK-007')).toThrow(/invalid task branch/);
    const r = await allocateTaskWorktree(proj, 'TASK-007');
    expect(r.base).toBe(head); // the current checkout is the recorded writer base
    expect(r.branch).toBe('handoff/task-007');
    expect(fs.realpathSync(r.path)).toBe(path.join(fs.realpathSync(proj), '.worktrees', 'task-007'));
    expect(git(proj, ['worktree', 'list', '--porcelain'])).toContain('.worktrees/task-007');
    const intent = JSON.parse(fs.readFileSync(r.intentPath, 'utf8'));
    expect(intent.status).toBe('intent');
    expect(intent.base).toBe(head);
    expect(intent.authorization).toBe('auth-ref-1');
    expect(r.intentPath.startsWith(fs.realpathSync(proj))).toBe(true); // identity: intent lives under the real project root
    await expect(allocateTaskWorktree(proj, 'TASK-007')).rejects.toThrow(/already exists/); // one exclusive intent per cycle
    // host difference (macOS-style symlink alias): identity is realpath-based, claims land in the real project's store
    const alias = path.join(path.dirname(fs.realpathSync(proj)), `alias-${path.basename(proj)}`);
    fs.symlinkSync(proj, alias);
    const head2 = git(proj, ['rev-parse', 'HEAD']);
    expect(recordSessionBase(alias, 'sess-Z')).toBe(head2);
    const wt3 = addWorktree(proj, 'wtD', 'b29f3d');
    expect(claimWorktree({ projectRoot: alias, sessionKey: 'sess-Z', worktree: wt3 }).claimed).toBe(true);
    expect(verifyWorktreeBinding({ projectRoot: alias, sessionKey: 'sess-Z', worktree: wt3 }))
      .toMatchObject({ worktree: fs.realpathSync(wt3), reason: 'claimed-by-session' });
    expect(Object.keys(claimOwners(proj))).toHaveLength(1); // same store, not a second identity
  });

  it('[V5-08:194] the current checkout governs the binding: a descended worktree HEAD stays bound, a diverged checkout loses it and is never adopted', () => {
    const proj = mkRepo();
    const base = recordSessionBase(proj, 'sess-A');
    expect(base).toBe(git(proj, ['rev-parse', 'HEAD']));
    const wt = addWorktree(proj, 'wtE', 'b29f3e');
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt }).claimed).toBe(true);
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt })).toMatchObject({ reason: 'claimed-by-session' });
    // real work in the isolated writer: a new commit is still a descendant of the base
    fs.writeFileSync(path.join(wt, 'f.txt'), 'x');
    git(wt, ['add', 'f.txt']);
    git(wt, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'w']);
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt }).worktree).toBe(fs.realpathSync(wt));
    // diverge the worktree checkout onto unrelated history: the binding is refused, not inferred
    git(wt, ['checkout', '-q', '--orphan', 'diverged']);
    git(wt, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'orphan']);
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-A', worktree: wt }))
      .toMatchObject({ worktree: null, reason: 'not-descended-from-base' });
    expect(bindSessionWorktree({ projectRoot: proj, sessionKey: 'sess-A' }).reason).toBe('not-descended-from-base');
    expect(bindSessionWorktree({ projectRoot: proj, sessionKey: 'sess-other' }).reason).toBe('unclaimed'); // owner scope
  });
});
