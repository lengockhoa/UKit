import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

// One real `npm pack` of this checkout (no publish, no network): the packed candidate is inspected as shipped.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
let work; let pkgDir; let packed;
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

beforeAll(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w34-pack-'));
  const r = spawnSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work, ROOT], {
    cwd: work, encoding: 'utf8', timeout: 120_000, env: { ...process.env, npm_config_cache: path.join(work, 'cache') },
  });
  expect(r.status, r.stderr).toBe(0);
  packed = JSON.parse(r.stdout)[0];
  fs.mkdirSync(path.join(work, 'x'));
  expect(spawnSync('tar', ['-xzf', path.join(work, packed.filename), '-C', path.join(work, 'x')]).status).toBe(0);
  pkgDir = path.join(work, 'x', 'package');
}, 150_000);
afterAll(() => { if (work) fs.rmSync(work, { recursive: true, force: true }); });

describe('the exact packed package', () => {
  // V5-11 #145
  it('ships every prebuilt native artifact with the hash and size its manifest and SHA256SUMS declare', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'prebuilds/manifest.json'), 'utf8'));
    const sums = Object.fromEntries(fs.readFileSync(path.join(pkgDir, 'prebuilds/SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/).reverse()));
    const targets = Object.entries(manifest.targets);
    expect(targets.length).toBeGreaterThanOrEqual(8);
    for (const [target, meta] of targets) {
      const name = target.startsWith('win32') ? 'ukit-native.exe' : 'ukit-native';
      const file = path.join(pkgDir, 'prebuilds', target, name);
      expect(fs.existsSync(file), target).toBe(true);
      expect(sha(file), target).toBe(meta.sha256);
      expect(fs.statSync(file).size, target).toBe(meta.size);
      expect(sums[`${target}/${name}`], target).toBe(meta.sha256);
    }
  });

  // V5-13 #184
  it('carries the source version and byte-identical copies of every packed source file', () => {
    expect(JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version).toBe(PKG.version);
    expect(packed.version).toBe(PKG.version);
    const diffs = packed.files.map((f) => f.path).filter((p) => p !== 'package.json')
      .filter((p) => sha(path.join(pkgDir, p)) !== sha(path.join(ROOT, p)));
    expect(diffs).toEqual([]);
  });

  // V5-13 #187
  it('keeps task scaffolding, tests, docs and runtime state out of the consumer package', () => {
    const paths = packed.files.map((f) => f.path);
    const leaked = paths.filter((p) => /^(tests|docs|\.ukit|\.cache|\.claude|\.codex|\.omp)\//.test(p) || /^(STATUS|WORKLOG|TASKS|PLAN)\.md$/.test(p) || /^docs\//.test(p) || /^template_project\/\.ukit\//.test(p));
    expect(leaked).toEqual([]);
    expect(paths).toContain('bin/ukit');
  });

  // V5-11 #445
  // V5-13 #445
  // V5-13 #87
  it('the packed src twin and the packed template runtime are the same canonical implementation', async () => {
    const twinSrc = fs.readFileSync(path.join(pkgDir, 'src/decision/accept.js'), 'utf8');
    expect(twinSrc).toMatch(/export \* from '\.\.\/\.\.\/template_project\/\.claude\/ukit\/index\/decision-accept\.mjs'/);
    const twin = await import(pathToFileURL(path.join(pkgDir, 'src/decision/accept.js')).href);
    const canon = await import(pathToFileURL(path.join(pkgDir, 'template_project/.claude/ukit/index/decision-accept.mjs')).href);
    const fns = Object.keys(canon).filter((k) => typeof canon[k] === 'function');
    expect(fns.length).toBeGreaterThan(0);
    for (const k of fns) expect(twin[k], k).toBe(canon[k]);
    expect(sha(path.join(pkgDir, 'template_project/.claude/ukit/index/decision-accept.mjs')))
      .toBe(sha(path.join(ROOT, 'template_project/.claude/ukit/index/decision-accept.mjs')));
  });
});
