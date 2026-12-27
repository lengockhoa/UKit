// The reviewer verdict gates publishing: the last labelled verdict decides, and doubt is never an approval.
import { describe, expect, it } from 'vitest';
import { reviewVerdictOf } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const both = (text, want) => {
  for (const t of [text, text.normalize('NFD')]) expect(reviewVerdictOf(t), t).toBe(want);
};

describe('reviewVerdictOf: several labelled verdicts', () => {
  it.each([
    ['Verdict: CHANGES-REQUESTED\nLooked again after the fix.\nVerdict: APPROVED', 'APPROVED'],
    ['Verdict: APPROVED\nThen a leak turned up.\nVerdict: CHANGES-REQUESTED', 'CHANGES-REQUESTED'],
    ['Round 1 verdict: CRITICAL\nRound 2 verdict: APPROVED-WITH-MINOR', 'APPROVED-WITH-MINOR'],
    ['Verdict: APPROVED\n\nThe previous verdict: CHANGES-REQUESTED was resolved.', 'APPROVED'],
    ['VERDICT: APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL\n\nVERDICT: APPROVED', 'APPROVED'],
  ])('the last one wins: %j', both);

  it.each([
    'Verdict: APPROVED\nVerdict: pending',
    'Verdict: APPROVED\nVerdict: not APPROVED',
    'VERDICT: APPROVED | APPROVED-WITH-MINOR | CHANGES-REQUESTED | CRITICAL',
    'Verdict: APPROVED / CHANGES-REQUESTED?',
    'Verdict: APPROVED_BY nobody',
  ])('an undecided last label is no approval: %j', (text) => both(text, null));
});

describe('reviewVerdictOf: denied or doubtful approvals', () => {
  it.each([
    'This is hardly APPROVED', 'It is not in any way at all APPROVED', "It isn't, in my view, APPROVED", 'It isn’t, in my view, APPROVED',
    'It is anything but APPROVED', "Verdict: it isn't, in my view, APPROVED", 'Verdict: hardly APPROVED', 'Chưa, theo tôi, APPROVED',
  ])('%j', (text) => both(text, null));
});

describe('reviewVerdictOf: real approvals stay approvals', () => {
  it.each([
    'Final verdict: APPROVED',
    'There was a CRITICAL bug in round 1 and the tests did not pass; both are fixed.\n\nFinal verdict: APPROVED',
    '**Final verdict:** **APPROVED**\n\nThe old code could not be tested. It does not leak now.',
    '## Verdict\n\nAPPROVED\n\nNotes: not needed',
    'No issues found, APPROVED',
    "The code isn't pretty, but APPROVED",
    'It does not leak, does not crash, APPROVED',
  ])('%j', (text) => both(text, 'APPROVED'));
});

describe('reviewVerdictOf: a verdict that is held back, corrected or for one part only', () => {
  it.each([
    'Verdict: APPROVED if you fix the leak', 'Verdict: APPROVED nếu bạn sửa lỗi này', 'Verdict: APPROVED — pending fixes', 'Verdict: APPROVED; once CI is green',
    'Verdict: APPROVED or APPROVED_WITH_MINOR', 'Verdict: APPROVED → APPROVED_WITH_MINOR pending fixes', '> Verdict: APPROVED\nI disagree.',
    'Verdict: APPROVED\nCorrection: NOT APPROVED. The migration drops data.', 'Verdict: not approved. The previous revision was approved.', 'I cannot approve this patch.\n\n> Verdict: APPROVED',
    'Verdict: APPROVED after CI passes.', 'Verdict: APPROVED\nonly if CI passes.', 'If CI passes, my verdict is APPROVED.',
  ])('is no approval: %j', (text) => both(text, null));
  it.each([
    '> Verdict: APPROVED\nI disagree. CHANGES_REQUESTED', 'Verdict: APPROVED\nCorrection: CHANGES_REQUESTED', 'Verdict: APPROVED\nActually, CHANGES-REQUESTED',
    'Verdict (a.js): CHANGES_REQUESTED\nVerdict (b.js): APPROVED', 'Verdict (backend): CHANGES_REQUESTED\nVerdict (frontend): APPROVED',
    'Verdict: CHANGES_REQUESTED for auth.ts\nVerdict: APPROVED for docs.md', 'Verdict: APPROVED\nCorrection: CHANGES_REQUESTED until the race is fixed.',
    'Verdict: CHANGES_REQUESTED\nThe failing fixture returns:\n```\nVerdict: APPROVED\n```',
  ])('is a refusal: %j', (text) => both(text, 'CHANGES-REQUESTED'));
  it.each([
    'Verdict: APPROVED\nNo HIGH or CRITICAL findings.', 'After reviewing the fixes, my verdict is APPROVED.', 'After re-reading it, final verdict: APPROVED', 'Verdict: APPROVED after you fixed the leak', '```\nVerdict: APPROVED\n```',
    'Verdict (backend): CHANGES_REQUESTED\nVerdict (overall): APPROVED', 'Verdict: APPROVED if you want to ship today', 'Verdict: APPROVED — no findings', 'Verdict: APPROVED\nUpdate: the earlier CHANGES-REQUESTED is resolved.',
    'Final verdict: APPROVED\nCập nhật: lỗi CRITICAL đã sửa xong.', 'Final verdict: APPROVED\nNo CRITICAL issue is left.',
    'Verdict (a.js): CHANGES_REQUESTED\nVerdict (a.js): APPROVED', 'Verdict (round 1): CHANGES_REQUESTED\nVerdict (round 2): APPROVED', 'Verdict (a.js): CHANGES_REQUESTED\nFinal verdict: APPROVED',
  ])('stays an approval: %j', (text) => both(text, 'APPROVED'));
});

