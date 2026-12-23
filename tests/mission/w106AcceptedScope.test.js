// @test-size small
// Wave 10 (N=6) V5-08: accepted master text and scope resolve to the exact prompt, requirement and task; archive
// policy follows actual task status; STOP scope across a session change.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { recall, detail, raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { classifyTaskStatus } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(cleanRoots);
const MASTER = 'Add the export button to the report page. Also keep the CSV format unchanged.';
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });

describe('w106 V5-08 accepted scope resolves from the master', () => {
  // V5-08 #7 and #24 and #254
  it('every accepted requirement points to the master prompt, whose exact text is recoverable verbatim from a later session', async () => {
    const c = await setup('s1');
    await say(c, MASTER);
    await say(c, 'Also add a tooltip to the export button.');
    const restored = (await renderRestore({ ...c, sessionKey: 's2' })).text;
    expect(restored).toContain('R-1 (P-1) [active] Add the export button to the report page');
    expect(restored).toContain('R-2 (P-1) [active] Also keep the CSV format unchanged');
    const req = await detail('R-2', c);
    expect(req).toMatchObject({ kind: 'requirement', promptId: 'P-1', status: 'active' });
    expect(raw(req.promptId, c)).toBe(MASTER);
    expect(await detail('P-1', c)).toMatchObject({ kind: 'prompt', requirements: expect.arrayContaining([expect.objectContaining({ id: 'R-1' }), expect.objectContaining({ id: 'R-2' })]) });
    const hits = await recall('CSV format unchanged', c);
    expect(hits[0]).toMatchObject({ kind: expect.any(String) });
    expect(hits[0].snippet).toContain('CSV');
  });

  // V5-08 #46
  it('the active inbox and the archive follow the actual task status', () => {
    const ids = new Set(['task-1']);
    expect(classifyTaskStatus('done', 'TASK-1', ids)).toBe('delivered');
    expect(classifyTaskStatus('archived', 'TASK-1', ids)).toBe('history');
    expect(classifyTaskStatus('cancelled', 'TASK-1', ids)).toBe('unresolved');
    expect(classifyTaskStatus('cancelled_superseded', 'TASK-1', ids)).toBe('cancelled-grounded');
    expect(classifyTaskStatus('blocked', 'TASK-1', ids)).toBe('blocked');
    expect(classifyTaskStatus('pending_review', 'TASK-1', ids)).toBe('review-obligation');
    expect(classifyTaskStatus('ready', 'TASK-1', ids)).toBe('dispatchable');
    expect(classifyTaskStatus('wat', 'TASK-1', ids)).toBe('dispatchable');
  });

  // V5-08 #374
  it('an owner STOP in the prior session still stands in a new session and a plain refresh does not re-authorize', async () => {
    const c = await setup('s1');
    await say(c, MASTER);
    await say(c, 'stop everything now');
    const t = (await renderRestore({ ...c, sessionKey: 's2' })).text;
    expect(t).toContain('OWNER STOP / BLOCKERS (context refresh does not re-authorize)');
    expect(t).toContain('owner STOP in P-2');
    await say(c, 'continue with the export button');
    expect((await renderRestore({ ...c, sessionKey: 's2' })).text).not.toContain('owner STOP in P-2');
  });
});
