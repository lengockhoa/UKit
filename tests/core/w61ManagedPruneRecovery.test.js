// Wave 6 (N=1): V5-06 managed deduplication, customization migration and recovery conditions on the real prune path.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';
import { normalizeSkillList } from '../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';

let root; let warn;
const sha = (s) => createHash('sha256').update(s).digest('hex');
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-w61prune-')); warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });
const put = async (rel, c) => { const a = path.join(root, rel); await fs.mkdir(path.dirname(a), { recursive: true }); await fs.writeFile(a, c); };
const exists = (rel) => fs.access(path.join(root, rel)).then(() => true, () => false);
const SK = '.claude/skills/pdf-processing/SKILL.md';
const run = (files, extra = {}) => pruneObsoleteManagedPaths({ installMetaData: { tool: 'ukit', files, ...(extra.meta || {}) }, projectRoot: root, managedRelativePaths: new Set(extra.managed || []), backupRoot: 'backupRoot' in extra ? extra.backupRoot : path.join(root, 'bk'), journal: extra.journal });

describe('managed deduplication recovery', () => {
  // V5-06 #148
  it('a managed duplicate is removed only after a restore point exists in the backup root', async () => {
    await put(SK, 'orig');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(1);
    const baks = await fs.readdir(path.join(root, 'bk/.claude/skills')).catch(() => []);
    const deep = await fs.readdir(path.join(root, 'bk/.claude/skills/pdf-processing'));
    expect(baks).toContain('pdf-processing');
    expect(deep.some((f) => f.startsWith('SKILL.md.') && f.endsWith('.bak'))).toBe(true);
    const bak = deep.find((f) => f.endsWith('.bak'));
    expect(await fs.readFile(path.join(root, 'bk/.claude/skills/pdf-processing', bak), 'utf8')).toBe('orig');
  });
  // V5-06 #148
  it('without a backup root the duplicate is kept alive instead of deleted unrecoverably', async () => {
    await put(SK, 'orig');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }], { backupRoot: null });
    expect(r.removed).toBe(0);
    expect(await exists(SK)).toBe(true);
    expect(warn.mock.calls.flat().join(' ')).toContain('no backup root configured');
  });
  // V5-06 #148
  it('a failed backup keeps the file and names the reason', async () => {
    await put(SK, 'orig');
    await put('bk', 'i am a file so the backup dir cannot be made');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(0);
    expect(await exists(SK)).toBe(true);
    expect(warn.mock.calls.flat().join(' ')).toContain('backup failed');
  });
  // V5-06 #209
  it('a symlinked parent directory stops the prune with a named reason', async () => {
    await put('elsewhere/pdf-processing/SKILL.md', 'orig');
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.symlink(path.join(root, 'elsewhere'), path.join(root, '.claude/skills'));
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(0);
    expect(await exists('elsewhere/pdf-processing/SKILL.md')).toBe(true);
    expect(warn.mock.calls.flat().join(' ')).toContain('parent directory is a symlink');
  });
});

describe('customization migration', () => {
  // V5-06 #179
  it('an owner-edited retired skill survives with its content and names its replacement', async () => {
    await put(SK, 'owner custom text');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(0);
    expect(r.keptRetired).toEqual(['kept: owner-modified retired skill pdf-processing, replaced by pdf-processing-pro']);
    expect(await fs.readFile(path.join(root, SK), 'utf8')).toBe('owner custom text');
  });
  // V5-06 #179
  it('an entry with no recorded hash is not deleted when its content is unknown', async () => {
    await put(SK, 'unknown content');
    const r = await run([{ p: SK, t: 'f' }]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual([SK]);
    expect(warn.mock.calls.flat().join(' ')).toContain('owner-modified retired skill pdf-processing');
  });
  // V5-06 #208
  it('a still-managed path is never pruned even when a stored record lists it', async () => {
    await put(SK, 'orig');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }], { managed: [SK] });
    expect(r.removed).toBe(0);
    expect(await exists(SK)).toBe(true);
  });
  // V5-06 #207
  it('a tombstoned path recreated by the owner is not deleted again', async () => {
    await put(SK, 'orig');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }], { meta: { tombstones: [{ p: SK }] } });
    expect(r.removed).toBe(0);
    expect(await exists(SK)).toBe(true);
  });
  // V5-06 #207
  it('a path an interrupted run already pruned is not deleted a second time', async () => {
    await put(SK, 'orig');
    const r = await run([{ p: SK, t: 'f', h: sha('orig') }], { journal: { alreadyPruned: new Set([SK]) } });
    expect(r.removed).toBe(0);
    expect(await exists(SK)).toBe(true);
  });
});

describe('core protection and duplication evidence', () => {
  // V5-06 #202
  it('paths outside the retirement scope and non-canonical paths are never removed', async () => {
    await put('src/app.js', 'x');
    await put('.claude/skills/../../victim.txt', 'x').catch(() => {});
    await put('victim.txt', 'x');
    const r = await run([
      { p: 'src/app.js', t: 'f', h: sha('x') },
      { p: '.claude/skills/../../victim.txt', t: 'f', h: sha('x') },
    ]);
    expect(r.removed).toBe(0);
    expect(await exists('src/app.js')).toBe(true);
    expect(await exists('victim.txt')).toBe(true);
  });
  // V5-06 #46
  it('duplicate activations of a retired alias and its live replacement collapse to one entry', () => {
    const out = normalizeSkillList([{ id: 'root-cause-tracing' }, { id: 'systematic-debugging' }, { id: 'root-cause-tracing' }]);
    expect(out).toEqual([{ id: 'systematic-debugging' }]);
  });
});
