import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';
import { __setV3ProvenanceTableForTest, matchesPublishedV3Hash } from '../../src/core/v3Provenance.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const A = '.claude/skills/old-skill/SKILL.md';
const B = '.claude/skills/old-skill/notes.md';
let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-v3prov-'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  __setV3ProvenanceTableForTest({
    [A]: [[sha('skill-v1'), [0]], [sha('skill-v2'), [1, 2]]],
    [B]: [[sha('notes'), [0]]],
  });
});
afterEach(async () => {
  __setV3ProvenanceTableForTest(null);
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
// v3 install.json entries carry no hash.
const run = (paths) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', files: paths.map((p) => ({ p, t: 'f' })) },
  projectRoot: root,
  managedRelativePaths: new Set(),
  backupRoot: path.join(root, 'bk'),
});

describe('v3 provenance prune (no recorded hash)', () => {
  it('removes unhashed files whose bytes match a published hash, with backup, and drops the empty dir', async () => {
    await put(A, 'skill-v2');
    await put(B, 'notes');
    await put('.claude/settings.json', '{}');
    const r = await run([A, B]);
    expect(r.removed).toBe(2);
    expect(r.keptModified).toEqual([]);
    expect(await exists('.claude/skills/old-skill')).toBe(false);
    expect(await exists('.claude')).toBe(true);
    const backups = await fs.readdir(path.join(root, 'bk/.claude/skills/old-skill'));
    expect(backups.length).toBe(2);
    const bakA = backups.find((n) => n.startsWith('SKILL.md'));
    expect(await fs.readFile(path.join(root, 'bk/.claude/skills/old-skill', bakA), 'utf8')).toBe('skill-v2');
  });

  it('keeps and reports a modified copy', async () => {
    await put(A, 'skill-v2 + owner edit');
    const r = await run([A]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual([A]);
    expect(await fs.readFile(path.join(root, A), 'utf8')).toBe('skill-v2 + owner edit');
  });

  it('keeps the directory when a user file lives beside matched files', async () => {
    await put(A, 'skill-v1');
    await put('.claude/skills/old-skill/mine.md', 'user');
    const r = await run([A]);
    expect(r.removed).toBe(1);
    expect(await exists('.claude/skills/old-skill/mine.md')).toBe(true);
    expect(await exists('.claude/skills/old-skill')).toBe(true);
  });

  it('keeps a path that is not in the table even if it looks similar', async () => {
    const other = '.claude/skills/old-skill/SKILL.MD.copy';
    await put(other, 'skill-v2');
    const r = await run([other]);
    expect(r.removed).toBe(0);
    expect(r.keptModified).toEqual([other]);
    expect(await exists(other)).toBe(true);
  });

  it('matches by exact path: right bytes at a different table path are kept', async () => {
    await put(B, 'skill-v2');
    const r = await run([B]);
    expect(r.removed).toBe(0);
    expect(await exists(B)).toBe(true);
    expect(matchesPublishedV3Hash('constructor', sha('x'))).toBe(false);
  });

  it('ships a published hash of the last v3 release for every hook wrapper that an update retires', async () => {
    __setV3ProvenanceTableForTest(null);
    const source = await fs.readFile(new URL('../../src/core/runInstallPipeline.js', import.meta.url), 'utf8');
    const retired = [...source.matchAll(/^ {2}'(\.claude\/hooks\/[\w-]+\.sh)',$/gm)].map((m) => m[1]);
    const table = JSON.parse(await fs.readFile(new URL('../../src/core/data/v3-published-hashes.json', import.meta.url), 'utf8'));
    const last = table.versions.indexOf('3.10.4');
    expect(retired).toHaveLength(7);
    for (const rel of retired) {
      const published = (table.files[rel] ?? []).find(([, versions]) => versions.includes(last));
      expect(published?.[0], rel).toMatch(/^[a-f0-9]{64}$/);
      expect(matchesPublishedV3Hash(rel, published[0])).toBe(true);
      expect(matchesPublishedV3Hash(rel, sha('owner edit'))).toBe(false);
    }
  });

  it('is idempotent on a second run', async () => {
    await put(A, 'skill-v1');
    await put(B, 'edited');
    const first = await run([A, B]);
    const second = await run([A, B]);
    expect(first.removed).toBe(1);
    expect(second.removed).toBe(0);
    expect(second.keptModified).toEqual([B]);
    expect(await fs.readFile(path.join(root, B), 'utf8')).toBe('edited');
  });
});
