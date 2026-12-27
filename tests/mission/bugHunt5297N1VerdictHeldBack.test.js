// The reviewer verdict gates publishing: the last labelled verdict decides, and doubt is never an approval.
import { describe, expect, it } from 'vitest';
import { reviewVerdictOf } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const both = (text, want) => {
  for (const t of [text, text.normalize('NFD')]) expect(reviewVerdictOf(t), t).toBe(want);
};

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
