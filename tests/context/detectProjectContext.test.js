import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ctx-'));
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writePackageJson(data) {
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify(data));
}

describe('detectProjectContext — project name', () => {
  it('uses package.json name when present', async () => {
    await writePackageJson({ name: 'my-app' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.name).toBe('my-app');
  });

  it('falls back to directory basename when no package.json', async () => {
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.name).toBe(path.basename(tmpDir));
  });

  it('falls back to directory basename when package.json has no name', async () => {
    await writePackageJson({ version: '1.0.0' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.name).toBe(path.basename(tmpDir));
  });

  it('falls back to directory basename when package.json name is empty string', async () => {
    await writePackageJson({ name: '' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.name).toBe(path.basename(tmpDir));
  });

  it('returns correct project root', async () => {
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.root).toBe(tmpDir);
  });
});

describe('detectProjectContext — package manager inference', () => {
  it('detects yarn from packageManager field', async () => {
    await writePackageJson({ name: 'app', packageManager: 'yarn@1.22.22' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('yarn');
  });

  it('detects yarn from yarn.lock file', async () => {
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('yarn');
  });

  it('detects pnpm from pnpm-lock.yaml file', async () => {
    await fs.writeFile(path.join(tmpDir, 'pnpm-lock.yaml'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('pnpm');
  });

  it('defaults to npm when no lock file or packageManager field', async () => {
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('npm');
  });

  it('prefers packageManager field over lock file', async () => {
    await writePackageJson({ packageManager: 'yarn@3.0.0' });
    await fs.writeFile(path.join(tmpDir, 'pnpm-lock.yaml'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('yarn');
  });

  it('P1: detects pnpm from packageManager field even without lockfile', async () => {
    await writePackageJson({ name: 'app', packageManager: 'pnpm@9.0.0' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('pnpm');
  });

  it('P1: detects npm from packageManager field even when yarn.lock exists', async () => {
    await writePackageJson({ name: 'app', packageManager: 'npm@10.0.0' });
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('npm');
  });

  it('P1: packageManager pnpm@ field takes priority over yarn.lock', async () => {
    await writePackageJson({ packageManager: 'pnpm@9.0.0' });
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('pnpm');
  });

  it('P1: detects bun from packageManager field', async () => {
    await writePackageJson({ name: 'app', packageManager: 'bun@1.1.0' });
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('bun');
  });

  it('P1: detects bun from bun.lock file', async () => {
    await fs.writeFile(path.join(tmpDir, 'bun.lock'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('bun');
  });

  it('P1: detects bun from bun.lockb file', async () => {
    await fs.writeFile(path.join(tmpDir, 'bun.lockb'), '');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.packageManager).toBe('bun');
  });
});
describe('detectProjectContext — identity read-only contract (C92-C-03/C-04)', () => {
  const registryPath = () =>
    path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json');

  it('case 2/5: resolves read-only by default — no registry write, no alias binding', async () => {
    // Auditor's repro: a read from a generic subdirectory claims its basename
    // as an alias today. Read-only by contract → nothing under the sandboxed
    // home may be created.
    const subdir = path.join(tmpDir, 'repo', 'src');
    await fs.mkdir(subdir, { recursive: true });

    const ctx = await detectProjectContext(subdir, { homeDir });
    expect(ctx.project.id).toBeNull();
    await expect(fs.stat(registryPath())).rejects.toThrow();
    await expect(fs.stat(path.join(homeDir, '.ukit'))).rejects.toThrow();
  });

  it('case 4: reports an existing registry identity without rewriting the registry', async () => {
    const minted = await resolveProjectIdentity(tmpDir, { homeDir, mint: true });
    expect(minted.projectId).toMatch(/^prj_/);
    const before = await fs.readFile(registryPath(), 'utf8');

    const ctx = await detectProjectContext(tmpDir, { homeDir });
    expect(ctx.project.id).toBe(minted.projectId);
    expect(await fs.readFile(registryPath(), 'utf8')).toBe(before);
  });

  it('case 6: forwards homeDir so an opt-in mint stays inside the sandboxed home', async () => {
    const envHome = path.join(tmpDir, 'env-home');
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(envHome);
    try {
      const ctx = await detectProjectContext(tmpDir, { homeDir, mint: true });
      expect(ctx.project.id).toMatch(/^prj_[0-9a-f]{16}$/);
    } finally {
      homedirSpy.mockRestore();
    }

    await expect(fs.stat(registryPath())).resolves.toBeDefined();
    await expect(
      fs.stat(path.join(envHome, '.ukit', 'storage', 'projects', 'registry.json')),
    ).rejects.toThrow();
  });

  it('case 1 shape: mint: true still mints a stable id across calls (install opt-in)', async () => {
    const first = await detectProjectContext(tmpDir, { homeDir, mint: true });
    const second = await detectProjectContext(tmpDir, { homeDir, mint: true });
    expect(first.project.id).toMatch(/^prj_[0-9a-f]{16}$/);
    expect(second.project.id).toBe(first.project.id);
  });
});


describe('detectProjectContext — runtime info', () => {
  it('includes os platform', async () => {
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.os).toBe(process.platform);
  });

  it('includes node version', async () => {
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.runtime.nodeVersion).toBe(process.version);
  });
});
