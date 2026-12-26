// @test-size medium
// The last rows of every V5 workstream, read from the records of the released version: the passed check of the exact commit, the
// publication the guard allowed, the copy on npm, its installed users, and the ledger itself. No network.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { checkRecord } from '../../../scripts/release/final-candidate.mjs';

const read = (f) => fs.readFileSync(`docs/release/evidence/${f}`, 'utf8'); const json = (f) => JSON.parse(read(f));
const d = json('v5-workstream-delivery.json'); const n = `v${d.version.replaceAll('.', '')}`;
const c = json(`${n}-final-check.json`); const p = json(`${n}-provenance.json`); const g = json(`release-guard-records/publish-${d.version}.json`);
const res = json(`${n}-verify-resources.json`); const platforms = json(`${n}-registry-platforms.json`); const pub = json(`${n}-uve-published.json`);
/** A file as it was in the released commit: later work may replace it here. */
const shipped = (f) => execFileSync('git', ['show', `${d.commit}:${f}`], { encoding: 'utf8', maxBuffer: 1e8 });
const WS = Object.keys(d.workstreams);
const ledger = (ws) => JSON.parse(fs.readFileSync(`docs/release/v5-trace/${ws}.json`, 'utf8')).requirements;
/** Rows of a workstream that are neither proven nor ruled out; its own closing row is judged by exactly this list. */
export const openRows = (rows) => rows.filter((r) => !['done', 'na'].includes(r.status) && r.id !== '481').map((r) => r.id);

describe('the final state of the released version', () => {
  it('V5-11:143 V5-11:222 V5-13:225 the final verification ran every phase on the integrated commit and passed, and the review of those bytes approved', () => {
    expect(checkRecord(c)).toEqual([]); expect(c.phases.length).toBeGreaterThanOrEqual(15); expect([c.commit, c.version]).toEqual([d.commit, d.version]);
    expect([p.source.commit, p.source.verified.candidate, p.source.onOrigin]).toEqual([c.commit, c.candidate, c.commit]); expect(c.receipt.findings.required).toEqual([]);
  });

  it('V5-11:002 V5-11:167 the version went out through npm publish after the guard had both proofs, and users update and install it', () => {
    expect([g.version, g.dryRun, g.effect, g.channel]).toEqual([d.version, false, 'npm publish', 'latest']); expect(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts.prepublishOnly).toMatch(/publish-guard/);
    expect([g.candidate, g.verified.candidate, g.source.gitHead]).toEqual([c.candidate, c.candidate, c.commit]); expect([g.verified.result, g.review.verdict]).toEqual(['passed', 'APPROVED']);
    expect(Date.parse(g.verified.finishedAt)).toBeLessThan(Date.parse(g.decidedAt)); expect(Date.parse(g.review.reviewedAt)).toBeLessThan(Date.parse(g.decidedAt)); expect(Date.parse(g.decidedAt)).toBeLessThan(Date.parse(p.registry.publishedAt));
    expect([p.registry.version, p.registry.latest, p.registry.publishedTimes, p.registry.integrity]).toEqual([d.version, d.version, 1, p.packed.integrity]);
    for (const k of ['simple', 'spaced']) { expect(p.consumers[k].ok, k).toBe(true); expect(p.consumers[k].from, k).not.toBe(d.version); }
    expect(p.consumers.fresh.ok).toBe(true); expect(p.postPublish.join('\n')).toContain('All release checks passed.');
  });

  it('V5-13:202 UVE-P2:L562 the time of the whole verification and of the release is known, and so is what its callers saw', () => {
    const minutes = (a, b) => (Date.parse(b) - Date.parse(a)) / 60_000;
    expect(minutes(c.startedAt, c.finishedAt)).toBeGreaterThan(1); expect(Math.abs(minutes(c.startedAt, c.finishedAt) - p.source.verified.minutes)).toBeLessThan(1);
    expect(Math.abs(res.wallMs / 60_000 - p.source.verified.minutes)).toBeLessThan(1.5); expect([res.exit, res.commit]).toEqual([0, c.commit]);
    expect(minutes(c.startedAt, p.registry.publishedAt)).toBeGreaterThan(minutes(c.startedAt, c.finishedAt));
    expect(g.verified.phases).toBe(c.phases.length); // the publish guard read exactly this run
    expect(p.gate.approved.says).toContain(`${c.phases.length} official native-exit phases`);
  });

  it('V5-13:421 V5-13:426 V5-13:427 V5-16:426 the delivered artifact is the verified one, file by file, and closed only after review, publication and parity', () => {
    expect([p.packed.different, p.packed.notInTag, p.registry.fileCount]).toEqual([[], [], p.packed.files]); expect(p.packed.downloaded).toBe(p.packed.integrity);
    for (const ws of ['V5-13', 'V5-16']) { expect(d.workstreams[ws].different, ws).toEqual([]); expect(d.workstreams[ws].tests.executed.length, ws).toBeGreaterThan(50); }
    const native = JSON.parse(shipped('prebuilds/manifest.json')).targets; expect(pub.native.sha256).toBe(native[pub.native.target].sha256);
    expect(p.postPublish.join('\n')).toMatch(/integrity\s+= match/); expect(c.phases.map((x) => x.label).join('\n')).toMatch(/Core test suite \(lane 5\/5\)/);
  });

  it('V5-16:458 failure, compatibility, platform, migration and consumer checks were all part of the delivery', () => {
    expect(Object.keys(platforms.machines)).toHaveLength(6);
    for (const [m, v] of Object.entries(platforms.machines)) for (const [k, r] of Object.entries(v.registry)) { expect([m, k, r.ok, r.failed, r.version]).toEqual([m, k, true, [], d.version]); }
    const ran = new Set(WS.flatMap((ws) => d.workstreams[ws].tests.executed));
    for (const f of ['tests/native/prebuildsInstall.test.js', 'tests/integration/packageArtifact.test.js', 'tests/trace/b48/l5-upgrade-inflight.test.js', 'tests/index/w101CargoFinalGate.test.js']) expect(ran.has(f), f).toBe(true);
    expect([pub.broken.verdict, pub.broken.exit]).toEqual(['FAIL', 1]);
  });

  it.each(WS)('%s:481 every row of the workstream is proven or ruled out, on the version that was verified and delivered', (ws) => {
    expect(ledger(ws).length).toBeGreaterThan(400); expect(openRows(ledger(ws))).toEqual([]); expect(checkRecord(c)).toEqual([]); expect(d.workstreams[ws].tests.executed.length).toBeGreaterThan(0);
  });

  it('an open row is named, and a workstream with one is not complete', () => {
    const rows = structuredClone(ledger('V5-13')); rows[10].status = 'partial'; expect(openRows(rows)).toContain(rows[10].id);
  });
});
