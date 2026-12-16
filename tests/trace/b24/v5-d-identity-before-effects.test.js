// @test-size medium
// b24 lane D: identity and state are inspected before an effectful change, through the real entry points on a real git repo.
// [022] SessionStart restore + worktree claim + controller lease; [027] `ukit mission plan reconcile` CLI + guard. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeGitRepo } from '../../fixtures/gitRepo.js';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { preCompactStep, sessionRestoreStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordSessionBase, claimWorktree, worktreeSnapshot } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, intendMutation, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const repos = []; const dirs = [];
afterEach(() => { for (const r of repos.splice(0)) r.cleanup(); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); process.exitCode = 0; });
const mk = () => { const r = makeGitRepo('ukit-b24d-'); repos.push(r); r.commitFile('app.js', 'export const a = 1;\n', 'init'); return r; };
const restore = (root, key) => sessionRestoreStep({ projectRoot: root, payload: { session_id: key } });
const cli = async (root, key, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l), sessionKey: key }); return { out: lines.join('\n'), code: process.exitCode }; };

describe('b24 D: identity and state confirmed before effectful work', () => {
  it('[b24D-022] restore on a real repo names a moved branch and candidate head, another repository root and a foreign controller; the worktree snapshot reports path, branch, head and authorized state', async () => {
    const repo = mk(); const root = repo.root;
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    const base = recordSessionBase(root, 's1');
    const wt = `${root}-wt`; dirs.push(wt);
    repo.git(['worktree', 'add', '-q', '-b', 'feat-d', wt]);
    expect(claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: wt }).claimed).toBe(true);
    const branch0 = repo.git(['rev-parse', '--abbrev-ref', 'HEAD']);
    expect(await preCompactStep({ projectRoot: root, payload: { session_id: 's1' } })).toContain('checkpoint #');

    // unchanged identity: nothing to reconcile
    const same = await restore(root, 's1');
    expect(same).not.toContain('RECONCILE BEFORE MUTATING');
    expect(same).toContain(`repo ${branch0}@${base.slice(0, 7)}`);

    // worktree identity (path, branch, candidate head) and authorized state (bound to the claiming session only)
    const [snap] = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' });
    expect(snap).toMatchObject({ path: fs.realpathSync(wt), branch: 'feat-d', head: base, bound: true });
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's2' })).toEqual([]);

    // the checkout moves to another branch and a new head, and a second session takes the controller lease
    repo.git(['checkout', '-q', '-b', 'other-d']);
    const head1 = repo.commitFile('b.js', 'export const b = 2;\n', 'second');
    await acquireController({ projectRoot: root, missionId, sessionKey: 's2', ttlMs: 60_000 });
    const moved = await restore(root, 's1');
    const first = moved.split('\n').find((l) => l.startsWith('RECONCILE BEFORE MUTATING'));
    expect(first).toContain(`branch changed (${branch0} -> other-d)`);
    expect(first).toContain(`HEAD moved since checkpoint (${base.slice(0, 7)} -> ${head1.slice(0, 7)})`);
    expect(first).toContain('controller lease held by s2 (generation 1), not by this session');
    expect(first).toContain('Re-verify state (git status, task ownership) before any write');

    // the same mission store seen from another repository root
    const other = mk();
    fs.cpSync(path.join(root, '.ukit'), path.join(other.root, '.ukit'), { recursive: true });
    expect(await restore(other.root, 's1')).toMatch(/RECONCILE BEFORE MUTATING: .*(repository|project) root differs from mission repository/);
  });

  it('[b24D-027] plan reconcile on resume inspects task (unreceipted intent), source (real HEAD) and artifact (candidate, registry) state before any repeat effect', async () => {
    const repo = mk(); const root = repo.root;
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's1' });
    const lib = { projectRoot: root, missionId };
    await setPlan({ ...lib, objective: 'ship 1.0.0', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'release' }], releaseGates: ['release-verify', 'review', 'release-grant'] });
    await setCandidate({ ...lib, id: 'cand-1', version: '1.0.0' });
    const head0 = repo.head();
    await intendMutation({ ...lib, id: 'tag-1', action: 'git tag v1.0.0', target: 'origin', head: head0 });
    // task state: the unreceipted intent is the next step, ahead of any new work
    expect(nextStep(readPlan(root, missionId))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1' }] });
    // source state moves (a commit lands) and the artifact changes (new candidate; registry already serves the version)
    const head1 = repo.commitFile('c.js', 'export const c = 3;\n', 'work');
    const r = await cli(root, 's1', 'plan', 'reconcile', '--candidate', 'cand-2', '--version', '1.0.0', '--registry-version', '1.0.0');
    expect(r.out).toContain('candidate changed (cand-1 -> cand-2)');
    expect(r.out).toContain('registry already serves 1.0.0 but the plan has no release record');
    expect(r.out).toContain(`mutation tag-1 (git tag v1.0.0) has an intent but no receipt; HEAD moved since the intent (${head0.slice(0, 8)} -> ${head1.slice(0, 8)}): it probably happened`);
    expect(r.out).toContain('never replay blindly');
    expect(r.out).toContain('never republish');
    // the effect is not repeated, and a publish is refused until the gates are re-run on the new artifact
    expect(await intendMutation({ ...lib, id: 'tag-1', action: 'git tag v1.0.0' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    const g = await cli(root, 's1', 'guard', 'npm publish --tag latest');
    expect(g.code).toBe(1);
    expect(g.out).toContain('REFUSED - release gate unmet');
  });
});
