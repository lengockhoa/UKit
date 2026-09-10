import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { uninstallUkit } from '../../src/core/uninstall.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function createFile(relPath) {
  const full = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, 'content');
  return full;
}

// Write a valid UKit install.json that satisfies the ownership guard.
// `files` is the optional list of tracked files ({ p, t } entries or strings).
const DEFAULT_TRACKED_FILES = [
  { p: 'CLAUDE.md', t: 'config' },
  { p: 'AGENTS.md', t: 'config' },
  { p: '.claude/agents/orchestrator.md', t: 'agent' },
  { p: '.claude/skills/delivery/SKILL.md', t: 'skill' },
  { p: '.claude/skills/frontend/SKILL.md', t: 'skill' },
  { p: '.antigravity/rules/rules.md', t: 'config' },
  { p: '.antigravity/README.md', t: 'config' },
  { p: '.codex/README.md', t: 'config' },
  { p: '.claude/ukit/scripts/setup-mcp.sh', t: 'config' },
  { p: '.claude/ukit/.env.example', t: 'config' },
];

async function markAsInstalled(files = DEFAULT_TRACKED_FILES) {
  const meta = {
    tool: 'ukit',
    version: '0.0.0-test',
    installedAt: new Date().toISOString(),
    files,
  };
  const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, JSON.stringify(meta));
}

async function exists(relPath) {
  try {
    await fs.lstat(path.join(tmpDir, relPath));
    return true;
  } catch {
    return false;
  }
}

describe('uninstallUkit — install guard', () => {
  it('P0: does NOT remove user files when UKit was never installed', async () => {
    // Simulate a project that has a CLAUDE.md but never ran ukit install
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    // Guard must block: files preserved, wasInstalled=false
    expect(result.wasInstalled).toBe(false);
    expect(result.removed).toBe(0);
    expect(await exists('CLAUDE.md')).toBe(true);
    expect(await exists('AGENTS.md')).toBe(true);
  });

  it('P0: ignores malicious metadata entries outside managed prefixes', async () => {
    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
      { p: 'src/unsafe.txt', t: 'config' },
    ]);
    await createFile('CLAUDE.md');
    const malicious = await createFile('src/unsafe.txt');

    const dryRunResult = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
    expect(dryRunResult.wouldRemove).not.toContain(malicious);

    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('src/unsafe.txt')).toBe(true);
  });

  it('P0-2: rejects forged install.json with no tool field', async () => {
    // Attacker creates a bare install.json without the expected tool field
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ version: '1.0.0' }));
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(false);
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('P0-2: rejects forged install.json with wrong tool name', async () => {
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'other-tool' }));
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(false);
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('P0-2: rejects forged empty install.json', async () => {
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, '');
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(false);
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('proceeds when install.json is valid UKit metadata', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('removes tracked opencode project config', async () => {
    await markAsInstalled([{ p: 'opencode.json', t: 'config' }]);
    await createFile('opencode.json');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('opencode.json')).toBe(false);
  });

  it('removes tracked ukit runtime config files', async () => {
    await markAsInstalled([
      { p: '.ukit/README.md', t: 'config' },
      { p: '.ukit/storage/config.json', t: 'config' },
      { p: '.ukit/storage/cache/prompt-cache.json', t: 'config' },
    ]);
    await createFile('.ukit/README.md');
    await createFile('.ukit/storage/config.json');
    await createFile('.ukit/storage/cache/prompt-cache.json');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.ukit/README.md')).toBe(false);
    expect(await exists('.ukit/storage/config.json')).toBe(false);
    expect(await exists('.ukit/storage/cache/prompt-cache.json')).toBe(false);
  });
});

