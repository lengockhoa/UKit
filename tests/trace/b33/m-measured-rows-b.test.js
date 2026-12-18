// @test-size small
// Lane M (batch 33, measured-comparison lane) — per-row closure cases for the family 028 ACCEPTED
// rows (13 of 17). The nine CAPTURE_VERIFIER-tied rows (V5-01/03/05/06/10/14/15/18/19) were restored
// here after the round-3 audit ACCEPTED the serial-capture determinism fix on the current fixed
// state (UKIT_VERIFY_CONCURRENCY=1, natively honored by the shipped verifier; the recorded capture
// content proven BYTE-IDENTICAL across 3 fresh capture drives, with the contrast teeth intact — the
// newly-failing verifier run still breaks proof parity and is named): the auditor ruled them
// accept-eligible with «no remaining gap beyond the mechanical restore pass». Keep-partial
// V5-11/12/13/17 stay honest-partial (their ledger gaps name failure classes the captures do not
// represent: the ukit-update upgrade graph, the delegated-task timing baseline, the lean-pass
// entry-point resolution, the pre-change memory baseline; see the lane map bases). One literal it()
// per accepted row over the FULL closure bar: the committed batch evidence
// docs/release/evidence/v5-batch33-closures.json carries a record for the row's item whose textSha
// equals the row's ledger textSha, lane is measured-comparison with outcome accepted and a non-empty
// audit basis, the cited ref resolves to a tracked repo path and cites THIS row's own case title
// byte-exactly, the record names the family driving test, and the record carries the real capture
// content (class, entry, env, result) of the row's capture class run by the shared real captures
// (m-measured-helpers.mjs — verifier, advisor, recovery, dispatch, all through supported entry
// points). The assertions live in the shared closeRow; the per-row it() pins the row's identity so a
// dropped row or drifted sentence can never pass silently.
//
// RED by design until apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only
// allowed failure is the helpers' missing-evidence error. The family driving tests stay green.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import { CAPTURE_028, closeRow, captureContent } from './m-measured-helpers.mjs';

const cls = (w) => CAPTURE_028[w][0];

afterEach(cleanRoots);

describe('b33 measured lane — per-row closure bar (family 028, 13 accepted rows)', () => {
  it('[V5-01:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-01', '028', await captureContent(cls('V5-01')));
  });
  it('[V5-03:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-03', '028', await captureContent(cls('V5-03')));
  });
  it('[V5-05:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-05', '028', await captureContent(cls('V5-05')));
  });
  it('[V5-06:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-06', '028', await captureContent(cls('V5-06')));
  });
  it('[V5-07:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-07', '028', await captureContent(cls('V5-07')));
  });
  it('[V5-08:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-08', '028', await captureContent(cls('V5-08')));
  });
  it('[V5-09:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-09', '028', await captureContent(cls('V5-09')));
  });
  it('[V5-10:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-10', '028', await captureContent(cls('V5-10')));
  });
  it('[V5-14:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-14', '028', await captureContent(cls('V5-14')));
  });
  it('[V5-15:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-15', '028', await captureContent(cls('V5-15')));
  });
  it('[V5-16:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-16', '028', await captureContent(cls('V5-16')));
  });
  it('[V5-18:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-18', '028', await captureContent(cls('V5-18')));
  });
  it('[V5-19:028] closure bar met: committed proof record exists with the ledger textSha, the recorded capture content, and the batch-33 driving test + closure evidence are cited', async () => {
    closeRow('V5-19', '028', await captureContent(cls('V5-19')));
  });
});
