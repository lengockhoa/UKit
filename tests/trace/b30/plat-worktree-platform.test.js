// @test-size small
// b30 lane plat: V5-04:133 — the win32 case-folding branch of isolatedWorktreeOf
// (template_project/.claude/ukit/runtime/mission/worktree-binding.mjs) is drivable on darwin via the
// injectable platform argument (default host platform, behaviour unchanged). Master sentence:
// "Preserve known supported platform and host differences at supported isolated writer and path ownership."
// Proven here: on one host both supported rules hold at the isolated-writer / path-ownership boundary —
// win32 folds path case (a differently-cased cwd spelling still resolves the session's own claimed,
// git-verified writer; a differently-cased claim key still needs git verification and is refused when
// unlisted; owner scope holds even when the path folds) while posix keeps path case significant
// (the same differently-cased spelling never matches and holds no binding).
// Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  claimOwners,
  claimWorktree,
  isolatedWorktreeOf,
  recordSessionBase,
  verifyWorktreeBinding,
} from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const mkRepo = () => {
  const proj = mkTmp('ukit-b30plat-repo-');
  git(proj, ['init', '-q']);
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-q', '-m', 'init']);
  return proj;
};
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const addWorktree = (proj, name, branch) => {
  const wt = path.join(path.dirname(fs.realpathSync(proj)), `${name}-${path.basename(proj)}`);
  git(proj, ['worktree', 'add', '-q', '-b', branch, wt]);
  return wt;
};
// Flip the case of the worktree directory's basename so the spelling differs but folds to the same path.
const flipBase = (p) => {
  const base = path.basename(p);
  const flipped = base[0] === base[0].toLowerCase() ? base[0].toUpperCase() + base.slice(1) : base[0].toLowerCase() + base.slice(1);
  expect(flipped).not.toBe(base);
  return path.join(path.dirname(p), flipped);
};
const setClaims = (proj, claims) => {
  const f = path.join(proj, '.ukit/storage/mission/worktrees.json');
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  d.claims = claims;
  fs.writeFileSync(f, JSON.stringify(d));
};

describe('b30 plat: win32 case-folding at the isolated writer / path ownership boundary is drivable on darwin (V5-04:133)', () => {
  it('[V5-04:133] platform injected as win32 folds a differently-cased cwd into the session\'s claimed writer; the default (posix) rule keeps the same spelling distinct and foreign sessions stay refused', () => {
    const proj = mkRepo();
    recordSessionBase(proj, 'sess-W');
    const wt = addWorktree(proj, 'wtW', 'b30platw');
    const realWt = fs.realpathSync(wt);
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-W', worktree: wt }).claimed).toBe(true);
    const sub = path.join(wt, 'in');
    fs.mkdirSync(sub, { recursive: true });
    // darwin realpath keeps the case as given, so this spelling is distinct under the posix rule
    const caseSub = flipBase(realWt) + '/in';
    expect(fs.existsSync(caseSub)).toBe(true);
    // platform difference preserved, side 1 (default host = posix here): differently-cased spelling never matches
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-W', cwd: caseSub })).toBeNull();
    // control: the canonical spelling resolves the supported isolated writer
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-W', cwd: sub })).toBe(realWt);
    // platform difference preserved, side 2 (win32 injected on this host): the same folded path matches
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-W', cwd: caseSub, platform: 'win32' })).toBe(realWt);
    // path ownership holds even when the path folds: a foreign session is never handed the writer
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-OTHER', cwd: caseSub, platform: 'win32' })).toBeNull();
    expect(claimOwners(proj)[realWt]).toBe('sess-W');
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-W', worktree: realWt })).toMatchObject({ worktree: realWt, reason: 'claimed-by-session' });
  });

  it('[V5-04:133] under the win32 rule a differently-cased claim key still must be git-verified: an unlisted casing is refused (never adopted) and the canonical spelling keeps the binding', () => {
    const proj = mkRepo();
    recordSessionBase(proj, 'sess-X');
    const wt = addWorktree(proj, 'wtX', 'b30platx');
    const realWt = fs.realpathSync(wt);
    expect(claimWorktree({ projectRoot: proj, sessionKey: 'sess-X', worktree: wt }).claimed).toBe(true);
    const caseKey = flipBase(realWt);
    const sub = path.join(wt, 'in');
    fs.mkdirSync(sub, { recursive: true });
    setClaims(proj, { [caseKey]: JSON.parse(fs.readFileSync(path.join(proj, '.ukit/storage/mission/worktrees.json'), 'utf8')).claims[realWt] });
    // the claim key now folds onto the cwd under the win32 rule, but git lists only the canonical spelling:
    // the folded match is refused, never adopted as the isolated writer
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-X', cwd: sub, platform: 'win32' })).toBeNull();
    expect(verifyWorktreeBinding({ projectRoot: proj, sessionKey: 'sess-X', worktree: caseKey }))
      .toMatchObject({ worktree: null, reason: 'worktree-removed' });
    // the canonical spelling keeps the binding under both platform rules — the difference never breaks the supported path
    setClaims(proj, { [realWt]: JSON.parse(fs.readFileSync(path.join(proj, '.ukit/storage/mission/worktrees.json'), 'utf8')).claims[caseKey] });
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-X', cwd: sub, platform: 'win32' })).toBe(realWt);
    expect(isolatedWorktreeOf({ projectRoot: proj, sessionKey: 'sess-X', cwd: sub })).toBe(realWt);
  });
});
