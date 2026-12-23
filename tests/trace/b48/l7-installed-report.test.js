// @test-size large
// V5-10 the final report of a task against its record: this tree is packed, installed into an isolated prefix/HOME, and the same
// reports are checked by its `ukit mission reply-check --owner-report`. The record compares it with the published 5.2.83
// (scripts/e2e/v5-report-installed.mjs --base @ngockhoale/ukit@5.2.83 --cand <tgz>). Plan: 6 cases, one heavy fixture, removed in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { sibling } from '../../../scripts/e2e/v5-stop-journey-installed.mjs';
import { driveReport, driveVariations, REPORTS } from '../../../scripts/e2e/v5-report-installed.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-report.json'), 'utf8')); const { base, cand } = rec.versions;
const expected = Object.fromEntries(Object.entries(REPORTS).map(([id, r]) => [id, r.expect])); const codes = (rows) => Object.fromEntries(Object.entries(rows.reports).map(([id, r]) => [id, r.codes]));
let work; let now; let vary;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-rep-')); const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  const inst = installSpec({ spec: path.join(work, meta.filename), work }); now = driveReport(sibling(inst, 'report-task')).rows; vary = driveVariations(sibling(inst, 'other-owner'));
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

describe('owner report against the task record, installed', () => {
  it('V5-10:201 each report gets the answer written down for it, on the published release, in the record and on this package', () => {
    expect(rec).toMatchObject({ mode: 'replay', expected }); expect(base.version).toBe('5.2.83');
    for (const rows of [base.rows, cand.rows, now]) {
      expect(codes(rows)).toEqual(expected); expect(rows.ledger).toEqual({ exit: 1, verdict: 'not-closable', open: ['R-2', 'R-3'] });
      for (const [id, r] of Object.entries(rows.reports)) expect(r.exit, id).toBe(expected[id].length ? 1 : 0);
    }
    expect(now.reports.count.out).toContain('report 3/3, ledger 1/3'); expect(now.reports.hidden.out).toContain('2 item(s) must stay under Cần làm thêm');
    expect(now.closed).toEqual({ exit: 0, verdict: 'closable', open: [] }); expect(now.final).toMatchObject({ exit: 0, codes: [] });
  });

  it('V5-10:219 the kept result answers a second audit without running its check again; a changed file ends the reuse and a real run restores it', () => {
    expect(now.proved).toBe(0); expect(now.again).toEqual(now.reports.honest); expect(now.effects.checksRunAgain).toBe(0);
    expect(now.drifted).toMatchObject({ exit: 1, codes: ['count-mismatch'], ledger: { open: expect.arrayContaining(['R-1']) } }); expect(now.drifted.out).toContain('report 1/3, ledger 0/3');
    expect([now.reproved, now.recovered.exit]).toEqual([0, 0]); expect(now.checksAtEnd - now.checksBeforeEnd).toBe(1); // one run proves every requirement
  });

  it('V5-10:412 the time of an audit was taken in turns on the same task, and no gain is claimed', () => {
    const { samples, rounds, medianMs, order } = rec.cost; expect([rounds, order, samples.length]).toEqual([5, 'alternating', 10]);
    expect(samples.map((s) => s.arm)).toEqual(['base', 'cand', 'cand', 'base', 'base', 'cand', 'cand', 'base', 'base', 'cand']);
    const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
    for (const arm of ['base', 'cand']) for (const k of ['first', 'again', 'final']) expect(medianMs[arm][k], `${arm}.${k}`).toBe(median(samples.filter((s) => s.arm === arm).map((s) => s[k])));
    expect(JSON.stringify(rec)).not.toMatch(/faster|speedup|nhanh hơn/i); for (const s of samples) expect(s.load).toBeGreaterThan(0);
  });

  it('V5-10:416 an audit writes nothing to the record, leaves the owner settings alone and lifts no STOP; another project knows nothing of the task', () => {
    expect(now.effects).toEqual({ checksRunAgain: 0, recordChanged: false, settingsChanged: false });
    expect(now.stopped.close).toBe(true); expect(now.otherSession).toMatchObject({ exit: 1, codes: ['count-mismatch'] }); // sessions of one project share one record
    expect(now.ledgerAfterOther).toMatchObject({ verdict: 'not-closable', open: expect.arrayContaining(['R-2', 'R-3']) });
    expect(vary.noTask.honest.out).toContain('has no task record');
  });

  it('V5-10:419 an owner who reads English gets the same audit on an English report', () => {
    expect(vary.english.honest).toMatchObject({ exit: 0, codes: [] }); expect(vary.english.hidden).toMatchObject({ exit: 1, codes: ['open-items-hidden'] }); expect(vary.english.count).toMatchObject({ exit: 1, codes: ['count-mismatch'] });
    expect(now.reports.english.codes).toEqual(['missing-section', 'open-items-hidden', 'wrong-language']); // the same text where the owner reads Vietnamese
  });

  it('V5-10:420 a case that does not apply is named with its condition: no task record, no release made', () => {
    // without a record the counts cannot be judged: 5.2.83 called that "consistent with ... ledger", the candidate says it was not checked
    expect(base.variations.noTask.honest).toMatchObject({ exit: 0, out: expect.stringContaining('consistent with delivery language, ledger') });
    for (const v of [cand.variations, vary]) { expect(v.noTask.honest).toMatchObject({ exit: 0, out: expect.stringContaining('this session has no task record, so its counts and open items were NOT checked') }); expect(v.noTask.release.codes).toEqual(['unobserved-release-claim']); }
    expect(now.finalNoRelease).toMatchObject({ exit: 0, codes: [] }); expect(now.finalRelease.codes).toEqual(['unobserved-release-claim']);
  });
});
