import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { applyDiffResults } from '../../src/core/applyPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-apply-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('applyDiffResults — link type', () => {
  it('P1: skips link update when target is a real directory (user content protected)', async () => {
    const realDir = path.join(tmpDir, 'skills');
    await fs.mkdir(realDir);
    await fs.writeFile(path.join(realDir, 'IMPORTANT.txt'), 'user content');

    const linkTarget = await fs.mkdtemp(path.join(tmpDir, 'src-skills-'));

    const entry = {
      id: 'adapter/skills',
      type: 'link',
      action: 'update',
      targetPath: realDir,
      linkTarget,
    };

    await applyDiffResults([entry], { projectRoot: tmpDir });

    // Real directory must still exist with user content intact
    const stat = await fs.lstat(realDir);
    expect(stat.isDirectory()).toBe(true);
    expect(stat.isSymbolicLink()).toBe(false);
    const content = await fs.readFile(path.join(realDir, 'IMPORTANT.txt'), 'utf8');
    expect(content).toBe('user content');
  });

  it('replaces existing symlink with updated link on update', async () => {
    const srcA = path.join(tmpDir, 'src-a');
    const srcB = path.join(tmpDir, 'src-b');
    const linkPath = path.join(tmpDir, 'link');
    await fs.mkdir(srcA);
    await fs.mkdir(srcB);
    await fs.symlink(srcA, linkPath);

    const entry = {
      id: 'adapter/link',
      type: 'link',
      action: 'update',
      targetPath: linkPath,
      linkTarget: srcB,
    };

    await applyDiffResults([entry], { projectRoot: tmpDir });

    const stat = await fs.lstat(linkPath);
    expect(stat.isSymbolicLink()).toBe(true);
  });
});

describe('applyDiffResults — mode handling', () => {
  it('Applies file mode from plan entry when writing', async () => {
    const filePath = path.join(tmpDir, 'hook.sh');
    const entry = {
      id: 'hook-script',
      type: 'file',
      action: 'create',
      targetPath: filePath,
      mergeStrategy: 'overwrite_with_backup',
      renderedContent: '#!/bin/bash\necho hello\n',
      requires: [],
      mode: 0o755,
    };

    await applyDiffResults([entry], { projectRoot: tmpDir });

    const stat = await fs.stat(filePath);
    expect(stat.mode & 0o777).toBe(0o755);
  });
});
