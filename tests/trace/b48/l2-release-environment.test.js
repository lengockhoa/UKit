// @test-size large
// Part 2 section 17: "The long-term requirement is to remove manual environment reconstruction as a normal release dependency."
// The real prepare-release-worktree command on a copy of this repository: one command makes the environment a release verification
// needs, and the same command makes it whole again after its parts were lost. Nothing is prepared by hand in between.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostless, REPO } from './l5-installed.js';

const shallow = spawnSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: REPO, encoding: 'utf8' }).stdout?.trim() !== 'false'; // the consistency check needs the history
describe.skipIf(process.platform === 'win32' || shallow)('UVE part 2: the release environment is rebuilt by one command', () => {
  let base; let tmp; let dir; let sha; let first; let again; let lost; const seen = {};
  const has = (rel) => fs.existsSync(path.join(dir, rel));
  const PARTS = ['node_modules/vitest/package.json', 'node_modules/.ukit-lock-hash', '.claude/settings.json', '.claude/ukit/index/test-batches.mjs', '.codex', '.omp/hooks/pre/ukit-bridge.js', '.cache/index/tests-map.json', '.ukit/storage/config.json', 'CLAUDE.md', 'src'];
  const state = () => ({ parts: PARTS.filter(has), realModules: !fs.lstatSync(path.join(dir, 'node_modules')).isSymbolicLink(), head: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.trim(), product: spawnSync('git', ['status', '--porcelain', '--', 'src', 'scripts', 'tests', 'package.json'], { cwd: dir, encoding: 'utf8' }).stdout });
  beforeAll(async () => {
    // Not below the temp folder: the command refuses such a place, because release tests behave differently there.
    const at = path.join(REPO, '.ukit/storage'); fs.mkdirSync(at, { recursive: true }); base = fs.mkdtempSync(path.join(at, 'l2-env-')); dir = path.join(base, 'release');
    // A clone keeps the history, which the command's own consistency check reads; the files of the working tree go on top of it.
    const source = path.join(base, 'source'); const git = (a, cwd = source) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
    git(['clone', '-q', '--shared', REPO, source], base);
    for (const f of git(['ls-files', '-z', '-m', '-d', '-o', '--exclude-standard'], REPO).split('\0').filter(Boolean)) { const to = path.join(source, f); if (fs.existsSync(path.join(REPO, f))) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(path.join(REPO, f), to, { verbatimSymlinks: true }); } else fs.rmSync(to, { force: true }); }
    git(['add', '-A']); git(['-c', 'user.name=x', '-c', 'user.email=x@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'the working tree']);
    const link = path.join(source, 'node_modules'); const modules = fs.realpathSync(path.join(REPO, 'node_modules')); fs.rmSync(link, { recursive: true, force: true });
    spawnSync('cp', ['-R', modules, link]); sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).stdout.trim();
    fs.mkdirSync(path.join(base, 'home')); tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-env-')); // outside this repository: hooks of a sandbox below it would read this repository's git state
    const env = { ...hostless(), HOME: path.join(base, 'home'), CODEX_HOME: path.join(base, 'home/.codex'), TMPDIR: tmp };
    for (const k of Object.keys(env)) if (/^(VITEST|NODE_ENV$|TEST$|UKIT_(?!CODEX_PLUGIN))/.test(k)) delete env[k];
    const prepare = () => new Promise((ok) => { const c = spawn(process.execPath, [path.join(REPO, 'scripts/release/prepare-release-worktree.mjs'), '--ref', sha, '--dir', dir, '--source', source], { cwd: source, env }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (status) => ok({ status, out })); });
    first = await prepare(); if (first.status !== 0) return; seen.first = state();
    for (const f of ['node_modules/vitest', 'node_modules/.ukit-lock-hash', '.claude', '.omp', '.cache', '.ukit']) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    fs.appendFileSync(path.join(dir, 'package.json'), 'left over from an earlier attempt'); lost = PARTS.filter((f) => !has(f));
    again = await prepare(); if (again.status === 0) seen.again = state();
  }, 1_500_000);
  afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); if (base) fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  it('UVE-P2:L323 one command makes a complete release environment of a commit, and its own check passes there', () => {
    expect(first.status, first.out.slice(-3000)).toBe(0); expect(first.out).toContain('preflight PASS');
    expect(seen.first).toEqual({ parts: PARTS, realModules: true, head: sha, product: '' });
  });
  it('UVE-P2:L323 after packages, tools, index, settings and a source file were lost or damaged, the same command restores all of them', () => {
    expect(again, 'the first command did not succeed, so nothing was damaged and restored').toBeDefined();
    expect(lost.length).toBeGreaterThanOrEqual(6); expect(again.status, again.out.slice(-3000)).toBe(0); expect(again.out).toContain('preflight PASS');
    expect(seen.again).toEqual({ parts: PARTS, realModules: true, head: sha, product: '' });
  });
});
