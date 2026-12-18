// @test-size small
// Lane M (batch 33, measured-comparison lane) — per-row closure cases 21-35 of 37 (family 028 accepted rows; V5-11:028 and V5-17:028 are honest keep-partial). One literal it() per
// accepted row over the FULL closure bar: the committed batch evidence
// docs/release/evidence/v5-batch33-closures.json carries a record for the row's item whose textSha
// equals the row's ledger textSha, lane is measured-comparison with outcome accepted and a non-empty
// audit basis, the cited ref resolves to a tracked repo path, and that ref cites the family's
// committed driving test tests/trace/b33/m-measured-records.test.js with an it() title that really
// exists there (the batch evidence doc itself is the cited closure evidence). The assertions live in
// the shared m-measured-helpers.mjs closeRow; the per-row it() pins the row's identity so a dropped
// row or drifted sentence can never pass silently.
//
// RED by design until apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only
// allowed failure is the helpers' missing-evidence error. The family driving tests stay green.
import { describe, it } from 'vitest';
import { closeRow } from './m-measured-helpers.mjs';

describe('b33 measured lane — per-row closure bar (family 028, 15 accepted rows)', () => {
  it('[V5-01:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-01', '028');
  });
  it('[V5-03:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-03', '028');
  });
  it('[V5-05:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-05', '028');
  });
  it('[V5-06:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-06', '028');
  });
  it('[V5-07:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-07', '028');
  });
  it('[V5-08:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-08', '028');
  });
  it('[V5-09:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-09', '028');
  });
  it('[V5-10:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-10', '028');
  });
  it('[V5-12:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-12', '028');
  });
  it('[V5-13:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-13', '028');
  });
  it('[V5-14:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-14', '028');
  });
  it('[V5-15:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-15', '028');
  });
  it('[V5-16:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-16', '028');
  });
  it('[V5-18:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-18', '028');
  });
  it('[V5-19:028] closure bar met: committed proof record exists with the ledger textSha, every cited ref resolves, and the batch-33 driving test + closure evidence are cited', () => {
    closeRow('V5-19', '028');
  });
});
