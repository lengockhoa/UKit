// @test-size large
// V5-14 recommendation, tie, owner reply and saved preference of the INSTALLED package: this tree is packed, installed
// into an isolated prefix/HOME, and one drive of its Claude hook commands serves every case. The remote model is a local
// replay gateway, so these cases prove the installed product, not the live service. The baseline is the same drive of
// the published 5.2.83 (scripts/e2e/v5-recommend-installed.mjs --spec @ngockhoale/ukit@5.2.83).
// Plan: 12 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { driveRecommend, openRecommend, TIE } from '../../../scripts/e2e/v5-recommend-installed.mjs';

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const OWNER = '.claude/ukit/index/decision-accept-route.mjs';
const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-recommend-baseline-5.2.83.json'), 'utf8'));
let work; let h; let at;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-rec-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openRecommend({ spec: path.join(work, meta.filename), work });
  at = await driveRecommend(h);
}, 900_000);
afterAll(async () => {
  h?.close();
  for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true });
});
const route = (r) => ({ intent: r.intent, reason: r.accept?.reason ?? null, applied: r.accept?.applied ?? null });
const TIED = { intent: 'investigation', reason: 'equivalent-options', applied: false };

describe('installed recommendation and owner choice', () => {
  it('V5-14:079 V5-14:048 the installed hook, not this checkout, resolves owner choice, saved default and recommendation', () => {
    expect(h.inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    const shipped = sha(path.join(PACKAGE_ROOT, 'template_project', OWNER));
    expect([sha(path.join(h.inst.project, OWNER)), sha(path.join(h.inst.root, 'template_project', OWNER))]).toEqual([shipped, shipped]);
    // the three sources of the row, each ending in the route state the installed router owns
    expect(route(at.reply)).toEqual({ intent: 'mutation', reason: 'owner-choice', applied: true });
    expect(route(at['saved-preference'])).toEqual({ intent: 'mutation', reason: 'saved-preference', applied: true });
    expect(route(at.clear)).toEqual({ intent: 'mutation', reason: null, applied: true });
  });

  it('V5-14:263 an eligible recommendation is applied and the first action starts without any owner input', () => {
    expect(at.clear).toMatchObject({ asks: 0, denied: 0, proposal: null, intent: 'mutation' });
    expect(at['clear-first-action']).toMatchObject({ asks: 0, denied: 0, proposal: null, intent: 'mutation' });
  });

  it('V5-14:280 repeating one eligible event reuses the stored answer: no second model call, one receipt per route', () => {
    expect([at.clear.gatewayCalls, at['clear-again'].gatewayCalls]).toEqual([1, 1]);
    expect(at['clear-first-action'].receipts).toBe(at.clear.receipts);
    expect(at['clear-again'].receipts).toBe(at.clear.receipts + 1);
    expect(route(at['clear-again'])).toEqual(route(at.clear));
  });

  it('V5-14:084 a concrete tie is offered to the owner once, recommended option first, with its difference', () => {
    expect(at.tie.asks).toBe(1);
    expect(at.tie.proposal).toMatchObject({ id: at.tie.offered, status: 'pending' });
    expect(at.tie.proposal.options.map((o) => o.id)).toEqual(['investigation', 'mutation']);
    expect(at.tie.question).toBe(`Đề xuất: Chọn cách xử lý yêu cầu này. Ảnh hưởng: chỉ áp dụng cho yêu cầu hiện tại. Chọn: 1. Điều tra trước (điểm ${TIE.investigation}) (Đề xuất) · 2. Sửa trực tiếp (điểm ${TIE.mutation}). Trả lời số hoặc tên lựa chọn, hoặc “Không” để dừng bước này. [ukit-confirm ${at.tie.offered}]`);
    // the work never waits for the answer and is not asked again meanwhile
    expect(at['tie-work-continues']).toMatchObject({ asks: 0, denied: 0 });
    expect(route(at['tie-work-continues'])).toEqual(TIED);
  });

  it('V5-14:243 V5-14:406 the option the owner picks becomes the executed route', () => {
    expect(route(at['tie-after-other-reply'])).toEqual(TIED);
    expect(route(at.reply)).toEqual({ intent: 'mutation', reason: 'owner-choice', applied: true });
    expect(route(at['reply-first-action'])).toEqual(route(at.reply));
    expect(at['reply-first-action'].denied).toBe(0);
  });

  it('V5-14:308 one short reply is enough, and the selection record points at the question that was asked', () => {
    expect(at.reply.asks).toBe(0);
    expect(at.reply.proposal).toMatchObject({ id: at.tie.offered, sessionId: 'tie', status: 'selected', selected: 'mutation' });
    expect(at.reply.receipts).toBe(at['tie-after-other-reply'].receipts + 1);
  });

  it('only the session that was asked settles the tie; the same text elsewhere stays an open tie', () => {
    expect(at['reply-other-session']).toMatchObject({ proposal: null, asks: 0 });
    expect(at['tie-after-other-reply'].proposal).toMatchObject({ id: at.tie.offered, status: 'pending' });
    expect(route(at['same-text-other-session'])).toEqual(TIED);
    expect(at['same-text-other-session']).toMatchObject({ asks: 1, proposal: { sessionId: 'twin', status: 'pending' } });
    expect(at['same-text-other-session'].offered).not.toBe(at.tie.offered);
  });

  it('V5-14:314 a changed request reopens the decision; "Không" keeps the current handling and is not re-asked', () => {
    expect(at['changed-request'].gatewayCalls).toBe(at['same-text-other-session'].gatewayCalls + 1);
    expect(at['changed-request'].asks).toBe(1);
    expect(route(at['changed-request'])).toEqual(TIED);
    expect(at['changed-declined']).toMatchObject({ asks: 0, proposal: { status: 'declined', selected: null } });
  });

  it('V5-14:185 V5-14:385 a saved choice and custom threshold survive a real update and still decide without a question', () => {
    expect(at.update.exit).toBe(0);
    expect(at.update.after).toEqual(at.update.before);
    expect(at.update.after).toMatchObject({ confidenceThreshold: 0.97, preferences: { 'route.intent-kind.v1': 'mutation' } });
    expect(at['saved-preference-after-update']).toMatchObject({ asks: 0 });
    expect(route(at['saved-preference-after-update'])).toEqual(route(at['saved-preference']));
  });

  it('V5-14:307 V5-14:080 the owner preference case costs one question, one reply and hook time read from the run itself', () => {
    // steps are the prompts of session "tie"; the ids and options come from the installed confirmation record
    const steps = ['tie', 'reply'].map((id) => at[id]);
    expect(steps.map((r) => r.asks)).toEqual([1, 0]);
    expect(steps.map((r) => r.proposal.id)).toEqual([at.tie.offered, at.tie.offered]);
    for (const r of steps) { expect(r.ms).toBeGreaterThan(0); expect(r.ms).toBeLessThan(120_000); }
    // resolved from the stored answer: no further model call, one decision receipt for the choice
    expect([at.reply.gatewayCalls - at.tie.gatewayCalls, at.reply.receipts - at.tie.receipts]).toEqual([0, 1]);
    expect(at.reply.accept).toMatchObject({ decisionKey: 'route.intent-kind.v1', eligibility: { source: 'owner-choice' } });
  });

  it('V5-14:120 V5-14:211 V5-14:393 owner limits hold: threshold, off switch and STOP each win over the recommendation', () => {
    expect(route(at['owner-threshold'])).toEqual({ intent: 'investigation', reason: 'low-confidence', applied: false });
    expect(at['owner-disabled']).toMatchObject({ asks: 0, accept: null, proposal: null });
    expect(at['stop-tie'].asks).toBe(1);
    for (const id of ['stop', 'stop-late-reply', 'stop-action']) {
      expect(at[id], id).toMatchObject({ asks: 0, proposal: { status: 'cancelled', selected: null } });
      expect(route(at[id]), id).toEqual(TIED);
    }
    expect(at['stop-action'].receipts).toBe(at['stop-tie'].receipts);
  });

  it('V5-14:310 V5-14:196 V5-14:392 against 5.2.83: same routes everywhere except the owner reply, which the baseline ignored', () => {
    expect([base.version, base.model]).toEqual(['5.2.83', 'local replay gateway (not the live service)']);
    const ids = Object.keys(base.rows).filter((id) => id !== 'update');
    expect(Object.keys(at).filter((id) => id !== 'update')).toEqual(ids);
    expect(ids.filter((id) => JSON.stringify(route(at[id])) !== JSON.stringify(route(base.rows[id])))).toEqual(['reply', 'reply-first-action']);
    expect(route(base.rows.reply)).toEqual(TIED);
    // questions are added only for genuine ties; the clear and saved-preference cases stay at zero on both
    expect(ids.filter((id) => at[id].asks !== base.rows[id].asks)).toEqual(['tie', 'same-text-other-session', 'changed-request', 'stop-tie']);
  });
});
