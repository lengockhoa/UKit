// @test-size small
// Lane P (batch 33, process-step proof records) — per-row closure cases 1-24 of the rescoped lane:
// one literal it() per ACCEPTED row over the FULL closure bar (the committed batch-33 closure evidence
// docs/release/evidence/v5-batch33-closures.json, written by apply-b33, carries a record for the row's
// item whose lane is process-step and outcome is accepted AND whose item is provably in the accepted
// set of the evidence's process-step audit record, whose textSha equals the row's ledger textSha, whose
// cited refs resolve to tracked repo paths including the family driving test BY ITS EXACT TITLE
// (clauses 1-4), and whose basis is the row's pinned per-workstream record — for 037 the dated
// first-seam record, for 036 the routed-playbook mapping record (clause 5)). Rows the lane proposes to
// KEEP PARTIAL (audit round 1 rejections whose full gap the family drive cannot close) get NO closure
// it() — they are guarded below to stay not-done. The assertions live in the shared
// p-process-steps-helpers.mjs closeRow; the per-row it() pins the row's identity so a dropped row or
// drifted sentence can never pass silently. These cases stay RED on the missing-file error path until
// apply-b33 commits the evidence — expected before apply; never loosened to hit a count.
// Companion family driving tests: p-process-steps-records.test.js.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { closeRow, ledgerRefs, ledgerRow, KEEP_PARTIAL_ROWS } from './p-process-steps-helpers.mjs';

describe('b33 process-step lane — per-row closure bar (rows a)', () => {
  it('[V5-01:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-01', '036');
  });
  it('[V5-03:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-03', '036');
  });
  it('[V5-04:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-04', '036');
  });
  it('[V5-05:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-05', '036');
  });
  it('[V5-06:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-06', '036');
  });
  it('[V5-08:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-08', '036');
  });
  it('[V5-09:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-09', '036');
  });
  it('[V5-10:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-10', '036');
  });
  it('[V5-12:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-12', '036');
  });
  it('[V5-14:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-14', '036');
  });
  it('[V5-15:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-15', '036');
  });
  it('[V5-16:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-16', '036');
  });
  it('[V5-17:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-17', '036');
  });
  it('[V5-18:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-18', '036');
  });
  it('[V5-19:036] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-19', '036');
  });
  it('[V5-01:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-01', '037');
  });
  it('[V5-03:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-03', '037');
  });
  it('[V5-04:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-04', '037');
  });
  it('[V5-05:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-05', '037');
  });
  it('[V5-06:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-06', '037');
  });
  it('[V5-07:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-07', '037');
  });
  it('[V5-08:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-08', '037');
  });
  it('[V5-09:037] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-09', '037');
  });
  it('keep-partial guard: the rows this lane keeps partial are never closed on its own work, only on a later test that is there', () => {
    expect(KEEP_PARTIAL_ROWS.length, 'the keep-partial set is explicit').toBeGreaterThan(0);
    for (const item of KEEP_PARTIAL_ROWS) {
      const [ws, id] = item.split(':');
      const row = ledgerRow(ws, id);
      if (row.status === 'done') {
        const tests = row.evidence.map((k) => ledgerRefs(ws)[k]).filter((r) => r.startsWith('test:')).map((r) => r.slice(5).split('#')[0]);
        expect(tests.length, item + ': closed by a later test').toBeGreaterThan(0);
        for (const f of tests) { expect(f, item + ': not closed on the work of this lane').not.toContain('tests/trace/b33/'); expect(fs.existsSync(f), f).toBe(true); }
      }
      expect(row.textSha, item + ': the keep-partial row keeps its sentence identity').toBeTruthy();
    }
  });
});
