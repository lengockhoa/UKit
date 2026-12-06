// WP4: mission hook wiring (capture, todo mirror, PreCompact checkpoint, SessionStart restore, fail-open).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { missionPreCompact, missionRestore } from '../../template_project/.claude/ukit/runtime/reinject-context.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { missionRoot } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const submit = (c, prompt, extra = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, prompt, ...extra } });

describe('mission-capture UserPromptSubmit', () => {
  it('records a redacted prompt, builds graph, emits nothing', async () => {
    const c = await setup();
    const r = await submit(c, 'Please add a CSV export to the reports page. token=abcdef1234567890SECRET');
    // V5-20: only the language-policy line is emitted (no prompt text, no drift).
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Final report to owner: Vietnamese');
    expect(r.stdout).not.toContain('abcdef1234567890SECRET');
    const prompts = listPrompts(c.projectRoot, c.missionId);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].text).not.toContain('abcdef1234567890SECRET');
    const g = await loadGraph(c);
    expect(Object.keys(g.state.reqs).length).toBeGreaterThan(0);
    expect(Object.keys(g.state.tasks).length).toBeGreaterThan(0);
  });
  it('extracts requirements from the whole of a long master, and recall returns its tail (V5-01)', async () => {
    const c = await setup();
    const filler = Array.from({ length: 700 }, (_, i) => `Context paragraph ${i} explains background only.`).join('\n');
    await submit(c, `Build the importer.\n${filler}\nYou must write the final report in Vietnamese.`);
    const [p] = listPrompts(c.projectRoot, c.missionId);
    expect(p.truncated).toBe(true);
    expect(p.text).not.toContain('final report in Vietnamese');
    const g = await loadGraph(c);
    expect(Object.values(g.state.reqs).some((r) => /final report in Vietnamese/.test(r.text))).toBe(true);
    expect(raw(p.promptId, { projectRoot: c.projectRoot, missionId: c.missionId })).toContain('final report in Vietnamese');
  });
  it('system-origin prompts are journaled but not classified', async () => {
    const c = await setup();
    await submit(c, '[SYSTEM NOTIFICATION - NOT USER INPUT] background task finished');
    expect(listPrompts(c.projectRoot, c.missionId)[0].origin).toBe('system');
    expect(Object.keys((await loadGraph(c)).state.reqs)).toHaveLength(0);
  });
  it('fail-open on a corrupt store and on garbage ctx', async () => {
    const c = await setup();
    fs.writeFileSync(path.join(missionRoot(c.projectRoot), 'active.json'), '{not json');
    expect((await submit(c, 'add something useful')).code).toBe(0);
    expect(await runHook({})).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await runHook({ projectRoot: '/nonexistent/zzz', payload: { prompt: 'x y z' } })).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});

describe('todo mirror', () => {
  it('TodoWrite creates graph tasks and syncs status', async () => {
    const c = await setup();
    await submit(c, 'Implement the billing export feature');
    const post = (todos) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', session_id: c.sessionKey, tool_input: { todos } } });
    await post([{ content: 'write exporter module', status: 'in_progress' }]);
    let g = await loadGraph(c);
    let t = Object.values(g.state.tasks).find((x) => x.title === 'write exporter module');
    expect(t?.status).toBe('in_progress');
    await post([{ content: 'write exporter module', status: 'completed' }]);
    g = await loadGraph(c);
    const all = Object.values(g.state.tasks).filter((x) => x.title === 'write exporter module');
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe('done_unverified');
  });
  it('TaskCreate + TaskUpdate mirror by task id', async () => {
    const c = await setup();
    await submit(c, 'Implement the billing export feature');
    const base = { hook_event_name: 'PostToolUse', session_id: c.sessionKey };
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { ...base, tool_name: 'TaskCreate', tool_input: { subject: 'wire the cli' }, tool_response: 'Task #7 created' } });
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { ...base, tool_name: 'TaskUpdate', tool_input: { taskId: '7', status: 'in_progress' } } });
    const t = Object.values((await loadGraph(c)).state.tasks).find((x) => x.title === 'wire the cli');
    expect(t?.status).toBe('in_progress');
  });
});

describe('PreCompact + SessionStart', () => {
  it('PreCompact writes a checkpoint and returns a short note', async () => {
    const c = await setup();
    await submit(c, 'Implement the billing export feature');
    const note = await missionPreCompact(c.projectRoot, { session_id: c.sessionKey });
    expect(latestCheckpoint(c.projectRoot, c.missionId)?.trigger).toBe('pre-compact');
    expect(note).toContain(`checkpoint #`);
    expect(note.length).toBeLessThanOrEqual(600);
  });
  it('restore is <=6000 combined with rescue, dedupes lines, and repeats collapse to a pointer', async () => {
    const c = await setup();
    await submit(c, 'Implement the billing export feature');
    const rescue = `${'rescue line\n'.repeat(1000)}`;
    const first = await missionRestore(c.projectRoot, { session_id: c.sessionKey }, rescue);
    expect(first.length).toBeLessThanOrEqual(6000);
    expect(first).toContain('[mission ');
    const mission = first.split('\n')[0];
    const dup = await missionRestore(c.projectRoot, { session_id: c.sessionKey }, `${mission}\nunique rescue tail`);
    expect(dup.split('\n').filter((l) => l === mission).length).toBeLessThanOrEqual(1);
    expect(dup.length).toBeLessThanOrEqual(6000);
    expect(dup).toContain('context unchanged');
  });
  it('fail-open: corrupt store returns the rescue text untouched', async () => {
    const c = await setup();
    fs.writeFileSync(path.join(missionRoot(c.projectRoot), 'active.json'), '{bad');
    expect(await missionRestore(c.projectRoot, { session_id: c.sessionKey }, 'RESCUE')).toBe('RESCUE');
    expect(await missionPreCompact(c.projectRoot, { session_id: c.sessionKey })).toBe('');
  });
});
