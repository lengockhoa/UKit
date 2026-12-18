// @test-size small
// Lane M (batch 33, measured-comparison lane) — per-row closure cases for the family 028 ACCEPTED
// rows (4 of 17: V5-07/08/09/16). The nine CAPTURE_VERIFIER-tied rows (V5-01/03/05/06/10/14/15/18/19)
// are REJECTED per the round-2 audit verdict (substance passes, but the recorded content was
// non-deterministic; the verifier capture itself still runs in the family driving test with its
// determinism assertions — no row closes on it until the round-3 audit accepts it) and keep-partial
// V5-11/12/13/17 stay honest-partial (their ledger gaps name failure classes the four captures do
// not represent: the ukit-update upgrade graph, the delegated-task timing baseline, the lean-pass
// entry-point resolution, the pre-change memory baseline; see the lane map bases). One literal it()
// per accepted row over the FULL closure bar: the committed batch evidence
// docs/release/evidence/v5-batch33-closures.json carries a record for the row's item whose textSha
// equals the row's ledger textSha, lane is measured-comparison with outcome accepted and a non-empty
// audit basis, the cited ref resolves to a tracked repo path and cites THIS row's own case title
// byte-exactly, the record names the family driving test, and the record carries the real capture
// content (class, entry, env, result) of the row's capture class run by the shared real captures
// (m-measured-helpers.mjs — verifier, advisor, recovery, dispatch, all through supported entry
// points). The
// assertions live in the shared closeRow; the per-row it() pins the row's identity so a dropped row
// or drifted sentence can never pass silently.
//
// RED by design until apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only
// allowed failure is the helpers' missing-evidence error. The family driving tests stay green.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { CAPTURE_028, closeRow, captureContent } from './m-measured-helpers.mjs';

const cls = (w) => CAPTURE_028[w][0];

afterEach(cleanRoots);

describe('b33 measured lane — per-row closure bar (family 028, 4 accepted rows)', () => {
  it('[V5-07:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-07', '028', await captureContent(cls('V5-07')));
  });
  it('[V5-08:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-08', '028', await captureContent(cls('V5-08')));
  });
  it('[V5-09:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-09', '028', await captureContent(cls('V5-09')));
  });
  it('[V5-16:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-16', '028', await captureContent(cls('V5-16')));
  });
});
