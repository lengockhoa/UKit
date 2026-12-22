// A worker told to change nothing must not hold files against its siblings nor be priced as destructive work, and a
// background shell the agent stops itself must end its mission job. Both were seen in installed Claude Code runs.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { declaredFiles, isReadOnlyBrief } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { classifyKind, isRestrictionReq, isTurnLimit } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { workerGuidanceStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { ensureMission, readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { cleanRoots, feed, setup } from './_wp3-helpers.js';

afterEach(cleanRoots);
const BAN = 'This is a read-only check: do not edit, create or delete any file. Compare docs/TASKS.md with src/invoice.js and report the result.';
const WRITE = 'Fix the rounding rule in src/invoice.js.';
const hook = (c, p) => runHook({ deadlineMs: 20000, projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, ...p } });
const start = (c, id, prompt) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'w', subagent_type: 'general-purpose', prompt } });
const dispatches = (c) => readEventsOfKinds(c.projectRoot, c.missionId, ['dispatch']).map((e) => e.data);
async function ctx() { const c = await setup(); await feed(c, 'Fix src/invoice.js rounding and check the open tasks'); return c; }
const denied = (out) => /"deny"/.test(out.stdout || '');

// The wording of a real reader in an installed run; it held src/invoice.js and its sibling writer was refused.
const REPORT = 'REPORT ONLY: do not edit, prune, tick or create any file, including docs/TASKS.md.\n\nGoal: tell me which open entries in docs/TASKS.md are already implemented in src/.\nRead docs/TASKS.md and every file in src/. Other workers may be editing src/invoice.js and src/refund.js at the same time; ignore those changes in progress.';

describe('read-only briefs', () => {
  it('a report-only worker owns no file, runs on the read lane and lets the writer start', async () => {
    expect(declaredFiles({}, REPORT)).toEqual([]);
    expect(isReadOnlyBrief('Do not edit, create, prune or reclassify anything, including docs/TASKS.md, even if entries look finished.')).toBe(true);
    expect(isReadOnlyBrief('Do not edit any file, then fix src/x/a.js')).toBe(false);
    expect(isReadOnlyBrief('Do not commit anything. Rounding in src/x/a.js needs work')).toBe(false);
    const c = await ctx();
    expect(denied(await start(c, 'read', REPORT))).toBe(false); expect(denied(await start(c, 'write', WRITE))).toBe(false);
    const by = Object.fromEntries(dispatches(c).map((d) => [d.toolUseId, d]));
    expect(by.read).toMatchObject({ lane: 'informational', tier: 'lite', effort: 'medium' }); expect(by.write.lane).not.toBe('informational');
  });
  it.each([[BAN], ['Report what src/x/a.js exports. Change no file.'], ['Inspect src/x/a.js without modifying any files, and list what to change'], ['Never touch anything. Read src/x/a.js']])('owns no file: %s', (t) => {
    expect(isReadOnlyBrief(t)).toBe(true); expect(declaredFiles({}, t)).toEqual([]);
  });
  it.each([
    ['Fix src/x/a.js. Do not edit any file outside src/x/a.js.'], ['Do not edit any files until the test fails, then fix src/x/a.js'],
    ['Do not change any file. Then fix src/x/a.js'], ['Do not modify any files, except src/x/a.js: update it'],
    ['Do not write files. Implement src/x/a.js'], ['Do not create files. Your task is to fix src/x/a.js.'], ['Edit src/x/a.js. Change nothing else.'],
    ['The rounding in src/x/a.js needs a fix. Do not create files.'],
  ])('still owns the file it is told to write: %s', (t) => {
    expect(isReadOnlyBrief(t)).toBe(false); expect(declaredFiles({}, t)).toEqual(['src/x/a.js']);
  });
  it('an explicit file list always wins over the wording', () => {
    expect(declaredFiles({ files: ['src/a.js'] }, BAN)).toEqual(['src/a.js']);
  });
  it('two writers told to read the same skill do not contend for it, an order to edit it does', () => {
    expect(declaredFiles({}, 'Read `.claude/skills/x/SKILL.md` first, then fix src/a.js.')).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Read first: .claude/skills/x/SKILL.md. Then fix src/a.js.')).toEqual(['src/a.js']);
    expect(declaredFiles({}, 'Update .claude/skills/x/SKILL.md.')).toEqual(['.claude/skills/x/SKILL.md']);
  });
  it('a read-only worker does not make a parallel writer wait, two writers still do', async () => {
    const c = await ctx();
    expect(denied(await start(c, 'read', BAN))).toBe(false);
    expect(denied(await start(c, 'write', WRITE))).toBe(false);
    expect(denied(await start(c, 'write2', WRITE))).toBe(true);
    expect(dispatches(c).find((d) => d.toolUseId === 'read').files ?? []).toEqual([]);
  });
  it('forbidding deletion is not destructive work, ordering it is', async () => {
    const c = await ctx();
    await start(c, 'read', BAN); await start(c, 'drop', 'Delete every stale row and drop the old table in src/other/db.js.');
    const by = Object.fromEntries(dispatches(c).map((d) => [d.toolUseId, JSON.stringify(d)]));
    expect(by.read).not.toContain('destructive-action'); expect(by.drop).toContain('destructive-action');
  });
});

