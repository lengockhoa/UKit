// Shared readers for the committed lane-3 captures and drivers of the shipped hook, gate and mission store. No assertions here.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { evaluateMissionGate } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
export const load = (n) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/evidence/v5-b48-l3-${n}.json`), 'utf8'));
export const reader = (run) => {
  const at = (label) => run.phases.find((p) => p.label === label);
  const all = run.phases.flatMap((p) => (p.events || []).map((e) => ({ ...e, phase: p.label })));
  const text = (e) => (typeof e.data === 'string' ? e.data : JSON.stringify(e.data));
  const steps = (label, by) => (at(label).steps || []).filter((s) => !by || s.by === by);
  return { at, all, text, steps, kinds: (k, label) => all.filter((e) => e.kind === k && (!label || e.phase === label)), idx: (label) => run.phases.findIndex((p) => p.label === label) };
};
export const hook = async (c, p) => { const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 20000, payload: { session_id: c.sessionKey, cwd: c.projectRoot, ...p } }); return r; };
export const launch = (c, id, prompt, more = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt, ...more } });
export const finish = (c, id, text = 'done') => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { content: [{ type: 'text', text }] } });
export const bg = (c, id, command = 'yarn test') => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `t-${id}`, tool_input: { command, run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: id } });
export const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
export const refused = (r) => /"permissionDecision":\s*"deny"/.test(String(r?.stdout ?? ''));
export const status = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
export const events = (c, ...kinds) => (kinds.length ? readEventsOfKinds(c.projectRoot, c.missionId, kinds) : readEvents(c.projectRoot, c.missionId));
export const close = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
export const gate = (c, merged = { decision: 'complete' }) => evaluateMissionGate({ merged, projectRoot: c.projectRoot, payload: { session_id: c.sessionKey } });
export const cli = async (c, ...argv) => { const out = []; const code = process.exitCode; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...argv], log: (s) => out.push(String(s)) }); const exit = process.exitCode || 0; process.exitCode = code; return { out: out.join('\n'), exit }; };
// The command that settings.json registers for this event and tool, run as the host runs it (the shipped .claude tree is linked into the project).
export const registered = (event, tool = '') => JSON.parse(fs.readFileSync(path.join(REPO, 'template_project/.claude/settings.json'), 'utf8')).hooks[event].find((h) => (!h.matcher || !tool || new RegExp(`^(?:${h.matcher})$`).test(tool)) && h.hooks.some((x) => x.command.includes('mission-capture.mjs')))?.hooks.find((x) => x.command.includes('mission-capture.mjs')).command;
// A command recorded before b0056b6b8, in the spelling every host shell reads since: same scripts, order and timeouts.
export const respelled = (command) => `${command.replaceAll('$CLAUDE_PROJECT_DIR', '${CLAUDE_PROJECT_DIR}').replace(/":(\d+)(?= |$)/g, ':$1"')}; exit $LastExitCode`;
export const hostHook = (c, payload, raw = null) => { const link = path.join(c.projectRoot, '.claude'); if (!fs.existsSync(link)) fs.symlinkSync(path.join(REPO, 'template_project/.claude'), link, 'junction'); return spawnSync('sh', ['-c', registered(payload.hook_event_name, payload.tool_name)], { cwd: c.projectRoot, input: raw ?? JSON.stringify({ session_id: c.sessionKey, cwd: c.projectRoot, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: c.projectRoot } }); };
export const setConfig = (c, config) => { const f = path.join(c.projectRoot, '.ukit/storage/config.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(config)); };
export const git = (c, ...a) => spawnSync('git', ['-c', 'user.name=f', '-c', 'user.email=f@example.invalid', ...a], { cwd: c.projectRoot, encoding: 'utf8' });
