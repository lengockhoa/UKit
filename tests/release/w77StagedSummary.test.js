// V5-11 wave-7 (agent 7): the staged release ledger distinguishes packaged, released and usable states.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, describeRelease, formatReleaseReportVi } from '../../scripts/release/staged-release-core.mjs';

const PKG = '@x/pkg';
const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w77-staged-')); dirs.push(d); return path.join(d, 'ledger.json'); };
function stub() {
  const s = { versions: new Set(), tags: {} };
  const npm = (args) => {
    if (args[0] === 'view' && args[2] === 'version') return s.versions.has(args[1].split('@').pop()) ? { status: 0, stdout: `${V}\n` } : { status: 1, stdout: '' };
    if (args[0] === 'view' && args[2] === 'dist.integrity') return { status: 0, stdout: 'sha512-X\n' };
    if (args[0] === 'view' && args[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (args[0] === 'publish') { s.versions.add(V); s.tags[args[2]] = V; return { status: 0, stdout: '' }; }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}
const run = (npm, ledgerPath, verify) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, verify, integrity: 'sha512-X' });

describe('V5-11 no ambiguous distinction between packaged, released and usable', () => {
  // V5-11 #228
  it('V5-11 #228 a fully verified run is usable on latest and carries the integrity it published', () => {
    const { npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: true }));
    expect(r.summary).toMatchObject({ pkg: PKG, version: V, state: 'usable', channel: 'latest', integrity: 'sha512-X', failed: null });
  });

  // V5-11 #228
  it('V5-11 #228 a run whose next verification failed is published to next but never usable and names the failed stage', () => {
    const { npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: false, reason: 'boom' }));
    expect(r.ok).toBe(false);
    expect(r.summary.state).toBe('published-next');
    expect(r.summary.channel).toBe('next');
    expect(r.summary.failed).toEqual({ stage: 'verify-next', reason: 'boom' });
  });

  // V5-11 #228
  it('V5-11 #228 each ledger shape maps to its own state: intent only is packaged, receipts advance it step by step', () => {
    const t = '2026-01-01T00:00:00Z';
    expect(describeRelease({ steps: {} }).state).toBe('not-started');
    expect(describeRelease({ steps: { 'publish-next': { intent: t } } }).state).toBe('packaged');
    expect(describeRelease({ steps: { 'publish-next': { intent: t, receipt: t } } })).toMatchObject({ state: 'published-next', channel: 'next' });
    expect(describeRelease({ steps: { 'publish-next': { receipt: t }, 'verify-next': { receipt: t } } }).state).toBe('verified-next');
    const promoted = { 'publish-next': { receipt: t }, 'verify-next': { receipt: t }, 'promote-latest': { receipt: t } };
    expect(describeRelease({ steps: promoted })).toMatchObject({ state: 'promoted', channel: 'latest' });
    expect(describeRelease({ steps: { ...promoted, 'verify-latest': { receipt: t } } }).state).toBe('usable');
  });

  // V5-11 #228
  it('V5-11 #228 an adopted publish is reported as adopted rather than as a fresh release', () => {
    const { s, npm } = stub();
    const f = ledgerFile();
    // a crashed run left an intent; the version is already on the registry
    fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: V, steps: { 'publish-next': { intent: 't', integrity: 'sha512-X' } } }));
    s.versions.add(V); s.tags.next = V;
    const r = run(npm, f, () => ({ ok: true }));
    expect(r.summary).toMatchObject({ state: 'usable', adopted: true });
  });
});

describe('V5-11 Vietnamese delivery report', () => {
  // V5-11 #226 #496
  it('V5-11 #226 #496 a usable release is reported in Vietnamese with package, version, channel, integrity and consumer result', () => {
    const { npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: true }));
    const text = formatReleaseReportVi(r.summary);
    expect(text).toContain('Gói: @x/pkg');
    expect(text).toContain('Phiên bản: 4.0.0');
    expect(text).toContain('Kênh: latest');
    expect(text).toContain('Integrity: sha512-X');
    expect(text).toContain('Kết quả người dùng cài sạch: đạt (cài sạch từ latest)');
    expect(text).toContain('đã phát hành và xác minh dùng được từ latest');
  });

  // V5-11 #226 #496
  it('V5-11 #226 #496 a failed verification is never reported as a verified consumer result and names the stopping stage', () => {
    const { npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: false, reason: 'boom' }));
    const text = formatReleaseReportVi(r.summary, { candidate: 'abc123' });
    expect(text).toContain('Kênh: next');
    expect(text).toContain('Kết quả người dùng cài sạch: chưa xác minh');
    expect(text).toContain('Dừng tại verify-next: boom');
    expect(text).toContain('Ứng viên: abc123');
    expect(text).not.toContain('đạt');
  });
});
