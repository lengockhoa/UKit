// @test-size small
// V5-11 / V5-16 wave 10 (agent 1): the Vietnamese delivery report names package, version, channel, integrity,
// consumer result, update path, verification limits, and the blocker plus next safe resume trigger.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, formatReleaseReportVi } from '../../scripts/release/staged-release-core.mjs';

const PKG = '@x/pkg';
const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w101-rep-')); dirs.push(d); return path.join(d, 'ledger.json'); };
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
  return npm;
}
const release = (verify) => runStagedRelease({ pkg: PKG, version: V, npm: stub(), ledgerPath: ledgerFile(), verify, integrity: 'sha512-X' });

describe('V5-11 and V5-16 Vietnamese delivery report content', () => {
  // V5-11 #226
  it('the report names package, version, channel, the predecessor update path and the relevant proof in Vietnamese', () => {
    const text = formatReleaseReportVi(release(() => ({ ok: true })).summary, { updatePath: { from: '3.9.0', verified: true } });
    expect(text).toContain('Gói: @x/pkg');
    expect(text).toContain('Phiên bản: 4.0.0');
    expect(text).toContain('Kênh: latest');
    expect(text).toContain('Đường cập nhật: 3.9.0 -> 4.0.0 qua ukit update');
    expect(text).toContain('Kết quả người dùng cài sạch: đạt (cài sạch từ latest)');
  });

  // V5-11 #487
  it('the update path line appears only when a tested predecessor is supplied and never invents one', () => {
    const summary = release(() => ({ ok: true })).summary;
    expect(formatReleaseReportVi(summary, { updatePath: { from: '3.10.4', verified: true } })).toContain('3.10.4 -> 4.0.0 qua ukit update');
    const without = formatReleaseReportVi(summary);
    expect(without).not.toContain('Đường cập nhật');
    expect(without).not.toContain('ukit update');
  });

  // V5-11 #494
  // V5-16 #494
  it('the report states the exact final candidate and the platform and fixture limits of the verification', () => {
    const text = formatReleaseReportVi(release(() => ({ ok: true })).summary, { candidate: 'abc123def', limits: 'darwin-arm64, node v22, cài sạch trong thư mục tạm' });
    expect(text).toContain('Ứng viên: abc123def');
    expect(text).toContain('Giới hạn kiểm chứng: darwin-arm64, node v22, cài sạch trong thư mục tạm');
    expect(formatReleaseReportVi(release(() => ({ ok: true })).summary)).not.toContain('Giới hạn kiểm chứng');
  });

  // V5-11 #486
  // V5-16 #486
  it('the outcome summary carries concrete verified state text rather than a bare pass', () => {
    const usable = formatReleaseReportVi(release(() => ({ ok: true })).summary);
    expect(usable).toContain('Trạng thái: đã phát hành và xác minh dùng được từ latest');
    const stuck = formatReleaseReportVi(release(() => ({ ok: false, reason: 'cài thất bại' })).summary);
    expect(stuck).toContain('Trạng thái: đã phát hành lên kênh next, chưa xác minh');
    expect(stuck).toContain('Dừng tại verify-next: cài thất bại');
  });

  // V5-16 #496
  it('real npm version, channel, integrity and consumer result are all stated for a verified delivery', () => {
    const text = formatReleaseReportVi(release(() => ({ ok: true })).summary);
    for (const line of ['Phiên bản: 4.0.0', 'Kênh: latest', 'Integrity: sha512-X', 'Kết quả người dùng cài sạch: đạt']) expect(text).toContain(line);
  });

  // V5-16 #497
  it('an incomplete delivery names its actual blocker and the next safe resume trigger', () => {
    const text = formatReleaseReportVi(release(() => ({ ok: false, reason: 'registry offline' })).summary);
    expect(text).toContain('Dừng tại verify-next: registry offline');
    expect(text).toContain('Điều kiện còn lại / bước tiếp: khắc phục lỗi tại verify-next, rồi chạy lại cùng lệnh');
    expect(text).toContain('các bước đã có biên nhận không chạy lại');
  });

  // V5-16 #497
  it('a fully usable delivery lists no remaining condition', () => {
    const text = formatReleaseReportVi(release(() => ({ ok: true })).summary);
    expect(text).not.toContain('Điều kiện còn lại');
  });

  // V5-16 #497
  it('the resume trigger is real: re-running with a repaired verifier skips receipted steps and reaches usable', () => {
    const f = ledgerFile();
    const npm = stub();
    const calls = [];
    const first = runStagedRelease({ pkg: PKG, version: V, npm: (a) => { calls.push(a[0]); return npm(a); }, ledgerPath: f, verify: () => ({ ok: false, reason: 'x' }), integrity: 'sha512-X' });
    expect(first.ok).toBe(false);
    const second = runStagedRelease({ pkg: PKG, version: V, npm: (a) => { calls.push(a[0]); return npm(a); }, ledgerPath: f, verify: () => ({ ok: true }), integrity: 'sha512-X' });
    expect(second.summary.state).toBe('usable');
    expect(calls.filter((c) => c === 'publish')).toHaveLength(1);
  });
});
