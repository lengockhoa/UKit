import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ensureGitignore, removeGitignoreBlock } from '../../src/core/ensureGitignore.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gitignore-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readGitignore() {
  return fs.readFile(path.join(tmpDir, '.gitignore'), 'utf8');
}

describe('ensureGitignore', () => {
  it('creates .gitignore with UKit block when none exists', async () => {
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).toContain('# UKit generated (do not edit)');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('docs/STATUS.md');
    expect(content).toContain('docs/TASKS.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
    expect(content).toContain('# /UKit');
  });

  it('appends UKit block to existing .gitignore without one', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# User entries\nnode_modules/\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).toContain('node_modules/');
    expect(content).toContain('# UKit generated (do not edit)');
  });

  it('preserves existing user content above UKit block', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# My project\ndist/\n.env\n',
    );

    await ensureGitignore(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('dist/');
    expect(content).toContain('.env');
    expect(content).toContain('# UKit generated (do not edit)');
  });

  it('is idempotent — second call returns false and does not duplicate block', async () => {
    await ensureGitignore(tmpDir);
    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);

    const content = await readGitignore();
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });

  it('returns false when .gitignore already contains the UKit entries inline (no marker)', async () => {
    // Pre-seeded with template gitignore entries (no marker block)
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# UKit entries\n.cache/\n.antigravity/\n.claude/\n.codex/\n.ukit/\nopencode.json\nAGENTS.md\nCLAUDE.md\ndocs/STATUS.md\ndocs/TASKS.md\n.claude/ukit/.ukit/\n.claude/ukit/permission-usage.json\n.claude/ukit/permission-audit.log\n.codex/settings.local.json\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);
  });

  it('adds block when required entries only appear as similar paths', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      ['.claude-backup/', 'docs/STATUS.md.bak', 'docs/TASKS.md.bak', '.claude/ukit/.ukit-backup/', ''].join('\n'),
    );

    const changed = await ensureGitignore(tmpDir);

    expect(changed).toBe(true);
    const content = await readGitignore();
    expect(content).toContain('.claude/');
    expect(content).toContain('docs/STATUS.md');
    expect(content).toContain('docs/TASKS.md');
    expect(content).toContain('.claude/ukit/.ukit/');
  });


  it('P1: adds block when entry only appears in a comment (false-negative fix)', async () => {
    // The entry appears only as part of a comment — should NOT be treated as active
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# placeholder .claude/ukit/.ukit/\nnode_modules/\n',
    );

    const changed = await ensureGitignore(tmpDir);

    // Must detect the entry is not active and add the UKit block
    expect(changed).toBe(true);
    const content = await readGitignore();
    expect(content).toContain('# UKit generated (do not edit)');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('docs/STATUS.md');
    expect(content).toContain('docs/TASKS.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
  });

  it('replaces existing UKit block when entries have changed', async () => {
    // Write a stale UKit block with a different/extra entry
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# UKit generated (do not edit)\nold-entry/\n# /UKit\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(true);

    const content = await readGitignore();
    expect(content).not.toContain('old-entry/');
    expect(content).toContain('.cache/');
    expect(content).toContain('.antigravity/');
    expect(content).toContain('.claude/');
    expect(content).toContain('.codex/');
    expect(content).toContain('.ukit/');
    expect(content).toContain('opencode.json');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('CLAUDE.md');
    expect(content).toContain('docs/STATUS.md');
    expect(content).toContain('docs/TASKS.md');
    expect(content).toContain('.claude/ukit/.ukit/');
    expect(content).toContain('.claude/ukit/permission-usage.json');
    expect(content).toContain('.claude/ukit/permission-audit.log');
    expect(content).toContain('.codex/settings.local.json');
    // Only one marker block
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });

  it('does not alter user content outside the UKit block on update', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      '# My rules\ndist/\n# UKit generated (do not edit)\nold-entry/\n# /UKit\n# More rules\nlogs/\n',
    );

    await ensureGitignore(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('dist/');
    expect(content).toContain('logs/');
    expect(content).not.toContain('old-entry/');
  });
});

describe('removeGitignoreBlock', () => {
  it('removes the UKit block and its leading blank line', async () => {
    await ensureGitignore(tmpDir); // writes the block
    await removeGitignoreBlock(tmpDir);

    const content = await readGitignore();
    expect(content).not.toContain('# UKit generated');
    expect(content).not.toContain('.claude/ukit/.ukit/');
    expect(content).not.toContain('# /UKit');
  });

  it('preserves user content above and below the block', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.gitignore'),
      'node_modules/\ndist/\n\n# UKit generated (do not edit)\n.ukit/\n# /UKit\n\nlogs/\n',
    );

    await removeGitignoreBlock(tmpDir);
    const content = await readGitignore();

    expect(content).toContain('node_modules/');
    expect(content).toContain('dist/');
    expect(content).toContain('logs/');
    expect(content).not.toContain('# UKit generated');
  });

  it('returns true when block was found and removed', async () => {
    await ensureGitignore(tmpDir);
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(true);
  });

  it('returns false when no UKit block is present', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(false);
  });

  it('returns false when no .gitignore exists', async () => {
    const removed = await removeGitignoreBlock(tmpDir);
    expect(removed).toBe(false);
  });

  it('is idempotent — second call returns false', async () => {
    await ensureGitignore(tmpDir);
    await removeGitignoreBlock(tmpDir);
    const second = await removeGitignoreBlock(tmpDir);
    expect(second).toBe(false);
  });

  it('P2-5: remove → re-add cycle works correctly', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'node_modules/\n');
    await ensureGitignore(tmpDir);
    await removeGitignoreBlock(tmpDir);
    await ensureGitignore(tmpDir);

    const content = await readGitignore();
    expect(content).toContain('node_modules/');
    expect(content).toContain('# UKit generated');
    expect(content).toContain('.ukit/');
    // Only one block
    const count = (content.match(/# UKit generated/g) ?? []).length;
    expect(count).toBe(1);
  });
});
