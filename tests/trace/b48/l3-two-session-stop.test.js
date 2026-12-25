// @test-size light
// Two host sessions share one project mission (observed live: docs/release/evidence/v5-b48-l3-journey.json, phase B1).
// The stop gate must judge a session on its own owner's requirements. Cases: 11
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, loadGraph, setup } from '../../mission/_wp3-helpers.js';
import { evaluateMissionGate } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(cleanRoots);
const A = 'Fix add() in src/a.js so it returns the sum.';
const B = 'Add a CSV export to the reports page.';
const gate = (c, sid) => evaluateMissionGate({ merged: { decision: 'complete' }, projectRoot: c.projectRoot, payload: { session_id: sid } });
const verifyAll = async (c, promptId) => {
  const { persistGraph } = await import('../../mission/_wp3-helpers.js');
  const g = await loadGraph(c);
  for (const r of Object.values(g.state.reqs).filter((x) => x.promptId === promptId)) {
    for (const ac of Object.values(g.state.acs).filter((x) => x.reqId === r.id)) g.recordEvidence(ac.id, { kind: 'test', ref: 'fixture run', ts: Date.now() });
  }
  await persistGraph(g, c);
};

describe('b48 lane 3: two sessions, one project mission, separate stops', () => {
  it('a session is asked only about its own open work, never the other session\'s', async () => {
    const c = await setup('a'); await feed(c, A); await feed({ ...c, sessionKey: 'b' }, B);
    const b = await gate(c, 'b'); const a = await gate(c, 'a');
    expect(b.reason).toContain('CSV export'); expect(b.reason).not.toContain('src/a.js');
    expect(a.reason).toContain('src/a.js'); expect(a.reason).not.toContain('CSV export');
  });
  it('a session whose own work is verified stops freely; the other session\'s work stays open and is still named there', async () => {
    const c = await setup('a'); await feed(c, A); const f = await feed({ ...c, sessionKey: 'b' }, B);
    await verifyAll(c, f.prompt.promptId);
    const b = await gate(c, 'b');
    expect(b.decision).toBe('complete'); expect(b.systemMessage).toMatch(/1 open requirement\(s\) belong to another session/);
    expect((await gate(c, 'a')).reason).toContain('src/a.js');
    expect((await loadGraph(c)).isComplete().complete).toBe(false);
  });
  it('a question in one session does not relax the other session\'s stop, and vice versa', async () => {
    const c = await setup('a'); await feed(c, A); await feed({ ...c, sessionKey: 'b' }, 'What does src/a.js export?');
    expect((await gate(c, 'b')).systemMessage).toContain('read-only turn');
    expect((await gate(c, 'a')).reason).toContain('src/a.js');
  });
  it.each(['run tests and report and ship it', 'run lint and report and format the code', 'chạy test và báo cáo, nâng version lên 2.0'])('"%s" names more than a report, so its stop is not a read-only turn', async (text) => {
    const c = await setup('a'); await feed(c, A); await feed(c, text);
    const r = await gate(c, 'a'); expect(r.systemMessage ?? '').not.toContain('read-only turn'); expect(r.reason).toContain('src/a.js');
  });
  it.each(['Run the tests and tell me what fails.', 'chạy test và cho tôi biết lỗi nào'])('"%s" is finished by its answer', async (text) => {
    const c = await setup('a'); await feed(c, A); await feed(c, text);
    expect((await gate(c, 'a')).systemMessage).toContain('read-only turn');
  });
  it.each(['continue', 'Tiếp tục nhé', 'Please resume the earlier task'])('a new session told "%s" still sees the unfinished work it was asked to continue', async (text) => {
    const c = await setup('a'); await feed(c, A); await feed({ ...c, sessionKey: 'c' }, text);
    expect((await gate(c, 'c')).reason).toContain('src/a.js');
  });
});
