import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmpDir;
let projectRoot;
let files;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-m5-hash-'));
  projectRoot = path.join(tmpDir, 'project');
  const homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(homeDir, { recursive: true });
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  await runInstallPipeline({
    packageVersion: '0.1.0-test',
    pathConfig: {
      projectRoot,
      templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
      manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
      userManifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.user.yaml'),
      installMetaPath,
      backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
    },
    dryRun: false,
    homeDir,
  });
  files = JSON.parse(await fs.readFile(installMetaPath, 'utf8')).files;
}, 120_000);

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('M5-S1 managed file hashes', () => {
  it('recorded h equals the on-disk sha256 for every hashed regular file', async () => {
    let checked = 0;
    for (const f of files) {
      if (typeof f.h !== 'string') continue;
      const abs = path.join(projectRoot, f.p);
      const st = await fs.lstat(abs).catch(() => null);
      if (!st?.isFile()) continue;
      expect(createHash('sha256').update(await fs.readFile(abs)).digest('hex'), f.p).toBe(f.h);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('every tracked regular skill file has a hash', async () => {
    let seen = 0;
    for (const f of files.filter((x) => x.p.startsWith('.claude/skills/'))) {
      const st = await fs.lstat(path.join(projectRoot, f.p)).catch(() => null);
      if (st?.isFile() && !st.isSymbolicLink()) {
        seen += 1;
        expect(typeof f.h, f.p).toBe('string');
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
