// b21 lane 4 — higher effort is a separate dimension: raising a worker's effort (cross-module
// complexity evidence) never changes the dispatch owner, its write scope, its tier, or the
// permission outcome. Real dispatch hook (mission-capture.mjs → hooks.mjs → goal.dispatchStart).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const BASE = 'Fix the null-check bug in src/billing/invoice.js and update its unit test.';
const HIGH = 'Fix the null-check bug in src/billing/invoice.js that spans two modules and update its unit test.';
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, tool_name: 'Agent', ...payload } });
const pre = (c, id, text, permissionMode) => hook(c, { hook_event_name: 'PreToolUse', tool_use_id: id, permission_mode: permissionMode, tool_input: { description: text, prompt: text, subagent_type: 'general-purpose', files: ['src/billing/invoice.js'] } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);

describe('V5-05 effort vs owner, scope and permission', () => {
  for (const mode of ['default', 'plan']) {
    it(`[V5-05:166] (${mode} permission mode) a cross-module assignment raises effort to high while owner (session, goal, director), write scope (files) and the permission outcome stay identical to the medium-effort assignment`, async () => {
      const c = await setup();
      const r1 = await pre(c, 'm1', BASE, mode);
      await hook(c, { hook_event_name: 'PostToolUse', tool_use_id: 'm1', tool_response: { status: 'completed' } });
      const r2 = await pre(c, 'h1', HIGH, mode);
      const med = disp(c, 'm1'); const high = disp(c, 'h1');
      // effort really differs …
      expect(med.data.effort).toBe('medium');
      expect(high.data.effort).toBe('high');
      expect(high.data.laneReason).toBe('depth: cross-module');
      // … owner is unchanged
      expect(high.sessionKey).toBe(med.sessionKey);
      expect(high.data.goalId).toBe(med.data.goalId);
      expect(high.data.director).toEqual(med.data.director);
      // … scope is unchanged
      expect(high.data.files).toEqual(['src/billing/invoice.js']);
      expect(high.data.files).toEqual(med.data.files);
      // … a cross-module defect is deep work: it moves to the smart tier (owner rule: unsure between code and smart -> smart)
      expect(med.data.tier).toBe('code');
      expect(high.data.tier).toBe('smart');
      // (an inheriting dispatch is bound to its lane tier by updatedInput.model; the bind is the same for both)
      expect(med.data.modelApplied).toMatchObject({ applied: 'applied-host-input', model: 'sonnet' });
      expect(high.data.modelApplied).toMatchObject({ applied: 'applied-host-input', model: 'opus' });
      // … and the permission outcome is unchanged: no allow/deny is issued for either, and the only input both change is the model
      const out = (r) => JSON.parse(r.stdout).hookSpecificOutput;
      expect(r1.stdout).not.toContain('permissionDecision');
      expect(r2.stdout).not.toContain('permissionDecision');
      expect(out(r2).updatedInput.model).toBe('opus');
      expect(Object.keys(out(r2).updatedInput)).toEqual(Object.keys(out(r1).updatedInput));
      expect(out(r2).updatedInput).not.toHaveProperty('effort');
    });
  }
});
