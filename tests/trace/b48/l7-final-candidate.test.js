// @test-size small
// The final check of the released V5 version: which entry points ran on which commit, what the independent review covered, and that the
// check, the review, the package and the delivery record are about the same bytes. Records only; no network.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { checkRecord } from '../../../scripts/release/final-candidate.mjs';

const read = (f) => fs.readFileSync(`docs/release/evidence/${f}`, 'utf8');
const d = JSON.parse(read('v5-workstream-delivery.json')); const n = `v${d.version.replaceAll('.', '')}`;
const c = JSON.parse(read(`${n}-final-check.json`)); const p = JSON.parse(read(`${n}-provenance.json`)); const review = read(`${n}-review.md`);

describe('the final check of the released version', () => {
  it('V5-07:224 check, review, package and publication are about one commit and one set of bytes', () => {
    expect(checkRecord(c)).toEqual([]);
    expect(new Set([c.commit, p.source.commit, p.source.verified.gitHead, p.decision.gitHead, d.commit]).size).toBe(1);
    expect(new Set([c.candidate, c.receipt.candidate, p.source.verified.candidate, p.decision.candidate, d.verified.candidate]).size).toBe(1);
    expect(createHash('sha256').update(review.trim()).digest('hex') === c.receipt.evidence.transcriptSha256 || createHash('sha256').update(review).digest('hex') === c.receipt.evidence.transcriptSha256).toBe(true);
    expect(review).toContain(c.commit); expect(p.packed.different).toEqual([]); expect(p.registry.integrity).toBe(p.packed.integrity);
    if (spawnSync('git', ['cat-file', '-e', `v${d.version}^{commit}`], { timeout: 30_000 }).status === 0) expect(execFileSync('git', ['rev-parse', `v${d.version}^{commit}`], { encoding: 'utf8', timeout: 30_000 }).trim()).toBe(c.commit);
  });

  it('V5-07:485 V5-08:485 V5-11:485 V5-13:485 V5-18:485 V5-19:485 tests, review and package conditions held, and the tests of each part ran in that check', () => {
    const labels = c.phases.map((x) => x.label).join('\n');
    for (const want of ['Test design audit', 'Dead-code check', 'Skill audit', 'Consistency suite', 'Artifact smoke', 'Doc contracts', 'Core test suite', 'Local package dry-run']) expect(labels).toContain(want);
    for (const ws of ['V5-07', 'V5-08', 'V5-11', 'V5-13', 'V5-18', 'V5-19']) { expect(d.workstreams[ws].tests.executed.length, ws).toBeGreaterThan(10); expect(d.workstreams[ws].different, ws).toEqual([]); }
    expect([c.receipt.verdict, c.receipt.findings.required]).toEqual(['APPROVED', []]); expect(c.receipt.reviewer.model).not.toBe(c.receipt.reviewer.executorModel);
    for (const arm of ['noReview', 'rejected', 'otherCandidate']) expect(p.gate[arm].exit, arm).toBe(1);
    expect(p.gate.approved.exit).toBe(0);
  });
});