describe('uninstallUkit — ownership tracking (files list)', () => {
  it('P0-1: only removes files tracked in install.json, not untracked user files', async () => {
    // Track CLAUDE.md as a UKit-created file; settings.local.json is NOT tracked
    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
    ]);
    await createFile('CLAUDE.md');
    await createFile('.claude/settings.local.json'); // user-owned, not in files list

    await uninstallUkit({ projectRoot: tmpDir });

    // Tracked file removed, untracked file preserved
    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('.claude/settings.local.json')).toBe(true);
  });

  it('P0-1: removes all tracked files from install.json', async () => {
    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
      { p: 'AGENTS.md', t: 'config' },
      { p: '.claude/agents/orchestrator.md', t: 'agent' },
    ]);
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');
    await createFile('.claude/agents/orchestrator.md');
    await createFile('.claude/agents/user-custom.md'); // not tracked

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('AGENTS.md')).toBe(false);
    expect(await exists('.claude/agents/orchestrator.md')).toBe(false);
    expect(await exists('.claude/agents/user-custom.md')).toBe(true);
  });

  it('P0-1: link-type tracked entries use removeLinkOnly (preserves real dirs)', async () => {
    // Track a link-type entry — but the path is a real directory (user content)
    await markAsInstalled([
      { p: '.antigravity/skills', t: 'link' },
    ]);
    // Create a real directory with user content at that path
    await createFile('.antigravity/skills/my-skill.md');

    await uninstallUkit({ projectRoot: tmpDir });

    // Real directory must survive — only symlinks are removed for link-type entries
    expect(await exists('.antigravity/skills/my-skill.md')).toBe(true);
  });

  it('falls back to hardcoded list when install.json has no files field', async () => {
    // Old format: valid tool field but no files list
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'ukit', version: '0.0.0' }));
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    // Hardcoded fallback must remove managed files
    expect(result.wasInstalled).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('AGENTS.md')).toBe(false);
  });

  it('P0: skips stale tracked descendants under a tracked link path so uninstall does not follow the symlink into the target', async () => {
    await markAsInstalled([
      { p: '.claude/skills/pptx/ooxml', t: 'link' },
      { p: '.claude/skills/pptx/ooxml/scripts/validate.py', t: 'skill' },
    ]);

    const sharedValidatePath = path.join(
      tmpDir,
      '.claude',
      'skills',
      '_shared',
      'ooxml',
      'scripts',
      'validate.py',
    );
    await fs.mkdir(path.dirname(sharedValidatePath), { recursive: true });
    await fs.writeFile(sharedValidatePath, 'shared validator');

    const linkPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    await fs.mkdir(path.dirname(linkPath), { recursive: true });
    await fs.symlink(
      path.relative(path.dirname(linkPath), path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml')),
      linkPath,
    );

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/skills/pptx/ooxml')).toBe(false);
    expect(await exists('.claude/skills/_shared/ooxml/scripts/validate.py')).toBe(true);
  });
});

describe('uninstallUkit — metadata sanitization', () => {
  it('ignores traversal and absolute entries in install metadata', async () => {
    const outsideTraversal = path.join(tmpDir, '..', 'outside-traversal.md');
    const outsideAbsolute = path.join(tmpDir, '..', 'outside-absolute.md');
    await fs.writeFile(outsideTraversal, 'outside');
    await fs.writeFile(outsideAbsolute, 'outside');

    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
      '../outside-traversal.md',
      outsideAbsolute,
    ]);
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('CLAUDE.md')).toBe(false);
    await expect(fs.lstat(outsideTraversal)).resolves.toBeDefined();
    await expect(fs.lstat(outsideAbsolute)).resolves.toBeDefined();
  });

  it('P0: ignores managed-root directory entries (.claude/.codex/.antigravity) to prevent data loss', async () => {
    await markAsInstalled([
      { p: '.claude', t: 'config' },
      { p: '.codex', t: 'config' },
      { p: '.antigravity', t: 'config' },
      { p: 'CLAUDE.md', t: 'config' },
    ]);
    await createFile('.claude/user-note.md');
    await createFile('.codex/workflow.md');
    await createFile('.antigravity/custom.md');
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/user-note.md')).toBe(true);
    expect(await exists('.codex/workflow.md')).toBe(true);
    expect(await exists('.antigravity/custom.md')).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('empty files list skips legacy fallback cleanup', async () => {
    await markAsInstalled([]);
    await createFile('.claude/skills/delivery/SKILL.md');
    await createFile('.claude/ukit/.ukit/backups/some.bak');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/skills/delivery/SKILL.md')).toBe(true);
    expect(await exists('.claude/ukit/.ukit')).toBe(false);
  });
});

