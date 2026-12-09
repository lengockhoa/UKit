import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// V5-01/V5-02 476: post-publish verification checks the registry version, the `latest` dist-tag and the
// published tarball integrity against a local pack of the exact candidate (fake npm; no network).
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts/release/verify-release.mjs');
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function run({ version = '9.9.9', latest = '9.9.9', registry = 'sha512-AAA', local = 'sha512-AAA' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-postpub-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: '9.9.9' }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const view = JSON.stringify({ 'dist-tags': { latest }, 'dist.integrity': registry });
  const pack = JSON.stringify([{ version: '9.9.9', integrity: local }]);
  fs.writeFileSync(path.join(bin, 'npm'), [
    '#!/bin/sh',
    'case "$1 $3" in',
    `  "view version") echo '${version}' ;;`,
    `  "view dist-tags") echo '${view}' ;;`,
    `  "pack --json") echo '${pack}' ;;`,
    '  *) exit 2 ;;',
    'esac',
    '',
  ].join('\n'));
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  const r = spawnSync(process.execPath, [SCRIPT, '--post-publish'], {
    cwd: dir, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe.skipIf(process.platform === 'win32')('verify-release --post-publish registry evidence', () => {
  it('passes when version, latest dist-tag and tarball integrity all match the candidate', () => {
    const r = run();
    expect(r.out).toContain('dist-tag latest = 9.9.9');
    expect(r.out).toContain('integrity      = match');
    expect(r.status).toBe(0);
  });
  it('fails when the latest dist-tag points at another version', () => {
    const r = run({ latest: '9.9.8' });
    expect(r.status).toBe(1);
    expect(r.out).toContain('dist-tag latest or tarball integrity does not match');
  });
  it('fails when the published tarball differs from the local candidate pack', () => {
    const r = run({ registry: 'sha512-BBB' });
    expect(r.status).toBe(1);
    expect(r.out).toContain('registry sha512-BBB != local pack sha512-AAA');
  });
  it('version mismatch still fails first, before the dist checks', () => {
    const r = run({ version: '9.9.8' });
    expect(r.status).toBe(1);
    expect(r.out).toContain('registry version 9.9.8 !== package.json 9.9.9');
    expect(r.out).not.toContain('dist-tag latest');
  });
});
