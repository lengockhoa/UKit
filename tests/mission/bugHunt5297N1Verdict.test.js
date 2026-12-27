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
