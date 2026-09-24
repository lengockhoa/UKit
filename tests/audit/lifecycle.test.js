import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { withFileLock, writeJson } from '../../src/core/fileOps.js';
import { loadRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { buildInstallPlan } from '../../src/core/buildPlan.js';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { applyDiffResults } from '../../src/core/applyPlan.js';


let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit-lifecycle-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function createFile(relPath, content = 'content') {
  const full = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content);
  return full;
}

async function exists(relPath) {
  try {
    await fs.lstat(path.join(tmpDir, relPath));
    return true;
  } catch {
    return false;
  }
}

async function markAsInstalled(files) {
  const metaDir = path.join(tmpDir, '.claude', 'ukit', '.ukit');
  await fs.mkdir(metaDir, { recursive: true });
  await fs.writeFile(
    path.join(metaDir, 'install.json'),
    JSON.stringify({ tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(), files }),
  );
}

describe('TASK-002 lifecycle audit', { timeout: 60_000 }, () => {
  // §Test Cases 1 — buildPlan/applyPlan on a fresh temp project produces the
  // documented file set and is idempotent on second run.
  it('buildPlan/applyPlan produces the planned file set and a second diff is all unchanged', async () => {
    const templatesRoot = path.join(tmpDir, 'templates');
    await fs.mkdir(templatesRoot, { recursive: true });
    await fs.writeFile(path.join(templatesRoot, 'managed.txt'), 'managed body\n');
    await fs.writeFile(path.join(templatesRoot, 'seed.txt'), 'seed body\n');

    const manifest = {
      name: 'audit-mini',
      version: 1,
      items: [
        {
          id: 'managed',
          type: 'config',
          sourceTemplate: 'managed.txt',
          targetPath: 'out/managed.txt',
          mergeStrategy: 'overwrite_with_backup',
          enabledByDefault: true,
        },
        {
          id: 'seed',
          type: 'config',
          sourceTemplate: 'seed.txt',
          targetPath: 'out/seed.txt',
          mergeStrategy: 'skip',
          enabledByDefault: true,
        },
      ],
    };

    const planArgs = {
      manifest,
      stackContext: { detectedPacks: [] },
      templatesRoot,
      variables: {},
      projectRoot: tmpDir,
    };

    const plan = await buildInstallPlan(planArgs);
    const firstDiff = await diffInstallPlan(plan);
    expect(firstDiff.map((entry) => entry.action)).toEqual(['create', 'create']);

    const { writes } = await applyDiffResults(firstDiff, {
      backupRoot: path.join(tmpDir, 'backups'),
      projectRoot: tmpDir,
    });
    expect(writes).toHaveLength(2);
    expect(await fs.readFile(path.join(tmpDir, 'out/managed.txt'), 'utf8')).toBe('managed body\n');
    expect(await fs.readFile(path.join(tmpDir, 'out/seed.txt'), 'utf8')).toBe('seed body\n');

    // Second run: no diffs, no duplicate writes.
    const secondDiff = await diffInstallPlan(await buildInstallPlan(planArgs));
    expect(secondDiff.every((entry) => entry.action === 'unchanged' || entry.action === 'skip')).toBe(true);
    const secondApply = await applyDiffResults(secondDiff, {
      backupRoot: path.join(tmpDir, 'backups'),
      projectRoot: tmpDir,
    });
    expect(secondApply.writes).toHaveLength(0);
  });

  // §Test Cases 2 — two concurrent fileOps writers on the same state file are
  // serialized by the lock; the final file is valid JSON with no torn write.
  it('serializes concurrent read-modify-write mutations via withFileLock', async () => {
    const statePath = path.join(tmpDir, 'state.json');
    await writeJson(statePath, { count: 0, writers: [] });

    const writer = (id) => withFileLock(statePath, async () => {
      const current = JSON.parse(await fs.readFile(statePath, 'utf8'));
      current.count += 1;
      current.writers.push(id);
      await writeJson(statePath, current);
      return id;
    }, { staleMs: 30_000, maxWaitMs: 10_000 });

    const results = await Promise.all([writer('a'), writer('b')]);
    const final = JSON.parse(await fs.readFile(statePath, 'utf8')); // must parse — no torn write

    // Lock contract: a writer either applied its mutation or was skipped
    // (journaled). Applied mutations must be exactly the recorded ones.
    const applied = results.filter((value) => value !== undefined);
    expect(final.count).toBe(final.writers.length);
    expect(final.count).toBe(applied.length);
    expect(applied.length).toBeGreaterThanOrEqual(1);
  });

  // §Test Cases 3 — corrupt project .ukit/storage/config.json warns and falls
  // back to defaults instead of throwing.
  it('loadRuntimeConfig warns and falls back to defaults on corrupt project config', async () => {
    const configPath = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, '{broken');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const config = await loadRuntimeConfig(tmpDir, { homeDir: path.join(tmpDir, 'home') });
      expect(config.agent).toBe('claude-code');
      expect(typeof config.version).toBe('string');
      expect(config.compact.enabled).toBe(true);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  // §Test Cases 4 — uninstall removes only UKit-owned files; user-created
  // files inside .claude/ survive.
  it('uninstall removes only tracked files and preserves user files inside .claude/', async () => {
    await markAsInstalled([{ p: 'CLAUDE.md', t: 'config' }]);
    await createFile('CLAUDE.md');
    await createFile('.claude/notes/user-note.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('.claude/notes/user-note.md')).toBe(true);
  });

  // §Test Cases 5 — regression: a tracked FILE path that the user replaced
  // with a real directory must survive uninstall. Link entries already get
  // this protection via removeLinkOnly; file entries went through
  // removeLinkOrDir → fs.rm(recursive) and deleted the user data.
  it('regression: tracked file path replaced by a real directory is preserved on uninstall', async () => {
    await markAsInstalled([{ p: '.claude/ukit/managed.md', t: 'config' }]);
    // User replaced the managed file with a directory holding their own content.
    await createFile('.claude/ukit/managed.md/user-data.txt');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await uninstallUkit({ projectRoot: tmpDir });
    } finally {
      warnSpy.mockRestore();
    }

    expect(await exists('.claude/ukit/managed.md/user-data.txt')).toBe(true);
  });

});
