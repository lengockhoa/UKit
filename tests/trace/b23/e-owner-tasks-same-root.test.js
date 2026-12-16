// @test-size small
// b23 lane E: two owner tasks (sessions) in ONE project root through the real capture hook / owner-stop gate / normalize CLI, and the
// English working view bound to the original identity and its owner task. 3 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readActive, readEvents, missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const hook = (root, payload, sid) => runHook({ projectRoot: root, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (root, prompt, sid) => hook(root, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (root, id, prompt, sid) => hook(root, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `task ${id}`, prompt, subagent_type: 'general', run_in_background: true } }, sid);
const ctxOf = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext || ''; } catch { return ''; } };
const denied = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
const mid = (root) => readActive(root).activeMissionId;
const cli = async (root, ...argv) => { const lines = []; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return lines.join('\n'); };
const VI = 'Thêm nút xuất CSV vào trang báo cáo trong src/reports/export.js và giữ nguyên cột email.';
const EN = 'Add a CSV export button to the reports page in src/reports/export.js and keep the email column.';

describe('equivalent text delegated to two different owner tasks in one project', () => {
  it('[V5-01:263] identical owner text from two sessions of ONE root is journaled and extracted separately per task, each with its own prompt id and owner session', async () => {
    const root = mkRoot();
    await say(root, VI, 'owner-a');
    await say(root, VI, 'owner-b');
    const [pa, pb] = listPrompts(root, mid(root));
    expect(pa.textSha256).toBe(pb.textSha256);
    expect(pa).toMatchObject({ promptId: 'P-1', sessionKey: 'owner-a' });
    expect(pb).toMatchObject({ promptId: 'P-2', sessionKey: 'owner-b' });
    const g = await loadGraph({ projectRoot: root, missionId: mid(root) });
    const byPrompt = (id) => Object.values(g.state.reqs).filter((r) => r.promptId === id);
    expect(byPrompt('P-1').length).toBeGreaterThan(0);
    expect(byPrompt('P-2').length).toBeGreaterThan(0);
  });
});

describe('English working view stored bound to the original identity and owner task', () => {
  it('[V5-01:124] a successful view is stored keyed by the original sha and carries its prompt, owner task and mission; failed attempts store nothing; the dependent dispatch is then pointed at exactly that record', async () => {
    const root = mkRoot();
    await say(root, VI, 'owner-a');
    await say(root, 'Review the export module.', 'owner-b');
    const p = listPrompts(root, mid(root))[0];
    expect(ctxOf(await agent(root, 'a1', 'Thực hiện nút xuất CSV.', 'owner-a'))).toContain(`No English note is stored for ${p.promptId}`);
    fs.writeFileSync(path.join(root, 'empty.md'), '   ');
    await cli(root, 'normalize', '--prompt', p.promptId, '--file', 'empty.md');
    await cli(root, 'normalize', '--prompt', 'P-99', '--file', 'empty.md');
    expect(getNormalized(root, mid(root), p.textSha256)).toBeNull();
    process.exitCode = 0;
    fs.writeFileSync(path.join(root, 'en.md'), EN);
    expect(await cli(root, 'normalize', '--prompt', p.promptId, '--file', 'en.md')).toContain(`English representation stored for ${p.promptId}`);
    const rec = getNormalized(root, mid(root), p.textSha256);
    expect(rec).toMatchObject({ sourceSha256: sha(VI), missionId: mid(root), promptId: p.promptId, ownerSession: 'owner-a', calls: 1 });
    const ref = path.join(missionDir(root, mid(root)), 'normalized', `${p.textSha256}.json`);
    expect(ctxOf(await agent(root, 'a2', 'Thực hiện nút xuất CSV.', 'owner-a'))).toContain(`Use the cached English representation of ${p.promptId}: ${ref}`);
  });

  it('[V5-01:124] the English advisory of one owner task never names another task’s prompt in a shared root', async () => {
    const root = mkRoot();
    await say(root, VI, 'owner-a');
    await say(root, 'Review the export module.', 'owner-b');
    const c = ctxOf(await agent(root, 'b1', 'Review the export module.', 'owner-b'));
    expect(c).not.toContain('P-1');
  });
});
