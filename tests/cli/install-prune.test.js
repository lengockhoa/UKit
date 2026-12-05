import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import readline from 'node:readline/promises';
import { pruneDeselectedAdapters } from '../../src/cli/commands/install.js';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { applyDiffResults } from '../../src/core/applyPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prune-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

async function writeInstallMetadata(files = []) {
  const meta = {
    tool: 'ukit',
    version: '0.0.0-test',
    installedAt: new Date().toISOString(),
    files,
  };
  const installMetaPath = path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json');
  await fs.mkdir(path.dirname(installMetaPath), { recursive: true });
  await fs.writeFile(installMetaPath, JSON.stringify(meta));
}

function createLineMock(answer = 'y') {
  return {
    question: vi.fn().mockResolvedValue(answer),
    close: vi.fn(),
  };
}

function yesIO() {
  return {
    input: { isTTY: true },
    output: { isTTY: true },
  };
}

describe('pruneDeselectedAdapters — removal safety', () => {
  it('does not prune pre-existing adapter files when the project has no UKit install metadata', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));

    const line = createLineMock();
    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(JSON.parse(await fs.readFile(settingsPath, 'utf8'))).toEqual({ fastMode: true });
    expect(result.retainedManagedPaths).toEqual([]);
    expect(line.question).not.toHaveBeenCalled();
  });

  it('removes deselected adapter symlinks and updates metadata', async () => {
    const target = path.join(tmpDir, '.codex', 'skills-target');
    const linkPath = path.join(tmpDir, '.codex', 'skills');
    await fs.mkdir(target, { recursive: true });
    await fs.mkdir(path.dirname(linkPath), { recursive: true });

    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([{ p: '.codex/skills', t: 'link' }]);

    const line = createLineMock();

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    await expect(fs.lstat(linkPath)).rejects.toThrow();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: '.codex/skills', t: 'link' });
    expect(result.retainedManagedPaths).toEqual([]);
    expect(line.question).toHaveBeenCalled();
  });

  it('removes stale tracked descendants under a deselected adapter link path from metadata too', async () => {
    const target = path.join(tmpDir, '.codex', 'skills-target');
    const linkPath = path.join(tmpDir, '.codex', 'skills');
    await fs.mkdir(target, { recursive: true });
    await fs.mkdir(path.dirname(linkPath), { recursive: true });

    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([
      { p: ' .codex/skills ', t: 'link' },
      { p: '.codex/skills/custom/SKILL.md', t: 'skill' },
    ]);

    const line = createLineMock();

    await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: ' .codex/skills ', t: 'link' });
    expect(metadata.files).not.toContainEqual({ p: '.codex/skills/custom/SKILL.md', t: 'skill' });
  });

  it('skips removal when the managed path is a real directory', async () => {
    const realDir = path.join(tmpDir, '.codex', 'skills');
    await fs.mkdir(realDir, { recursive: true });
    await fs.writeFile(path.join(realDir, 'user.md'), 'content');
    await writeInstallMetadata([{ p: '.codex/skills', t: 'link' }]);

    const line = createLineMock();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(await fs.lstat(realDir)).toBeDefined();
    expect(logSpy).toHaveBeenCalledWith(
      '[UKit] Skipping removal of .codex/skills because it is not a symlink. Remove it manually if intended.',
    );

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: '.codex/skills', t: 'link' });
    expect(result.retainedManagedPaths).toEqual([]);
  });

  it('removes deselected managed regular files and updates metadata', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const line = createLineMock();

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    await expect(fs.lstat(settingsPath)).rejects.toThrow();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).not.toContainEqual({ p: '.codex/settings.json', t: 'config' });
    expect(result.retainedManagedPaths).toEqual([]);
  });

  it('returns retained managed paths and keeps metadata when adapter cleanup is skipped in non-interactive mode', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const result = await pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: [],
        io: { input: { isTTY: false }, output: { isTTY: false } },
      });

      expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
      await expect(fs.lstat(settingsPath)).resolves.toBeDefined();

      const metadata = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
      );
      expect(metadata.files).toContainEqual({ p: '.codex/settings.json', t: 'config' });
    } finally {
      logSpy.mockRestore();
    }
  });

  it('returns retained managed paths and keeps metadata when the user declines removal', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const line = createLineMock('n');

    const result = await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: [],
      io: yesIO(),
      createInterface: () => line,
    });

    expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
    await expect(fs.lstat(settingsPath)).resolves.toBeDefined();

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
    );
    expect(metadata.files).toContainEqual({ p: '.codex/settings.json', t: 'config' });
  });

  // Regression: omp's agents are real files in a real directory (omp skips .claude/agents,
  // so they cannot be symlinks like Codex's). While managedPaths carried a single
  // '.omp/agents' entry, removeFileOrLinkOnly refused the directory and returned false,
  // but removeTrackedPathsFromMetadata still dropped every descendant from install.json —
  // leaving six files on disk that UKit no longer knew about.
  it('deselecting omp removes every agent file instead of orphaning the directory', async () => {
    const agentNames = [
      'bug-debugger',
      'code-reviewer',
      'feature-implementer',
      'handoff-planner',
      'ukit-small-task-maintainer',
      'ukit-vision-analyst',
      'ukit-deep-reasoner',
    ];
    const agentPaths = agentNames.map((name) => `.omp/agents/${name}.md`);

    await fs.mkdir(path.join(tmpDir, '.omp', 'agents'), { recursive: true });
    for (const relativePath of agentPaths) {
      await fs.writeFile(path.join(tmpDir, relativePath), `# ${relativePath}\n`);
    }
    await fs.writeFile(path.join(tmpDir, '.omp', 'config.yml'), 'modelRoles: {}\n');
    await writeInstallMetadata([
      ...agentPaths.map((p) => ({ p, t: 'agent' })),
      { p: '.omp/config.yml', t: 'config' },
    ]);

    const line = createLineMock('y');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: ['codex'],
        io: yesIO(),
        createInterface: () => line,
      });

      for (const relativePath of agentPaths) {
        await expect(
          fs.lstat(path.join(tmpDir, relativePath)),
          `${relativePath} should be gone`,
        ).rejects.toThrow();
      }

      // Nothing may be dropped from metadata while still sitting on disk.
      const metadata = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
      );
      expect(metadata.files).toEqual([]);

      expect(logSpy).toHaveBeenCalledWith('[UKit] Removed 8 Oh My Pi (omp) path(s).');
    } finally {
      logSpy.mockRestore();
    }
  });


  // TASK-C92-002 — C92-G-01: the removal loop must iterate the tracked-path–
  // filtered `existingManagedPaths`, not the raw `adapter.managedPaths`. The
  // bug's canonical victim is `.codex/settings.local.json` — a `mergeStrategy:
  // skip` user file that UKit never writes, so it is never in install.json.
  it('untracked user file at a managed path survives the prune (C92-G-01)', async () => {
    const trackedSettings = path.join(tmpDir, '.codex', 'settings.json');
    const trackedReadme = path.join(tmpDir, '.codex', 'README.md');
    const untrackedLocal = path.join(tmpDir, '.codex', 'settings.local.json');
    await fs.mkdir(path.dirname(trackedSettings), { recursive: true });
    await fs.writeFile(trackedSettings, JSON.stringify({ fastMode: true }));
    await fs.writeFile(trackedReadme, '# codex');
    await fs.writeFile(untrackedLocal, JSON.stringify({ telemetry: false }));
    await writeInstallMetadata([
      { p: '.codex/settings.json', t: 'config' },
      { p: '.codex/README.md', t: 'config' },
    ]);

    const line = createLineMock();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      await pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: ['omp'],
        io: yesIO(),
        createInterface: () => line,
      });

      // The untracked user file must still be there — the loop never reaches it.
      await expect(fs.lstat(untrackedLocal)).resolves.toBeDefined();
      await expect(fs.lstat(trackedSettings)).rejects.toThrow();
      await expect(fs.lstat(trackedReadme)).rejects.toThrow();
      expect(logSpy).toHaveBeenCalledWith('[UKit] Removed 2 OpenAI Codex path(s).');

      // install.json must not gain or lose entries for the surviving user file.
      const metadata = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.claude/ukit/.ukit/install.json'), 'utf8'),
      );
      expect(metadata.files).toEqual([]);
    } finally {
      logSpy.mockRestore();
    }
  });

  // A managed-path name is adapter-owned, not file-owned: a user symlink placed
  // at a managed path (never written by applyPlan — a `mergeStrategy: skip` /
  // EEXIST-skip create) is not tracked in install.json and must not be unlinked.
  it('an applyPlan-skipped managed path is not unlinked during deselect prune', async () => {
    const userTarget = path.join(tmpDir, '.codex', 'agents-target');
    const userLink = path.join(tmpDir, '.codex', 'agents');
    const trackedReadme = path.join(tmpDir, '.codex', 'README.md');
    await fs.mkdir(userTarget, { recursive: true });
    await fs.writeFile(trackedReadme, '# codex');
    await fs.symlink(userTarget, userLink, process.platform === 'win32' ? 'junction' : 'dir');
    await writeInstallMetadata([{ p: '.codex/README.md', t: 'config' }]);

    const line = createLineMock();
    await pruneDeselectedAdapters({
      projectRoot: tmpDir,
      optionalToolKeys: ['omp'],
      io: yesIO(),
      createInterface: () => line,
    });

    const stat = await fs.lstat(userLink);
    expect(stat.isSymbolicLink()).toBe(true);
    await expect(fs.lstat(trackedReadme)).rejects.toThrow();
  });

  // BUG-C21-13: readline `question()` never settles on stdin EOF — a stream that
  // ends without a pending newline left `runInstall` idle forever. On EOF the
  // prompt must resolve as the default answer (decline → retain) instead of hanging.
  it('resolves the prompt on stdin EOF instead of hanging (BUG-C21-13)', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const inputStream = new PassThrough();
    inputStream.isTTY = true;
    const outputStream = new PassThrough();
    outputStream.isTTY = true;

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const pending = pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: [],
        io: { input: inputStream, output: outputStream },
        createInterface: (opts) => readline.createInterface(opts),
      });

      // Let the interface arm, then end stdin without answering (Ctrl+D).
      await new Promise((resolve) => setTimeout(resolve, 50));
      inputStream.end();

      const result = await Promise.race([
        pending,
        new Promise((_, reject) => setTimeout(() => reject(new Error('HANG: prompt never settled')), 3000)),
      ]);

      // EOF = default answer (No) → path retained, metadata untouched.
      expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
      await expect(fs.lstat(settingsPath)).resolves.toBeDefined();
    } finally {
      logSpy.mockRestore();
    }
  });

  // BUG-C21-13 second mechanism: a garbage line consumed by the pending
  // question, then EOF — the NEXT question() on the closed interface throws
  // ERR_USE_AFTER_CLOSE. The EOF guard must treat that as decline, not crash.
  it('treats a post-EOF question (ERR_USE_AFTER_CLOSE) as decline, not a crash', async () => {
    const settingsPath = path.join(tmpDir, '.codex', 'settings.json');
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ fastMode: true }, null, 2));
    await writeInstallMetadata([{ p: '.codex/settings.json', t: 'config' }]);

    const inputStream = new PassThrough();
    inputStream.isTTY = true;
    const outputStream = new PassThrough();
    outputStream.isTTY = true;

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const pending = pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: [],
        io: { input: inputStream, output: outputStream },
        createInterface: (opts) => readline.createInterface(opts),
      });

      await new Promise((resolve) => setTimeout(resolve, 50));
      // Garbage answer the first question can't use, then EOF mid-loop: the
      // re-ask races the close; the guarded path must resolve, never throw.
      inputStream.write('not-an-answer\n');
      inputStream.end();

      const result = await Promise.race([
        pending,
        new Promise((_, reject) => setTimeout(() => reject(new Error('HANG: prompt never settled')), 3000)),
      ]);

      expect(result.retainedManagedPaths).toEqual(['.codex/settings.json']);
      await expect(fs.lstat(settingsPath)).resolves.toBeDefined();
    } finally {
      logSpy.mockRestore();
    }
  });

  // TASK-002 / SPEC FR-009 + security rule — a pre-existing opencode.json is a user
  // file now. Prune must never touch it, even when old install metadata tracked it;
  // only `ukit uninstall` may remove it.
  it('never prunes a pre-existing opencode.json, even when old metadata tracked it', async () => {
    const opencodePath = path.join(tmpDir, 'opencode.json');
    const before = '{ "legacy": true }\n';
    await fs.writeFile(opencodePath, before);
    await writeInstallMetadata([
      { p: 'opencode.json', t: 'config' },
      { p: '.codex/settings.json', t: 'config' },
    ]);
    await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.codex', 'settings.json'), '{}\n');

    const line = createLineMock('y');
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await pruneDeselectedAdapters({
        projectRoot: tmpDir,
        optionalToolKeys: ['codex', 'omp'],
        io: yesIO(),
        createInterface: () => line,
      });
    } finally {
      logSpy.mockRestore();
    }

    await expect(fs.readFile(opencodePath, 'utf8')).resolves.toBe(before);
  });
});

