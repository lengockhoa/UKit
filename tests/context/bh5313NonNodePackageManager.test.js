import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { detectPackageManager } from '../../src/core/packageManager.js';

// The detected tool is rendered into CLAUDE.md/AGENTS.md as "Use `<pm>`.": a project with no package.json must not get npm.
let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5313-pm-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

const touch = (...names) => Promise.all(names.map((n) => fs.writeFile(path.join(dir, n), '')));

describe('detectPackageManager without a package.json', () => {
  it.each([
    [['pyproject.toml'], 'pip'],
    [['requirements.txt'], 'pip'],
    [['pyproject.toml', 'uv.lock'], 'uv'],
    [['pyproject.toml', 'poetry.lock'], 'poetry'],
    [['Pipfile'], 'pipenv'],
    [['Cargo.toml'], 'cargo'],
    [['go.mod'], 'go'],
  ])('%j -> %s', async (files, expected) => {
    await touch(...files);
    expect(await detectPackageManager(dir, null)).toBe(expected);
  });

  it('keeps npm for an empty folder', async () => {
    expect(await detectPackageManager(dir, null)).toBe('npm');
  });
});

describe('detectPackageManager with a Node manifest', () => {
  it('a package.json next to pyproject.toml still means a Node tool', async () => {
    await touch('pyproject.toml');
    await fs.writeFile(path.join(dir, 'package.json'), '{"name":"app"}');
    expect(await detectPackageManager(dir, { name: 'app' })).toBe('npm');
  });

  it('a Node lockfile wins over Python markers', async () => {
    await touch('requirements.txt', 'pnpm-lock.yaml');
    expect(await detectPackageManager(dir, null)).toBe('pnpm');
  });
});
