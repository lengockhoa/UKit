// @test-size small
// Proves: after real owner steering (captureStep) the proof for the steered requirement is recorded through the real
// `ukit mission verify` CLI bound to task, requirement and candidate; proof stated for another requirement is refused and a
// changed candidate makes it stale. Cases: 1.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { evidenceStale } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const VI = 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.';
const STEER = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';

describe('decisions for new owner steering are bound to task, requirement and candidate', () => {
  it('[V5-20:154] proof for the steered requirement carries its task, requirement R-3 and candidate; proof naming another requirement is refused; another candidate invalidates it', async () => {
    const c = await setup();
    const send = (p) => captureStep({ projectRoot: c.projectRoot, payload: { prompt: p, session_id: c.sessionKey } });
    await send(VI);
    await send(STEER);
    let g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revisionLog[0]).toMatchObject({ promptId: 'P-2', reqIds: ['R-3'] });
    expect(g.state.acs['AC-3']).toMatchObject({ taskId: 'T-3', reqId: 'R-3' });
    // proof that names the pre-steering requirement does not verify the steered one
    const refused = await mutateGraph(c, (gr) => gr.recordEvidence('AC-3', { kind: 'test', ref: 'csv semicolon test', reqId: 'R-1' }));
    g = await loadGraph(c);
    expect(g.state.acs['AC-3'].status).not.toBe('verified');
    expect(g.state.acs['AC-3'].evidence || []).toHaveLength(0);
    void refused;
    // real verify CLI records the proof for the steered requirement
    const lines = [];
    await runMission({ projectRoot: c.projectRoot, argv: ['verify', 'AC-3', 'review', 'owner reviewed csv semicolon export'], log: (l) => lines.push(l) });
    g = await loadGraph(c);
    const ev = g.state.acs['AC-3'].evidence.at(-1);
    expect(ev).toMatchObject({ taskId: 'T-3', reqId: 'R-3', missionId: c.missionId });
    expect(ev.candidate).toHaveProperty('head');
    expect(ev.candidate).toHaveProperty('dirtySha');
    expect(evidenceStale(c.projectRoot, ev, { head: ev.candidate.head, dirtySha: ev.candidate.dirtySha })).toBeNull();
    expect(evidenceStale(c.projectRoot, { ...ev, candidate: { head: 'a'.repeat(40), dirtySha: 'abc123abc123' } }, { head: 'b'.repeat(40), dirtySha: null })).toEqual({ reason: 'candidate-changed', files: [] });
  });
});
