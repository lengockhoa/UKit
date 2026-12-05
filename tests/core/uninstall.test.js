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

async function markAsInstalled(files = DEFAULT_TRACKED_FILES, extra = {}) {
  const meta = {
    ...extra,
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
    '.omp/agents/ukit-deep-reasoner.md',
  ];

  // config.yml is deleted only when ownership proves UKit created it unchanged.
  const OMP_OWNERSHIP = { ompConfigOwnership: { originalText: null, installedText: 'x: 1\n' } };
  async function createOmpFile(relPath) {
    await createFile(relPath);
    if (relPath === '.omp/config.yml') await fs.writeFile(path.join(tmpDir, relPath), 'x: 1\n');
  }

  it('keeps .omp/config.yml when there is no ownership record', async () => {
    await createFile('.omp/config.yml');
    await markAsInstalled([{ p: '.omp/config.yml', t: 'config' }]);
    await uninstallUkit({ projectRoot: tmpDir });
    expect(await exists('.omp/config.yml')).toBe(true);
  });

  // case 3
  it('removes every managed omp file', async () => {
    for (const relPath of OMP_FILES) {
      await createOmpFile(relPath);
    }
    await markAsInstalled(OMP_FILES.map((p) => ({ p, t: 'config' })), OMP_OWNERSHIP);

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
      await createOmpFile(relPath);
    }
    await createFile('.omp/notes.md');
    await markAsInstalled(OMP_FILES.map((p) => ({ p, t: 'config' })), OMP_OWNERSHIP);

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

// TASK-045 — PROJECT_IMPORTANT.md uninstall preservation contract
// (docs/archive/specs/PROJECT_IMPORTANT_SPEC.md §15). The source is NEVER deleted/renamed/
// chmodded/rewritten/tracked/followed; a regular source gets a byte-identical
// raw backup at project root BEFORE any destructive step.
describe('uninstallUkit — PROJECT_IMPORTANT.md preservation (TASK-045)', () => {
  const SOURCE_BYTES = 'owner instructions\nline two\n';

  async function createImportantSource(content = SOURCE_BYTES, mode) {
    const full = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
    await fs.writeFile(full, content);
    if (mode !== undefined) {
      await fs.chmod(full, mode);
    }
    return full;
  }

  // 1. happy: regular source → root backup, source preserved
  it('backs up a regular source byte-identically at project root and preserves it', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createImportantSource();

    const result = await uninstallUkit({ projectRoot: tmpDir });

    // source untouched
    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'utf8')).toBe(SOURCE_BYTES);
    // backup exists beside the source at project root, byte-identical
    const backupPath = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup');
    expect(await fs.readFile(backupPath, 'utf8')).toBe(SOURCE_BYTES);
    expect(result.backupPaths).toContain(backupPath);
    expect(result.wouldBackup).toBe(true);
    expect(result.preservedPaths).toContain(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
    // managed paths still removed
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('preserves the source file mode on the backup where the platform supports it', async () => {
    if (process.platform === 'win32') return;
    await markAsInstalled();
    await createImportantSource(SOURCE_BYTES, 0o600);

    await uninstallUkit({ projectRoot: tmpDir });

    const backupStat = await fs.stat(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));
    expect(backupStat.mode & 0o777).toBe(0o600);
  });

  // 2. regression: tracked + old-metadata + forged metadata preserve source
  it('never deletes the source even when tracked metadata claims it', async () => {
    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
      { p: 'PROJECT_IMPORTANT.md', t: 'config' },
    ]);
    await createFile('CLAUDE.md');
    await createImportantSource();

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'utf8')).toBe(SOURCE_BYTES);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('preserves the source under legacy metadata (no files list)', async () => {
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'ukit', version: '0.0.0' }));
    await createFile('CLAUDE.md');
    await createImportantSource();

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'utf8')).toBe(SOURCE_BYTES);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('preserves the source when forged metadata claims ownership', async () => {
    // Forged install.json: wrong tool name AND a tracked PROJECT_IMPORTANT.md.
    // Neither path may touch the source.
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(
      full,
      JSON.stringify({ tool: 'not-ukit', files: [{ p: 'PROJECT_IMPORTANT.md' }] }),
    );
    await createImportantSource();

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'utf8')).toBe(SOURCE_BYTES);
    expect(await exists('PROJECT_IMPORTANT.md.ukit-backup')).toBe(false);
  });

  // 3. edge (collision): backup collision walk
  it('reuses an existing byte-identical backup without creating a new file', async () => {
    await markAsInstalled();
    await createImportantSource();
    const existing = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup');
    await fs.writeFile(existing, SOURCE_BYTES);

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.backupPaths).toEqual([existing]);
    // wouldBackup is false: the existing backup already matches, nothing new
    // would be created — the resolved candidate is reported via backupPaths.
    expect(result.wouldBackup).toBe(false);
    expect(await exists('PROJECT_IMPORTANT.md.ukit-backup.1')).toBe(false);
  });

  it('walks to the next suffix when the unsuffixed backup holds different bytes', async () => {
    await markAsInstalled();
    await createImportantSource();
    const first = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup');
    await fs.writeFile(first, 'different old backup bytes');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    const second = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.1');
    expect(await fs.readFile(second, 'utf8')).toBe(SOURCE_BYTES);
    // existing path never overwritten
    expect(await fs.readFile(first, 'utf8')).toBe('different old backup bytes');
    expect(result.backupPaths).toEqual([second]);
  });

  it('skips non-regular occupants and never overwrites any existing path', async () => {
    await markAsInstalled();
    await createImportantSource();
    await fs.mkdir(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));
    await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.1'), 'other bytes');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    const third = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.2');
    expect(await fs.readFile(third, 'utf8')).toBe(SOURCE_BYTES);
    const stat0 = await fs.lstat(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));
    expect(stat0.isDirectory()).toBe(true);
    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.1'), 'utf8')).toBe('other bytes');
    expect(result.backupPaths).toEqual([third]);
  });

  // 4. edge (symlink): no symlink following anywhere
  it('does not follow a symlinked source — preserves it in place with a warning', async () => {
    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-src-'));
    try {
      await markAsInstalled();
      await fs.writeFile(path.join(externalDir, 'real-target.md'), 'external bytes');
      await fs.symlink(
        path.join(externalDir, 'real-target.md'),
        path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
      );

      const result = await uninstallUkit({ projectRoot: tmpDir });

      const stat = await fs.lstat(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
      expect(stat.isSymbolicLink()).toBe(true);
      expect(result.preservedPaths).toContain(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
      expect(result.wouldBackup).toBe(false);
      expect(result.backupPaths ?? []).toEqual([]);
      expect(result.backupWarnings.length).toBeGreaterThan(0);
      expect(result.backupWarnings.join(' ')).toContain('PROJECT_IMPORTANT.md');
      expect(await exists('PROJECT_IMPORTANT.md.ukit-backup')).toBe(false);
    } finally {
      await fs.rm(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), { force: true });
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });

  it('tries the next suffix when a backup candidate is a symlink', async () => {
    await markAsInstalled();
    await createImportantSource();
    await fs.symlink('/non-existent-target', path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));

    const result = await uninstallUkit({ projectRoot: tmpDir });

    const second = path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.1');
    expect(await fs.readFile(second, 'utf8')).toBe(SOURCE_BYTES);
    expect(result.backupPaths).toEqual([second]);
    const stat = await fs.lstat(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));
    expect(stat.isSymbolicLink()).toBe(true); // never overwritten/followed
  });

  // 5. edge (failure ordering): backup failure aborts before deletion
  it('aborts uninstall before deleting managed paths when the backup fails', async () => {
    if (process.platform === 'win32') return; // chmod-based failure is POSIX-only
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createImportantSource();

    // Deny writes to the project root so the backup copy fails.
    await fs.chmod(tmpDir, 0o500);
    let error;
    try {
      await uninstallUkit({ projectRoot: tmpDir });
    } catch (e) {
      error = e;
    } finally {
      await fs.chmod(tmpDir, 0o700);
    }

    expect(error).toBeDefined();
    expect(error.message).toContain('Uninstall aborted');
    expect(error.message).not.toContain(SOURCE_BYTES); // no source content in the error
    // managed paths intact — deletion never started
    expect(await exists('CLAUDE.md')).toBe(true);
    // source intact
    expect(await fs.readFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'utf8')).toBe(SOURCE_BYTES);
    // no partial backup left behind
    expect(await exists('PROJECT_IMPORTANT.md.ukit-backup')).toBe(false);
  });

  // 6. edge (dry-run): mutates nothing
  it('dry-run reports wouldBackup, candidate, preservedPaths and warnings without writing', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createImportantSource();
    // plant a collision so the candidate resolves to .1
    await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'), 'old bytes');

    const before = await fs.readdir(tmpDir);
    const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
    const after = await fs.readdir(tmpDir);

    expect(result.wouldBackup).toBe(true);
    expect(result.backupPaths).toEqual([path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup.1')]);
    expect(result.preservedPaths).toContain(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
    expect(result.backupWarnings).toEqual([]);
    expect(result.skippedSymlinkParents).toBeDefined();
    // zero filesystem writes
    expect(after.sort()).toEqual(before.sort());
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('dry-run still reports a symlinked-source refusal without writing', async () => {
    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-src-'));
    try {
      await markAsInstalled();
      await fs.writeFile(path.join(externalDir, 'real-target.md'), 'external');
      await fs.symlink(
        path.join(externalDir, 'real-target.md'),
        path.join(tmpDir, 'PROJECT_IMPORTANT.md'),
      );

      const before = await fs.readdir(tmpDir);
      const result = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
      const after = await fs.readdir(tmpDir);

      expect(result.wouldBackup).toBe(false);
      expect(result.backupPaths).toEqual([]);
      expect(result.backupWarnings.length).toBeGreaterThan(0);
      expect(result.preservedPaths).toContain(path.join(tmpDir, 'PROJECT_IMPORTANT.md'));
      expect(after.sort()).toEqual(before.sort());
    } finally {
      await fs.rm(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), { force: true });
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });

  // 7. edge (destination): backups survive state-dir deletion
  it('keeps the backup at project root — never under a UKit-owned dir — after full uninstall', async () => {
    await markAsInstalled([
      { p: 'CLAUDE.md', t: 'config' },
      { p: '.ukit/storage/config.json', t: 'config' },
      { p: '.codex/README.md', t: 'config' },
      { p: '.omp/README.md', t: 'config' },
    ]);
    await createFile('CLAUDE.md');
    await createFile('.ukit/storage/config.json');
    await createFile('.codex/README.md');
    await createFile('.omp/README.md');
    await createImportantSource();

    const result = await uninstallUkit({ projectRoot: tmpDir });

    const backupPath = result.backupPaths[0];
    expect(backupPath).toBe(path.join(tmpDir, 'PROJECT_IMPORTANT.md.ukit-backup'));
    for (const managedRoot of ['.claude', '.ukit', '.codex', '.omp']) {
      expect(backupPath.startsWith(path.join(tmpDir, managedRoot))).toBe(false);
    }
    // UKit-owned dirs gone; backup remains at root
    expect(await exists('.claude')).toBe(false);
    expect(await exists('.ukit')).toBe(false);
    expect(await exists('.codex')).toBe(false);
    expect(await exists('.omp')).toBe(false);
    expect(await exists('PROJECT_IMPORTANT.md.ukit-backup')).toBe(true);
  });

  it('leaves no backup and no preserved entry when the source does not exist', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wouldBackup).toBe(false);
    expect(result.backupPaths).toEqual([]);
    expect(result.preservedPaths).toEqual([]);
    expect(await exists('PROJECT_IMPORTANT.md.ukit-backup')).toBe(false);
  });
});
// TASK-C91-024 (W2-C5) — the legacy fallback (install.json without a `files`
// list) is a MIXED list: file-shaped managed paths plus a few directories
// (.ukit/, .claude/ukit/mcp, the state dir). Marking every entry recursive let
// `removeLinkOrDir` rm -rf a user directory sitting at a file-shaped path.
// recursive removal is now reserved for entries that are *declared* dirs AND
// confirmed real directories at runtime — never file-shaped paths.
describe('uninstallUkit — legacy fallback recursive guard (W2-C5)', () => {
  async function markLegacyInstall() {
    const full = path.join(tmpDir, '.claude/ukit/.ukit/install.json');
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'ukit', version: '0.0.0' }));
  }

  it('refuses recursive removal of a real directory at a file-shaped fallback path', async () => {
    await markLegacyInstall();
    // CLAUDE.md is a file-shaped fallback entry; a user turned it into a dir.
    await createFile('CLAUDE.md/notes.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('CLAUDE.md/notes.md')).toBe(true);
  });

  it('still removes real directory entries (.ukit/) recursively', async () => {
    await markLegacyInstall();
    await createFile('.ukit/storage/nested/deep.json');
    await createFile('CLAUDE.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.ukit')).toBe(false);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('removes a symlinked .ukit entry without deleting the link target contents', async () => {
    const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-uninstall-ext-'));
    try {
      await markLegacyInstall();
      await fs.writeFile(path.join(externalDir, 'precious.txt'), 'keep');
      await fs.symlink(externalDir, path.join(tmpDir, '.ukit'));
      await createFile('AGENTS.md');

      await uninstallUkit({ projectRoot: tmpDir });

      // The symlink itself goes, the external content must survive.
      expect(await exists('.ukit')).toBe(false);
      await expect(fs.readFile(path.join(externalDir, 'precious.txt'), 'utf8'))
        .resolves.toBe('keep');
      expect(await exists('AGENTS.md')).toBe(false);
    } finally {
      await fs.rm(path.join(tmpDir, '.ukit'), { force: true });
      await fs.rm(externalDir, { recursive: true, force: true });
    }
  });
});

