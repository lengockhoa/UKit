// @test-size medium
// b23 lane E: path ownership resolved per writable tree (two sessions in their own claimed git worktrees vs one shared tree) and the
// pre-dispatch verification of declared source paths + user-owned edits, through the real capture hook on real git worktrees. 3 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { makeGitRepo } from '../../fixtures/gitRepo.js';
import { readEvents, readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { claimOwners } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';

let repo; let root; const extra = [];
beforeEach(() => { repo = makeGitRepo('ukit-b23e-'); root = repo.root; repo.commitFile('src/a.js', 'export const a = 1;\n', 'init'); repo.commitFile('src/b.js', 'export const b = 1;\n', 'b'); });
afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });
const hook = (payload, sid, cwd = root) => runHook({ projectRoot: root, deadlineMs: 8000, env: {}, payload: { session_id: sid, cwd, ...payload } });
const say = (sid, prompt) => hook({ hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (sid, id, files, cwd) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `edit ${id}`, prompt: `Edit the module ${id}.`, subagent_type: 'general', run_in_background: true, files } }, sid, cwd);
const denied = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
const ctxOf = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext || ''; } catch { return ''; } };
const addWt = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); return fs.realpathSync(d); };
const claim = (sid, d) => hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: `git worktree add -b x ${d}` } }, sid);
const dispatchOf = (id) => readEvents(root, readActive(root).activeMissionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;

describe('concurrent writers: isolated worktrees vs one shared tree', () => {
  it('[V5-04:136] two writers racing the same path in their OWN claimed worktrees both own it; inside one tree (or an unclaimed worktree) the second is refused naming the owner; a foreign claim of a taken worktree is refused', async () => {
    await say('s1', 'Implement the shared module in src/a.js.');
    await say('s2', 'Implement the shared module in src/a.js too.'); // s2 has its own recorded base, so its claim attempt is refused as foreign
    const W1 = addWt('w1'); const W2 = addWt('w2'); const W3 = addWt('w3');
    await claim('s1', W1); await claim('s1', W2);
    expect(claimOwners(root)).toMatchObject({ [W1]: 's1', [W2]: 's1' });
    const f = ['src/a.js'];
    const [r1, r2] = await Promise.all([agent('s1', 'w1a', f, W1), agent('s1', 'w2a', f, W2)]);
    expect(denied(r1)).toBe(false); expect(denied(r2)).toBe(false);
    expect(dispatchOf('w1a').isolated).toBe(W1); expect(dispatchOf('w2a').isolated).toBe(W2);
    // same tree: one owner, the second refused and told who owns the path
    const again = await agent('s1', 'w1b', f, W1);
    expect(denied(again)).toBe(true);
    expect(JSON.stringify(JSON.parse(again.stdout))).toContain('w1a');
    // the shared main tree is its own scope: one owner there, the next refused
    expect(denied(await agent('s1', 'm1', f, root))).toBe(false);
    expect(denied(await agent('s1', 'm2', f, root))).toBe(true);
    // a worktree nobody claimed is not an isolated writer: it competes for the shared scope
    expect(denied(await agent('s1', 'u1', f, W3))).toBe(true);
    // a foreign session cannot take over an already claimed worktree
    await claim('s2', W1);
    expect(claimOwners(root)[W1]).toBe('s1');
  });
});

describe('source paths and user-owned modifications are verified before write-capable dispatch', () => {
  it('[V5-04:124] declared targets that escape the project (outside path, symlink) are flagged on the dispatch and in the advisory, uncommitted user edits are flagged, a clean in-project target is neither; the dispatch is not silently altered', async () => {
    await say('s1', 'Refactor src/a.js and src/b.js.');
    fs.writeFileSync(path.join(root, 'src/a.js'), 'USER EDIT\n');
    const outside = path.join(path.dirname(root), `${path.basename(root)}-outside.js`);
    fs.symlinkSync(path.dirname(root), path.join(root, 'src', 'link'));
    const r = await agent('s1', 'd1', ['src/a.js', 'src/b.js', outside, 'src/link/escape.js'], root);
    expect(denied(r)).toBe(false);
    const rec = dispatchOf('d1');
    expect(rec.userOwnedDirty).toEqual(['src/a.js']);
    expect(rec.pathProblems).toEqual([{ file: outside, problem: 'outside-project' }, { file: 'src/link/escape.js', problem: 'symlink-escape' }]);
    expect(ctxOf(r)).toContain('[paths]');
    expect(ctxOf(r)).toContain(outside);
    const clean = await agent('s1', 'd2', ['src/b.js'], root);
    expect(dispatchOf('d2').pathProblems).toBeUndefined();
    expect(ctxOf(clean)).not.toContain('[paths]');
  });

  it('[V5-04:124-alias] an absolute in-project path reached through a symlinked alias of the project root (macOS /var vs /private/var) is not flagged, while an absolute path that really leaves the project still is', async () => {
    await say('s1', 'Refactor src/b.js.');
    const alias = `${root}-alias`;
    fs.symlinkSync(fs.realpathSync(root), alias, 'dir'); extra.push(alias);
    const viaAlias = path.join(alias, 'src', 'b.js');
    const newViaAlias = path.join(alias, 'src', 'not-yet-created.js');
    const outside = path.join(path.dirname(fs.realpathSync(root)), 'elsewhere-b23.js');
    const r = await agent('s1', 'al1', [viaAlias, newViaAlias, outside], root);
    expect(denied(r)).toBe(false);
    expect(dispatchOf('al1').pathProblems).toEqual([{ file: outside, problem: 'outside-project' }]);
    const ctx = ctxOf(r);
    expect(ctx).toContain('[paths]'); expect(ctx).toContain(outside);
    expect(ctx).not.toContain(viaAlias); expect(ctx).not.toContain(newViaAlias);
  });
});
