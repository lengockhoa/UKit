// V5-04: heavy-job class, same-file write ownership and the scheduling evidence report (hook path + Codex CLI path).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { classifyHeavy, declaredFiles, resolveHeavyCap, scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const reason = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null);

describe('classifiers', () => {
  it('classifyHeavy recognises heavy jobs and leaves normal work alone', () => {
    expect(classifyHeavy('Run yarn release:verify on the candidate')).toBe('release-verify');
    expect(classifyHeavy('run the full test suite and report')).toBe('test-suite');
    expect(classifyHeavy('node .claude/ukit/index/test-batches.mjs run')).toBe('test-suite');
    expect(classifyHeavy('yarn build')).toBe('build');
    expect(classifyHeavy('yarn bench:dispatch')).toBe('bench');
    expect(classifyHeavy('Map the reports module')).toBeNull();
    expect(classifyHeavy('npx vitest run tests/a.test.js')).toBeNull();
  });
  it('declaredFiles: explicit field wins; prompt paths only with write intent', () => {
    expect(declaredFiles({ files: ['./src/a.js', 'src/a.js'] }, 'x')).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Edit src/core/a.js and fix it')).toEqual(['src/core/a.js']);
    expect(declaredFiles({}, 'Read src/core/a.js and summarise')).toEqual([]);
  });
  it('resolveHeavyCap defaults to 1 and clamps', () => {
    expect(resolveHeavyCap(null)).toBe(1);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 3 } })).toBe(3);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 0 } })).toBe(1);
  });
});

describe('hook path', () => {
  it('a second heavy dispatch is denied while the first runs; normal ones are unaffected; end frees it', async () => {
    const c = await setup();
    expect((await pre(c, 'h1', { description: 'run yarn release:verify', run_in_background: false })).stdout).toBe('');
    const r = await pre(c, 'h2', { description: 'run the full test suite' });
    expect(reason(r)).toMatch(/1 heavy job\(s\) already running \(heavyJobCap 1, owner dispatch h1\)/);
    expect((await pre(c, 'n1', { description: 'map the module' })).stdout).toBe('');
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'h1', tool_response: { status: 'completed' } });
    expect((await pre(c, 'h3', { description: 'yarn build' })).stdout).toBe('');
  });
  it('overlapping declared files are denied naming the owner; disjoint files proceed', async () => {
    const c = await setup();
    expect((await pre(c, 'w1', { prompt: 'Edit src/a/x.js', description: 'edit x' })).stdout).toBe('');
    expect(reason(await pre(c, 'w2', { prompt: 'Fix the bug in src/a/x.js', description: 'fix x' }))).toMatch(/src\/a\/x\.js is being written by running dispatch w1/);
    expect((await pre(c, 'w3', { files: ['src/b/y.js'], description: 'edit y' })).stdout).toBe('');
    expect((await pre(c, 'w4', { prompt: 'Read src/a/x.js and summarise', description: 'read x' })).stdout).toBe('');
  });
  it('a denied dispatch holds no file or heavy slot', async () => {
    const c = await setup();
    await pre(c, 'h1', { description: 'yarn build' });
    await pre(c, 'h2', { description: 'yarn build' });
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'h1', tool_response: { status: 'completed' } });
    const rep = scheduleReport(c);
    expect(rep.heavy.denied).toBe(1);
  });
});

describe('schedule report and Codex CLI', () => {
  it('report is derived from recorded events', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'yarn build', files: ['f.js'] });
    await pre(c, 'b', { description: 'yarn build' });
    await pre(c, 'c', { files: ['f.js'], description: 'edit f' });
    await pre(c, 'd', { description: 'normal' });
    const rep = scheduleReport(c);
    expect(rep).toMatchObject({ dispatches: 4, admitted: 2, peakConcurrency: 2, heavy: { admitted: 1, denied: 1 }, fileConflicts: { denied: 1 } });
    expect(rep.fileConflicts.items[0]).toMatchObject({ toolUseId: 'c', owner: 'a', file: 'f.js' });
    expect(rep.denied.byReason).toEqual({ 'heavy-cap': 1, 'file-conflict': 1 });
  });
  it('wait time is measured from a denial to its owner ending', async () => {
    const c = await setup();
    await pre(c, 'o', { files: ['z.js'], description: 'edit z', run_in_background: false });
    await pre(c, 'p', { files: ['z.js'], description: 'edit z' });
    await new Promise((r) => setTimeout(r, 20));
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'o', tool_response: { status: 'completed' } });
    const w = scheduleReport(c).waits;
    expect(w.samples).toBe(1);
    expect(w.items[0]).toMatchObject({ toolUseId: 'p', owner: 'o', reason: 'file-conflict' });
    expect(w.maxMs).toBeGreaterThan(0);
  });
  it('ukit mission dispatch start enforces both rules and schedule-report prints them', async () => {
    const c = await setup('codex');
    const lines = []; const run = (...argv) => runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l) });
    await run('capture', 'Do the work.');
    await run('dispatch', 'start', 'a1', 'run yarn release:verify', '--background');
    await run('dispatch', 'start', 'a2', 'run the full test suite', '--background');
    expect(lines.join('\n')).toMatch(/dispatch a2 REFUSED - 1 heavy job/);
    await run('dispatch', 'start', 'f1', 'map', '--files', 'src/q.js');
    await run('dispatch', 'start', 'f2', 'map', '--files', 'src/q.js');
    expect(lines.join('\n')).toMatch(/dispatch f2 REFUSED - File src\/q\.js is being written by running dispatch f1/);
    lines.length = 0; await run('schedule-report', '--json');
    const j = JSON.parse(lines.join('\n'));
    expect(j.heavy).toMatchObject({ admitted: 1, denied: 1 });
    expect(j.fileConflicts.denied).toBe(1);
  });
});