describe('uninstallUkit — dry-run', () => {
  it('reports what would be removed without deleting anything', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');

    const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });

    expect(result.wasInstalled).toBe(true);
    expect(result.removed).toBe(0);
    expect(result.wouldRemove).toBeDefined();
    expect(result.wouldRemove.length).toBeGreaterThan(0);
    // Files must be untouched
    expect(await exists('CLAUDE.md')).toBe(true);
    expect(await exists('AGENTS.md')).toBe(true);
  });

  it('P2: dry-run detects broken symlinks', async () => {
    await markAsInstalled([
      { p: '.antigravity/skills', t: 'link' },
    ]);
    // Create a symlink pointing to a non-existent target (broken)
    const linkPath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(path.dirname(linkPath), { recursive: true });
    await fs.symlink('/non-existent-target-path', linkPath);

    const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });

    // Broken symlink must appear in wouldRemove
    expect(result.wouldRemove.some((p) => p === linkPath)).toBe(true);
  });
});

describe('uninstallUkit — file removal', () => {
  it('removes known managed files', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');
    await createFile('.claude/agents/orchestrator.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('AGENTS.md')).toBe(false);
    expect(await exists('.claude/agents/orchestrator.md')).toBe(false);
    expect(result.removed).toBeGreaterThan(0);
  });

  it('does not remove unmanaged user files', async () => {
    await markAsInstalled();
    await createFile('src/index.js');
    await createFile('package.json');
    await createFile('my-custom-file.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('src/index.js')).toBe(true);
    expect(await exists('package.json')).toBe(true);
    expect(await exists('my-custom-file.md')).toBe(true);
  });

  it('P1: does not remove AGENT.md (not a managed path — current manifest only installs AGENTS.md)', async () => {
    await markAsInstalled();
    await createFile('AGENT.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('AGENT.md')).toBe(true);
  });

  it('returns correct attempted count', async () => {
    await markAsInstalled();
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(result.attempted).toBeGreaterThan(0);
    // state dir itself was created by markAsInstalled, so removed >= 1
    expect(result.removed).toBeGreaterThanOrEqual(1);
  });

  it('removes managed skill directories', async () => {
    await markAsInstalled();
    await createFile('.claude/skills/delivery/SKILL.md');
    await createFile('.claude/skills/frontend/SKILL.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/skills/delivery')).toBe(false);
    expect(await exists('.claude/skills/frontend')).toBe(false);
  });

  it('removes adapter config files (antigravity, codex)', async () => {
    await markAsInstalled();
    await createFile('.antigravity/rules/rules.md');
    await createFile('.antigravity/README.md');
    await createFile('.codex/README.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.antigravity/rules/rules.md')).toBe(false);
    expect(await exists('.codex/README.md')).toBe(false);
  });

  it('removes adapter symlinks but not real directories (safe uninstall)', async () => {
    await markAsInstalled();
    // Create real directories with user content — must NOT be deleted
    await createFile('.antigravity/skills/my-custom-skill.md');
    await createFile('.codex/skills/my-workflow.md');

    await uninstallUkit({ projectRoot: tmpDir });

    // Real dirs with user content should be preserved
    expect(await exists('.antigravity/skills/my-custom-skill.md')).toBe(true);
    expect(await exists('.codex/skills/my-workflow.md')).toBe(true);
  });

  it('removes UKit state directory (.claude/ukit/.ukit)', async () => {
    await markAsInstalled();
    await createFile('.claude/ukit/.ukit/backups/some.bak');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/ukit/.ukit')).toBe(false);
  });

  it('removes legacy MCP paths for cleanup of old installs', async () => {
    await markAsInstalled();
    await createFile('.claude/ukit/scripts/setup-mcp.sh');
    await createFile('.claude/ukit/.env.example');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/ukit/scripts/setup-mcp.sh')).toBe(false);
    expect(await exists('.claude/ukit/.env.example')).toBe(false);
  });

  it('cleans up empty parent directories after removal', async () => {
    await markAsInstalled();
    await createFile('.claude/agents/orchestrator.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/agents')).toBe(false);
  });

  it('does not remove non-empty parent directories', async () => {
    await markAsInstalled();
    await createFile('.claude/agents/orchestrator.md');
    await createFile('.claude/agents/user-custom.md'); // not managed

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/agents/orchestrator.md')).toBe(false);
    expect(await exists('.claude/agents')).toBe(true);
    expect(await exists('.claude/agents/user-custom.md')).toBe(true);
  });
});

