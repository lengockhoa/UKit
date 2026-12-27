// Bug hunt 5.2.93, lane 4: host task ids are per session; the mission graph is shared by all sessions.
import { afterEach, describe, expect, test } from 'vitest';
import { captureStep, todoMirrorStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

describe('todo mirror across sessions', () => {
  test('a second session\'s task #1 is its own task, not the first session\'s', async () => {
    const root = mkRoot();
    await captureStep({ projectRoot: root, payload: { session_id: 's1', prompt: 'add the login page' } });
    const post = (sid, tool_name, tool_input, tool_response) => todoMirrorStep({ projectRoot: root, payload: { session_id: sid, hook_event_name: 'PostToolUse', tool_name, tool_input, tool_response } });
    await post('s1', 'TaskCreate', { subject: 'Build the login form' }, { task: { id: '1' } });
    await post('s1', 'TaskUpdate', { taskId: '1', status: 'in_progress' }, { success: true });
    await captureStep({ projectRoot: root, payload: { session_id: 's2', prompt: 'write the release notes' } });
    await post('s2', 'TaskCreate', { subject: 'Write release notes' }, { task: { id: '1' } });
    await post('s2', 'TaskUpdate', { taskId: '1', status: 'completed' }, { success: true });
    const g = await loadGraph({ projectRoot: root, missionId: readActive(root).activeMissionId });
    const status = Object.fromEntries(Object.values(g.state.tasks).map((t) => [t.title, t.status]));
    expect(status['Build the login form']).toBe('in_progress');
    expect(status['Write release notes']).toBe('done_unverified');
  });
});
