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

    const linkTarget = path.join(tmpDir, 'src-skills');
    await fs.mkdir(linkTarget);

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
