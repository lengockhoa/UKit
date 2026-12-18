import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

export const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
export const STEER = 'Update the CSV export on the reports page to use semicolons.';
export const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
export const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
export const evidence = (c, acId, ev) => mutateGraph(c, (g) => g.recordEvidence(acId, { kind: 'test', ...ev }));
export const gs = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
export const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
export const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
export const write = (c, rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
export async function repoMission(text = MASTER) {
  const c = await setup();
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'w132@example.invalid'); git(c, 'config', 'user.name', 'w132');
  write(c, '.gitignore', '.ukit\n'); write(c, 'src/csv.js', 'export const csv = 1;\n'); write(c, 'src/audit.js', 'export const audit = 1;\n');
  git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
  await send(c, text);
  return c;
}
export { loadGraph };
