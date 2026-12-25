// @test-size small
// The final check of the present version on its git side: every phase passed on one commit, an independent review approved those bytes, and
// the tag names that commit. Records only; the copy on npm is judged by the tests of the delivery record.
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { checkRecord } from '../../../scripts/release/final-candidate.mjs';

const E = 'docs/release/evidence/'; const read = (f) => fs.readFileSync(E + f, 'utf8');
const newest = fs.readdirSync(E).filter((f) => /^v\d+-final-check\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1); const n = newest.split('-')[0];
const c = JSON.parse(read(newest)); const review = read(`${n}-review.md`); const slices = read('v5285-review.md');
const report = JSON.parse(read('v5-final-report.json'));
const section = (ws) => { const at = slices.search(new RegExp(`^#+ .*${ws}\\b`, 'm')); if (at < 0) return ''; const rest = slices.slice(at + 3); const end = rest.search(/^#+ /m); return end < 0 ? rest : rest.slice(0, end); };

describe('the final check of the present version', () => {
  it('V5-11:143 V5-13:225 V5-01:447 V5-18:447 V5-19:447 every phase, the independent review and the tag are about one commit and one set of bytes', () => {
    expect(checkRecord(c)).toEqual([]); expect(c.phases.length).toBeGreaterThanOrEqual(15); expect(c.argv.join(' ')).not.toContain('--resume');
    expect([c.receipt.version, c.receipt.candidate, c.receipt.findings.required]).toEqual([c.version, c.candidate, []]); expect(c.receipt.reviewer.model).not.toBe(c.receipt.reviewer.executorModel);
    expect([review, review.trim()].map((x) => createHash('sha256').update(x).digest('hex'))).toContain(c.receipt.evidence.transcriptSha256);
    expect(review).toContain(c.commit); expect(review).toContain(c.candidate);
    const labels = c.phases.map((x) => x.label).join('\n');
    for (const want of ['Test design audit', 'Consistency suite', 'Artifact smoke', 'Core test suite (lane 5/5)', 'Local package dry-run']) expect(labels).toContain(want);
    if (spawnSync('git', ['cat-file', '-e', `v${c.version}^{commit}`], { timeout: 30_000 }).status === 0) expect(execFileSync('git', ['rev-parse', `v${c.version}^{commit}`], { encoding: 'utf8', timeout: 30_000 }).trim()).toBe(c.commit);
  });

  it('UVE:037 the release verification itself was measured: memory, processes, disk and processor time', () => {
    // not every release is sampled: the newest sampled one is judged against the final check of the same version
    const m = fs.readdirSync(E).filter((f) => /^v\d+-verify-resources\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1).split('-')[0];
    const res = JSON.parse(read(`${m}-verify-resources.json`)); const own = JSON.parse(read(`${m}-final-check.json`)); expect([res.exit, res.commit]).toEqual([0, own.commit]); expect(res.command).toContain('scripts/release/verify-release.mjs');
    expect(Math.abs(res.wallMs - (Date.parse(own.finishedAt) - Date.parse(own.startedAt)))).toBeLessThan(90_000);
    expect(res.summary.samples).toBeGreaterThan(500); for (const k of ['peakRssMb', 'peakProcesses', 'cpuSeconds', 'averageCores', 'peakDiskMb']) expect(res.summary[k], k).toBeGreaterThan(0);
  });

  it.each(['V5-01', 'V5-16'])('%s:460 the review read the integrated change against its scope', (ws) => {
    const s = section(ws); for (const w of ['Diff', 'Effects', 'Owner state', 'Claims']) expect(s, `${ws} ${w}`).toMatch(new RegExp(`\\*\\*${w}[^*]*\\*\\*\\s*\\S.{20,}`));
    expect(slices).toMatch(/verdict: APPROVED/i); expect(review).toMatch(/verdict: APPROVED/i);
  });

  it('V5-11:494 V5-13:494 V5-18:494 V5-19:494 the report names the version, and each part its machine and its limits', () => {
    expect(c.machine).toMatchObject({ platform: 'darwin', arch: 'arm64' }); expect(c.machine.cpus).toBeGreaterThan(0); expect(c.limits).toHaveProperty('UKIT_VERIFY_STEP_TIMEOUT_MS');
    const vi = read('v5-final-report.vi.md'); // a candidate is reported before its own check can be recorded, so the report names the version of this tree
    expect(vi).toContain(JSON.parse(fs.readFileSync('package.json', 'utf8')).version);
    for (const ws of ['V5-11', 'V5-13', 'V5-18', 'V5-19']) {
      const limit = report.limits.find((x) => `V5-${x.ws}` === ws); expect(limit?.vi.length, ws).toBeGreaterThan(30); expect(vi, ws).toContain(limit.vi);
      expect(fs.existsSync(limit.record), limit.record).toBe(true);
    }
  });

  it('V5-11:498 V5-19:498 the claims, their tests and their records are committed and can be read again by a later task', () => {
    const tracked = execFileSync('git', ['ls-files', '--', 'tests'], { encoding: 'utf8', timeout: 30_000 }).split('\n');
    for (const ws of ['11', '19']) {
      const claims = report.claims.filter((x) => x.ws === ws); expect(claims.length, ws).toBeGreaterThan(0);
      const refs = claims.flatMap((x) => x.refs); expect(refs.length, ws).toBeGreaterThan(0);
      for (const ref of refs) {
        const [, file, title] = ref.match(/^test:([^#]+)#(.+)$/);
        expect(tracked, ref).toContain(file);
        expect(fs.readFileSync(file, 'utf8'), ref).toContain(title);
      }
      const { record } = report.limits.find((x) => x.ws === ws); expect(JSON.parse(fs.readFileSync(record, 'utf8')), record).toBeTypeOf('object');
    }
    expect(c.kind).toBe('ukit-release-final-check');
  });

  it('a record with a failed, missing or drifting phase is not a passed check', () => {
    const bad = (f) => { const x = structuredClone(c); f(x); return checkRecord(x).length; };
    expect(bad((x) => { x.phases[3].exit = 1; })).toBe(1); expect(bad((x) => { x.phases.pop(); })).toBe(1);
    expect(bad((x) => { x.phases[2].after = 'other'; })).toBe(1); expect(bad((x) => { x.receipt.candidate = 'other'; })).toBe(1); expect(bad((x) => { x.receipt.verdict = 'CHANGES-REQUESTED'; })).toBe(1);
  });
});
