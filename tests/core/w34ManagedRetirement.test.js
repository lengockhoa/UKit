import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';

let root; let outside; let warns;
const sha = (s) => createHash('sha256').update(s).digest('hex');
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-w34-ret-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-w34-out-'));
  warns = [];
  vi.spyOn(console, 'warn').mockImplementation((m) => warns.push(String(m)));
});
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); await fs.rm(outside, { recursive: true, force: true }); });

const put = async (rel, c) => { const a = path.join(root, rel); await fs.mkdir(path.dirname(a), { recursive: true }); await fs.writeFile(a, c); return a; };
const exists = (rel) => fs.lstat(path.join(root, rel)).then(() => true, () => false);
const prune = (files, extra = {}) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', files, ...extra.meta }, projectRoot: root, managedRelativePaths: new Set(extra.active ?? []),
  managedLinkRelativePaths: extra.links ?? [], backupRoot: path.join(root, '.bk'),
});

describe('retirement of superseded managed paths', () => {
  // V5-11 #124
  it('removes proven superseded runtime files and dangling adapter links that UKit recorded unchanged', async () => {
    await put('.claude/hooks/protect-files.sh', 'v3 hook');
    await put('.claude/skills/old/SKILL.md', 'old skill');
    await fs.mkdir(path.join(root, '.antigravity'), { recursive: true });
    await fs.symlink('../gone/target', path.join(root, '.antigravity/rules'));
    const r = await prune([
      { p: '.claude/hooks/protect-files.sh', h: sha('v3 hook') },
      { p: '.claude/skills/old/SKILL.md', h: sha('old skill') },
      { p: '.antigravity/rules' },
    ]);
    expect(r.paths.sort()).toEqual(['.antigravity/rules', '.claude/hooks/protect-files.sh', '.claude/skills/old/SKILL.md']);
    expect(await exists('.claude/hooks/protect-files.sh')).toBe(false);
    expect(await exists('.antigravity/rules')).toBe(false);
    expect(await exists('.claude/skills/old')).toBe(false); // emptied parent cleaned up
  });

  // V5-13 #104
  it('keeps owner-modified, unhashed, owner-replaced and still-active paths', async () => {
    await put('.claude/skills/edited/SKILL.md', 'owner edit');
    await put('.claude/skills/nohash/SKILL.md', 'unknown provenance');
    await fs.mkdir(path.join(root, '.claude/skills/dir-now/SKILL.md'), { recursive: true });
    await put('.claude/skills/active/SKILL.md', 'still shipped');
    const r = await prune([
      { p: '.claude/skills/edited/SKILL.md', h: sha('ukit wrote this') },
      { p: '.claude/skills/nohash/SKILL.md' },
      { p: '.claude/skills/dir-now/SKILL.md', h: sha('x') },
      { p: '.claude/skills/active/SKILL.md', h: sha('still shipped') },
    ], { active: ['.claude/skills/active/SKILL.md'] });
    expect(r.removed).toBe(0);
    expect(r.keptModified.sort()).toEqual(['.claude/skills/edited/SKILL.md', '.claude/skills/nohash/SKILL.md']);
    for (const p of ['.claude/skills/edited/SKILL.md', '.claude/skills/nohash/SKILL.md', '.claude/skills/dir-now/SKILL.md', '.claude/skills/active/SKILL.md']) expect(await exists(p)).toBe(true);
    expect(warns.join('\n')).toMatch(/modified since UKit wrote it/);
    expect(warns.join('\n')).toMatch(/no recorded content hash/);
    expect(warns.join('\n')).toMatch(/exists as a real directory \(possible user content\)/);
  });

  // V5-13 #106
  it('a pruned file can be restored from its backup and a tombstoned path is never deleted again', async () => {
    const rel = '.claude/skills/retired/SKILL.md';
    await put(rel, 'ukit bytes');
    await prune([{ p: rel, h: sha('ukit bytes') }]);
    expect(await exists(rel)).toBe(false);
    const dir = path.join(root, '.bk', '.claude/skills/retired');
    const [bak] = await fs.readdir(dir);
    await put(rel, await fs.readFile(path.join(dir, bak), 'utf8')); // repair: restore from the backup
    expect(await fs.readFile(path.join(root, rel), 'utf8')).toBe('ukit bytes');
    const again = await prune([{ p: rel, h: sha('ukit bytes') }], { meta: { tombstones: [{ p: rel }] } });
    expect(again.removed).toBe(0);
    expect(await exists(rel)).toBe(true);
  });

  // V5-13 #405
  it('a ledger entry outside the retirement scope or the project root has no effect', async () => {
    await put('CLAUDE.md', 'owner rules');
    await put('src/app.js', 'app');
    await fs.writeFile(path.join(outside, 'victim.txt'), 'keep');
    const escape = path.relative(root, path.join(outside, 'victim.txt'));
    const r = await prune([
      { p: 'CLAUDE.md', h: sha('owner rules') },
      { p: 'src/app.js', h: sha('app') },
      { p: escape, h: sha('keep') },
      { p: '.claude/skills/../../src/app.js', h: sha('app') },
    ]);
    expect(r).toEqual({ removed: 0, paths: [], keptModified: [] });
    expect(await exists('CLAUDE.md')).toBe(true);
    expect(await exists('src/app.js')).toBe(true);
    expect(await fs.readFile(path.join(outside, 'victim.txt'), 'utf8')).toBe('keep');
    await expect(fs.access(path.join(root, '.bk'))).rejects.toThrow();
  });

  it('a managed path is not retired while the current plan still links to it through a managed link', async () => {
    await put('.claude/skills/linked/SKILL.md', 'shared');
    const r = await prune([{ p: '.claude/skills/linked/SKILL.md', h: sha('shared') }], { links: ['.claude/skills/linked'] });
    expect(r.removed).toBe(0);
    expect(await exists('.claude/skills/linked/SKILL.md')).toBe(true);
  });

  // V5-16 #144: no restore point => no deletion, even for a hash-proven unchanged file
  it('refuses to delete a proven-unchanged managed file when no backup root can be written', async () => {
    const rel = '.claude/skills/nobackup/SKILL.md';
    await put(rel, 'ukit bytes');
    const r = await pruneObsoleteManagedPaths({
      installMetaData: { tool: 'ukit', files: [{ p: rel, h: sha('ukit bytes') }] }, projectRoot: root, managedRelativePaths: new Set(), backupRoot: undefined,
    });
    expect(r.removed).toBe(0);
    expect(await exists(rel)).toBe(true);
    expect(warns.join('\n')).toMatch(/no backup root configured/);
  });
});
