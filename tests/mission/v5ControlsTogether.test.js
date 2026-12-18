// V5-14/V5-15 #10: authorization, STOP and worktree ownership are honored together in one run.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readBoundWorktree, resolveEditTarget } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { dispatchStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { setPlan, setCandidate, addEvidence, grantRelease, readPlan, guardCommand, intendMutation } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

let repo; let A; let B;
beforeEach(() => {
  repo = makeGitRepo('ukit-controls-');
  repo.commitFile('app.js', 'export const a = 1;\n', 'init');
  A = `${repo.root}-A`; B = `${repo.root}-B`;
  repo.git(['worktree', 'add', '-q', '-b', 'a', A]);
  repo.git(['worktree', 'add', '-q', '-b', 'b', B]);
  fs.mkdirSync(path.join(repo.root, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(repo.root, 'docs/AI_HANDOFF/RUN.md'), 'Phase: implement\nCycle: 1\n');
  const d = path.join(repo.root, '.ukit/storage/runs/worktree-allocations');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, '1-TASK-1.json'), JSON.stringify({ relativePath: path.relative(repo.root, A) }));
});
afterEach(() => { cleanRoots(); fs.rmSync(A, { recursive: true, force: true }); fs.rmSync(B, { recursive: true, force: true }); repo.cleanup(); });

describe('controls honored in one run', () => {
  it('grant, STOP, bound worktree and operator publish control each hold in the same mission', async () => {
    const c = await setup('codex');
    const P = { projectRoot: c.projectRoot, missionId: c.missionId };
    // authorization: publish needs the grant for this version and candidate
    await setPlan({ ...c, objective: 'ship 2.0.0', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'publish', title: 'publish' }] });
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-1' });
    expect(guardCommand('npm publish', { st: readPlan(P.projectRoot, P.missionId) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await grantRelease({ ...c, version: '2.0.0', by: 'owner' });
    expect(guardCommand('npm publish', { st: readPlan(P.projectRoot, P.missionId) }).allowed).toBe(true);
    // worktree ownership: the task bound to A may edit A but not the sibling B
    const allowedWorktree = readBoundWorktree(repo.root);
    expect(allowedWorktree).toBe(fs.realpathSync(A));
    expect(resolveEditTarget(repo.root, path.join(A, 'app.js'), { allowedWorktree }).relative).toBe('app.js');
    expect(() => resolveEditTarget(repo.root, path.join(B, 'app.js'), { allowedWorktree })).toThrow(/escapes project root/);
    // dispatch runs while no STOP stands
    const go = (id) => dispatchStart({ ...P, sessionKey: c.sessionKey, engine: 'codex', toolUseId: id, description: id, subagentType: 'general', cap: 8, background: true });
    expect((await go('w1')).jobStarted).toBe(true);
    // owner STOP: even with a valid grant, every effect is refused; the grant and the binding stay recorded
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: 'stop' } });
    const st = readPlan(P.projectRoot, P.missionId);
    expect(st.ownerStop).toBeTruthy();
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(guardCommand('git push origin main', { st })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect((await intendMutation({ ...c, id: 'pub', action: 'npm publish', target: 'npm:pkg@2.0.0' }))).toEqual({ ok: false, reason: 'owner-stop' });
    expect(await go('w2')).toMatchObject({ ownerStop: true, jobStarted: false });
    expect(readBoundWorktree(repo.root)).toBe(fs.realpathSync(A));
    expect(() => resolveEditTarget(repo.root, path.join(B, 'app.js'), { allowedWorktree: readBoundWorktree(repo.root) })).toThrow(/escapes project root/);
    // operator control: a non-effect command is never blocked by STOP
    expect(guardCommand('git status', { st })).toEqual({ allowed: true, kind: null });
  });
});
