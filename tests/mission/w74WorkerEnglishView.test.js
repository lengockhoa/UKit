// V5-20 wave 7 (row V5-20): workers receive the English working representation next to the exact original excerpt.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { putNormalized, getNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
].join('\n');
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, run_in_background: true, ...extra } } });

describe('worker packet carries the English view and the scoped original', () => {
  // V5-20 #123
  it('a worker bound to a Vietnamese task gets the exact original excerpt and its paired English representation, scoped to that task', async () => {
    const c = await setup();
    await send(c, VI);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: EN, source: VI }).ok).toBe(true);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].reqIds).toEqual(['R-1']);
    const ctx = (await dispatch(c, 'w1', { task_id: 'T-1' })).verdict.additionalContext;
    const src = readPromptText(c.projectRoot, c.missionId, p).text;
    const r1 = g.state.reqs['R-1'];
    expect(ctx).toContain(src.slice(r1.span.start, r1.span.end).replace(/\s+/g, ' ').slice(0, 300)); // exact original excerpt
    expect(ctx).toContain('- R-1 (P-1 English): 001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.');
    expect(ctx).not.toContain('Do not rename'); // the other requirement is neither in the original excerpt nor in the English view
    expect(ctx).not.toContain('Không được đổi tên');
  });

  // V5-20 #123
  it('no English view is attached when the prompt has no stored representation or is English', async () => {
    const c = await setup();
    await send(c, VI);
    const t = Object.values((await loadGraph(c)).state.tasks)[0];
    expect((await dispatch(c, 'w1', { task_id: t.id })).verdict.additionalContext).not.toContain('English working representation');
    const e = await setup('s2');
    await send(e, 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    expect((await dispatch(e, 'w2', { task_id: 'T-1' })).verdict.additionalContext).not.toContain('English working representation');
    expect(getNormalized(e.projectRoot, e.missionId, listPrompts(e.projectRoot, e.missionId)[0].textSha256)).toBe(null);
  });
});
