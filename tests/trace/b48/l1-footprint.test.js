// Lane 1: what an installation brings along: declared packages, native crates, lifecycle scripts and downloads.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNativePrebuild } from '../../../src/native/prebuilds.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const pkg = JSON.parse(text('package.json'));
const walk = (d, ext) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' || e.name === 'target' ? [] : walk(`${d}/${e.name}`, ext)) : ext.test(e.name) ? [`${d}/${e.name}`] : []));
/** The declared crates of one Cargo section. */
const crates = (toml, section) => (new RegExp(`^\\[${section}\\]\\n((?:(?!\\[).*\\n?)*)`, 'm').exec(toml)?.[1] ?? '').split('\n').flatMap((l) => /^([\w-]+)\s*=/.exec(l)?.[1] ?? []);
afterEach(() => vi.restoreAllMocks());

describe('what an installation brings along', () => {
  it('UVE:458 one runtime package, and it is what the shipped manifest loader reads its files with', () => {
    expect([Object.keys(pkg.dependencies), Object.keys(pkg.optionalDependencies ?? {}), Object.keys(pkg.peerDependencies ?? {}), pkg.bundledDependencies]).toEqual([['yaml'], [], [], undefined]);
    expect(text('src/manifest/loadManifest.js')).toMatch(/from 'yaml'/);
    // The engine that lands in projects runs without any package: every import is relative or part of Node.
    const foreign = walk('template_project/.claude/ukit/index', /\.mjs$/).flatMap((f) => [...text(f).matchAll(/^\s*(?:import|export)\s[^'"\n]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]).filter((s) => !/^(?:\.|node:)/.test(s)).map((s) => `${f} ${s}`));
    expect(foreign).toEqual([]);
  });

  it('UVE:453 every declared package and every native crate is used by the code that ships', () => {
    const js = [...walk('src', /\.m?js$/), ...walk('bin', /\.m?js$/)].map(text).join('\n');
    expect(Object.keys(pkg.dependencies).filter((d) => !js.includes(`from '${d}'`))).toEqual([]);
    for (const c of ['ukit-core', 'ukit-native']) {
      const src = walk(`native/crates/${c}/src`, /\.rs$/).map((f) => text(f).split(/^#\[cfg\(test\)\]/m)[0]).join('\n'); // product code, not its unit tests
      const declared = crates(text(`native/crates/${c}/Cargo.toml`), 'dependencies'); expect(declared.length).toBeGreaterThan(0);
      expect(declared.filter((d) => !new RegExp(`\\b${d.replace(/-/g, '_')}::`).test(src)), c).toEqual([]);
    }
  });

  it('UVE:071 installing runs no lifecycle script and opens no connection: the native file comes out of the package itself', async () => {
    expect(Object.keys(pkg.scripts).filter((s) => /^(?:pre|post)?(?:install|prepare)$/.test(s))).toEqual([]);
    const connect = vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(() => { throw new Error('no network during installation'); });
    await expect(fetch('http://127.0.0.1:59999/')).rejects.toThrow(); expect(connect).toHaveBeenCalled(); connect.mockClear(); // the trap sees fetch, too
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-foot-'));
    try { const r = await installNativePrebuild({ packageRoot: ROOT, projectRoot: project }); expect(r.status, JSON.stringify(r)).toBe('installed'); } finally { fs.rmSync(project, { recursive: true, force: true }); }
    expect(connect).not.toHaveBeenCalled();
  });

  it('UVE:062 everything is published under the one existing package name', () => {
    expect(pkg.name).toBe('@ngockhoale/ukit');
    const others = execFileSync('git', ['ls-files', '*package.json'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && f !== 'package.json' && !f.startsWith('tests/'));
    expect(others.filter((f) => JSON.parse(text(f)).private !== true)).toEqual([]);
    expect(walk('scripts/release', /\.m?js$/).flatMap((f) => [...text(f).matchAll(/@ngockhoale\/[\w-]+/g)].map((m) => m[0])).filter((n) => n !== pkg.name)).toEqual([]);
  });
});
