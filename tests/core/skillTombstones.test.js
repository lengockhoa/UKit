import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';
import { retiredSkillForPath, resolveRetiredSkillName } from '../../src/core/skillTombstones.js';
import { readFileSync } from 'node:fs';
import { normalizeSkillList } from '../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';
import { ROUTE_CATALOG } from '../../template_project/.claude/ukit/index/route-catalog.mjs';

let root;
let warn;
const sha = (s) => createHash('sha256').update(s).digest('hex');

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-tomb-'));
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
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
const exists = (rel) => fs.access(path.join(root, rel)).then(() => true, () => false);
const run = (files) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', files },
  projectRoot: root,
  managedRelativePaths: new Set(),
  backupRoot: path.join(root, 'bk'),
});

describe('skill tombstones', () => {
  it('table maps retired skills to replacements by exact name only', () => {
    expect(retiredSkillForPath('.claude/skills/pdf-processing/SKILL.md')).toMatchObject({ replacement: 'pdf-processing-pro' });
    expect(retiredSkillForPath('.claude/skills/pdf-processing-pro/SKILL.md')).toBeNull();
    expect(resolveRetiredSkillName('root-cause-tracing')).toBe('systematic-debugging');
    expect(resolveRetiredSkillName('my-skill')).toBe('my-skill');
  });

  it('prunes a pristine retired skill and its empty dir', async () => {
    await put('.claude/skills/pdf-processing/SKILL.md', 'orig');
    await put('.claude/settings.json', '{}');
    const r = await run([{ p: '.claude/skills/pdf-processing/SKILL.md', t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(1);
    expect(await exists('.claude/skills/pdf-processing')).toBe(false);
    expect(await exists('.claude/settings.json')).toBe(true);
  });

  it('keeps a modified retired skill and reports its replacement', async () => {
    await put('.claude/skills/pdf-processing/SKILL.md', 'mine');
    const r = await run([{ p: '.claude/skills/pdf-processing/SKILL.md', t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual(['.claude/skills/pdf-processing/SKILL.md']);
    expect(r.keptRetired).toEqual(['kept: owner-modified retired skill pdf-processing, replaced by pdf-processing-pro']);
    expect(await fs.readFile(path.join(root, '.claude/skills/pdf-processing/SKILL.md'), 'utf8')).toBe('mine');
    expect(warn).toHaveBeenCalled();
  });

  it('never touches an owner-created skill that was not recorded', async () => {
    await put('.claude/skills/pdf-processing/extra.md', 'owner file');
    await put('.claude/skills/my-custom/SKILL.md', 'custom');
    await put('.claude/skills/pdf-processing/SKILL.md', 'orig');
    const r = await run([{ p: '.claude/skills/pdf-processing/SKILL.md', t: 'f', h: sha('orig') }]);
    expect(r.removed).toBe(1);
    expect(await exists('.claude/skills/pdf-processing/extra.md')).toBe(true);
    expect(await exists('.claude/skills/my-custom/SKILL.md')).toBe(true);
  });

  it('re-run is a no-op', async () => {
    await put('.claude/skills/root-cause-tracing/SKILL.md', 'orig');
    const files = [{ p: '.claude/skills/root-cause-tracing/SKILL.md', t: 'f', h: sha('orig') }];
    expect((await run(files)).removed).toBe(1);
    const again = await run(files);
    expect(again.removed).toBe(0);
    expect(again.keptModified).toEqual([]);
  });
});

describe('router alias for retired skills', () => {
  const table = JSON.parse(readFileSync(new URL('../../template_project/.claude/ukit/index/lib/skill-tombstones.json', import.meta.url), 'utf8')).skills;
  const retired = Object.keys(table);

  it.each(retired)('resolves retired %s to its tombstone replacement', (name) => {
    expect(resolveRetiredSkillName(name)).toBe(table[name].replacement);
    expect(retired).not.toContain(table[name].replacement);
  });

  it('leaves live, unknown and non-string names untouched', () => {
    expect(resolveRetiredSkillName('uiux')).toBe('uiux');
    expect(resolveRetiredSkillName('constructor')).toBe('constructor');
    expect(resolveRetiredSkillName(undefined)).toBeUndefined();
  });

  it('routing catalog ids and paths emit no retired name', () => {
    for (const e of ROUTE_CATALOG) {
      expect(retired).not.toContain(e.id);
      expect(retired.some((r) => e.path.includes(`/skills/${r}/`))).toBe(false);
    }
  });

  it('route memory carrying retired names yields replacements, deduplicated', () => {
    const out = normalizeSkillList([{ id: 'root-cause-tracing', x: 1 }, { id: 'systematic-debugging' }, { id: 'frontend-design' }, 'pdf-processing', { id: 'code-review' }]);
    expect(out).toEqual([{ id: 'systematic-debugging', x: 1 }, { id: 'uiux' }, 'pdf-processing-pro', { id: 'code-review' }]);
    expect(normalizeSkillList(undefined)).toBeUndefined();
  });
});
