import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// PROJECT_IMPORTANT §4.3 / V5 delivery 464: `verify-release --post-publish --source-parity` also proves the git tag
// v<version> exists locally and on origin at the same commit and that GitHub's Latest release is that tag.
// Fake npm/git/gh on PATH; no network. 10 cases.
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts/release/verify-release.mjs');
const SHA = 'a'.repeat(40);
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const stub = (bin, name, lines) => {
  fs.writeFileSync(path.join(bin, name), ['#!/bin/sh', ...lines, ''].join('\n'));
  fs.chmodSync(path.join(bin, name), 0o755);
};

function run({ localSha = SHA, remoteSha = SHA, releases = [{ tagName: 'v9.9.9', isLatest: true, isDraft: false, isPrerelease: false }], ghFails = false, flag = true, headSha = localSha, status = '', statusExit = 0, npm = '9.9.9' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-srcpar-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: '9.9.9' }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const view = JSON.stringify({ 'dist-tags': { latest: npm }, 'dist.integrity': 'sha512-AAA' });
  const pack = JSON.stringify([{ version: '9.9.9', integrity: 'sha512-AAA', files: [{ path: 'package.json' }, { path: 'bin/ukit' }] }]);
  stub(bin, 'npm', ['case "$1 $3" in', npm ? `  "view version") echo '${npm}' ;;` : '  "view version") echo "npm error code E404" >&2; exit 1 ;;', `  "view dist-tags") echo '${view}' ;;`, `  "pack --json") echo '${pack}' ;;`, '  *) exit 2 ;;', 'esac']);
  stub(bin, 'git', [
    'case "$1" in',
    headSha ? `  rev-parse) case "$4" in HEAD*) echo '${headSha}' ;; *) ${localSha ? `echo '${localSha}'` : 'exit 1'} ;; esac ;;` : '  rev-parse) exit 1 ;;',
    `  status) printf '${status}'; exit ${statusExit} ;;`,
    // annotated tag: the tag object line, then the peeled commit line
    remoteSha ? `  ls-remote) printf '%s\\trefs/tags/v9.9.9\\n%s\\trefs/tags/v9.9.9^{}\\n' '${'f'.repeat(40)}' '${remoteSha}' ;;` : '  ls-remote) exit 0 ;;',
    '  *) exit 2 ;;',
    'esac',
  ]);
  stub(bin, 'gh', ghFails ? ['echo "gh: not logged in" >&2', 'exit 4'] : [`echo '${JSON.stringify(releases)}'`]);
  const args = [SCRIPT, '--post-publish', ...(flag ? ['--source-parity'] : [])];
  const r = spawnSync(process.execPath, args, {
    cwd: dir, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
  });
  return { status: r.status, out: r.stdout + r.stderr };
}

describe.skipIf(process.platform === 'win32')('verify-release --post-publish --source-parity', () => {
  it('passes when the local tag, the origin tag and GitHub Latest all name the candidate', () => {
    const r = run();
    expect(r.out).toContain(`git tag local  = v9.9.9 ${SHA}`);
    expect(r.out).toContain(`git tag origin = ${SHA}`);
    expect(r.out).toContain('GitHub latest  = v9.9.9');
    expect(r.status, r.out).toBe(0);
  });
  it('fails when origin holds the tag at another commit (or not at all)', () => {
    expect(run({ remoteSha: 'b'.repeat(40) }).status).toBe(1);
    const missing = run({ remoteSha: null });
    expect(missing.status).toBe(1);
    expect(missing.out).toContain('git tag origin = <missing>');
  });
  it('fails when the tag does not exist locally', () => {
    const r = run({ localSha: null });
    expect(r.status).toBe(1);
    expect(r.out).toContain('FAILED: git tag/GitHub Release parity does not match v9.9.9');
  });
  it('fails when GitHub Latest is another release or the tag release is a draft', () => {
    const other = run({ releases: [{ tagName: 'v9.9.9', isLatest: false }, { tagName: 'v9.9.8', isLatest: true }] });
    expect(other.status).toBe(1);
    expect(other.out).toContain('GitHub latest  = v9.9.8');
    const draft = run({ releases: [{ tagName: 'v9.9.9', isLatest: true, isDraft: true }] });
    expect(draft.status).toBe(1);
    expect(draft.out).toContain('tag release is a draft');
  });
  it('fails when the tag is not HEAD (the packed tree is another commit)', () => {
    const r = run({ headSha: 'c'.repeat(40) });
    expect(r.status).toBe(1);
    expect(r.out).toContain(`git HEAD       = ${'c'.repeat(40)}`);
    expect(r.out).toContain('FAILED: git tag/GitHub Release parity does not match v9.9.9');
  });
  it('fails when a packaged file differs from HEAD, ignores unpackaged edits', () => {
    const dirty = run({ status: ' M bin/ukit\\0?? docs/notes.md\\0' });
    expect(dirty.status).toBe(1);
    expect(dirty.out).toContain('packaged files differ from HEAD: bin/ukit');
    const clean = run({ status: ' M docs/memory/topics/a.md\\0?? docs/notes.md\\0' });
    expect(clean.status, clean.out).toBe(0);
  });
  it('fails closed when git status cannot be read, and sees the original path of a rename', () => {
    const unreadable = run({ statusExit: 128 });
    expect(unreadable.status).toBe(1);
    expect(unreadable.out).toContain('<git status unavailable>');
    const renamed = run({ status: 'R  docs/moved.md\\0bin/ukit\\0' });
    expect(renamed.status).toBe(1);
    expect(renamed.out).toContain('packaged files differ from HEAD: bin/ukit');
  });
  it('fails closed when gh cannot be read', () => {
    const r = run({ ghFails: true });
    expect(r.status).toBe(1);
    expect(r.out).toContain('GitHub latest  = <unavailable>');
  });
  it('without the flag, registry-only post-publish behaviour is unchanged', () => {
    const r = run({ localSha: null, ghFails: true, flag: false });
    expect(r.status).toBe(0);
    expect(r.out).not.toContain('git tag local');
  });
  it('UVE:768 tag and GitHub Release never stand in for the npm delivery, nor npm for them: each is its own check', () => {
    // GitHub side complete, npm without the version or with another one as latest: not delivered, and the npm check says so
    for (const npm of [null, '9.9.8']) {
      const r = run({ npm });
      expect(r.status, r.out).not.toBe(0);
      expect(r.out).toMatch(/npm/i);
      expect(r.out).not.toContain('git tag/GitHub Release parity does not match');
    }
    // npm delivered, GitHub side missing: the npm check passes on its own, the source check refuses
    const gh = run({ releases: [] });
    expect(gh.status).toBe(1);
    expect(gh.out).toContain('FAILED: git tag/GitHub Release parity does not match v9.9.9');
    expect(run({ releases: [], localSha: null, flag: false }).status).toBe(0);
  });
});
