// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, staged, PKG, VERSION } from './w135StagedCliHarness.js';

afterEach(cleanup);
const calls = (s) => s.state().calls.map((c) => c.args.join(' '));
const installs = (s) => s.state().calls.filter((c) => c.args[0] === 'install');

describe('V5-14 npm delivery through the real staged-release CLI', () => {
  // V5-14 #463
  it('final delivery uses the normal publication path: publish to next, consumer verify, promote, consumer verify latest', () => {
    const s = staged();
    const r = s.run();
    expect(r.status, r.out).toBe(0);
    expect(calls(s).filter((a) => /^(publish|dist-tag|install)/.test(a))).toEqual(['publish --tag next', `install -g ${PKG}@next`, `dist-tag add ${PKG}@${VERSION} latest`, `install -g ${PKG}@latest`]);
  });

  // V5-14 #463
  it('the consumer verification gates promotion: a failing next install never moves latest', () => {
    const s = staged();
    s.setState({ installs: '0.0.1' });
    expect(s.run().status).toBe(1);
    expect(calls(s).some((a) => a.startsWith('dist-tag'))).toBe(false);
    expect(s.state().tags.latest).toBeUndefined();
  });

  // V5-14 #476
  it('the exact published package is installed into a clean temp HOME and prefix per channel that is removed afterwards', () => {
    const s = staged();
    expect(s.run().status).toBe(0);
    const ins = installs(s);
    expect(ins.map((c) => c.args.slice(1).join(' '))).toEqual([`-g ${PKG}@next`, `-g ${PKG}@latest`]);
    for (const c of ins) {
      expect(c.home).not.toBe(process.env.HOME);
      expect(c.home.startsWith(os.tmpdir()) || c.home.startsWith(fs.realpathSync(os.tmpdir()))).toBe(true);
      expect(c.prefix.startsWith(c.home)).toBe(true);
      expect(fs.existsSync(c.home)).toBe(false);
    }
    expect(ins[0].home).not.toBe(ins[1].home);
  });

  // V5-14 #477
  it('the installed artifact identity is verified: a consumer install of another version stops at verify-next', () => {
    const s = staged();
    s.setState({ installs: '9.0.9' });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(r.out).toContain(`next installed 9.0.9, expected ${VERSION}`);
    expect(s.ledger().steps['verify-next'].failed).toBe(`next installed 9.0.9, expected ${VERSION}`);
  });

  // V5-14 #477
  it('the ordinary installed outcome includes the packaged prebuilds manifest: without it the run is refused', () => {
    const s = staged();
    s.setState({ noManifest: true });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(r.out).toContain('prebuilds/manifest.json missing from installed package');
  });

  // V5-14 #472
  it('publication follows the supported procedure: a version already on the registry without a ledger intent is never republished', () => {
    const s = staged();
    s.setState({ versions: [VERSION], integrity: 'sha512-REGISTRY' });
    const r = s.run();
    expect(r.status).toBe(1);
    expect(calls(s).some((a) => a.startsWith('publish'))).toBe(false);
    expect(s.ledger().steps['publish-next'].failed).toContain('already exists');
  });

  // V5-14 #466
  it('the final report binds the artifact to the checkout candidate fingerprint', () => {
    const s = staged();
    const fp = s.fingerprint();
    expect(s.run().stdout).toContain(`Ứng viên: ${fp}`);
    fs.appendFileSync(path.join(s.root, 'package.json'), ' ');
    expect(s.fingerprint()).not.toBe(fp);
  });

  // V5-14 #478
  it('ukit update from the supported predecessor is reported verified only with evidence for that predecessor and build', () => {
    const ev = (s, patch = {}) => {
      const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'w151-ev-')), 'u.json');
      fs.writeFileSync(f, JSON.stringify({ ok: true, predecessor: '9.0.0', candidate: VERSION, candidateFingerprint: s.fingerprint(), ...patch }));
      return f;
    };
    const good = staged();
    const g = good.run(['--from', '9.0.0', '--upgrade-evidence', ev(good)]).stdout;
    expect(g).toContain(`Đường cập nhật: 9.0.0 -> ${VERSION} qua ukit update`);
    expect(g).not.toContain('chưa kiểm chứng');
    const bad = staged();
    expect(bad.run(['--from', '9.0.0', '--upgrade-evidence', ev(bad, { ok: false })]).stdout).toContain('chưa kiểm chứng trong lần chạy này');
  });
});

describe('V5-14 delivery report facts and remaining conditions', () => {
  // V5-14 #496
  it('a verified delivery states real version, channel, registry integrity and the clean-install consumer result', () => {
    const s = staged();
    const out = s.run().stdout;
    for (const line of [`Phiên bản: ${VERSION}`, 'Kênh: latest', 'Integrity: sha512-LOCAL', 'Kết quả người dùng cài sạch: đạt (cài sạch từ latest)']) expect(out).toContain(line);
  });

  // V5-14 #496
  it('when latest verification fails the consumer result is not claimed for latest', () => {
    const s = staged();
    const r = s.run([], { FAKE_POST_PUBLISH: 'fail' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('Kết quả người dùng cài sạch: đạt từ kênh next');
    expect(r.stdout).not.toContain('đạt (cài sạch từ latest)');
  });

  // V5-14 #494
  it('the report states the exact final candidate and the platform, node and fixture limits of the verification', () => {
    const s = staged();
    const out = s.run().stdout;
    expect(out).toContain(`Ứng viên: ${s.fingerprint()}`);
    expect(out).toContain(`Giới hạn kiểm chứng: ${process.platform}-${process.arch}, node ${process.version}, cài sạch qua npm trong thư mục tạm`);
  });

  // V5-14 #486
  it('the outcome is summarised in Vietnamese with the concrete verified state', () => {
    const s = staged();
    expect(s.run().stdout).toContain('Trạng thái: đã phát hành và xác minh dùng được từ latest');
  });

  // V5-14 #497
  it('a remaining condition is named by its blocker stage and the safe resume trigger, and resuming does not republish', () => {
    const s = staged();
    s.setState({ installs: '1.2.3' });
    const r = s.run();
    expect(r.stdout).toContain(`Dừng tại verify-next: next installed 1.2.3, expected ${VERSION}`);
    expect(r.stdout).toContain('Điều kiện còn lại / bước tiếp: khắc phục lỗi tại verify-next, rồi chạy lại cùng lệnh');
    s.setState({ ...s.state(), installs: null });
    const again = s.run();
    expect(again.status, again.out).toBe(0);
    expect(calls(s).filter((a) => a.startsWith('publish'))).toEqual(['publish --tag next']);
  });
});
