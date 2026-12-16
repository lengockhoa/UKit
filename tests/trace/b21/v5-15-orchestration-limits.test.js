// b21 lane 5: integration owner, worker caps, English working language, Vietnamese owner report.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchStart, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const pre = (c, id, config, harness, input = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ...(harness ? { ukit_harness: harness } : {}), tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } } });
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').length;
const VI = 'Hãy thêm chức năng xuất CSV cho trang báo cáo và không được làm hỏng các test hiện có.';

describe('one integration owner, task-wide cap and lower host limits', () => {
  it('[V5-15:015][V5-14:015] only the controller session dispatches; the task cap and a lower host limit both bound real admission', async () => {
    // (1) task-wide cap: maxConcurrentSubagents 3 admits three on Claude Code, the fourth is denied.
    const a = await setup('claude-s');
    const cfg = { orchestration: { maxConcurrentSubagents: 3, hostSubagentLimits: { codex: 2 } } };
    for (const id of ['a', 'b', 'c']) expect((await pre(a, id, cfg, null)).overCap).toBeUndefined();
    const fourth = await pre(a, 'd', cfg, null);
    expect(fourth).toMatchObject({ overCap: true, cap: 3, capBound: 'config' });
    expect(fourth.verdict.permissionDecision).toBe('deny');
    expect(running(a)).toBe(3);
    // (2) lower effective host limit: the same config on Codex admits only two (host bound wins over the task cap of 3).
    const b = await setup('codex-s');
    for (const id of ['x', 'y']) expect((await pre(b, id, cfg, 'codex')).overCap).toBeUndefined();
    const third = await pre(b, 'z', cfg, 'codex');
    expect(third).toMatchObject({ overCap: true, cap: 2, capBound: 'host:codex' });
    expect(running(b)).toBe(2);
    // (3) one primary integration owner: once session A holds the controller lease, session B cannot start a worker.
    const c = await setup('A');
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', ttlMs: 600_000 });
    const before = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').length;
    const fenced = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B', toolUseId: 'b1', description: 'rival', cap: 8 });
    expect(fenced).toMatchObject({ controllerHeld: true });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').length).toBe(before);
    const owned = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', toolUseId: 'a1', description: 'owner', cap: 8 });
    expect(owned.ok).toBe(true);
    expect(owned.controllerHeld).toBeUndefined();
  });
});

describe('English working language', () => {
  it('[V5-15:016][V5-14:016] a Vietnamese owner prompt yields English implementation/planning instructions and English briefs for implementer, reviewer and verifier workers', async () => {
    const c = await setup();
    const out = await captureStep({ projectRoot: c.projectRoot, config: {}, payload: { session_id: c.sessionKey, prompt: VI } });
    // implementation + coordination: the main agent is told to think, plan, code and brief workers in English.
    expect(out).toContain('think, plan, code and brief workers in English');
    // review and verification work dispatched with a Vietnamese brief is told to be briefed in English.
    for (const [id, type] of [['impl', 'feature-implementer'], ['rev', 'code-reviewer'], ['ver', 'general']]) {
      const r = await pre(c, id, {}, null, { subagent_type: type, prompt: type === 'general' ? `Kiểm chứng: ${VI}` : VI });
      expect(r.verdict.additionalContext).toContain('write assignment briefs in English');
    }
    // counterfactual: an English brief gets no translation advisory (English is already the working language).
    const en = await pre(c, 'en', {}, null, { subagent_type: 'code-reviewer', prompt: 'Review the CSV export diff and run the targeted tests.' });
    expect(en.verdict).toBeUndefined();
  });
});

describe('Vietnamese owner report', () => {
  const GOOD = [
    '## Đã làm', 'Thêm nút xuất CSV cho trang báo cáo; người dùng tải được dữ liệu ngay.',
    '## Đã kiểm chứng', 'Chạy 12 test của trang báo cáo, tất cả đều đạt.',
    '## Cần làm thêm', 'Anh chọn giữa định dạng ngày dd/mm/yyyy hoặc yyyy-mm-dd; bản này chưa được publish lên npm.',
  ].join('\n');
  it('[V5-14:227] the owner report check demands Vietnamese with usefulness, verification and outstanding-choice sections, and rejects an unbacked delivery claim', () => {
    expect(checkOwnerReport({ reply: GOOD, delivery: 'vi', releases: [] })).toEqual({ ok: true, findings: [] });
    // English report: wrong language.
    const en = checkOwnerReport({ reply: '## Done\nAdded CSV export.\n## Verified\n12 tests pass.\n## Remaining\nPick a date format.', delivery: 'vi' });
    expect(en.findings.map((f) => f.code)).toContain('wrong-language');
    // outstanding choices section missing.
    const noOpen = checkOwnerReport({ reply: GOOD.replace('## Cần làm thêm', '## Ghi chú'), delivery: 'vi' });
    expect(noOpen.findings).toContainEqual({ code: 'missing-section', detail: 'Cần làm thêm' });
    // delivery status: claiming an npm release with no verified release record is rejected; a recorded one passes.
    const claim = GOOD.replace('bản này chưa được publish lên npm', 'bản này đã publish lên npm');
    expect(checkOwnerReport({ reply: claim, delivery: 'vi', releases: [] }).findings.map((f) => f.code)).toContain('unobserved-release-claim');
    expect(checkOwnerReport({ reply: claim, delivery: 'vi', releases: [{ verifiedRef: 'npm view 5.0.15' }] }).ok).toBe(true);
  });
});
