// V5-10 package and registry provenance, read from the record of the published 5.2.84 and compared with git.
// Plan: 7 cases, no fixture, no network; the record comes from scripts/e2e/v5-release-provenance.mjs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, 'docs/release/evidence', f), 'utf8');
const r = JSON.parse(text('v5284-provenance.json')); const V = r.version;
const consumer = Object.fromEntries(['simple', 'spaced', 'fresh'].map((n) => [n, JSON.parse(text(`v5284-registry-${n}.json`))]));
const passed = (c, name) => c.checks.find((x) => x.name.includes(name))?.ok;
const report = text('v5284-provenance-report.vi.md');

describe('V5-10 provenance of a published version', () => {
  it('V5-10:391 V5-10:399 what was expected was written first, and every expected outcome is the observed one', () => {
    expect(Date.parse(r.expectedAt)).toBeLessThan(Date.parse(r.recordedAt)); const e = r.expected;
    expect(r.source.commit === r.source.verified.gitHead).toBe(e.tagIsCandidateCommit); expect(r.registry.integrity === r.packed.integrity).toBe(e.registryIntegrityEqualsPacked); expect(r.packed.downloaded === r.packed.integrity).toBe(e.downloadedEqualsPacked);
    expect(r.packed.different).toHaveLength(e.packageFilesDifferentFromTag); expect(r.registry.publishedTimes).toBe(e.publishedTimes); expect(r.installed.version).toBe(e.installedVersion);
    for (const [arm, want] of Object.entries(e.guard)) { expect(r.gate[arm].exit, arm).toBe(want === 'refused' ? 1 : 0); expect(r.gate[arm].says, arm).toContain(want === 'refused' ? 'REFUSED' : 'PASS'); }
  });

  it('V5-10:181 V5-10:381 V5-10:382 V5-10:387 V5-10:400 source, package and registry are three separate readings of the same bytes', () => {
    const at = (() => { try { return execFileSync('git', ['rev-parse', `v${V}^{commit}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } })();
    if (at) expect(r.source.commit).toBe(at); // a shallow clone has no tags
    expect(r.source.onOrigin).toMatch(/^[0-9a-f]{40}$/); expect(r.packed).toMatchObject({ files: 931, notInTag: [], different: [] }); expect(r.registry).toMatchObject({ version: V, latest: V, fileCount: r.packed.files });
    expect(r.packed.integrity).toMatch(/^sha512-[\w+/]{86}==$/); expect(r.origin).toBe('live registry');
  });

  it('V5-10:184 V5-10:190 V5-10:160 V5-10:121 V5-10:393 V5-10:398 the gate decides: a review counts only when it is present, approving and about these bytes', () => {
    expect(r.gate.noReview.says).toContain('independent review evidence is mandatory'); expect(r.gate.rejected.says).toContain("found: 'CHANGES-REQUESTED'"); expect(r.gate.otherCandidate.says).toContain('receipt fingerprint drift');
    expect(r.source.review.verdict).toBe('APPROVED'); expect(r.source.review.model).not.toBe(r.source.review.executorModel); expect(r.source.review.candidate).toBe(r.source.verified.candidate);
    expect(r.decision).toEqual({ package: '@ngockhoale/ukit', version: V, channel: 'latest', effect: 'npm publish --dry-run', candidate: r.source.verified.candidate, gitHead: r.source.commit, verdict: 'APPROVED' });
    expect(r.source.verified).toMatchObject({ result: 'passed', exitCode: 0, phases: 15 });
  });

  it('V5-10:196 V5-10:188 the parity check after publishing read the same version, commit and integrity', () => {
    const p = r.postPublish.join('\n'); for (const k of ['package.json', 'npm registry', 'dist-tag latest']) expect(p).toMatch(new RegExp(`${k}\\s+= ${V.replaceAll('.', '\\.')}`));
    expect(p).toMatch(/integrity\s+= match/); expect(p.split(r.source.commit).length - 1).toBe(3); expect(p).toContain('All release checks passed.');
  });

  it('V5-10:385 V5-10:386 V5-10:392 V5-10:394 V5-10:396 V5-10:405 V5-10:426 consumers installed and updated from the registry, kept what the owner wrote, and run the published code', () => {
    for (const [n, c] of Object.entries(consumer)) { expect(c.ok, n).toBe(true); expect(c.checks.every((x) => x.ok), n).toBe(true); expect(r.consumers[n]).toMatchObject({ ok: true, checks: c.checks.length, failed: [] }); }
    for (const n of ['simple', 'spaced']) { const c = consumer[n]; expect([c.from, c.latest]).toEqual(['5.2.83', V]); for (const k of ['ukit update exits 0', 'owner section in CLAUDE.md kept', 'reads the original user setting', 'ukit doctor clean after update', 'second update changes no managed project file', 'real HOME untouched']) expect(passed(c, k), `${n}: ${k}`).toBe(true); }
    expect(consumer.spaced.projectDir).toMatch(/ /); expect(consumer.simple.projectDir).not.toMatch(/ /);
    const m = r.installed.closureModule; expect(new Set([m.package, m.project, m.tag]).size).toBe(1); expect(r.installed.doctor).toBe(0);
    if (r.source.commit) expect(Date.parse(consumer.fresh.ranAt)).toBeGreaterThan(Date.parse(r.registry.publishedAt)); // the integrated result existed before; the consumer check needs the publish
  });

  it('V5-10:193 V5-10:389 the candidate fingerprint is too small a part of a release run to be worth a cache', () => {
    const ms = [...r.fingerprintMs].sort((a, b) => a - b); expect(ms.length).toBe(7); const calls = r.source.verified.phases * 2 + 1; const share = (ms[3] * calls) / (r.source.verified.minutes * 60000);
    expect(share).toBeLessThan(0.01); expect(report).toContain(`khoảng ${Math.round((ms[3] * calls) / 1000)} giây trong ${Math.round(r.source.verified.minutes)} phút`);
  });

  it('V5-10:144 V5-10:388 V5-10:390 V5-10:395 the report keeps the four levels apart and says where nothing was observed', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    for (const w of ['**Chỉ đọc**', '**Mã nguồn**', '**Gói**', '**Đã phát hành**', '**Quan sát thật**', '**Chạy thử có sửa hồ sơ**']) expect(report).toContain(w);
    const open = report.slice(report.indexOf('## Cần làm thêm')); expect(open).toContain('Windows'); expect(open).toContain('Linux'); expect(report).toContain(r.source.commit.slice(0, 8)); expect(report).toContain(String(r.packed.files)); expect(Object.values(consumer).every((c) => c.platform === 'darwin-arm64')).toBe(true);
  });
});
