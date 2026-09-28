import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  getDirtyPath,
  notifyEdit,
  readDirty,
  drainDirty,
  DIRTY_MAX_PATHS,
} from '../../src/core/codeintel/invalidation.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-invalidation-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readDirtyFile() {
  const raw = await fs.readFile(getDirtyPath(tmpDir), 'utf8');
  return JSON.parse(raw);
}

describe('notifyEdit / readDirty', () => {
  it('creates dirty.json with sorted paths; readDirty returns it non-destructively', async () => {
    const result = await notifyEdit(tmpDir, ['src/b.js', 'src/a.js']);
    expect(result.dirty).toEqual(['src/a.js', 'src/b.js']);

    const file = await readDirtyFile();
    expect(file.schemaVersion).toBe(1);
    expect(file.paths).toEqual(['src/a.js', 'src/b.js']);
    expect(file.saturated).toBe(false);
    expect(typeof file.updatedAt).toBe('string');

    // non-destructive
    expect(await readDirty(tmpDir)).toEqual(['src/a.js', 'src/b.js']);
    expect(await readDirty(tmpDir)).toEqual(['src/a.js', 'src/b.js']);
  });

  it('drainDirty returns accumulated paths then clears; second readDirty → []', async () => {
    await notifyEdit(tmpDir, ['src/a.js']);
    await notifyEdit(tmpDir, ['src/b.js']);

    const drained = await drainDirty(tmpDir);
    expect(drained).toEqual({ paths: ['src/a.js', 'src/b.js'], saturated: false });
    expect(await readDirty(tmpDir)).toEqual([]);

    const file = await readDirtyFile();
    expect(file.paths).toEqual([]);
  });

  it('sequential notifyEdit merges union dedupe sorted', async () => {
    await notifyEdit(tmpDir, ['src/c.js', 'src/a.js']);
    await notifyEdit(tmpDir, ['src/b.js', 'src/a.js']);
    expect(await readDirty(tmpDir)).toEqual(['src/a.js', 'src/b.js', 'src/c.js']);
  });

  it('concurrent notifyEdit calls produce no corrupt JSON and a valid union', async () => {
    await Promise.all([
      notifyEdit(tmpDir, ['src/a.js', 'src/x.js']),
      notifyEdit(tmpDir, ['src/b.js', 'src/x.js']),
    ]);
    const dirty = await readDirty(tmpDir);
    expect(dirty).toContain('src/x.js');
    // union of both writes (retry-merge) — at minimum the file is valid JSON
    expect(dirty).toEqual([...dirty].sort());
    expect(new Set(dirty).size).toBe(dirty.length);
    expect(dirty).toEqual(expect.arrayContaining(['src/a.js', 'src/b.js', 'src/x.js']));
  });
});

describe('missing/corrupt file tolerance', () => {
  it('missing file → empty result for readDirty and drainDirty', async () => {
    expect(await readDirty(tmpDir)).toEqual([]);
    expect(await drainDirty(tmpDir)).toEqual({ paths: [], saturated: false });
  });

  it('garbage JSON → [] and never throws', async () => {
    const dirtyPath = getDirtyPath(tmpDir);
    await fs.mkdir(path.dirname(dirtyPath), { recursive: true });
    await fs.writeFile(dirtyPath, '{{{not json');

    expect(await readDirty(tmpDir)).toEqual([]);
    expect(await drainDirty(tmpDir)).toEqual({ paths: [], saturated: false });
  });
});

describe('path hygiene', () => {
  it('strips leading ./ , rejects absolute paths and .. escapes', async () => {
    const result = await notifyEdit(tmpDir, [
      './x.js',
      '/abs/path.js',
      '../escape.js',
      'ok/../back.js',
      'src/../sneaky.js',
      'normal/dir/file.js',
      '',
      '   ',
    ]);
    expect(result.dirty).toEqual(['normal/dir/file.js', 'x.js']);
    expect(await readDirty(tmpDir)).toEqual(['normal/dir/file.js', 'x.js']);
  });

  it('normalizes backslashes to posix', async () => {
    const result = await notifyEdit(tmpDir, ['src\\win\\file.js']);
    expect(result.dirty).toEqual(['src/win/file.js']);
  });
});

describe('saturation', () => {
  it('>5000 unique paths → saturated:true, stored set still readable', async () => {
    const many = Array.from({ length: DIRTY_MAX_PATHS + 10 }, (_, i) => `src/f${i}.js`);
    await notifyEdit(tmpDir, many);
    const file = await readDirtyFile();
    expect(file.saturated).toBe(true);
    expect(file.paths.length).toBe(DIRTY_MAX_PATHS);
    expect(await readDirty(tmpDir)).toEqual(file.paths);
  });
  it('saturated is latched across merges — a follow-up notifyEdit must not clear it (C92-F-05)', async () => {
    // 5000 paths sorted + 'zzz-victim.js' forces the victim past DIRTY_MAX_PATHS.
    const bulk = Array.from({ length: DIRTY_MAX_PATHS }, (_, i) => `src/a${String(i).padStart(7, '0')}.js`);
    await notifyEdit(tmpDir, [...bulk, 'zzz-victim.js']);
    let file = await readDirtyFile();
    expect(file.saturated).toBe(true);
    expect(file.paths).not.toContain('zzz-victim.js');

    // Any later merge keeps the incomplete-set marker, even when the merged
    // size stays exactly at DIRTY_MAX_PATHS: a re-edit of an already-listed
    // path adds nothing, so size alone cannot explain saturated.
    await notifyEdit(tmpDir, ['src/a0000000.js']);
    file = await readDirtyFile();
    expect(file.saturated).toBe(true);
    expect(file.paths).not.toContain('zzz-victim.js');
  });

  it('drainDirty does not launder the marker — saturated:true stays on disk (C92-F-05)', async () => {
    const bulk = Array.from({ length: DIRTY_MAX_PATHS + 1 }, (_, i) => `src/d${String(i).padStart(7, '0')}.js`);
    await notifyEdit(tmpDir, bulk);
    expect((await readDirtyFile()).saturated).toBe(true);

    const drained = await drainDirty(tmpDir);
    expect(drained.saturated).toBe(true);
    // The returned batch is consumed, but the set remains incomplete until a
    // full rebuild — the record must keep saying so.
    const file = await readDirtyFile();
    expect(file.saturated).toBe(true);
    expect(file.paths).toEqual([]);

    // The latch survives the next merge too — the record can only leave
    // saturated state through a full rebuild, not another drain or merge.
    await notifyEdit(tmpDir, ['src/only.js']);
    expect((await readDirtyFile()).saturated).toBe(true);
  });
});

