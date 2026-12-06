import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';

let root;
const sha = (s) => createHash('sha256').update(s).digest('hex');

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-m5-prune-'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

async function put(rel, content) {
  const abs = path.join(root, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content);
  return abs;
}
const run = (files) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', files },
  projectRoot: root,
  managedRelativePaths: new Set(),
  backupRoot: path.join(root, 'bk'),
});

describe('M5-S2 prune hash gate', () => {
  it('removes an unmodified obsolete file', async () => {
    const abs = await put('.claude/skills/old/SKILL.md', 'orig');
    const r = await run([{ p: '.claude/skills/old/SKILL.md', t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(1);
    expect(r.keptModified).toEqual([]);
    await expect(fs.access(abs)).rejects.toThrow();
  });

  it('keeps and reports an owner-edited file', async () => {
    const abs = await put('.claude/skills/old/SKILL.md', 'edited');
    const r = await run([{ p: '.claude/skills/old/SKILL.md', t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual(['.claude/skills/old/SKILL.md']);
    expect(await fs.readFile(abs, 'utf8')).toBe('edited');
  });

  it('keeps a file with no recorded hash', async () => {
    const abs = await put('.claude/skills/old/SKILL.md', 'orig');
    const r = await run([{ p: '.claude/skills/old/SKILL.md', t: 'f' }]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual(['.claude/skills/old/SKILL.md']);
    expect(await fs.readFile(abs, 'utf8')).toBe('orig');
  });

  it('prunes unmodified files in a dir but leaves the dir holding a kept file', async () => {
    await put('.claude/skills/old/a.md', 'a');
    const keep = await put('.claude/skills/old/b.md', 'changed');
    const r = await run([
      { p: '.claude/skills/old/a.md', t: 'f', h: sha('a') },
      { p: '.claude/skills/old/b.md', t: 'f', h: sha('b') },
    ]);
    expect(r.removed).toBe(1);
    expect(r.paths).toEqual(['.claude/skills/old/a.md']);
    expect(await fs.readFile(keep, 'utf8')).toBe('changed');
    await expect(fs.access(path.join(root, '.claude/skills/old/a.md'))).rejects.toThrow();
  });
});