describe('reviewVerdictOf: a refusal and a later approval that is not the reviewer\'s own verdict', () => {
  it.each([
    'Verdict: CHANGES-REQUESTED\nSol verdict: APPROVED', 'Verdict: CHANGES-REQUESTED\nThe executor claims verdict: APPROVED.', 'Task A verdict: CHANGES-REQUESTED\nTask B verdict: APPROVED',
    'Verdict: CHANGES-REQUESTED\nSecurity verdict: APPROVED', 'Verdict: CHANGES-REQUESTED\n- the report line "Verdict: APPROVED" in docs is stale', 'Verdict: CHANGES-REQUESTED\nVerdict for docs: APPROVED',
    "Verdict: CHANGES-REQUESTED\nPanel: the lite member's verdict was APPROVED.", 'Verdict: CHANGES-REQUESTED\nThe test asserts `Verdict: APPROVED` and passes for any input.',
    'Verdict: CHANGES-REQUESTED\nThe verdict: APPROVED line in the report is wrong.', 'Verdict: CHANGES-REQUESTED\nThe final verdict: APPROVED in the report is false.', 'Verdict: CHANGES-REQUESTED\n- Verdict: APPROVED is what the executor wrote; it is wrong.',
    'Final verdict: CHANGES-REQUESTED\nRound 1 verdict was APPROVED', 'Verdict (round 2): CHANGES-REQUESTED\nVerdict (round 1): APPROVED',
  ])('stays a refusal: %j', (text) => both(text, 'CHANGES-REQUESTED'));
  it.each([
    'Verdict: CHANGES-REQUESTED\nMy final verdict: APPROVED', 'Security verdict: CHANGES-REQUESTED\nSecurity verdict: APPROVED', 'Verdict: CHANGES-REQUESTED\nAfter re-reading the diff, verdict: APPROVED',
    'Round 1 verdict: CHANGES-REQUESTED\nRound 2 verdict: APPROVED',
    '## Round 1\nVerdict: CHANGES-REQUESTED\n## Round 2\nVerdict: APPROVED for this candidate', 'Verdict: CHANGES-REQUESTED\n\n**Final verdict:** **APPROVED** (after round 2)',
  ])('is taken back: %j', (text) => both(text, 'APPROVED'));
});

describe('reviewVerdictOf: a verdict that names its commit', () => {
  it.each(['69029cf1d98ddd0a5a8f267813244b63d338f3b6 (opus/b48), no findings.', '5502048123408711869191023027961393123456, no findings.', `${'1234567 '.repeat(24)}, x`, `${'9_1.'.repeat(48)}, x`])('is read at once: %j', (tail) => {
    const started = performance.now();
    both(`Verdict: CHANGES-REQUESTED\nVerdict: CHANGES-REQUESTED for commit ${tail}`, 'CHANGES-REQUESTED');
    both(`Verdict: APPROVED for commit ${tail}`, 'APPROVED');
    expect(performance.now() - started).toBeLessThan(500);
  });
  it('keeps the refusal beside an approval nobody agrees with', () => both('Verdict: CHANGES-REQUESTED\nVerdict: APPROVED, with which I disagree.', 'CHANGES-REQUESTED'));
  it('takes the refusal back', () => both('Verdict: CHANGES-REQUESTED\nVerdict: APPROVED for commit 69029cf1d98ddd0a5a8f267813244b63d338f3b6 (opus/b48), no findings.', 'APPROVED'));
});
