// @test-size small
// b22 lane 6: the assignment packet on a real dispatch carries the effective task revision with anchors, Playbook,
// worktree, write scope and required proof.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const prompt = (c, text) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: text } });
const pre = (c, id, input = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, cwd: c.projectRoot, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;
const PACKET = { files: ['src/reports/export.js'], ukit_anchors: ['src/reports/export.js:12'], ukit_playbook: 'small-feature', ukit_proof: 'yarn vitest run tests/reports.test.js passes' };

describe('assignment packet with the effective revision', () => {
  // V5-04 105
  it('a dispatch after owner steering records the current task revision together with anchors, Playbook, worktree, write scope and proof', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    await pre(c, 'old', { ...PACKET, task_id: 'T-1' });
    await prompt(c, 'Update the CSV export on the reports page to use semicolons.');
    await pre(c, 'new', { ...PACKET, task_id: 'T-1' });
    const before = disp(c, 'old'); const d = disp(c, 'new');
    expect(before).toMatchObject({ taskId: 'T-1', taskRevision: 1 }); // counterfactual: launched before steering
    expect(d).toMatchObject({ taskId: 'T-1', taskRevision: 2 });
    expect(d.packet).toEqual({ anchors: ['src/reports/export.js:12'], playbook: 'small-feature', proof: 'yarn vitest run tests/reports.test.js passes' });
    expect(d.files).toEqual(['src/reports/export.js']);
    expect(d.worktree).toBe(fs.realpathSync(c.projectRoot));
  });
});
