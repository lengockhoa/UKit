// b21 lane 5: owner choices — latest authorized answer, explicit option over provider advice, ties vs defaults, scoped waits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  proposeConfirmation, readPendingConfirmation, renderProposal, confirmationFile,
} from '../../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';
import { runHook as gateHook } from '../../../template_project/.claude/hooks/sol-review-gate.mjs';
import { decideAcceptance, resolveAcceptPolicy } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { setPlan, setPlanBlocker, clearPlanBlocker, readPlan, nextStep } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runHook as missionHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const CFG = (accept = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept } } });
const ans = (value, { confidence = 0.95, probabilities } = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }] });
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };
const OPTS = [
  { id: 'keep-s3', label: 'S3', difference: 'giữ hạ tầng hiện tại' },
  { id: 'move-gcs', label: 'GCS', difference: 'rẻ hơn nhưng phải di chuyển dữ liệu' },
];

let root; const SID = 'owner-s1';
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l5-choice-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
const route = (task) => { const d = path.join(root, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task })); };
const propose = (extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: SID, taskInstanceId: 'T1', summary: 'chọn nơi lưu bản sao lưu', impact: 'chi phí lưu trữ', options: OPTS, ...extra });
const say = (text, extra = {}) => gateHook({ projectRoot: root, env: { CLAUDE_PROJECT_DIR: root }, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: text, ...extra } });
const stored = () => JSON.parse(fs.readFileSync(confirmationFile(root, SID), 'utf8'));
async function dispatch(prompt, config = CFG()) {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('latest explicit authorized owner choice', () => {
  it('[V5-14:042] only the owner answer resolves the choice, and a later owner choice replaces the earlier one for the current step', async () => {
    route('T1');
    propose();
    // not authorized: a system-injected prompt never answers for the owner.
    expect((await say('2', { ukit_prompt_origin: 'system' })).stdout).toBe('');
    expect(readPendingConfirmation(root, SID)).toBeTruthy();
    // the owner's explicit answer resolves it.
    expect((await say('2')).stdout).toContain('(move-gcs)');
    expect(stored()).toMatchObject({ status: 'selected', selectedOption: 'move-gcs' });
    // the owner changes their mind on a new proposal for the step: the latest answer is the one recorded and executed.
    propose();
    const later = await say('S3');
    expect(later.stdout).toContain('Owner chọn phương án "S3" (keep-s3)');
    expect(stored()).toMatchObject({ status: 'selected', selectedOption: 'keep-s3' });
  });
});

describe('explicit owner option that differs from provider advice', () => {
  it('[V5-14:263] a clear recommendation changes the dispatched route with no owner question and no owner input', async () => {
    writeAcceptCachedResult(root, 'clear', ans('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const { rs, outcome } = await dispatch('clear');
    expect(rs.intent.kind).toBe('review');
    expect(outcome).toMatchObject({ applied: true, value: 'review' });
    expect(outcome.choice).toBeUndefined();
    expect(readPendingConfirmation(root, SID)).toBeNull();
    // counterfactual: the same flow under a tie does not start the action; it stays on the deterministic route.
    writeAcceptCachedResult(root, 'tie2', ans('review', { probabilities: TIE }), null);
    expect((await dispatch('tie2')).rs.intent.kind).toBe('mutation');
  });
  it('[V5-14:242][V5-14:243][V5-14:406] with the provider recommending "review", the owner\'s explicit "investigation" is what the route dispatcher applies', async () => {
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: TIE }), null);
    // counterfactual: without an owner choice nothing is applied and the provider's recommendation is only offered first.
    const none = await dispatch('tie');
    expect(none.outcome.choice.options[0]).toEqual({ value: 'review', recommended: true });
    expect(none.rs.intent.kind).toBe('mutation');
    // the owner's explicit option differs from the advice and is the one executed (route intent changed, receipted).
    const owned = await dispatch('tie', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(owned.rs.intent.kind).toBe('investigation');
    expect(owned.rs.intent.kind).not.toBe('review');
    expect(owned.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(tsv()).toContain('reason=saved-preference prev=mutation new=investigation');
  });
  it('[V5-14:242] through the prompt gate the owner picks option 2 over the recommended option 1 and the agent is told to execute exactly that option', async () => {
    route('T1');
    const p = propose();
    expect(renderProposal(p)).toContain('1. S3 (giữ hạ tầng hiện tại) (Đề xuất)');
    const r = await say('2');
    expect(r.stdout).toContain('Owner chọn phương án "GCS" (move-gcs)');
    expect(r.stdout).toContain('thực hiện đúng phương án đó');
    expect(r.stdout).not.toContain('keep-s3');
  });
});

describe('interchangeable default vs real owner tie', () => {
  const decide = (result, config = CFG(), excluded = []) => decideAcceptance({ decisionKey: ACCEPT_KEY, deterministicValue: 'mutation', candidates: CANDS, result, policy: resolveAcceptPolicy(config, 'default'), excluded });
  it('[V5-14:092][V5-14:281] the same tie applies a saved interchangeable default silently but asks the owner when no default exists; a clear leader never asks', () => {
    const withDefault = decide(ans('review', { probabilities: TIE }), CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(withDefault).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(withDefault.choice).toBeUndefined();
    const realTie = decide(ans('review', { probabilities: TIE }));
    expect(realTie).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(realTie.choice.kind).toBe('simple-choice');
    const clear = decide(ans('review', { probabilities: { review: 0.9, investigation: 0.05 } }));
    expect(clear).toMatchObject({ applied: true, value: 'review' });
    expect(clear.choice).toBeUndefined();
  });
  it('[V5-14:084] owner preference is asked only while a concrete difference remains, and the choice records that difference', () => {
    const tie = decide(ans('review', { probabilities: TIE }));
    expect(tie.choice.difference).toEqual({ gap: 0.02, scores: { review: 0.46, investigation: 0.44 } });
    expect(tie.receipt.choice.difference.scores).toEqual({ review: 0.46, investigation: 0.44 });
    // once the alternative is excluded by constraints no meaningful alternative remains: no owner question.
    const resolved = decide(ans('review', { probabilities: TIE }), CFG(), ['investigation']);
    expect(resolved.choice).toBeUndefined();
    expect(resolved).toMatchObject({ applied: true, value: 'review' });
  });
  it('[V5-14:284] two eligible tradeoffs are offered with their difference; an excluded third option is not offered', () => {
    const three = { review: 0.4, investigation: 0.39, delivery: 0.38 };
    const o = decide(ans('review', { probabilities: three }), CFG(), ['delivery']);
    expect(o.reason).toBe('equivalent-options');
    expect(o.choice.options.map((x) => x.value)).toEqual(['review', 'investigation']);
    const ask = renderProposal(propose());
    expect(ask).toContain('1. S3 (giữ hạ tầng hiện tại) (Đề xuất)');
    expect(ask).toContain('2. GCS (rẻ hơn nhưng phải di chuyển dữ liệu)');
  });
});

describe('plain choices without typed phrases', () => {
  it('[V5-14:105] the routine choice asks for a number or name, demands no command or exact phrase, and accepts a bare number or label', async () => {
    route('T1');
    const ask = renderProposal(propose());
    expect(ask).toContain('Trả lời số hoặc tên lựa chọn');
    expect(ask).not.toMatch(/\/ukit:|gõ chính xác|type exactly|copy/i);
    expect((await say('2')).stdout).toContain('(move-gcs)');
    propose();
    expect((await say('S3 nhé')).stdout).toContain('(keep-s3)');
  });
  it('[V5-14:301] one plain reply settles the choice: it is recorded, nothing stays pending, and a repeat reply is not treated as a second answer', async () => {
    route('T1');
    propose();
    const r = await say('1');
    expect(r.stdout).toContain('Owner chọn phương án "S3" (keep-s3)');
    expect(r.stdout).toContain('tiếp tục cùng task');
    expect(readPendingConfirmation(root, SID)).toBeNull();
    expect(stored()).toMatchObject({ status: 'selected', selectedOption: 'keep-s3' });
    // a further "2" is not a second interaction on the same choice: nothing changes.
    expect((await say('2')).stdout).toBe('');
    expect(stored().selectedOption).toBe('keep-s3');
  });
});

describe('missing owner response, STOP and pending choices', () => {
  it('[V5-14:162] a missing owner answer parks only the milestone it gates; independent work stays ready, and an unscoped wait would block all', async () => {
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const c = { projectRoot: root, missionId };
    await setPlan({ ...c, objective: 'backup', milestones: [{ id: 'M1', title: 'choose storage' }, { id: 'M2', title: 'write docs' }] });
    await setPlanBlocker({ ...c, id: 'owner-choice', cause: 'owner has not chosen S3 or GCS', prerequisite: 'owner answer', milestone: 'M1' });
    expect(nextStep(readPlan(root, missionId))).toMatchObject({ kind: 'milestone', milestone: 'M2' });
    await clearPlanBlocker({ ...c, id: 'owner-choice' });
    await setPlanBlocker({ ...c, id: 'owner-any', cause: 'owner has not answered', prerequisite: 'owner answer' });
    expect(nextStep(readPlan(root, missionId)).kind).toBe('blocked');
  });
  it('[V5-14:186] an unrelated owner prompt leaves the choice pending, while an owner STOP cancels it and stops the plan', async () => {
    route('T1');
    const p = propose();
    expect((await say('làm phần tài liệu trước đã')).stdout).toBe('');
    expect(readPendingConfirmation(root, SID).id).toBe(p.id);
    expect((await say('dừng lại')).stdout).toBe('');
    expect(readPendingConfirmation(root, SID)).toBeNull();
    expect(stored().status).toBe('cancelled');
    // the session STOP also halts the durable plan until a new owner request.
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: SID });
    await setPlan({ projectRoot: root, missionId, objective: 'backup', milestones: [{ id: 'M1', title: 'a' }] });
    await missionHook({ projectRoot: root, deadlineMs: 5000, payload: { session_id: SID, hook_event_name: 'UserPromptSubmit', prompt: 'dừng lại' } });
    expect(nextStep(readPlan(root, missionId)).kind).toBe('stopped');
  });
});