describe('uninstallUkit — skipped path reporting', () => {
  let warnSpy;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('warns about out-of-scope tracked paths on a real (non-dry) run', async () => {
    await markAsInstalled([{ p: 'src/user.js' }, { p: 'CLAUDE.md' }]);
    await createFile('src/user.js');
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir, dryRun: false });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0].join(' ')).toContain('src/user.js');
  });

  it('out-of-scope paths are still not deleted', async () => {
    await markAsInstalled([{ p: 'src/user.js' }, { p: 'CLAUDE.md' }]);
    await createFile('src/user.js');
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir, dryRun: false });

    expect(await exists('src/user.js')).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('does not warn when the only skips are children of a tracked link', async () => {
    await markAsInstalled([
      { p: '.codex/skills', t: 'link' },
      { p: '.codex/skills/a.md', t: 'file' },
    ]);
    const linkPath = path.join(tmpDir, '.codex', 'skills');
    await fs.mkdir(path.dirname(linkPath), { recursive: true });
    await fs.symlink('/non-existent-target-path', linkPath);

    await uninstallUkit({ projectRoot: tmpDir, dryRun: false });

    const invalidPathWarnCalls = warnSpy.mock.calls.filter((call) =>
      call.join(' ').includes('invalid uninstall paths'),
    );
    expect(invalidPathWarnCalls.length).toBe(0);
  });

  it('does not warn when nothing is skipped', async () => {
    await markAsInstalled([{ p: 'CLAUDE.md', t: 'file' }]);
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir, dryRun: false });

    const invalidPathWarnCalls = warnSpy.mock.calls.filter((call) =>
      call.join(' ').includes('invalid uninstall paths'),
    );
    expect(invalidPathWarnCalls.length).toBe(0);
  });

  it('dry-run still warns (existing behaviour preserved)', async () => {
    await markAsInstalled([{ p: 'src/user.js' }, { p: 'CLAUDE.md' }]);
    await createFile('src/user.js');
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });

    expect(warnSpy).toHaveBeenCalled();
    expect(result.removed).toBe(0);
    expect(result.wouldRemove).toBeDefined();
    expect(result.wouldRemove.length).toBeGreaterThan(0);
  });

  it("a forged install.json without tool:'ukit' is still refused", async () => {
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'not-ukit', files: [{ p: 'CLAUDE.md' }] }));
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: false });

    expect(result).toEqual({ removed: 0, attempted: 0, wasInstalled: false });
    expect(warnSpy).not.toHaveBeenCalled();
    expect(await exists('CLAUDE.md')).toBe(true);
  });
});

describe('uninstallUkit — .gitignore cleanup', () => {
  it('P2-5: removes UKit block from .gitignore on uninstall', async () => {
    await markAsInstalled();
    // Simulate a .gitignore with UKit block
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\n\n# UKit generated (do not edit)\n.claude/ukit/.ukit/\n# /UKit\n',
    );

    await uninstallUkit({ projectRoot: tmpDir });

    const content = await fs.readFile(path.join(tmpDir, '.gitignore'), 'utf8');
    expect(content).not.toContain('# UKit generated');
    expect(content).not.toContain('.claude/ukit/.ukit/');
    expect(content).toContain('node_modules/');
  });

  it('P2-5: leaves .gitignore unchanged when no UKit block present', async () => {
    await markAsInstalled();
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');

    await uninstallUkit({ projectRoot: tmpDir });

    const content = await fs.readFile(path.join(tmpDir, '.gitignore'), 'utf8');
    expect(content).toBe('node_modules/\n');
  });

  it('P2-5: works when no .gitignore exists', async () => {
    await markAsInstalled();
    // No .gitignore — should not throw
    await expect(uninstallUkit({ projectRoot: tmpDir })).resolves.not.toThrow();
  });
});

