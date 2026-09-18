import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { applyDiffResults, isTccProtectedPath } from '../../src/core/applyPlan.js';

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

describe('applyDiffResults — exclusive create for skip entries (TASK-040)', () => {
  function skipCreateEntry(overrides = {}) {
    return {
      id: 'project-important',
      type: 'config',
      action: 'create',
      targetPath: path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
      mergeStrategy: 'skip',
      renderedContent: '# Project Important Instructions\n',
      requires: [],
      ...overrides,
    };
  }

  it('creates the seed when the path is absent', async () => {
    const entry = skipCreateEntry();
    const { writes } = await applyDiffResults([entry], { projectRoot: tmpDir });

    const content = await fs.readFile(entry.targetPath, 'utf8');
    expect(content).toBe('# Project Important Instructions\n');
    expect(writes).toHaveLength(1);
    expect(writes[0].action).toBe('create');
  });

  it('race: target appearing post-diff is skipped — no rewrite, no chmod, no tracked write', async () => {
    const targetPath = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
    const ownerBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('# owner edits\r\nno trailing newline'),
    ]);
    await fs.writeFile(targetPath, ownerBytes);
    await fs.chmod(targetPath, 0o600);
    const beforeMode = (await fs.stat(targetPath)).mode & 0o777;

    const entry = skipCreateEntry({ targetPath });
    const { writes, skippedUpdates, skippedByAction } = await applyDiffResults([entry], {
      projectRoot: tmpDir,
    });

    const after = await fs.readFile(targetPath);
    expect(after.equals(ownerBytes)).toBe(true);
    expect((await fs.stat(targetPath)).mode & 0o777).toBe(beforeMode);
    expect(writes).toHaveLength(0);
    expect(skippedUpdates).toBe(1);
    expect(skippedByAction.create).toBe(1);
  });

  it('race: symlink appearing post-diff is not replaced', async () => {
    const realFile = path.join(tmpDir, 'real.md');
    await fs.writeFile(realFile, '# real\n');
    const targetPath = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
    await fs.symlink(realFile, targetPath);

    const { writes, skippedByAction } = await applyDiffResults(
      [skipCreateEntry({ targetPath })],
      { projectRoot: tmpDir },
    );

    const stat = await fs.lstat(targetPath);
    expect(stat.isSymbolicLink()).toBe(true);
    expect(writes).toHaveLength(0);
    expect(skippedByAction.create).toBe(1);
  });

  it('race: directory appearing post-diff is not replaced and install continues', async () => {
    const targetPath = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
    await fs.mkdir(targetPath);

    const { writes, skippedByAction } = await applyDiffResults(
      [skipCreateEntry({ targetPath })],
      { projectRoot: tmpDir },
    );

    expect((await fs.lstat(targetPath)).isDirectory()).toBe(true);
    expect(writes).toHaveLength(0);
    expect(skippedByAction.create).toBe(1);
  });

  it('still overwrites for non-skip create entries (no regression)', async () => {
    const targetPath = path.join(tmpDir, 'managed.md');
    await fs.writeFile(targetPath, 'stale');
    const entry = {
      id: 'managed',
      type: 'config',
      action: 'create',
      targetPath,
      mergeStrategy: 'overwrite_with_backup',
      renderedContent: 'fresh',
      requires: [],
    };
    await applyDiffResults([entry], { projectRoot: tmpDir });
    expect(await fs.readFile(targetPath, 'utf8')).toBe('fresh');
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

// case 6 (TASK-007): TCC_PROTECTED_PREFIXES is matched by string prefix, so the
// lookalike boundary is worth pinning explicitly.
describe('omp adapter — TCC protection boundary (TASK-007)', () => {
  it('protects .omp/ but not a lookalike sibling directory', () => {
    expect(isTccProtectedPath('.omp/config.yml')).toBe(true);
    expect(isTccProtectedPath('.omp/agents/code-reviewer.md')).toBe(true);

    // '.omp-backup/' must NOT inherit protection just by sharing a prefix.
    expect(isTccProtectedPath('.omp-backup/config.yml')).toBe(false);
    expect(isTccProtectedPath('.ompconfig')).toBe(false);
  });

  it('matches a nested .omp/ segment exactly as it does for .codex/', () => {
    // The helper matches '/<prefix>' anywhere so that absolute project paths
    // (/home/u/proj/.omp/x) are protected. A nested 'src/.omp/x' therefore also
    // matches -- pre-existing, deliberate, and identical for every prefix.
    expect(isTccProtectedPath('src/.omp/x')).toBe(isTccProtectedPath('src/.codex/x'));
    expect(isTccProtectedPath('src/.omp/x')).toBe(true);
  });

  it('still protects the other two prefixes', () => {
    expect(isTccProtectedPath('.codex/README.md')).toBe(true);
    expect(isTccProtectedPath('.antigravity/README.md')).toBe(true);
  });
});
