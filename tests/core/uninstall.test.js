import { describe, it, expect, beforeEach, afterEach } from 'vitest';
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

// Simulate a prior `ukit install` by writing the install marker that the guard checks.
async function markAsInstalled() {
  await createFile('.claude/ukit/.ukit/install.json');
}

async function exists(relPath) {
  try {
    await fs.access(path.join(tmpDir, relPath));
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

  it('proceeds when install.json exists', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(result.wasInstalled).toBe(true);
    expect(await exists('CLAUDE.md')).toBe(false);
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
});

describe('uninstallUkit — file removal', () => {
  it('removes known managed files', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');
    await createFile('.claude/commands/ukit.md');
    await createFile('.claude/agents/orchestrator.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('CLAUDE.md')).toBe(false);
    expect(await exists('AGENTS.md')).toBe(false);
    expect(await exists('.claude/commands/ukit.md')).toBe(false);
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

  it('returns removed count matching actual files deleted', async () => {
    await markAsInstalled();
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');
    // docs/PROJECT.md is intentionally excluded from uninstall (user content)
    await createFile('docs/PROJECT.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });
    // CLAUDE.md + AGENTS.md + the .ukit state dir = 3
    expect(result.removed).toBe(3);
  });

  it('removes managed skill directories', async () => {
    await markAsInstalled();
    await createFile('.claude/skills/delivery/SKILL.md');
    await createFile('.claude/skills/frontend/SKILL.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/skills/delivery')).toBe(false);
    expect(await exists('.claude/skills/frontend')).toBe(false);
  });

  it('removes legacy colon-named commands', async () => {
    await markAsInstalled();
    await createFile('.claude/commands/ukit:fix.md');
    await createFile('.claude/commands/ukit:build.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/commands/ukit:fix.md')).toBe(false);
    expect(await exists('.claude/commands/ukit:build.md')).toBe(false);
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
    await createFile('.claude/commands/ukit/fix.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/commands/ukit')).toBe(false);
  });

  it('does not remove non-empty parent directories', async () => {
    await markAsInstalled();
    await createFile('.claude/commands/ukit.md');
    await createFile('.claude/commands/user-custom.md'); // not managed

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/commands/ukit.md')).toBe(false);
    expect(await exists('.claude/commands')).toBe(true);
    expect(await exists('.claude/commands/user-custom.md')).toBe(true);
  });
});
