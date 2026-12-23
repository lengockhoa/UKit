// @test-size medium
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, setCandidate } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const pre = (c, id, input = {}, extra = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, cwd: c.projectRoot, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input }, ...extra } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id).data;

describe('V5-04 assignment packet', () => {
  // V5-04 #105
  it('the dispatch record carries revision, source anchors, Playbook, worktree, write scope and required proof', async () => {
    const c = await setup();
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'o', milestones: [{ id: 'm1' }] });
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-9', version: '1.0.0' });
    await pre(c, 'p1', { files: ['src/a.js'], ukit_anchors: ['src/a.js:10', 'docs/SPEC.md#3'], ukit_playbook: 'bug-fix', ukit_proof: 'yarn vitest run tests/a.test.js passes' });
    const d = disp(c, 'p1');
    expect(d.packet).toEqual({ anchors: ['src/a.js:10', 'docs/SPEC.md#3'], playbook: 'bug-fix', proof: 'yarn vitest run tests/a.test.js passes' });
    expect(d.files).toEqual(['src/a.js']);
    expect(d.worktree).toBe(fs.realpathSync(c.projectRoot));
    expect(d.candidate).toBe('cand-9');
  });

  // V5-04 #105
  it('an assignment without packet fields records no packet', async () => {
    const c = await setup();
    await pre(c, 'p2');
    expect(disp(c, 'p2').packet).toBeUndefined();
  });

  // V5-04 #105
  it('packet anchors and proof are bounded', async () => {
    const c = await setup();
    await pre(c, 'p3', { ukit_anchors: Array.from({ length: 30 }, (_, i) => `f${i}.js`), ukit_proof: 'x'.repeat(500) });
    const d = disp(c, 'p3');
    expect(d.packet.anchors).toHaveLength(10);
    expect(d.packet.proof.length).toBe(200);
  });

  // V5-04 #105
  it('an omp batch task keeps its own packet per assignment', async () => {
    const c = await setup();
    await pre(c, 'b1', { tasks: [{ id: 't1', assignment: 'edit one', ukit_playbook: 'refactor' }, { id: 't2', assignment: 'edit two', ukit_playbook: 'migration' }] }, { ukit_harness: 'omp', tool_name: 'Task' });
    const evs = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
    expect(evs.map((e) => e.data.packet?.playbook)).toEqual(['refactor', 'migration']);
  });

  // Two sessions share one mission: a worker of the second session must not be bound to the first session's task.
  it('an unnamed worker is bound to the task of its own session', async () => {
    const c = await setup();
    const say = (sid, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sid, ukit_harness: 'codex' } });
    await say('s1', 'Fix the rounding error in src/tax.js.');
    await say('s2', 'Add a CSV export to the reports page.');
    await pre({ ...c, sessionKey: 's2' }, 'w2'); await pre(c, 'w1');
    expect([disp(c, 'w1').taskId, disp(c, 'w2').taskId]).toEqual(['T-1', 'T-2']);
    expect(disp(c, 'w2').packet.anchors.map((a) => a.slice(0, 9))).toEqual(['R-2 (P-2 ']);
    // A session whose owner asked it to continue the earlier work still takes over that task.
    await say('s3', 'Continue the earlier work.'); await pre({ ...c, sessionKey: 's3' }, 'w3');
    expect(disp(c, 'w3').taskId).toBe('T-1');
  });
});
