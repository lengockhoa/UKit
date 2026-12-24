// @test-size small
// The package of the released tag before it is on npm: the bytes that were verified and reviewed, and what they do on six systems.
// Records only; the copy on npm is judged by the tests of the delivery record.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { checkRecord } from '../../../scripts/release/final-candidate.mjs';

const E = 'docs/release/evidence/'; const json = (f) => JSON.parse(fs.readFileSync(E + f, 'utf8'));
const c = json('v5286-final-check.json'); const p = json('v5286-packed.json'); const platforms = json('v5286-packed-platforms.json'); const res = json('v5286-verify-resources.json');
const review = fs.readFileSync(`${E}v5286-review.md`, 'utf8');
const SYSTEMS = { 'windows-latest': 'win32-x64', 'windows-11-arm': 'win32-arm64', 'ubuntu-latest': 'linux-x64', 'ubuntu-24.04-arm': 'linux-arm64', 'macos-latest': 'darwin-arm64', 'macos-15-intel': 'darwin-x64' };
const runs = Object.entries(platforms.machines).flatMap(([m, v]) => Object.entries(v.registry).map(([k, r]) => [m, k, r]));

describe('the package of the released tag', () => {
  it('V5-07:224 check, review and package are about one commit and one set of bytes', () => {
    expect(checkRecord(c)).toEqual([]); expect(new Set([c.version, p.version, c.receipt.version]).size).toBe(1);
    expect(new Set([c.commit, p.commit, p.guard.commit]).size).toBe(1); expect(new Set([c.candidate, c.receipt.candidate, p.candidate, p.guard.candidate]).size).toBe(1);
    expect(review).toContain(c.commit); expect(review).toContain(c.candidate); expect([review, review.trim()].map((x) => createHash('sha256').update(x).digest('hex'))).toContain(c.receipt.evidence.transcriptSha256);
    expect(p.packed.files).toBeGreaterThan(900); expect([p.packed.different, p.packed.notInTag]).toEqual([[], []]);
    if (spawnSync('git', ['cat-file', '-e', `v${p.version}^{commit}`], { timeout: 30_000 }).status === 0) expect(execFileSync('git', ['rev-parse', `v${p.version}^{commit}`], { encoding: 'utf8', timeout: 30_000 }).trim()).toBe(p.commit);
  });

  it('V5-07:485 V5-08:485 V5-11:485 V5-13:485 V5-18:485 V5-19:485 tests, review and package conditions held, and the tests of each part ran in that check', () => {
    const labels = c.phases.map((x) => x.label).join('\n');
    for (const want of ['Test design audit', 'Dead-code check', 'Skill audit', 'Consistency suite', 'Artifact smoke', 'Doc contracts', 'Core test suite', 'Local package dry-run']) expect(labels).toContain(want);
    for (const ws of ['V5-07', 'V5-08', 'V5-11', 'V5-13', 'V5-18', 'V5-19']) { const w = p.workstreams[ws]; expect(w.executed.length, ws).toBeGreaterThan(100); expect(w.cited - w.executed.length, ws).toBeLessThan(5); expect(w.different, ws).toEqual([]); }
    expect([c.receipt.verdict, c.receipt.findings.required]).toEqual(['APPROVED', []]); expect(c.receipt.reviewer.model).not.toBe(c.receipt.reviewer.executorModel);
  });

  it('V5-13:202 the time of the whole verification is known, and the publish guard used that one run instead of a second one', () => {
    const wall = Date.parse(c.finishedAt) - Date.parse(c.startedAt); expect(wall / 60_000).toBeGreaterThan(10);
    expect(Math.abs(res.wallMs - wall)).toBeLessThan(90_000); expect([res.exit, res.commit, res.command.includes('scripts/release/verify-release.mjs')]).toEqual([0, c.commit, true]);
    const inPhases = c.phases.reduce((n, x) => n + x.seconds, 0) * 1000; expect(inPhases).toBeGreaterThan(wall * 0.9); // the phases explain the time
    expect(p.guard.verified).toEqual({ result: 'passed', phases: c.phases.length, finishedAt: c.finishedAt });
    expect(Date.parse(p.guard.decidedAt) - Date.parse(c.finishedAt)).toBeLessThan(wall / 10); // no second verification fits in between
  });

  it('V5-13:421 V5-13:426 V5-16:426 the package every system received is the verified one, and its native programs are the promised ones', () => {
    expect(runs).toHaveLength(24); for (const [m, k, r] of runs) expect([m, k, r.integrity], `${m} ${k}`).toEqual([m, k, p.packed.integrity]);
    for (const [m, k, r] of runs.filter(([, k]) => k.startsWith('fresh'))) expect(r.passed, `${m} ${k}`).toContain('installed native binary is byte-identical to the published prebuild');
    for (const [m, k, r] of runs.filter(([, k]) => k.startsWith('update'))) expect(r.passed, `${m} ${k}`).toContain('no stale managed file left by update');
    for (const ws of ['V5-13', 'V5-16']) { expect(p.workstreams[ws].different, ws).toEqual([]); expect(p.workstreams[ws].executed.length, ws).toBeGreaterThan(150); }
    expect([p.guard.review, p.guard.verified.result]).toEqual(['APPROVED', 'passed']);
  });

  it('V5-11:324 V5-12:346 V5-16:425 the published predecessor was updated to it, and it was installed fresh, on six systems without a Rust compiler', () => {
    expect(Object.fromEntries(Object.entries(platforms.machines).map(([m, v]) => [m, v.registry['update-simple'].platform]))).toEqual(SYSTEMS);
    for (const [m, v] of Object.entries(platforms.machines)) {
      expect(Object.keys(v.registry).sort(), m).toEqual(['fresh-simple', 'fresh-spaced', 'update-simple', 'update-spaced']);
      for (const [k, r] of Object.entries(v.registry)) expect([m, k, r.ok, r.failed, r.version, r.registry, r.rustOnPath]).toEqual([m, k, true, [], p.version, 'local', false]);
      for (const k of ['update-simple', 'update-spaced']) {
        expect(v.registry[k].from, m).toBe('5.2.84');
        for (const want of ['ukit update exits 0', 'owner section in CLAUDE.md kept in place', 'upgraded CLI starts and reads the original user setting', 'ukit doctor clean after update', 'second update changes no managed project file']) expect(v.registry[k].passed, `${m} ${want}`).toContain(want);
      }
    }
  });

  it('V5-16:458 failure, compatibility, platform, migration and consumer checks were all part of it', () => {
    const ran = new Set(Object.values(p.workstreams).flatMap((w) => w.executed));
    for (const f of ['tests/native/prebuildsInstall.test.js', 'tests/integration/packageArtifact.test.js', 'tests/trace/b48/l5-upgrade-inflight.test.js', 'tests/index/w101CargoFinalGate.test.js']) expect(ran.has(f), f).toBe(true);
    expect(new Set(runs.map(([, , r]) => r.platform)).size).toBe(6); expect(runs.every(([, , r]) => r.ok)).toBe(true);
  });

  it('V5-07:001 V5-09:001 V5-10:001 V5-13:001 V5-14:001 V5-15:001 V5-16:001 V5-17:001 V5-18:001 V5-19:001 V5-20:001 V5-11:429 the journey of each part through the installed entry points ran in the check of this very commit', () => {
    const journeys = { 'V5-07': 'l7-installed-review-journey', 'V5-09': 'l7-installed-stop-journey', 'V5-10': 'l7-installed-verify-journey', 'V5-11': 'l4-registry-journey-b', 'V5-13': 'l4-lean-journey', 'V5-14': 'l7-installed-four-cases', 'V5-15': 'l4-lean-journey', 'V5-16': 'l5-native-delivery', 'V5-17': 'l4-memory-journey', 'V5-18': 'l4-source-delivery', 'V5-19': 'l4-telemetry-journey-d', 'V5-20': 'l7-installed-language' };
    expect(p.commit).toBe(c.commit); expect(c.phases.every((x) => x.exit === 0)).toBe(true);
    for (const [ws, f] of Object.entries(journeys)) { expect(p.workstreams[ws].executed, ws).toContain(`tests/trace/b48/${f}.test.js`); expect(p.workstreams[ws].different, ws).toEqual([]); }
    expect(runs.every(([, , r]) => r.ok && r.version === c.version)).toBe(true);
  });

  it('UVE-P2:L006 L018 L577 L673 L674 L675 L676 L690 the verification engine went past documents, unit tests and a native binary: whole suite, review, package and installed use', () => {
    const ran = new Set(Object.values(p.workstreams).flatMap((w) => w.executed)); for (const f of ['uveSafetyPolicy', 'uveAdversarial', 'w55EvidenceReuse']) expect(ran.has(`tests/index/uve/${f}.test.js`), f).toBe(true);
    const lanes = c.phases.filter((x) => /^Core test suite \(lane/.test(x.label)); expect(lanes).toHaveLength(5); expect(lanes.every((x) => x.exit === 0)).toBe(true); expect([c.receipt.verdict, p.guard.review]).toEqual(['APPROVED', 'APPROVED']);
    for (const [m, k, r] of runs) expect([m, k, r.ok, r.version]).toEqual([m, k, true, c.version]);
    const report = fs.readFileSync(`${E}uve-final-report.vi.md`, 'utf8'); for (const id of 'ABCDEFGHIJKLMNOPQR') expect(report).toContain(`\n## ${id}. `);
  });
});
