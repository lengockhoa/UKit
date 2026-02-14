import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { diffInstallPlan } from '../../src/core/diffPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-diff-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function entry(overrides = {}) {
  return {
    id: 'test',
    targetPath: path.join(tmpDir, 'test.md'),
    renderedContent: '# Hello\n',
    mergeStrategy: 'overwrite_with_backup',
    ...overrides,
  };
}

describe('diffInstallPlan', () => {
  it('marks new files as create', async () => {
    const plan = { entries: [entry()] };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('create');
    expect(results[0].exists).toBe(false);
  });

  it('marks unchanged files as unchanged', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Hello\n');
    const plan = { entries: [entry({ targetPath, renderedContent: '# Hello\n' })] };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('unchanged');
    expect(results[0].exists).toBe(true);
  });

  it('marks changed files as update for overwrite_with_backup', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Old\n');
    const plan = {
      entries: [entry({ targetPath, renderedContent: '# New\n' })],
    };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('update');
  });

  it('marks changed files as skip for skip strategy', async () => {
    const targetPath = path.join(tmpDir, 'existing.md');
    await fs.writeFile(targetPath, '# Old\n');
    const plan = {
      entries: [
        entry({ targetPath, renderedContent: '# New\n', mergeStrategy: 'skip' }),
      ],
    };
    const results = await diffInstallPlan(plan);
    expect(results[0].action).toBe('skip');
  });

  describe('append merge strategy', () => {
    it('marks as create when file does not exist', async () => {
      const plan = {
        entries: [entry({ mergeStrategy: 'append' })],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
    });

    it('marks as unchanged when content already present', async () => {
      const targetPath = path.join(tmpDir, 'hook.md');
      await fs.writeFile(targetPath, '# Existing\n# Hello\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# Hello\n',
            mergeStrategy: 'append',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks as update when content not yet present', async () => {
      const targetPath = path.join(tmpDir, 'hook.md');
      await fs.writeFile(targetPath, '# Existing only\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# New content\n',
            mergeStrategy: 'append',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
    });
  });

  describe('prepend merge strategy', () => {
    it('marks as create when file does not exist', async () => {
      const plan = {
        entries: [entry({ mergeStrategy: 'prepend' })],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('create');
    });

    it('marks as unchanged when content already present at start', async () => {
      const targetPath = path.join(tmpDir, 'project.md');
      await fs.writeFile(targetPath, '# Hello\n# Existing\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# Hello\n',
            mergeStrategy: 'prepend',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('unchanged');
    });

    it('marks as update when content not present at start', async () => {
      const targetPath = path.join(tmpDir, 'project.md');
      await fs.writeFile(targetPath, '# Existing only\n');
      const plan = {
        entries: [
          entry({
            targetPath,
            renderedContent: '# New intro\n',
            mergeStrategy: 'prepend',
          }),
        ],
      };
      const results = await diffInstallPlan(plan);
      expect(results[0].action).toBe('update');
    });
  });

  it('processes multiple entries', async () => {
    const plan = {
      entries: [
        entry({ id: 'a', targetPath: path.join(tmpDir, 'a.md') }),
        entry({ id: 'b', targetPath: path.join(tmpDir, 'b.md') }),
      ],
    };
    const results = await diffInstallPlan(plan);
    expect(results).toHaveLength(2);
    expect(results[0].action).toBe('create');
    expect(results[1].action).toBe('create');
  });
});