// TASK-C93-002 (FR-002) — the install ledger is the ownership record; a corrupt
// file must never read as "not installed" (that would report a clean uninstall
// while orphaning every managed file, and a later reinstall would wipe the
// manifest). `readInstallMetadata` already separates the cases: absent → null,
// malformed JSON → typed InstallMetadataError, non-parse fs errors keep their
// own codes (EISDIR, EACCES, …). Uninstall must refuse BEFORE any deletion in
// both dry-run and real mode.
describe('uninstallUkit — corrupt install ledger (FR-002)', () => {
  const installMetaRel = '.claude/ukit/.ukit/install.json';

  async function writeCorruptLedger(content = '{ not valid json') {
    const full = path.join(tmpDir, installMetaRel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content);
  }

  it('dry run lists owned path but preserves it; real uninstall removes it', async () => {
    await markAsInstalled([{ p: 'CLAUDE.md', t: 'config' }]);
    const claudeAbs = await createFile('CLAUDE.md');

    const dry = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
    expect(dry.wasInstalled).toBe(true);
    expect(dry.wouldRemove).toContain(claudeAbs);
    expect(await exists('CLAUDE.md')).toBe(true);

    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(result.wasInstalled).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
  });

  it('rejects malformed install.json as InstallMetadataError in dry-run and real modes', async () => {
    await writeCorruptLedger();
    await createFile('CLAUDE.md');

    for (const dryRun of [true, false]) {
      await expect(uninstallUkit({ projectRoot: tmpDir, dryRun })).rejects.toMatchObject({
        name: 'InstallMetadataError',
        code: 'install_metadata_corrupt',
      });
    }

    // Must abort before any deletion — managed file untouched in both modes.
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('rejects an empty install.json as corrupt (empty file is not a missing file)', async () => {
    await writeCorruptLedger('');
    await createFile('CLAUDE.md');

    await expect(uninstallUkit({ projectRoot: tmpDir })).rejects.toMatchObject({
      name: 'InstallMetadataError',
      code: 'install_metadata_corrupt',
    });
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('corruption error names install.json and never reports a false no-install', async () => {
    await writeCorruptLedger('{"tool":"ukit",');

    await expect(uninstallUkit({ projectRoot: tmpDir })).rejects.toThrowError(/install\.json/);
  });

  it('missing ledger still yields the no-install result and touches nothing', async () => {
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result).toMatchObject({ removed: 0, attempted: 0, wasInstalled: false });
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('foreign-tool ledger still yields the no-install result and touches nothing', async () => {
    const full = path.join(tmpDir, installMetaRel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify({ tool: 'other' }));
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result).toMatchObject({ removed: 0, attempted: 0, wasInstalled: false });
    expect(await exists('CLAUDE.md')).toBe(true);
  });

  it('propagates non-parse I/O errors unchanged (EISDIR)', async () => {
    const full = path.join(tmpDir, installMetaRel);
    await fs.mkdir(full, { recursive: true }); // install.json IS a directory
    await createFile('CLAUDE.md');

    await expect(uninstallUkit({ projectRoot: tmpDir })).rejects.toMatchObject({
      code: 'EISDIR',
    });
    expect(await exists('CLAUDE.md')).toBe(true);
  });
});
