// @test-size small
// V5-04 105: the assignment packet on a real dispatch is DERIVED by the product from real mission state (task revision,
// source anchors, Playbook, worktree, write scope, required proof). The Agent tool_input carries no ukit_* field and no
// files list; the real mission-capture hook reads the mission graph and the router-recorded playbook. 5 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { playbookStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const PB = path.resolve('template_user/playbooks/bug-fix.md');
const prompt = (c, text) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: text } });
// Plain host Agent call: nothing UKit-specific in tool_input (no ukit_anchors / ukit_playbook / ukit_proof / files).
const dispatch = (c, id, input = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, cwd: c.projectRoot, tool_input: { description: 'Implement the CSV export in src/reports/export.js', subagent_type: 'general', ...input } } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;
const start = async () => {
  const c = await setup();
  await prompt(c, 'Add a CSV export to the reports page in src/reports/export.js.');
  await playbookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey }, playbookId: 'small-feature', playbookFile: PB });
  return c;
};

describe('assignment packet derived from mission state', () => {
  it('derived packet: a plain dispatch records revision, source anchors, Playbook, worktree, write scope and required proof from mission state', async () => {
    const c = await start();
    await dispatch(c, 'w1');
    const g = await loadGraph(c); const t = Object.values(g.state.tasks)[0]; const req = g.state.reqs[t.reqIds[0]];
    const d = disp(c, 'w1');
    expect(d.taskId).toBe(t.id);
    expect(d.taskRevision).toBe(1);
    expect(d.packet.anchors).toEqual([expect.stringMatching(new RegExp(`^${req.id} \\(${req.promptId} \\d+-\\d+\\)$`))]);
    expect(d.packet.playbook).toBe('small-feature');
    expect(d.packet.proof).toContain(t.acIds[0]);
    expect(d.worktree).toBe(fs.realpathSync(c.projectRoot));
    expect(d.files).toEqual(['src/reports/export.js']);
  });

  it('derived packet: after owner steering the dispatch carries revision 2 and the anchors of the steering requirement too', async () => {
    const c = await start();
    await dispatch(c, 'old');
    await prompt(c, 'Update the CSV export on the reports page to use semicolons.');
    await dispatch(c, 'new');
    const g = await loadGraph(c); const t = g.state.tasks[disp(c, 'new').taskId];
    const before = disp(c, 'old'); const d = disp(c, 'new');
    expect(before.taskRevision).toBe(1);
    expect(d.taskRevision).toBe(2);
    expect(d.packet.anchors.length).toBeGreaterThan(before.packet.anchors.length); // the steering requirement is an anchor now
    for (const a of d.packet.anchors) expect(a).toMatch(/^R-\d+ \(P-\d+/);
    expect(t.revisionLog.length).toBeGreaterThan(0);
    expect(d.packet.playbook).toBe('small-feature');
  });

  it('derived packet: a dispatcher-supplied value still wins over the derived one', async () => {
    const c = await start();
    await dispatch(c, 'w2', { ukit_playbook: 'bug-fix', ukit_proof: 'run the reports suite', ukit_anchors: ['src/reports/export.js:12'] });
    expect(disp(c, 'w2').packet).toEqual({ anchors: ['src/reports/export.js:12'], playbook: 'bug-fix', proof: 'run the reports suite' });
  });

  it('derived packet: no playbook recorded means no playbook is invented', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page in src/reports/export.js.');
    await dispatch(c, 'w3');
    const d = disp(c, 'w3');
    expect(d.packet.playbook).toBeUndefined();
    expect(d.packet.anchors.length).toBe(1);
  });

  it('derived packet: a dispatch with no mission task derives no packet', async () => {
    const c = await setup();
    await dispatch(c, 'w4');
    expect(disp(c, 'w4').packet).toBeUndefined();
  });
});
