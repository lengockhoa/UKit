// @test-size medium
// V5-05 wave 16 (N=3): final delivery and verification proof through the staged-release core (the code behind
// `yarn release:staged`), the Vietnamese report it produces, and the publish guard behind `prepublishOnly`.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, formatReleaseReportVi, describeRelease, resolveUpdatePath } from '../../scripts/release/staged-release-core.mjs';
import { fixture, evidence, guard } from './w108DeliveryHarness.js';

const PKG = '@x/pkg';
const V = '4.0.0';
const INTEGRITY = 'sha512-REAL';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const ledgerFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w163-rel-')); dirs.push(d); return path.join(d, 'ledger.json'); };
function stub(state = {}) {
  const s = { versions: new Set(), tags: {}, calls: [], publishFails: 'no', registryIntegrity: INTEGRITY, ...state };
  const npm = (args) => {
    s.calls.push(args.join(' '));
    if (args[0] === 'view' && args[2] === 'version') return s.versions.has(args[1].split('@').pop()) ? { status: 0, stdout: `${V}\n` } : { status: 1, stdout: '' };
    if (args[0] === 'view' && args[2] === 'dist.integrity') return { status: 0, stdout: `${s.registryIntegrity}\n` };
    if (args[0] === 'view' && args[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (args[0] === 'publish') {
      if (s.publishFails === 'before') return { status: 1, stdout: '' };
      s.versions.add(V); s.tags[args[2]] = V;
      return { status: s.publishFails === 'after-landing' ? 1 : 0, stdout: '' };
    }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}
const run = (npm, f, verify) => runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath: f, verify, integrity: INTEGRITY });
const publishes = (s) => s.calls.filter((c) => c.startsWith('publish'));

describe('V5-05 delivery report states the real npm result', () => {
  // V5-05 #496
  it('the report states the real npm version, channel, integrity and consumer result after a verified delivery', () => {
    const { npm } = stub();
    const r = run(npm, ledgerFile(), () => ({ ok: true }));
    const text = formatReleaseReportVi(r.summary);
    expect(text).toContain('Phiên bản: 4.0.0');
    expect(text).toContain('Kênh: latest');
    expect(text).toContain(`Integrity: ${INTEGRITY}`);
    expect(text).toContain('Kết quả người dùng cài sạch: đạt (cài sạch từ latest)');
  });

  // V5-05 #496
  it('before delivery is verified the same report names no channel and an unverified consumer result', () => {
    const { npm } = stub({ publishFails: 'before' });
    const r = run(npm, ledgerFile(), () => ({ ok: true }));
    const text = formatReleaseReportVi(r.summary);
    expect(text).toContain('Kênh: chưa có');
    expect(text).toContain('Kết quả người dùng cài sạch: chưa xác minh');
  });

  // V5-05 #486
  it('the Vietnamese outcome summary carries the concrete verified state, not a bare pass', () => {
    const { npm } = stub();
    const text = formatReleaseReportVi(run(npm, ledgerFile(), () => ({ ok: true })).summary);
    expect(text).toContain('Trạng thái: đã phát hành và xác minh dùng được từ latest');
    expect(text).toContain('Gói: @x/pkg');
  });

  // V5-05 #494
  it('the report states the exact final candidate and the host, platform and fixture limits of the verification', () => {
    const { npm } = stub();
    const summary = run(npm, ledgerFile(), () => ({ ok: true })).summary;
    const text = formatReleaseReportVi(summary, { candidate: 'fp-0123abcd', limits: 'darwin, node 22, thư mục tạm' });
    expect(text).toContain('Ứng viên: fp-0123abcd');
    expect(text).toContain('Giới hạn kiểm chứng: darwin, node 22, thư mục tạm');
    expect(formatReleaseReportVi(summary)).not.toContain('Ứng viên:');
  });

  // V5-05 #225
  it('uncertainty is retained with an explanation: an unproven update path is labelled and an unfinished release names its next step', () => {
    const { npm } = stub();
    const summary = run(npm, ledgerFile(), () => ({ ok: false, reason: 'cài thất bại: E_FAKE' })).summary;
    const text = formatReleaseReportVi(summary, { updatePath: { from: '3.9.0', verified: false } });
    expect(text).toContain('(chưa kiểm chứng trong lần chạy này)');
    expect(text).toContain('Dừng tại verify-next: cài thất bại: E_FAKE');
    expect(text).toContain('khắc phục lỗi tại verify-next');
  });
});

describe('V5-05 final verification binds to the exact candidate', () => {
  // V5-05 #229
  it('upgrade evidence for another build of the same version is not proof: the path stays unverified until reconciled', () => {
    const ev = { ok: true, candidate: V, predecessor: '3.9.0', candidateFingerprint: 'fp-A' };
    expect(resolveUpdatePath({ from: '3.9.0', evidence: ev, version: V, fingerprint: 'fp-A' })).toEqual({ from: '3.9.0', verified: true });
    expect(resolveUpdatePath({ from: '3.9.0', evidence: ev, version: V, fingerprint: 'fp-B' })).toEqual({ from: '3.9.0', verified: false });
    expect(resolveUpdatePath({ from: '3.9.0', evidence: ev, version: V, fingerprint: null })).toEqual({ from: '3.9.0', verified: false });
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ev, candidate: '4.0.1' }, version: V, fingerprint: 'fp-A' }).verified).toBe(false);
  });

  // V5-05 #229
  it('a registry artifact with different integrity than the local candidate is refused, not reused', () => {
    const { s, npm } = stub({ versions: new Set([V]), tags: { next: V }, registryIntegrity: 'sha512-OTHER' });
    const r = run(npm, ledgerFile(), () => ({ ok: true }));
    expect(r).toMatchObject({ ok: false, stage: 'publish-next' });
    expect(r.reason).toContain('different integrity');
    expect(publishes(s)).toHaveLength(0);
  });

  // V5-05 #224
  it('valid prior consumer evidence is reused: a completed ledger does not rerun either verification', () => {
    const { npm } = stub(); const f = ledgerFile(); const seen = [];
    run(npm, f, (t) => { seen.push(t); return { ok: true }; });
    run(npm, f, (t) => { seen.push(`again-${t}`); return { ok: true }; });
    expect(seen).toEqual(['next', 'latest']);
  });

  // V5-05 #224
  it('prior update evidence is reused only for the same predecessor and candidate', () => {
    const ev = { ok: true, candidate: V, predecessor: '3.9.0', candidateFingerprint: 'fp-A' };
    expect(resolveUpdatePath({ evidence: ev, version: V, fingerprint: 'fp-A' })).toEqual({ from: '3.9.0', verified: true });
    expect(resolveUpdatePath({ from: '3.8.0', evidence: ev, version: V, fingerprint: 'fp-A' })).toEqual({ from: '3.8.0', verified: false });
  });

  // V5-05 #226
  it('final verification runs on the published candidate from next and again from latest, never before the publish', () => {
    const { s, npm } = stub(); const seen = [];
    run(npm, ledgerFile(), (t) => { seen.push([t, s.tags.next ?? null, s.tags.latest ?? null, publishes(s).length]); return { ok: true }; });
    expect(seen).toEqual([['next', V, null, 1], ['latest', V, V, 1]]);
  });

  // V5-05 #463
  it('delivery uses the normal npm path: publish to next, verify, promote with dist-tag, verify again', () => {
    const { s, npm } = stub();
    run(npm, ledgerFile(), () => ({ ok: true }));
    const mutating = s.calls.filter((c) => c.startsWith('publish') || c.startsWith('dist-tag'));
    expect(mutating).toEqual(['publish --tag next', `dist-tag add ${PKG}@${V} latest`]);
    const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'));
    expect(pkg.scripts['release:staged']).toContain('staged-release.mjs');
    expect(pkg.scripts.prepublishOnly).toContain('publish-guard.mjs');
  });

  // V5-05 #485
  it('package conditions: the publish guard needs both release verification and the review receipt on the exact candidate', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args.slice(0, 2)).status).not.toBe(0);
    expect(guard(root, built.args).status).toBe(0);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed after the review\n');
    const drift = guard(root, built.args);
    expect(drift.status).toBe(1);
    expect(drift.out).toMatch(/drift/);
  });
});

