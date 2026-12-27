// The reviewer verdict gates publishing: the last labelled verdict decides, and doubt is never an approval.
import { describe, expect, it } from 'vitest';
import { reviewVerdictOf } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const both = (text, want) => {
  for (const t of [text, text.normalize('NFD')]) expect(reviewVerdictOf(t), t).toBe(want);
};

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