describe('uninstallUkit — omp adapter (TASK-007)', () => {
  const OMP_FILES = [
    '.omp/AGENTS.md',
    '.omp/RULES.md',
    '.omp/config.yml',
    '.omp/README.md',
    '.omp/hooks/pre/ukit-bridge.js',
    '.omp/agents/bug-debugger.md',
    '.omp/agents/code-reviewer.md',
    '.omp/agents/feature-implementer.md',
    '.omp/agents/handoff-planner.md',
    '.omp/agents/ukit-small-task-maintainer.md',
    '.omp/agents/ukit-vision-analyst.md',
  ];

  // case 3
  it('removes every managed omp file', async () => {
    for (const relPath of OMP_FILES) {
      await createFile(relPath);
    }
    await markAsInstalled(OMP_FILES.map((p) => ({ p, t: 'config' })));

    await uninstallUkit({ projectRoot: tmpDir });

    for (const relPath of OMP_FILES) {
      expect(await exists(relPath)).toBe(false);
    }
    // Nothing managed is left, so the now-empty tree is cleaned up too.
    expect(await exists('.omp')).toBe(false);
  });

  // case 4: the failure mode here destroys user data rather than failing a test.
  it('never deletes an unmanaged file under .omp/, and keeps .omp/ alive for it', async () => {
    for (const relPath of OMP_FILES) {
      await createFile(relPath);
    }
    await createFile('.omp/notes.md');
    await markAsInstalled(OMP_FILES.map((p) => ({ p, t: 'config' })));

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.omp/notes.md')).toBe(true);
    expect(await exists('.omp')).toBe(true);
    for (const relPath of OMP_FILES) {
      expect(await exists(relPath)).toBe(false);
    }
  });
});

describe('symlinked parent directories (P0: delete-through-symlink data loss)', () => {
  // Regression: uninstall trusted tracked paths after a purely LEXICAL prefix check.
  // With .claude as a symlink to an external directory, fs.rm(recursive) resolved
  // through it and deleted files OUTSIDE the project root. Found by the 2026-09-10
  // bug sweep; the guard now refuses any path with a symlinked parent component.
  it('refuses to delete through a symlinked .claude and keeps external files alive', async () => {
    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-external-'));
    try {
      // .claude is a symlink pointing OUTSIDE the project root.
      await fs.symlink(externalDir, path.join(tmpDir, '.claude'));
      // A file the tracked metadata claims to own — actually living in the external dir.
      await fs.writeFile(path.join(externalDir, 'user-owned.txt'), 'user data');

      await markAsInstalled([
        { p: '.claude/user-owned.txt', t: 'config' },
      ]);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const dryRun = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
        expect(dryRun.skippedSymlinkParents).toContain(path.join(tmpDir, '.claude/user-owned.txt'));
        expect(dryRun.wouldRemove).not.toContain(path.join(tmpDir, '.claude/user-owned.txt'));

        const result = await uninstallUkit({ projectRoot: tmpDir });
        expect(result.skippedSymlinkParents.length).toBeGreaterThan(0);
        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining('symlinks'),
          expect.arrayContaining([path.join(tmpDir, '.claude/user-owned.txt')]),
        );
      } finally {
        warnSpy.mockRestore();
      }

      // The external file must survive the uninstall.
      await expect(fs.readFile(path.join(externalDir, 'user-owned.txt'), 'utf8')).resolves.toBe('user data');
    } finally {
      // Remove the symlink first so recursive cleanup never touches the external dir.
      await fs.rm(path.join(tmpDir, '.claude'), { force: true });
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });

  it('still removes tracked symlink entries whose parents are real directories', async () => {
    // .codex/skills is a tracked link (like real installs create); its parents are real
    // dirs, so it must still be unlinked normally.
    await createFile('.claude/ukit/.ukit/dummy.txt');
    await fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });
    await fs.symlink('../.claude/skills', path.join(tmpDir, '.codex/skills'));

    await markAsInstalled([
      { p: '.codex/skills', t: 'link' },
    ]);

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.codex/skills')).toBe(false);
  });
});