describe('V5-05 recovery and handoff of the delivery state', () => {
  // V5-05 #452
  it('an uncertain publish is reconciled with the registry before any repeat: a landed version is adopted, never republished', () => {
    const { s, npm } = stub({ publishFails: 'after-landing' });
    const f = ledgerFile();
    const r = run(npm, f, () => ({ ok: true }));
    expect(r.ok).toBe(true);
    expect(publishes(s)).toHaveLength(1);
    expect(r.ledger.steps['publish-next'].adopted).toBe(true);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).steps['publish-next'].adopted).toBe(true);
  });

  // V5-05 #452
  it('a crash with an intent and no receipt on a version that is absent from the registry publishes exactly once', () => {
    const { s, npm } = stub(); const f = ledgerFile();
    fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: V, steps: { 'publish-next': { intent: 't' } } }));
    expect(run(npm, f, () => ({ ok: true })).ok).toBe(true);
    expect(publishes(s)).toHaveLength(1);
  });

  // V5-05 #237
  it('another session continues from the persisted ledger alone and runs only the unfinished steps', () => {
    const { s, npm } = stub(); const f = ledgerFile();
    run(npm, f, () => ({ ok: false, reason: 'flaky' }));
    const onDisk = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(onDisk).toMatchObject({ pkg: PKG, version: V });
    expect(Object.keys(onDisk.steps['publish-next'])).toEqual(expect.arrayContaining(['intent', 'receipt', 'integrity']));
    expect(onDisk.steps['verify-next'].failed).toBe('flaky');
    const seen = [];
    const resumed = run(npm, f, (t) => { seen.push(t); return { ok: true }; });
    expect(resumed.ok).toBe(true);
    expect(seen).toEqual(['next', 'latest']);
    expect(publishes(s)).toHaveLength(1);
  });

  // V5-05 #238
  it('ready means a receipt for the post-promotion verification: a promoted but unverified release is not usable', () => {
    const t = { intent: 't', receipt: 't' };
    const steps = { 'publish-next': { ...t, integrity: INTEGRITY }, 'verify-next': t, 'promote-latest': t };
    expect(describeRelease({ pkg: PKG, version: V, steps })).toMatchObject({ state: 'promoted', channel: 'latest' });
    expect(describeRelease({ pkg: PKG, version: V, steps: { ...steps, 'verify-latest': { intent: 't' } } }).state).toBe('promoted');
    expect(describeRelease({ pkg: PKG, version: V, steps: { ...steps, 'verify-latest': t } }).state).toBe('usable');
    expect(describeRelease({ pkg: PKG, version: V, steps: { 'publish-next': { intent: 't' } } }).state).toBe('packaged');
  });

  // V5-05 #230
  it('the handoff is a verified result or the precise outstanding prerequisite with the failing stage', () => {
    const ok = formatReleaseReportVi(run(stub().npm, ledgerFile(), () => ({ ok: true })).summary);
    expect(ok).not.toContain('Điều kiện còn lại');
    expect(ok).not.toContain('Dừng tại');
    const blocked = formatReleaseReportVi(run(stub().npm, ledgerFile(), () => ({ ok: false, reason: 'registry offline' })).summary);
    expect(blocked).toContain('Dừng tại verify-next: registry offline');
    expect(blocked).toContain('Điều kiện còn lại / bước tiếp: khắc phục lỗi tại verify-next');
    expect(blocked).toContain('các bước đã có biên nhận không chạy lại');
  });
});
