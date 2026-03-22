import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ensureGitignore } from '../../src/core/ensureGitignore.js';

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
    expect(content).toContain('.claude/ukit/.ukit/');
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
      '# UKit entries\n.claude/ukit/.ukit/\n',
    );

    const changed = await ensureGitignore(tmpDir);
    expect(changed).toBe(false);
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
    expect(content).toContain('.claude/ukit/.ukit/');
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
    expect(content).toContain('.claude/ukit/.ukit/');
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