// TASK-C91-024 (W2-C4/W2-C6) — only ENOENT means "absent". Any other stat/read
// error must never surface as `create`: an EACCES-existing target classified as
// create would be atomically overwritten with no .bak (W2-C4) and a skip-target
// `wx` create would crash mid-install (W2-C6). The outcome must instead be a
// conflict/error row that apply refuses to write.
describe('diffInstallPlan — unreadable targets are never "create" (W2-C4/W2-C6)', () => {
  const isRoot = process.getuid?.() === 0;
  const canDenyWithChmod = process.platform !== 'win32' && !isRoot;

  function planEntry(overrides = {}) {
    return {
      id: 'managed.md',
      targetPath: path.join(tmpDir, 'managed.md'),
      renderedContent: '# managed\n',
      mergeStrategy: 'overwrite_with_backup',
      type: 'file',
      requires: [],
      ...overrides,
    };
  }

  it('EACCES on an existing target file produces conflict, never create (W2-C4)', async () => {
    if (!canDenyWithChmod) return;
    const target = path.join(tmpDir, 'managed.md');
    await fs.writeFile(target, '# user owned\n');
    await fs.chmod(target, 0o000);
    try {
      const [result] = await diffInstallPlan({ entries: [planEntry()] });
      expect(['conflict', 'error']).toContain(result.action);

      // Apply must not touch the file — no overwrite, no .bak-less rename.
      const { writes } = await applyDiffResults([result], { projectRoot: tmpDir });
      expect(writes).toEqual([]);
    } finally {
      await fs.chmod(target, 0o644).catch(() => {});
    }
    expect(await fs.readFile(target, 'utf8')).toBe('# user owned\n');
  });

  it('lstat EACCES on a skip entry produces a non-create action, never a `wx` overwrite attempt (W2-C6)', async () => {
    if (!canDenyWithChmod) return;
    const lockedDir = path.join(tmpDir, 'locked');
    await fs.mkdir(lockedDir);
    const target = path.join(lockedDir, 'seed.md');
    await fs.writeFile(target, '# keep me\n');
    await fs.chmod(lockedDir, 0o000);
    try {
      const [result] = await diffInstallPlan({
        entries: [planEntry({ targetPath: target, mergeStrategy: 'skip' })],
      });
      expect(['conflict', 'error']).toContain(result.action);

      // Whatever action was chosen, apply must neither write nor crash the
      // install for it — it is not a create/update action.
      const { writes } = await applyDiffResults([result], { projectRoot: tmpDir });
      expect(writes).toEqual([]);
    } finally {
      await fs.chmod(lockedDir, 0o755).catch(() => {});
    }
    expect(await fs.readFile(target, 'utf8')).toBe('# keep me\n');
  });

  it('ENOTDIR through a file-shaped parent is also never create', async () => {
    const fileParent = path.join(tmpDir, 'a-file');
    await fs.writeFile(fileParent, 'x\n');
    const target = path.join(fileParent, 'managed.md');
    const [result] = await diffInstallPlan({ entries: [planEntry({ targetPath: target })] });
    expect(result.action).not.toBe('create');
    const { writes } = await applyDiffResults([result], { projectRoot: tmpDir });
    expect(writes).toEqual([]);
    expect(await fs.readFile(fileParent, 'utf8')).toBe('x\n');
  });
});
