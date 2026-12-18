import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { writeInstallMetadata, backfillInstallMetadata, INSTALL_SCHEMA_VERSION } from '../../src/core/metadata.js';

let root; let meta;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-m5-meta-'));
  meta = path.join(root, '.claude/ukit/.ukit/install.json');
  await fs.mkdir(path.dirname(meta), { recursive: true });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const base = { packageVersion: '9.9.9', manifest: { name: 'm', version: '1' }, stackContext: {}, providerContext: {}, summary: {} };
const readMeta = async () => JSON.parse(await fs.readFile(meta, 'utf8'));
const seed = (o) => fs.writeFile(meta, JSON.stringify({ tool: 'ukit', version: '1.0.0', ...o }));
const write = (rels, extra = {}) => writeInstallMetadata({
  ...base, installMetaPath: meta, projectRoot: root,
  writes: rels.map((r) => ({ targetPath: path.join(root, r), type: 'config' })),
  managedRelativePaths: rels, ...extra,
});

describe('M5-S5 schemaVersion + backfill', () => {
  it('stamps current schemaVersion on write', async () => {
    await write(['a.md']);
    expect((await readMeta()).schemaVersion).toBe(INSTALL_SCHEMA_VERSION);
  });
  it('backfills legacy marker without inventing hashes', () => {
    const b = backfillInstallMetadata({ tool: 'ukit', files: ['x', { p: 'y', t: 'c' }, { p: 'z', t: 'c', h: 'abc' }] });
    expect(b.schemaVersion).toBe(1);
    expect(b.tombstones).toEqual([]);
    expect(b.files[0]).toEqual({ p: 'x', t: 'config' });
    expect(b.files[1].h).toBeUndefined();
    expect(b.files[2].h).toBe('abc');
  });
  it('leaves non-ukit data untouched', () => {
    expect(backfillInstallMetadata(null)).toBeNull();
    const o = { tool: 'other' };
    expect(backfillInstallMetadata(o)).toBe(o);
  });
  it('legacy file upgraded on rewrite keeps missing hashes missing', async () => {
    await seed({ files: [{ p: 'a.md', t: 'config' }] });
    await write(['a.md']);
    const m = await readMeta();
    expect(m.schemaVersion).toBe(2);
    expect(m.files.find((f) => f.p === 'a.md').h).toBeUndefined();
  });
});

describe('M5-S3 tombstones', () => {
  it('records a tombstone with last hash, version and time for a retired path', async () => {
    await seed({ files: [{ p: 'a.md', t: 'config', h: 'H1' }, { p: 'old.md', t: 'config', h: 'H2' }] });
    await write(['a.md']);
    const m = await readMeta();
    expect(m.files.map((f) => f.p)).toEqual(['a.md']);
    expect(m.tombstones).toHaveLength(1);
    expect(m.tombstones[0]).toMatchObject({ p: 'old.md', h: 'H2', v: '9.9.9' });
    expect(Date.parse(m.tombstones[0].t)).not.toBeNaN();
  });
  it('tombstone has null hash for legacy entry', async () => {
    await seed({ files: ['old.md'] });
    await write([]);
    expect((await readMeta()).tombstones[0]).toMatchObject({ p: 'old.md', h: null });
  });
  it('keeps existing tombstones across runs without duplicating', async () => {
    await seed({ files: [{ p: 'a.md', t: 'c' }], tombstones: [{ p: 'old.md', h: 'H', v: '1', t: 't' }] });
    await write(['a.md']);
    await write(['a.md']);
    const m = await readMeta();
    expect(m.tombstones).toEqual([{ p: 'old.md', h: 'H', v: '1', t: 't' }]);
  });
  it('clears a tombstone when the template ships the path again', async () => {
    await seed({ files: [], tombstones: [{ p: 'old.md', h: 'H', v: '1', t: 't' }] });
    await write(['old.md']);
    const m = await readMeta();
    expect(m.tombstones).toBeUndefined();
    expect(m.files.map((f) => f.p)).toEqual(['old.md']);
  });
});
