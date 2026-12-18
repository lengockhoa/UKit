// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, staged, PKG, VERSION } from './w135StagedCliHarness.js';

afterEach(cleanup);
const installs = (s) => s.state().calls.filter((c) => c.args[0] === 'install');

describe('V5-07 the real staged-release CLI is the normal publication and consumer verification path', () => {
  // V5-07 #463
  it('publishes to next, verifies from a consumer install of next, promotes to latest, then verifies latest, in that order', () => {
    const s = staged();
    const r = s.run();
    expect(r.status, r.out).toBe(0);
    const mutating = s.state().calls.map((c) => c.args.join(' ')).filter((a) => /^(publish|dist-tag|install)/.test(a));
    expect(mutating).toEqual(['publish --tag next', `install -g ${PKG}@next`, `dist-tag add ${PKG}@${VERSION} latest`, `install -g ${PKG}@latest`]);
  });

  // V5-07 #463
  it('latest is never promoted when the consumer verification from next fails', () => {
    const s = staged();
    s.setState({ installs: '0.0.1' });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(s.state().tags.latest).toBeUndefined();
    expect(s.state().calls.some((c) => c.args[0] === 'dist-tag')).toBe(false);
    expect(s.ledger().steps['verify-next'].failed).toContain('expected');
  });

  // V5-07 #476
  it('each consumer install runs in a clean temp HOME and prefix, separate from the real HOME and removed afterwards', () => {
    const s = staged();
    expect(s.run().status).toBe(0);
    const ins = installs(s);
    expect(ins.map((c) => c.args[2])).toEqual([`${PKG}@next`, `${PKG}@latest`]);
    const tmp = fs.realpathSync(os.tmpdir());
    for (const c of ins) {
      expect(c.home).not.toBe(process.env.HOME);
      expect(fs.realpathSync(path.dirname(c.home)) === tmp || c.home.startsWith(os.tmpdir())).toBe(true);
      expect(c.prefix.startsWith(c.home)).toBe(true);
      expect(fs.existsSync(c.home)).toBe(false);
    }
    expect(ins[0].home).not.toBe(ins[1].home);
  });

  // V5-07 #477
  it('the installed executable identity is checked: a consumer install of another version is refused', () => {
    const s = staged();
    s.setState({ installs: '9.0.9' });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(r.out).toContain(`STOPPED at verify-next`);
    expect(r.out).toContain(`next installed 9.0.9, expected ${VERSION}`);
  });

  // V5-07 #466
  it('artifact contents are checked: an installed package without the prebuilds manifest is refused', () => {
    const s = staged();
    s.setState({ noManifest: true });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(r.out).toContain('prebuilds/manifest.json missing from installed package');
    expect(s.state().tags.latest).toBeUndefined();
  });

  // V5-07 #466
  it('the report binds the artifact to its source: the candidate line equals the fingerprint of the checkout bytes', () => {
    const s = staged();
    const r = s.run();
    expect(r.stdout).toContain(`Ứng viên: ${s.fingerprint()}`);
  });
});

describe('V5-07 the delivery report states real version, channel, integrity, consumer result and its limits in Vietnamese', () => {
  // V5-07 #496
  it('a verified delivery names the package version, latest channel, registry integrity and the clean-install result', () => {
    const s = staged();
    const r = s.run();
    for (const line of [`Phiên bản: ${VERSION}`, 'Kênh: latest', 'Integrity: sha512-LOCAL', 'Kết quả người dùng cài sạch: đạt (cài sạch từ latest)']) expect(r.stdout).toContain(line);
  });

  // V5-07 #496
  it('when verification from latest fails the report keeps channel latest but does not claim a verified consumer result', () => {
    const s = staged();
    const r = s.run([], { FAKE_POST_PUBLISH: 'fail' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('Kênh: latest');
    expect(r.stdout).toContain('Kết quả người dùng cài sạch: đạt từ kênh next');
    expect(r.stdout).not.toContain('đạt (cài sạch từ latest)');
  });

  // V5-07 #486
  it('the outcome is summarised in Vietnamese with the concrete verified state, and a failure names its stage', () => {
    const s = staged();
    expect(s.run().stdout).toContain('Trạng thái: đã phát hành và xác minh dùng được từ latest');
    const t = staged();
    t.setState({ installs: '1.2.3' });
    const out = t.run().stdout;
    expect(out).toContain('Trạng thái: đã phát hành lên kênh next, chưa xác minh');
    expect(out).toContain('Dừng tại verify-next:');
    expect(out).toContain('Điều kiện còn lại / bước tiếp:');
  });

  // V5-07 #494
  it('the report states the exact final candidate and the platform, node and clean-install limits of the verification', () => {
    const s = staged();
    const r = s.run();
    expect(r.stdout).toContain(`Ứng viên: ${s.fingerprint()}`);
    expect(r.stdout).toContain(`Giới hạn kiểm chứng: ${process.platform}-${process.arch}, node ${process.version}, cài sạch qua npm trong thư mục tạm`);
  });

  // V5-07 #494
  it('outside a git checkout no candidate is invented: the line is omitted while the limits are still stated', () => {
    const s = staged({ git: false });
    const r = s.run();
    expect(r.status, r.out).toBe(0);
    expect(r.stdout).not.toContain('Ứng viên:');
    expect(r.stdout).toContain('Giới hạn kiểm chứng:');
  });
});

describe('V5-07 the update path from a supported predecessor is verified only by matching evidence', () => {
  const evidenceFile = (s, patch = {}) => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'w135-ev-')), 'upgrade.json');
    fs.writeFileSync(f, JSON.stringify({ ok: true, predecessor: '9.0.0', candidate: VERSION, candidateFingerprint: s.fingerprint(), ...patch }));
    return f;
  };

  // V5-07 #478
  it('upgrade evidence naming this predecessor, version and build makes the ukit update path verified', () => {
    const s = staged();
    const r = s.run(['--from', '9.0.0', '--upgrade-evidence', evidenceFile(s)]);
    expect(r.stdout).toContain(`Đường cập nhật: 9.0.0 -> ${VERSION} qua ukit update`);
    expect(r.stdout).not.toContain('chưa kiểm chứng trong lần chạy này');
  });

  // V5-07 #478
  it('a predecessor claim without matching evidence, or with evidence of another build, is labelled unverified', () => {
    const s = staged();
    const none = s.run(['--from', '9.0.0']);
    expect(none.stdout).toContain('Đường cập nhật: 9.0.0');
    expect(none.stdout).toContain('chưa kiểm chứng trong lần chạy này');
    const other = staged();
    expect(other.run(['--from', '9.0.0', '--upgrade-evidence', evidenceFile(other, { candidateFingerprint: 'deadbeef' })]).stdout).toContain('chưa kiểm chứng trong lần chạy này');
    const wrongPred = staged();
    expect(wrongPred.run(['--from', '8.0.0', '--upgrade-evidence', evidenceFile(wrongPred)]).stdout).toContain('chưa kiểm chứng trong lần chạy này');
  });
});
