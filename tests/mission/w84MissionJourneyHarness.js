import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt, listPrompts, readPromptText, getPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { putNormalized, getNormalized, requestNormalized, checkOwnerReport, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readPlan, intendMutation, reconcile, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';


export const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
export const STEER = 'Update the CSV export on the reports page to use semicolons.';
export const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
export const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, run_in_background: true, ...extra } } });
export const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
export const restore = (c) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
export async function record(c, acId, ev) {
  let rej = null;
  const m = await mutateGraph(lib(c), (g) => { const ok = g.recordEvidence(acId, { kind: 'test', ...ev }); rej = g.lastRejection; return ok; });
  return { ok: m.value, rej };
}
export const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };

export function longMaster() {
  const lines = [];
  for (let i = 0; i < 700; i++) lines.push(`The legacy importer was written in ${2000 + (i % 20)} by a former team member.`);
  lines.push('900. Add an audit log viewer to the admin page.');
  return lines.join('\n');
}

export const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
].join('\n');
export const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
].join('\n');

