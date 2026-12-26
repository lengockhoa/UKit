// @test-size large — honest resource profile: real subprocess drives beyond the 2-boundary-spawn integration bound; the shared real measured drive (real repo-tree copy, real buildCodeIndex, real native-op subprocess samples) is the audited closure substance — nothing here is removable setup.
// Lane M (batch 33, measured-comparison lane) — per-row closure cases for the family 018 ACCEPTED
// rows (V5-01/04/05/09/10 of 20; the other 15 are honest keep-partial after the independent audit —
// their ledger gaps name the unshipped comparator harness or a workstream-specific fast path the
// impact-op drive does not measure, see the lane map bases). One literal it() per accepted row over
// the FULL closure bar: the committed batch evidence
// docs/release/evidence/v5-batch33-closures.json carries a record for the row's item whose textSha
// equals the row's ledger textSha, lane is measured-comparison with outcome accepted and a non-empty
// audit basis, the cited ref resolves to a tracked repo path and cites THIS row's own case title
// byte-exactly, the record names the family driving test, and the record carries the real measured
// comparison content (warm samples, totals, decision, verifier checks) of the shared real drive
// (m-measured-helpers.mjs measuredDrive — the real buildCodeIndex workload generated in-test, both
// impact engines, a real verify-release PASS run for the verification clause). The assertions live
// in the shared closeRow; the per-row it() pins the row's identity so a dropped row or drifted
// sentence can never pass silently.
//
// RED by design until apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only
// allowed failure is the helpers' missing-evidence error. The family driving tests stay green.
import { afterEach, beforeEach, describe, it } from 'vitest';
import { resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { HOST_BINARY, closeRow, measuredComparisonContent } from './m-measured-helpers.mjs';

const d018 = HOST_BINARY ? describe : describe.skip;

beforeEach(() => { resetNativeBackendCache(); });
afterEach(() => { resetNativeBackendCache(); });

d018('b33 measured lane — per-row closure bar (family 018, 5 accepted rows)', () => {
  it('[V5-01:018] closure bar met: committed proof record exists with the ledger textSha, the recorded measured comparison content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-01', '018', await measuredComparisonContent());
  }, 120_000);
  it('[V5-04:018] closure bar met: committed proof record exists with the ledger textSha, the recorded measured comparison content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-04', '018', await measuredComparisonContent());
  }, 120_000);
  it('[V5-05:018] closure bar met: committed proof record exists with the ledger textSha, the recorded measured comparison content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-05', '018', await measuredComparisonContent());
  }, 120_000);
  it('[V5-09:018] closure bar met: committed proof record exists with the ledger textSha, the recorded measured comparison content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-09', '018', await measuredComparisonContent());
  }, 120_000);
  it('[V5-10:018] closure bar met: committed proof record exists with the ledger textSha, the recorded measured comparison content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-10', '018', await measuredComparisonContent());
  }, 120_000);
});
