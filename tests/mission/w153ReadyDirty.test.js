// @test-size medium
// V5-04 ready queue critical-path order and pre-dispatch user-owned edit check on the real dispatch step.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep, userDirtyFiles } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { nextDispatchable, applySubtaskStatus } from '../../template_project/.claude/ukit/runtime/context-budget-policy.mjs';

afterEach(cleanRoots);
const plan = (tasks) => ({ decompose: true, tasks, done: [], running: [] });
const T = (id, deps = []) => ({ id, deps });

describe('V5-04 ready queue prioritizes the critical path', () => {
  // V5-04 #83
  it('the ready task heading the longest dependent chain is dispatched before a leaf that unblocks nothing', () => {
    const p = plan([T('leaf'), T('head'), T('mid', ['head']), T('tail', ['mid'])]);
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['head', 'leaf']);
  });

  // V5-04 #83
  it('equal depth keeps plan order and the order follows the chain as work completes', () => {
    const p = plan([T('a'), T('b'), T('c', ['a']), T('d', ['b'])]);
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['a', 'b']);
    const before = plan([T('x'), T('y'), T('z', ['y'])]);
    expect(nextDispatchable(before).map((t) => t.id)).toEqual(['y', 'x']);
    const after = applySubtaskStatus(applySubtaskStatus(before, 'y', 'running'), 'y', 'done');
    expect(nextDispatchable(after).map((t) => t.id)).toEqual(['x', 'z']);
  });

  // V5-04 #81
  it('the ready queue never lists a task with pending dependencies or one already running or done', () => {
    let p = plan([T('a'), T('b', ['a']), T('c')]);
    p = applySubtaskStatus(p, 'c', 'running');
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['a']);
    p = applySubtaskStatus(p, 'a', 'done');
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['b']);
  });

  it('a dependency cycle terminates and a cut-short depth is not cached into the ordering', () => {
    // x <-> y cycle; z is ready, heads a real chain z -> w -> v. Ordering must not depend on cycle-truncated memo entries.
    const p = plan([T('r1'), T('x', ['y']), T('y', ['x']), T('z'), T('w', ['z']), T('v', ['w'])]);
    expect(nextDispatchable(p).map((t) => t.id)).toEqual(['z', 'r1']);
    const c = plan([T('a', ['b']), T('b', ['a']), T('free')]);
    expect(nextDispatchable(c).map((t) => t.id)).toEqual(['free']);
    // entering the cycle from a ready task: depth counts each task once along the path, deterministic across calls
    const e = plan([T('s'), T('t', ['s', 'u']), T('u', ['t']), T('q')]);
    expect(nextDispatchable(e).map((t) => t.id)).toEqual(nextDispatchable(e).map((t) => t.id));
    expect(nextDispatchable(e).map((t) => t.id)).toEqual(['s', 'q']);
  });
});

function gitProject(c) {
  const g = (...a) => execFileSync('git', ['-C', c.projectRoot, ...a], { stdio: 'ignore' });
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 'T');
  fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'one\n');
  fs.writeFileSync(path.join(c.projectRoot, 'src/b.js'), 'two\n');
  g('add', 'src'); g('commit', '-qm', 'seed');
}
const pre = (c, id, input) => dispatchStep({ projectRoot: c.projectRoot, config: null, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: `edit ${id}`, subagent_type: 'general', ...input } } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;

describe('V5-04 user-owned modifications are checked before a write-capable dispatch', () => {
  // V5-04 #124
  it('a declared write target with an uncommitted user edit is recorded on the dispatch, a clean one is not', async () => {
    const c = await setup(); gitProject(c);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'USER EDIT\n');
    await pre(c, 'd1', { files: ['src/a.js', 'src/b.js'] });
    expect(disp(c, 'd1').files).toEqual(['src/a.js', 'src/b.js']);
    expect(disp(c, 'd1').userOwnedDirty).toEqual(['src/a.js']);
  });

  // V5-04 #124
  it('an untracked user file named as a write target is reported and a non-git project reports nothing', async () => {
    const c = await setup(); gitProject(c);
    fs.writeFileSync(path.join(c.projectRoot, 'src/new.js'), 'mine\n');
    await pre(c, 'd2', { files: ['src/new.js'] });
    expect(disp(c, 'd2').userOwnedDirty).toEqual(['src/new.js']);
    const plain = await setup();
    await pre(plain, 'd3', { files: ['src/a.js'] });
    expect(disp(plain, 'd3').userOwnedDirty).toBeUndefined();
  });

  // V5-04 #124
  it('a dispatch with no declared write files performs no dirty check and carries no field', async () => {
    const c = await setup(); gitProject(c);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'USER EDIT\n');
    await pre(c, 'd4', {});
    expect(disp(c, 'd4').userOwnedDirty).toBeUndefined();
  });
});

describe('userDirtyFiles path normalization', () => {
  it('matches absolute declared paths and a subdirectory projectRoot (repo-root relative porcelain)', async () => {
    const c = await setup(); gitProject(c);
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'USER EDIT\n');
    expect(userDirtyFiles(c.projectRoot, [path.join(c.projectRoot, 'src/a.js'), 'src/b.js'])).toEqual([path.join(c.projectRoot, 'src/a.js')]);
    expect(userDirtyFiles(path.join(c.projectRoot, 'src'), ['a.js', 'b.js'])).toEqual(['a.js']);
    expect(userDirtyFiles(c.projectRoot, ['../outside.js'])).toEqual([]);
  });

  it('parses a staged rename entry without treating the original path as a separate record', async () => {
    const c = await setup(); gitProject(c);
    execFileSync('git', ['-C', c.projectRoot, 'mv', 'src/a.js', 'src/renamed.js'], { stdio: 'ignore' });
    expect(userDirtyFiles(c.projectRoot, ['src/renamed.js', 'src/b.js'])).toEqual(['src/renamed.js']);
  });
});
