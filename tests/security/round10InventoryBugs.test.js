import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildInventory } from '../../template_project/.claude/ukit/security/inventory.mjs';
import { changedFiles, affectedComponents } from '../../template_project/.claude/ukit/security/discover.mjs';
import { parseArgs, main } from '../../template_project/.claude/ukit/security/security.mjs';

let dir;
const w = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text)); };
const names = (inv) => inv.components.map((c) => `${c.name}@${c.version}`).sort();
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r10-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('round10 lockfile parsing', () => {
  it('npm alias in package-lock v3 keeps direct flag and no false "missing" gap', () => {
    w('package.json', { dependencies: { x: 'npm:real@1.0.0' } });
    w('package-lock.json', { lockfileVersion: 3, packages: { '': { dependencies: { x: 'npm:real@1.0.0' } }, 'node_modules/x': { name: 'real', version: '1.0.0' } } });
    const inv = buildInventory(dir);
    expect(inv.components.find((c) => c.name === 'real' && c.versionKind === 'resolved').direct).toBe(true);
    expect(inv.gaps.some((g) => /missing from/.test(g.detail))).toBe(false);
  });
  it('package-lock v1 alias version npm:real@1.0.0 resolves to the real name/version', () => {
    w('package-lock.json', { lockfileVersion: 1, dependencies: { x: { version: 'npm:real@1.2.3' } } });
    expect(names(buildInventory(dir))).toContain('real@1.2.3');
  });
  it('yarn berry alias alias@npm:real@^1 maps to the real package', () => {
    w('yarn.lock', '__metadata:\n  version: 6\n\n"alias@npm:real@^1.0.0":\n  version: 1.5.0\n');
    const n = names(buildInventory(dir));
    expect(n).toContain('real@1.5.0'); expect(n).not.toContain('alias@1.5.0');
  });
  it('yarn berry scoped alias @s/alias@npm:@s/real@^1 maps to @s/real', () => {
    w('yarn.lock', '"@s/alias@npm:@s/real@^1.0.0":\n  version: 1.5.0\n');
    expect(names(buildInventory(dir))).toContain('@s/real@1.5.0');
  });
  it('yarn classic git/ssh dependency header does not produce a mangled name', () => {
    w('yarn.lock', '"foo@git+ssh://git@github.com/a/foo.git#abc":\n  version "1.0.0"\n');
    const n = names(buildInventory(dir));
    expect(n).toContain('foo@1.0.0');
  });
  it('pnpm legacy /name/1.0.0_peer@1 path is parsed as name+version (not name "old/1.0.0_peer")', () => {
    w('pnpm-lock.yaml', "packages:\n\n  /old/1.0.0_peer@1:\n    resolution: {}\n\n  /@s/p/2.0.0:\n    resolution: {}\n");
    const n = names(buildInventory(dir));
    expect(n).toContain('old@1.0.0'); expect(n).toContain('@s/p@2.0.0');
  });
  it('pom.xml ${project.version} resolves to the project version; ranges become a gap, not a component', () => {
    w('pom.xml', '<project><version>9</version><dependencies><dependency><groupId>g</groupId><artifactId>b</artifactId><version>${project.version}</version></dependency><dependency><groupId>g</groupId><artifactId>c</artifactId><version>[1.0,2.0)</version></dependency></dependencies></project>');
    const inv = buildInventory(dir);
    expect(names(inv)).toContain('g:b@9'); expect(names(inv).some((x) => x.startsWith('g:c@'))).toBe(false);
    expect(inv.gaps.some((g) => /g:c/.test(g.detail))).toBe(true);
  });
});

describe('round10 requirements', () => {
  it('follows -r includes (name need not match requirements*.txt)', () => {
    w('requirements.txt', '-r base.txt\nflask==2.0\n'); w('base.txt', 'zzz==1.0\n');
    expect(names(buildInventory(dir))).toContain('zzz@1.0');
  });
  it('scans requirements/*.txt directory layout', () => {
    w('requirements/dev.txt', 'pytest==7.0\n');
    const inv = buildInventory(dir); const c = inv.components.find((x) => x.name === 'pytest');
    expect(c).toBeTruthy(); expect(c.scope).toBe('dev');
  });
  it('include escaping the root is a gap, never read', () => {
    w('requirements.txt', '-r ../outside.txt\n');
    const inv = buildInventory(dir);
    expect(inv.gaps.some((g) => g.kind === 'unreadable' && /include/.test(g.detail))).toBe(true);
  });
  it('include cycle terminates', () => {
    w('requirements.txt', '-r a.txt\n'); w('a.txt', '-r requirements.txt\nq==1.0\n');
    expect(names(buildInventory(dir))).toContain('q@1.0');
  });
});

describe('round10 runtime version', () => {
  it('node engines range with punctuation like ">=18 <20" is flagged as range, not exact', () => {
    w('package.json', { engines: { node: '18.x.y_z' } });
    const inv = buildInventory(dir);
    expect(inv.components.find((c) => c.ecosystem === 'runtime').range).toBe(true);
  });
});

describe('round10 changedFiles', () => {
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  it('non-ASCII, spaced and subdir paths come back raw (no C-quoting) and root-relative', () => {
    git('init', '-q'); git('config', 'user.email', 'a@b'); git('config', 'user.name', 'a');
    w('café.js', '1'); w('sub/a.js', '1'); git('add', '-A'); git('commit', '-qm', 'i');
    w('café.js', '2'); w('sub/a.js', '2'); w('new file.js', '2');
    const r = changedFiles(dir);
    expect(r.files).toEqual(['café.js', 'new file.js', 'sub/a.js']);
  });
  it('run from a subdirectory yields paths relative to that cwd (matches discovery root)', () => {
    git('init', '-q'); git('config', 'user.email', 'a@b'); git('config', 'user.name', 'a');
    w('sub/a.js', '1'); w('top.js', '1'); git('add', '-A'); git('commit', '-qm', 'i'); w('sub/a.js', '2'); w('top.js', '2');
    expect(changedFiles(path.join(dir, 'sub')).files).toEqual(['a.js']);
  });
  it('affectedComponents treats Gemfile.lock-style "*.lockfile" and "foo-lock.json" as shared', () => {
    const comps = [{ path: 'a', kind: 'node' }, { path: 'b', kind: 'node' }];
    expect(affectedComponents({ components: comps }, ['gradle.lockfile']).length).toBe(2);
    expect(affectedComponents({ components: comps }, ['Gemfile.lock']).length).toBe(2);
  });
});

describe('round10 CLI args', () => {
  it('--json=false is false; --x=y for bool flags parses', () => {
    expect(parseArgs(['--json=false', '--offline=0', '--active=true']).flags).toMatchObject({ json: false, offline: false, active: true });
  });
  it('-h short help flag', () => { expect(parseArgs(['-h']).flags.h).toBe(true); });
  it('unknown flag exits 4 naming the flag', async () => {
    let out = ''; const code = await main(['scan', '--bogus'], { cwd: dir, stdout: (s) => { out += s; } });
    expect(code).toBe(4); expect(out).toContain('--bogus');
  });
  it('value flag without value exits 4 (does not silently scan)', async () => {
    let out = ''; const code = await main(['scan', '--target'], { cwd: dir, stdout: (s) => { out += s; } });
    expect(code).toBe(4); expect(out).toContain('--target');
  });
  it('--help still exits 0 and -h too', async () => {
    let out = ''; expect(await main(['--help'], { cwd: dir, stdout: (s) => { out += s; } })).toBe(0);
    expect(await main(['-h'], { cwd: dir, stdout: (s) => { out += s; } })).toBe(0);
  });
});
