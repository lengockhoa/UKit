// Shared helpers for the w162 V5-20 language tests (temp dirs only, in-process hooks and CLI).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setup } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

export const VI = [
  '001. Không được đổi tên cột `total_vnd` trong bảng báo cáo.',
  '002. Phải giữ nguyên nhãn "Xuất CSV" trên `src/reports/export.js`.',
  '003. Nếu tệp lớn hơn 5 MB thì chia thành nhiều phần.',
].join('\n');
export const EN_GOOD = [
  '001. Do not rename the column `total_vnd` in the report table.',
  '002. Must keep the label "Xuất CSV" on `src/reports/export.js`.',
  '003. If the file is larger than 5 MB then split it into several parts.',
].join('\n');
// literal "Xuất CSV" translated, "Do not" and "Must" dropped
export const EN_LOSSY = [
  '001. Rename the column `total_vnd` in the report table.',
  '002. Keep the label "Export CSV" on `src/reports/export.js`.',
  '003. If the file is larger than 5 MB then split it into several parts.',
].join('\n');

export async function viMission(sid = 'sess-a', text = VI) {
  const c = await setup(sid);
  execFileSync('git', ['init', '-q'], { cwd: c.projectRoot });
  const cap = await captureStep({ projectRoot: c.projectRoot, payload: { prompt: text, session_id: sid, ukit_harness: 'codex' } });
  return { ...c, cap, prompt: () => listPrompts(c.projectRoot, c.missionId)[0] };
}
export async function cli(c, ...argv) {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
}
export async function store(c, english, promptId = 'P-1', model = 'gpt-x') {
  const f = path.join(c.projectRoot, `${promptId}-en.md`);
  fs.writeFileSync(f, english);
  return cli(c, 'normalize', '--prompt', promptId, '--file', f, '--model', model);
}
export const worker = (c, id, task, prompt = 'Implement the bound task and keep the export module unchanged.') => dispatchStep({
  projectRoot: c.projectRoot,
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt, task_id: task } },
});
