// b21 lane 1: original-content binding, authorized steering and the English working view, exercised on the real capture
// hook (Claude Code / omp UserPromptSubmit), the PreToolUse dispatch hook and the `ukit mission normalize` CLI (Codex path).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, loadGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readActive, missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const hook = (root, payload, sid = 'owner-1') => runHook({ projectRoot: root, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (root, prompt, extra = {}, sid) => hook(root, { hook_event_name: 'UserPromptSubmit', prompt, ...extra }, sid);
const agent = (root, id, prompt, sid) => hook(root, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `task ${id}`, prompt, subagent_type: 'general', run_in_background: true } }, sid);
const ctxOf = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext || ''; } catch { return ''; } };
const mid = (root) => readActive(root).activeMissionId;
const journalLines = (root) => fs.readdirSync(missionDir(root, mid(root))).filter((f) => /^journal.*\.jsonl$/.test(f)).map((f) => fs.readFileSync(path.join(missionDir(root, mid(root)), f), 'utf8')).join('');
const cli = async (root, ...argv) => { const lines = []; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return lines.join('\n'); };

const VI = 'Thêm nút xuất CSV vào trang báo cáo trong src/reports/export.js và giữ nguyên cột email.';

describe('immutable original content is bound to the admitted task, owner, origin and project', () => {
  it('[V5-01:062] the journaled original carries the sha of the exact original, its owner session, its origin and its mission, the mission records the real project root, the requirement points at that prompt, and later prompts never rewrite it', async () => {
    const root = mkRoot();
    const original = 'Add a CSV export to src/reports/export.js; deploy token is ghp_abcdefghijklmnopqrstuvwxyz0123456789AB for CI.';
    await say(root, original);
    const [p1] = listPrompts(root, mid(root));
    expect(p1.textSha256).toBe(sha(original)); // identity of the ORIGINAL (pre-redaction) text
    expect(p1.text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789AB');
    expect(p1).toMatchObject({ promptId: 'P-1', missionId: mid(root), sessionKey: 'owner-1', origin: 'user' });
    expect(p1.sessionIdHash).toBe(sha('owner-1'));
    expect(readActive(root).repoRoot).toBe(fs.realpathSync(root));
    expect(readActive(root).sessions['owner-1'].missionId).toBe(mid(root));
    const g = await loadGraph({ projectRoot: root, missionId: mid(root) });
    const reqPrompts = Object.values(g.state.reqs).map((r) => r.promptId);
    expect(reqPrompts.length).toBeGreaterThan(0);
    expect(new Set(reqPrompts)).toEqual(new Set(['P-1']));
    // a system-origin prompt is bound with origin system, not as the owner's
    await say(root, '<system-reminder>context note</system-reminder>');
    expect(listPrompts(root, mid(root)).find((p) => p.promptId === 'P-2').origin).toBe('system');
    // immutability: later owner prompts append; the first record's bytes stay identical
    const before = journalLines(root).split('\n')[0];
    await say(root, 'Also include the customer email column in the CSV export.');
    expect(journalLines(root).split('\n')[0]).toBe(before);
    expect(listPrompts(root, mid(root))[0]).toEqual(p1);
  });
});

describe('authorized steering arrives through the owner interaction path', () => {
  it('[V5-01:162] owner steering on the user prompt path changes the task, while the same steering text arriving as a system-origin prompt or a task notification changes nothing', async () => {
    const root = mkRoot();
    await say(root, 'Add a CSV export button to the reports page in src/reports/export.js.');
    const graph = async () => loadGraph({ projectRoot: root, missionId: mid(root) });
    const steer = 'Also the export must include the customer email column.';
    await say(root, steer, { ukit_prompt_origin: 'system' });
    await say(root, `<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>\n<summary>${steer}</summary>\n</task-notification>`);
    let g = await graph();
    expect(Object.values(g.state.reqs).map((r) => r.text)).toEqual(['Add a CSV export button to the reports page in src/reports/export.js']);
    expect(Object.keys(g.state.tasks)).toEqual(['T-1']);
    await say(root, steer);
    g = await graph();
    const added = Object.values(g.state.reqs).find((r) => r.text.includes('customer email column'));
    expect(added).toBeTruthy();
    const userPrompt = listPrompts(root, mid(root), { origin: 'user' }).at(-1);
    expect(added.promptId).toBe(userPrompt.promptId);
    expect(Object.keys(g.state.tasks)).toHaveLength(2);
  });
});

describe('the English working view is stored bound to the original identity and its owner task before dependent work', () => {
  it('[V5-01:124] a dispatch before the English view exists is told none is stored; the CLI stores it keyed by the original sha and mission; the next dependent dispatch is pointed at exactly that record, and a second store is refused', async () => {
    const root = mkRoot();
    await say(root, VI);
    const p = listPrompts(root, mid(root))[0];
    expect(p.lang).toBe('vi');
    expect(ctxOf(await agent(root, 'a1', 'Thực hiện nút xuất CSV theo yêu cầu.'))).toContain(`No English note is stored for ${p.promptId}`);
    const f = path.join(root, 'en.md');
    fs.writeFileSync(f, 'Add a CSV export button to the reports page in src/reports/export.js and keep the email column.');
    expect(await cli(root, 'normalize', '--prompt', p.promptId, '--file', 'en.md')).toContain(`English representation stored for ${p.promptId}`);
    const rec = getNormalized(root, mid(root), p.textSha256);
    expect(rec).toMatchObject({ sourceSha256: sha(VI), missionId: mid(root), calls: 1 });
    expect(rec.english).toContain('keep the email column');
    const ref = path.join(missionDir(root, mid(root)), 'normalized', `${p.textSha256}.json`);
    expect(ctxOf(await agent(root, 'a2', 'Thực hiện nút xuất CSV theo yêu cầu.'))).toContain(`Use the cached English representation of ${p.promptId}: ${ref}`);
    // bound to the original identity: one view per original, never replaced
    fs.writeFileSync(f, 'A different translation.');
    process.exitCode = 0;
    expect(await cli(root, 'normalize', '--prompt', p.promptId, '--file', 'en.md')).toContain('already stored (budget 1)');
    expect(getNormalized(root, mid(root), p.textSha256).english).toBe(rec.english);
  });
});

describe('equivalent text delegated to two different owner tasks', () => {
  it('[V5-01:263] the same owner text admitted by two owner tasks is journaled and extracted separately in each, and one task’s English view or STOP never carries over to the other', async () => {
    const a = mkRoot(); const b = mkRoot();
    await say(a, VI, {}, 'owner-a');
    await say(b, VI, {}, 'owner-b');
    const pa = listPrompts(a, mid(a))[0]; const pb = listPrompts(b, mid(b))[0];
    expect(pa.textSha256).toBe(pb.textSha256);
    expect(mid(a)).not.toBe(mid(b));
    expect(pa).toMatchObject({ missionId: mid(a), sessionKey: 'owner-a' });
    expect(pb).toMatchObject({ missionId: mid(b), sessionKey: 'owner-b' });
    const ga = await loadGraph({ projectRoot: a, missionId: mid(a) });
    const gb = await loadGraph({ projectRoot: b, missionId: mid(b) });
    expect(Object.values(ga.state.reqs).map((r) => r.text)).toEqual(Object.values(gb.state.reqs).map((r) => r.text));
    expect(Object.values(ga.state.reqs).every((r) => r.promptId === pa.promptId)).toBe(true);
    // task A stores its English view: task B does not get it
    fs.writeFileSync(path.join(a, 'en.md'), 'Add a CSV export button to the reports page in src/reports/export.js and keep the email column.');
    await cli(a, 'normalize', '--prompt', pa.promptId, '--file', 'en.md');
    expect(getNormalized(a, mid(a), pa.textSha256)).toBeTruthy();
    expect(getNormalized(b, mid(b), pb.textSha256)).toBeNull();
    expect(ctxOf(await agent(b, 'b1', 'Thực hiện nút xuất CSV theo yêu cầu.', 'owner-b'))).toContain(`No English note is stored for ${pb.promptId}`);
    // task A's owner STOP does not stop task B
    await say(a, 'dừng lại', {}, 'owner-a');
    const deny = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
    expect(deny(await agent(a, 'a9', 'Review the export module.', 'owner-a'))).toBe(true);
    expect(deny(await agent(b, 'b9', 'Review the export module.', 'owner-b'))).toBe(false);
  });
});
