// A31 (V5-19): a Notification (permission prompt) opens an approval delay; the next tool/prompt event of the session closes it.
// ASSUMPTION: Claude Code's Notification payload shape is not evidenced in the repo, so both `notification_type: 'permission_prompt'`
// and a `message` matching /permission/i are accepted.
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { summarizeMissionDelays, openAutoDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';

afterEach(() => { vi.restoreAllMocks(); cleanRoots(); });
let clock = 1_800_000_000_000;
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...p } });

describe('A31 automatic approval delay', () => {
  it('permission Notification -> PostToolUse totals approval delay', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const c = await setup();
    const r = await hook(c, { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' });
    expect(r).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toHaveLength(1);
    await hook(c, { hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash' }); // no stacking
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toHaveLength(1);
    clock += 45_000;
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {} });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toEqual([]);
    const s = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(s.openIntervals).toBe(0);
    expect(s.delayMs.byReason).toEqual({ approval: 45000 });
  });
  it('message-only prompt matches, UserPromptSubmit closes, non-permission notice is ignored', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const c = await setup();
    await hook(c, { hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' });
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).intervals).toHaveLength(0);
    await hook(c, { hook_event_name: 'Notification', message: 'Claude needs your permission to use Edit' });
    expect(openAutoDelays(c.projectRoot, c.missionId, 'approval')).toHaveLength(1);
    clock += 10_000;
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'continue with the report export please' });
    expect(summarizeMissionDelays(c.projectRoot, c.missionId).delayMs.byReason).toEqual({ approval: 10000 });
  });
  it('fails open without a mission and leaves no marker', async () => {
    const c = await setup();
    const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { hook_event_name: 'Notification', session_id: 'nope', message: 'needs permission' } });
    expect(r.code).toBe(0);
    expect(fs.existsSync(`${c.projectRoot}/.ukit/storage/mission-approval/nope.open`)).toBe(openAutoDelays(c.projectRoot, c.missionId, 'approval').length > 0);
  });
});
