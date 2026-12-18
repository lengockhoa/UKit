import fs from 'node:fs';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchStart, dispatchAsync, dispatchEnd, goalStatus, jobStart, jobEnd, recordGoalWork, stopGoal, resumeGoal, closeGoal, renderGoal, staleDispatches, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

export const LONG = 'Refactor the payment module, update every caller, add regression tests and make sure the whole suite is green before you stop.';
export const TWO = 'Add a CSV export button to the reports page.\nAdd an audit log viewer to the admin page.';
export const send = (c, prompt, sid = c.sessionKey) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sid, ukit_harness: 'codex' } });
export const agent = (c, id, extra = {}, sid = c.sessionKey) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: sid, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, ...extra } } });
export const post = (c, id, response, event = 'PostToolUse') => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: event, tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: {}, tool_response: response } });
export const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
export const base = (c, sk = c.sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: sk });
export const status = (c, sk = c.sessionKey) => goalStatus(c.projectRoot, c.missionId, sk);
export const deadProbe = () => ({ exists: false, start: null });
export const liveProbe = (start) => () => ({ exists: true, start });
export const cli = (root) => async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };

