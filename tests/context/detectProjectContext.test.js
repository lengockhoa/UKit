import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ctx-'));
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
