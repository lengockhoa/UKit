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

async function exists(relPath) {
  try {
    await fs.access(path.join(tmpDir, relPath));
    return true;
  } catch {
    return false;
  }
}

describe('uninstallUkit', () => {
  it('removes known managed files', async () => {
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
    await createFile('src/index.js');
    await createFile('package.json');
    await createFile('my-custom-file.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('src/index.js')).toBe(true);
    expect(await exists('package.json')).toBe(true);
    expect(await exists('my-custom-file.md')).toBe(true);
  });

  it('returns correct attempted count', async () => {
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(result.attempted).toBeGreaterThan(0);
    expect(result.removed).toBe(0); // nothing was installed
  });

  it('returns removed count matching actual files deleted', async () => {
    await createFile('CLAUDE.md');
    await createFile('AGENTS.md');
    // docs/PROJECT.md is intentionally excluded from uninstall (user content)
    await createFile('docs/PROJECT.md');

    const result = await uninstallUkit({ projectRoot: tmpDir });
    // PROJECT.md is preserved; only CLAUDE.md and AGENTS.md are removed
    expect(result.removed).toBe(2);
  });

  it('removes managed skill directories', async () => {
    await createFile('.claude/skills/delivery/SKILL.md');
    await createFile('.claude/skills/frontend/SKILL.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/skills/delivery')).toBe(false);
    expect(await exists('.claude/skills/frontend')).toBe(false);
  });

  it('removes legacy colon-named commands', async () => {
    await createFile('.claude/commands/ukit:fix.md');
    await createFile('.claude/commands/ukit:build.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/commands/ukit:fix.md')).toBe(false);
    expect(await exists('.claude/commands/ukit:build.md')).toBe(false);
  });

  it('removes adapter paths (antigravity, codex)', async () => {
    await createFile('.antigravity/rules/rules.md');
    await createFile('.antigravity/README.md');
    await createFile('.codex/README.md');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.antigravity/rules/rules.md')).toBe(false);
    expect(await exists('.codex/README.md')).toBe(false);
  });

  it('removes legacy MCP paths for cleanup of old installs', async () => {
    await createFile('.claude/ukit/scripts/setup-mcp.sh');
    await createFile('.claude/ukit/.env.example');

    await uninstallUkit({ projectRoot: tmpDir });

    expect(await exists('.claude/ukit/scripts/setup-mcp.sh')).toBe(false);
    expect(await exists('.claude/ukit/.env.example')).toBe(false);
  });

  it('cleans up empty parent directories after removal', async () => {
    await createFile('.claude/commands/ukit/fix.md');
    // This is the only file under .claude/commands/ukit/

    await uninstallUkit({ projectRoot: tmpDir });

    // The subdirectory should be cleaned up (empty after removal)
    expect(await exists('.claude/commands/ukit')).toBe(false);
  });

  it('does not remove non-empty parent directories', async () => {
    await createFile('.claude/commands/ukit.md');
    await createFile('.claude/commands/user-custom.md'); // not managed

    await uninstallUkit({ projectRoot: tmpDir });

    // ukit.md removed, but parent dir kept (user-custom.md still there)
    expect(await exists('.claude/commands/ukit.md')).toBe(false);
    expect(await exists('.claude/commands')).toBe(true);
    expect(await exists('.claude/commands/user-custom.md')).toBe(true);
  });

  it('is safe to call on an empty project (nothing to remove)', async () => {
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(result.removed).toBe(0);
    expect(result.attempted).toBeGreaterThan(0);
  });
});
