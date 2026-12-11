// @test-size medium
// Real CLI path of scripts/release/staged-release.mjs with a fake npm on PATH: candidate line and update-path evidence.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { resolveUpdatePath, formatReleaseReportVi } from '../../scripts/release/staged-release-core.mjs';

const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/release/staged-release.mjs');
const posix = process.platform !== 'win32';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w101-cli-')));
  dirs.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"@x/pkg","version":"4.0.0"}\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = path.join(root, '.fakebin');
  fs.mkdirSync(bin);
  // Fake npm: nothing on the registry before publish, publish succeeds, isolated install fails so the run stops
  // at verify-next after printing the report.
  fs.writeFileSync(path.join(bin, 'npm'), `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === 'view') process.exit(1);
if (a[0] === 'pack') { console.log(JSON.stringify([{ integrity: 'sha512-LOCAL' }])); process.exit(0); }
if (a[0] === 'install') { console.error('offline'); process.exit(1); }
process.exit(0);
`, { mode: 0o755 });
  return { root, bin };
}
const cli = ({ root, bin }, extra = []) => {
  const r = spawnSync(process.execPath, [SCRIPT, '--ledger', path.join(root, 'ledger.json'), ...extra], {
    cwd: root, encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  return `${r.stdout}\n${r.stderr}`;
};

describe('staged release CLI prints the exact candidate', () => {
  // V5-11 #494
  it.skipIf(!posix)('V5-11 #494 the real CLI report carries the candidate fingerprint of the checkout', () => {
    const p = project();
    const out = cli(p);
    expect(out).toContain(`Ứng viên: ${candidateFingerprint(p.root)}`);
    expect(out).toContain('Giới hạn kiểm chứng:');
  });

  // V5-16 #494
  it.skipIf(!posix)('V5-16 #494 changing a tracked byte changes the candidate line the CLI prints', () => {
    const p = project();
    const first = cli(p).match(/Ứng viên: (\w+)/)[1];
    fs.writeFileSync(path.join(p.root, 'package.json'), '{"name":"@x/pkg","version":"4.0.0","x":1}\n');
    const second = cli(p, ['--ledger', path.join(p.root, 'ledger2.json')]).match(/Ứng viên: (\w+)/)[1];
    expect(second).not.toBe(first);
  });
});

describe('update path is verified only with upgrade evidence', () => {
  const ok = { ok: true, predecessor: '3.9.0', candidate: '4.0.0', candidateFingerprint: 'fp' };

  // V5-11 #487
  it('V5-11 #487 a bare from claim is labelled unverified in the report', () => {
    const up = resolveUpdatePath({ from: '3.9.0', evidence: null, version: '4.0.0', fingerprint: 'fp' });
    expect(up).toEqual({ from: '3.9.0', verified: false });
    const text = formatReleaseReportVi({ pkg: 'p', version: '4.0.0', state: 'usable' }, { updatePath: up });
    expect(text).toContain('Đường cập nhật: 3.9.0 -> 4.0.0 qua ukit update (chưa kiểm chứng trong lần chạy này)');
  });

  // V5-11 #487
  it('V5-11 #487 passing upgrade evidence naming predecessor and candidate prints the line as verified', () => {
    const up = resolveUpdatePath({ from: '3.9.0', evidence: ok, version: '4.0.0', fingerprint: 'fp' });
    expect(up).toEqual({ from: '3.9.0', verified: true });
    const text = formatReleaseReportVi({ pkg: 'p', version: '4.0.0', state: 'usable' }, { updatePath: up });
    expect(text).toContain('Đường cập nhật: 3.9.0 -> 4.0.0 qua ukit update');
    expect(text).not.toContain('chưa kiểm chứng');
  });

  // V5-11 #487
  it('V5-11 #487 evidence alone supplies the predecessor and a conflicting from stays unverified', () => {
    expect(resolveUpdatePath({ from: null, evidence: ok, version: '4.0.0', fingerprint: 'fp' })).toEqual({ from: '3.9.0', verified: true });
    expect(resolveUpdatePath({ from: '3.1.0', evidence: ok, version: '4.0.0', fingerprint: 'fp' })).toEqual({ from: '3.1.0', verified: false });
  });

  // V5-11 #487
  it('V5-11 #487 failed or other-candidate evidence never verifies the path', () => {
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, ok: false }, version: '4.0.0', fingerprint: 'fp' }).verified).toBe(false);
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, candidate: '3.9.1' }, version: '4.0.0', fingerprint: 'fp' }).verified).toBe(false);
    expect(resolveUpdatePath({ from: null, evidence: null, version: '4.0.0', fingerprint: 'fp' })).toBeNull();
    // No fingerprint (no git checkout) fails closed even when the evidence matches version and predecessor.
    expect(resolveUpdatePath({ from: '3.9.0', evidence: ok, version: '4.0.0' }).verified).toBe(false);
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, candidateFingerprint: undefined }, version: '4.0.0' }).verified).toBe(false);
    // Bound to the exact build: same version from another candidate (or unbound evidence) is not proof for this one.
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, candidateFingerprint: 'aa' }, version: '4.0.0', fingerprint: 'aa' }).verified).toBe(true);
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, candidateFingerprint: 'bb' }, version: '4.0.0', fingerprint: 'aa' }).verified).toBe(false);
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...ok, candidateFingerprint: undefined }, version: '4.0.0', fingerprint: 'aa' }).verified).toBe(false);
  });

  // V5-11 #487
  it.skipIf(!posix)('V5-11 #487 the real CLI reads the evidence file and drops the unverified label only then', () => {
    const p = project();
    const unverified = cli(p, ['--from', '3.9.0']);
    expect(unverified).toContain('3.9.0 -> 4.0.0 qua ukit update (chưa kiểm chứng trong lần chạy này)');
    // Evidence and the second ledger live outside the checkout so they do not change the candidate they are bound to.
    const side = fs.mkdtempSync(path.join(path.dirname(p.root), 'w101-side-')); dirs.push(side);
    const ev = path.join(side, 'upgrade.json');
    const fp = candidateFingerprint(p.root);
    fs.writeFileSync(ev, JSON.stringify({ ok: true, predecessor: '3.9.0', candidate: '4.0.0', candidateFingerprint: 'other-build' }));
    const otherBuild = cli(p, ['--from', '3.9.0', '--upgrade-evidence', ev, '--ledger', path.join(side, 'l1.json')]);
    expect(otherBuild).toContain('3.9.0 -> 4.0.0 qua ukit update (chưa kiểm chứng trong lần chạy này)');
    fs.writeFileSync(ev, JSON.stringify({ ok: true, predecessor: '3.9.0', candidate: '4.0.0', candidateFingerprint: fp }));
    const verified = cli(p, ['--from', '3.9.0', '--upgrade-evidence', ev, '--ledger', path.join(side, 'l2.json')]);
    expect(verified).toContain('Đường cập nhật: 3.9.0 -> 4.0.0 qua ukit update\n');
  });
});
