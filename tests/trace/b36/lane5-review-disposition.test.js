// @test-size small — honest resource profile: pure in-process asserts against the real sol-review
// runtime gate over three throwaway state files; no spawns, no network.
// Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  isSolTaskOpen,
  planApprovedFor,
  solObligations,
  solStateFile,
  validateVerdict,
} from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { expectRowIdentity, kill, makeTmpTracker, sentenceOf } from './lane5-helpers.mjs';

const tracker = makeTmpTracker();
afterAll(() => tracker.teardown());

const SCHEMA = 'ukit-sol-review/1';
const CURRENT = 'b'.repeat(64); // the candidate fingerprint the disposition is evaluated against
const REVIEWED = 'a'.repeat(64); // the fingerprint the refused task's review actually ran on

// One real state file per disposition (the layout readSolState/activeFor read back).
const finding = {
  id: 'R-121abc', status: 'OPEN', severity: 'major', blocking: true,
  rootCause: 'the export path drops the toolbar binding', issue: 'the export path drops the toolbar binding on empty rows',
  evidence: 'src/export.js line 40 never rebinds after the steering edit', verify: 'run the export suite on the current candidate',
  raisedOn: null, round: 1, history: [], counter: null,
};
const writeState = (name, task) => {
  const root = tracker.tmp(`ukit-b36-l5-121-${name}-`);
  const file = solStateFile(root, 'l5121');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ schema: SCHEMA, sessionId: 'l5121', activeTaskId: 'T-121', tasks: { 'T-121': task } }, null, 2)}\n`);
  return { root, file };
};
const openTask = { // final NOT approved: CẦN SỬA on an older candidate + a live blocking finding
  plan: { verdict: 'ĐỒNG Ý', version: 1 },
  final: { verdict: 'CẦN SỬA', fingerprint: REVIEWED, version: 1 },
  review: { final: { rounds: 1, roundsSinceApproval: 1, everApproved: false, outcome: 'CHANGES_REQUESTED', findings: [finding] } },
  jobs: [],
};
const approvedTask = { // final approved on the CURRENT candidate: no owed approval
  plan: { verdict: 'ĐỒNG Ý', version: 1 },
  final: { verdict: 'ĐẠT', fingerprint: CURRENT, version: 1 },
  review: { final: { rounds: 1, roundsSinceApproval: 0, everApproved: true, outcome: 'APPROVED', findings: [finding] } },
  jobs: [],
};
const unapprovedPlanTask = { plan: { verdict: 'PHẢN BIỆN', version: 1 }, jobs: [] };

describe('b36 lane 5 — review disposition (V5-10:121)', () => {
  it('[V5-10:121] "[Implement Review disposition] Establish the current implementation and expected effect of Sol and required independent review gates." — the real sol-review gate records a non-APPROVED verdict as an open disposition that still owes its approval and keeps its findings advisory, while the schema refuses verdicts the shipped gates never accept', { timeout: 10_000 }, async () => {
    expectRowIdentity('121');
    expect(expect.getState().currentTestName, 'V5-10:121 the it() title carries the exact master sentence').toContain(sentenceOf('121'));

    // THE REFUSED DISPOSITION: a CẦN SỬA final on an older candidate keeps the completion
    // obligation open (wouldMiss), lists its blocking finding as advisory knowledge, and the task
    // stays open — while `missing` stays empty because Sol is an advisor, never a gate.
    const refused = writeState('refused', openTask);
    expect(fs.existsSync(refused.file), 'V5-10:121 the fixture state lives at the real solStateFile path').toBe(true);
    const owed = solObligations(refused.root, 'l5121', 'T-121', { fingerprint: CURRENT });
    expect(owed.active, 'V5-10:121 the disposition reads the real active task').toBe(true);
    expect(owed.missing, 'V5-10:121 Sol never blocks an edit (missing stays empty — advisor, not gate)').toEqual([]);
    expect(owed.wouldMiss, 'V5-10:121 a non-APPROVED final verdict still owes its completion approval').toContain('sol-review-final-approval');
    expect(owed.advisory, 'V5-10:121 the blocking finding stays in the ledger as advisory knowledge').toHaveLength(1);
    expect(owed.counterPending, 'V5-10:121 the open finding is still pending a primary decision').toEqual(['R-121abc']);
    expect(isSolTaskOpen(openTask), 'V5-10:121 a CẦN SỬA final keeps the Sol task open').toBe(true);

    // THE APPROVED DISPOSITION: a ĐẠT bound to the CURRENT candidate owes nothing more — and the
    // gate closes only then.
    const approved = writeState('approved', approvedTask);
    const clear = solObligations(approved.root, 'l5121', 'T-121', { fingerprint: CURRENT });
    expect(clear.wouldMiss, 'V5-10:121 a ĐẠT on the current candidate satisfies the final gate').toEqual([]);
    expect(isSolTaskOpen(approvedTask), 'V5-10:121 a ĐẠT final closes the Sol task').toBe(false);
    expect(isSolTaskOpen({ ...openTask, cancelled: true }), 'V5-10:121 a cancelled Sol task is not kept open by its verdict').toBe(false);

    // PLAN PHASE: only ĐỒNG Ý is a plan approval; PHẢN BIỆN keeps the plan unapproved.
    const planOpen = writeState('plan-open', unapprovedPlanTask);
    expect(planApprovedFor(planOpen.root, 'l5121', 'T-121'), 'V5-10:121 a PHẢN BIỆN plan verdict is not a plan approval').toBe(false);
    expect(planApprovedFor(refused.root, 'l5121', 'T-121'), 'V5-10:121 a ĐỒNG Ý plan verdict is the plan approval').toBe(true);

    // THE VERDICT SCHEMA: every disposition the shipped gate records is a closed enum — a
    // non-APPROVED verdict is a legal recorded disposition, but verdicts outside it are refused.
    const legal = (verdict, phase) => ({ verdict, grounds: ['evidence-based ground'], findings: [] });
    expect(validateVerdict('plan', legal('PHẢN BIỆN')), 'V5-10:121 PHẢN BIỆN is a legal recorded plan disposition').toBe(true);
    expect(validateVerdict('final', legal('CẦN SỬA')), 'V5-10:121 CẦN SỬA is a legal recorded final disposition').toBe(true);
    expect(validateVerdict('plan', legal('ĐẠT')), 'V5-10:121 the final-only verdict is refused in the plan phase').toBe(false);
    expect(validateVerdict('final', legal('APPROVED')), 'V5-10:121 an English verdict outside the shipped enum is refused').toBe(false);
    expect(validateVerdict('plan', { ...legal('ĐỒNG Ý'), grounds: 'not-an-array' }), 'V5-10:121 grounds must be an evidence array').toBe(false);

    // MUTATION KILL: a fingerprint-ignoring gate would accept any ĐẠT — the real gate refuses a
    // ĐẠT bound to a DIFFERENT candidate (the review is only current proof on its own candidate).
    kill('the final gate compares the reviewed fingerprint with the current candidate', () => {
      const stale = { ...approvedTask, final: { verdict: 'ĐẠT', fingerprint: 'c'.repeat(64) } };
      const staleRoot = writeState('stale-fp', stale);
      const res = solObligations(staleRoot.root, 'l5121', 'T-121', { fingerprint: CURRENT });
      expect(res.wouldMiss, 'V5-10:121 (kill) a stale-fingerprint ĐẠT must NOT satisfy the final gate').toEqual([]);
    });
  });
});