describe('a background shell stopped with TaskStop', () => {
  const bg = (c, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `t-${taskId}`, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: taskId } });
  const stop = (c, over = {}) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'TaskStop', tool_use_id: 'ts', tool_input: { task_id: 'b1' }, tool_response: { message: 'Successfully stopped task: b1 (yarn test)', task_id: 'b1', task_type: 'local_bash' }, ...over });
  const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs.map((j) => j.taskId).filter(Boolean);
  const goalCtx = async () => { const c = await ctx(); await start(c, 'w', WRITE); return c; };
  it('ends that job only', async () => {
    const c = await goalCtx(); await bg(c, 'b1'); await bg(c, 'b2');
    expect((running(c)).sort()).toEqual(['b1', 'b2']);
    await stop(c);
    expect(running(c)).toEqual(['b2']);
  });
  it('a failed stop leaves the job open', async () => {
    const c = await goalCtx(); await bg(c, 'b1');
    await stop(c, { hook_event_name: 'PostToolUseFailure', tool_response: undefined }); await stop(c, { tool_response: { is_error: true } });
    expect(running(c)).toEqual(['b1']);
  });
  it('is wired after the execution recorder on the installed matcher', () => {
    const s = JSON.parse(fs.readFileSync('template_project/.claude/settings.json', 'utf8'));
    const cmd = s.hooks.PostToolUse.find((g) => /\bTaskStop\b/.test(g.matcher)).hooks[0].command;
    expect(cmd.indexOf('mission-capture.mjs')).toBeGreaterThan(cmd.indexOf('record-execution.mjs'));
  });
});

describe('limits on one answer', () => {
  it.each(['Change no file', 'Answer only, change nothing, no subagent', 'Không thay đổi file nào'])('is a restriction, never work to verify: %s', (t) => {
    expect(classifyKind(t)).toBe('prohibition'); expect(isRestrictionReq('prohibition', t)).toBe(true);
  });
  it('a question that names an operation is a question; an order put as a question is not', () => {
    expect(classifyKind('What does add() in src/a.js return for (2,3)?')).toBe('question');
    for (const t of ['Can you add a button?', 'What if we add a button?', 'Which test fails? Fix it']) expect(classifyKind(t)).not.toBe('question');
  });
  it('binds the workers of its own session only; a lasting limit binds every session', async () => {
    const a = await ctx(); await feed(a, 'Answer only, change nothing, no subagent.'); await feed(a, 'Do not edit README.md.');
    const b = { ...a, sessionKey: 's2' };
    expect(ensureMission({ projectRoot: b.projectRoot, sessionKey: 's2' }).missionId).toBe(a.missionId);
    await feed(b, 'Fix src/invoice.js rounding');
    const text = async (c) => { await start(c, `w-${c.sessionKey}`, 'Report what src/x/a.js exports.'); return JSON.stringify(await workerGuidanceStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SubagentStart', session_id: c.sessionKey, agent_type: 'general-purpose' } })); };
    expect(await text(a)).toContain('no subagent');
    const other = await text(b);
    expect(other).not.toContain('no subagent'); expect(other).toContain('README.md');
  });
  it('a limit on one file is not a limit on the whole answer', () => {
    expect(isTurnLimit('Change no file')).toBe(true);
    for (const t of ['Do not edit README.md', 'Never change any file under test/', 'Do not push']) expect(isTurnLimit(t)).toBe(false);
  });
});
