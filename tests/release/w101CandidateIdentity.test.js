// @test-size medium
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { fixture, evidence, guard, decisionOf, cleanup } from './w101ReleaseHarness.js';

afterEach(cleanup);

describe('candidate identity covers the exact package contents', () => {
  // V5-11 #342
  it('V5-11 #342 the fingerprint is stable for unchanged bytes and changes when one byte of a file changes', () => {
    const root = fixture();
    const a = candidateFingerprint(root);
    expect(candidateFingerprint(root)).toBe(a);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'originaL\n');
    expect(candidateFingerprint(root)).not.toBe(a);
  });

  // V5-11 #342
  it('V5-11 #342 adding an untracked file or deleting a tracked file changes the identity', () => {
    const root = fixture();
    const a = candidateFingerprint(root);
    fs.writeFileSync(path.join(root, 'extra.js'), 'x');
    const b = candidateFingerprint(root);
    expect(b).not.toBe(a);
    fs.rmSync(path.join(root, 'src/a.js'));
    expect(candidateFingerprint(root)).not.toBe(b);
  });

  // V5-11 #342
  it('V5-11 #342 a file mode change alone changes the identity', () => {
    const root = fixture();
    const a = candidateFingerprint(root);
    fs.chmodSync(path.join(root, 'src/a.js'), 0o755);
    expect(candidateFingerprint(root)).not.toBe(a);
  });

  // V5-11 #342
  it('V5-11 #342 runtime receipts under .ukit/storage are outputs and do not alter the identity', () => {
    const root = fixture();
    const a = candidateFingerprint(root);
    fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/receipt.json'), '{}');
    expect(candidateFingerprint(root)).toBe(a);
  });

  // V5-11 #342
  it('V5-11 #342 a receipt for another package version is refused as a candidate identity mismatch', () => {
    const root = fixture();
    const built = evidence(root, { receiptVersion: '9.9.9' });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("receipt targets version '9.9.9'");
    expect(r.out).toContain('candidate identity mismatch');
  });
});

describe('required review and release verification apply to the exact final candidate', () => {
  // V5-11 #467
  it('V5-11 #467 evidence for the exact candidate passes and the decision records that candidate with both gates', () => {
    const root = fixture();
    const built = evidence(root);
    const r = guard(root, built.args);
    expect(r.status, r.out).toBe(0);
    const d = decisionOf(built);
    expect(d.candidate).toBe(built.fp);
    expect(d.verified).toMatchObject({ result: 'passed', exitCode: 0, candidate: built.fp });
    expect(d.review).toMatchObject({ verdict: 'APPROVED' });
  });

  // V5-11 #467
  it('V5-11 #467 editing one file after review and verification invalidates both and blocks the publish', () => {
    const root = fixture();
    const built = evidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed after review\n');
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('candidate drift');
  });

  // V5-11 #467
  it('V5-11 #467 a verification run that did not pass blocks the publish even with an approved review', () => {
    const root = fixture();
    const built = evidence(root, { resultMutate: (res) => { res.result = 'failed'; res.exitCode = 1; } });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("not 'passed'");
  });

  // V5-11 #467
  it('V5-11 #467 a verification phase terminated by signal instead of native exit 0 blocks the publish', () => {
    const root = fixture();
    const built = evidence(root, { resultMutate: (res) => { res.phases[0].signal = 'SIGKILL'; res.phases[0].terminationReason = 'deadline'; } });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('did not end in native exit 0');
  });

  // V5-11 #467
  it('V5-11 #467 a verification run with fewer phases than the official step list is refused', () => {
    const root = fixture();
    const built = evidence(root, { resultMutate: (res) => { res.phases.pop(); } });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('phase evidence incomplete');
  });

  // V5-11 #467
  it('V5-11 #467 a verdict other than exactly APPROVED blocks the publish', () => {
    const root = fixture();
    const built = evidence(root, { verdict: 'CHANGES-REQUESTED' });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('must be exactly APPROVED');
  });

  // V5-11 #467
  it('V5-11 #467 a self-review by the executor model is not an independent review and is refused', () => {
    const root = fixture();
    const built = evidence(root, { reviewer: { model: 'same-model', executorModel: 'same-model' } });
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('must differ from executorModel');
  });

  // V5-11 #467
  it('V5-11 #467 missing review receipt blocks the publish', () => {
    const root = fixture();
    const built = evidence(root);
    fs.rmSync(built.args[3]);
    const r = guard(root, built.args);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('review receipt not found');
  });
});
