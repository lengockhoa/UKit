// UVE:762: npm publishes packages one by one, so a release of several packages can stop halfway. UKit ships one package that
// carries every native target, and a release stopped at any npm call continues without a second publish.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NATIVE_TARGETS, binaryNameFor } from '../../../src/native/prebuilds.js';
import { runStagedRelease } from '../../../scripts/release/staged-release-core.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const dirs = []; const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'one-package-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

/** A registry that dies at the n-th npm call, before or after that call took effect. `latest` may only follow a verified version. */
function registry(at, landed) {
  const s = { calls: 0, versions: [], tags: { latest: '1.0.0' }, verified: [], early: false };
  const effect = ([cmd, a, b, c]) => {
    if (cmd === 'config') return { status: 0, stdout: 'https://registry.npmjs.org/\n' };
    if (cmd === 'view' && b === 'version') return s.versions.includes(a.split('@').pop()) ? { status: 0, stdout: '2.0.0\n' } : { status: 1, stdout: '' };
    if (cmd === 'view') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (cmd === 'publish') { s.versions.push('2.0.0'); s.tags[b] = '2.0.0'; } else if (cmd === 'dist-tag') { s.early ||= !s.verified.includes('next'); s.tags[c] = '2.0.0'; } else throw new Error(`unexpected npm ${cmd}`);
    return { status: 0, stdout: '' };
  };
  s.npm = (args) => { s.calls += 1; if (s.calls !== at) return effect(args); if (landed) effect(args); throw new Error('stopped here'); };
  s.verify = (tag) => { s.verified.push(tag); return { ok: s.tags[tag] === '2.0.0' }; };
  return s;
}

describe('one package per release', () => {
  it('UVE:762 the package needs no second package of its own and carries the binary of every target', () => {
    const scope = pkg.name.split('/')[0]; const other = ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies'].flatMap((k) => Object.keys(pkg[k] ?? {})).filter((n) => n.startsWith(`${scope}/`));
    expect([other, pkg.workspaces]).toEqual([[], undefined]);
    const root = tmp(); fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version, files: pkg.files }));
    const binaries = NATIVE_TARGETS.map((t) => `prebuilds/${t.key}/${binaryNameFor(t.platform)}`);
    for (const f of [...binaries, 'prebuilds/manifest.json']) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), 'x'); }
    const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--offline', '--ignore-scripts'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, npm_config_cache: path.join(root, '..', `${path.basename(root)}-cache`) } });
    dirs.push(`${root}-cache`); const packs = JSON.parse(r.stdout);
    expect(packs).toHaveLength(1); expect(packs[0].files.map((f) => f.path)).toEqual(expect.arrayContaining([...binaries, 'prebuilds/manifest.json'])); expect(binaries).toHaveLength(8);
  });

  it('UVE:762 stopped at any npm call, before or after it took effect, the release continues to one published version', () => {
    const go = (s, ledgerPath) => runStagedRelease({ pkg: '@x/one', version: '2.0.0', npm: s.npm, ledgerPath, verify: s.verify });
    const whole = registry(0, false); expect(go(whole, path.join(tmp(), 'l.json')).ok).toBe(true); expect(whole.calls).toBeGreaterThan(4);
    for (let at = 1; at <= whole.calls; at += 1) for (const landed of [false, true]) {
      const s = registry(at, landed); const ledger = path.join(tmp(), 'l.json');
      expect(() => go(s, ledger), `call ${at}`).toThrow('stopped here');
      expect(s.tags.latest === '1.0.0' || s.verified.includes('next'), `latest moved early at call ${at}`).toBe(true);
      expect(go(s, ledger).ok, `call ${at}, landed ${landed}`).toBe(true);
      expect([s.versions, s.tags, s.early], `call ${at}, landed ${landed}`).toEqual([['2.0.0'], { latest: '2.0.0', next: '2.0.0' }, false]);
    }
  });
});
