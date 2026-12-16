// b21 lane 4 — Playbook selection is re-evaluated after valid owner steering in the same task.
// Real routing (route-task.mjs modeOnly → playbook-registry resolvePlaybookId, the same pair the
// router hook uses) and the real mission record (hooks.mjs playbookStep / sessionRestoreStep).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { routeTask } from '../../../template_project/.claude/ukit/index/route-task.mjs';
import { resolvePlaybookId } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { playbookStep, sessionRestoreStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const BUILTIN = path.resolve(import.meta.dirname, '../../../template_user/playbooks');
const select = async (root, promptText) => {
  const r = await routeTask({ rootDir: root, promptText, modeOnly: true }, { deadlineMs: 3000, cache: { read: () => null, write: () => false } });
  return resolvePlaybookId({ promptText, executionMode: r?.routeSummary?.executionMode, builtinDir: BUILTIN, homeDir: null });
};
const submit = async (c, promptText) => {
  const pb = await select(c.projectRoot, promptText);
  await playbookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, prompt: promptText }, playbookId: pb.playbookId, playbookFile: pb.file || null });
  return pb;
};
const injected = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'playbook.injected').map((e) => e.data.playbookId);
const restore = (c) => sessionRestoreStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SessionStart', source: 'compact', session_id: c.sessionKey } });

describe('V5-06 Playbook selection after steering', () => {
  it('[V5-06:065] owner steering that changes the task kind re-selects the Playbook on the same mission (bug-fix → small-feature, recorded and restored), while a repeat of the original ask keeps the existing selection without a new record', async () => {
    const c = await setup();
    fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
    const first = await submit(c, 'Fix the login crash when the password is empty.');
    expect(first.playbookId).toBe('bug-fix');
    expect(injected(c)).toEqual(['bug-fix']);
    // counterfactual: the same kind of ask again does not re-record a selection
    expect((await submit(c, 'Fix the login crash when the password is empty.')).playbookId).toBe('bug-fix');
    expect(injected(c)).toEqual(['bug-fix']);
    // valid steering in the same task turns it into new behaviour → the selection is re-evaluated
    const steered = await submit(c, 'Actually this is a new feature: add a CSV export button to the reports page.');
    expect(steered.playbookId).toBe('small-feature');
    expect(steered.file).toBe(path.join(BUILTIN, 'small-feature.md'));
    expect(injected(c)).toEqual(['bug-fix', 'small-feature']);
    // the re-selected Playbook (not the stale one) is what a restored session continues with
    const text = await restore(c);
    expect(text).toMatch(/ACTIVE PLAYBOOK small-feature/);
    expect(text).not.toMatch(/ACTIVE PLAYBOOK bug-fix/);
  });
});
