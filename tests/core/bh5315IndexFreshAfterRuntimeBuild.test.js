import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { computeIdentity, guardLevel, writeSnapshot } from '../../src/core/codeintel/freshness.js';

// `ukit install` and the git-hook refresh build the index without writing the
// freshness snapshot; a current index must not read as stale because of that.
const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh5315-fresh-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'export function a() {}\n');
  return root;
}

describe('index freshness after a build without a snapshot', () => {
  it('reads a just-built index as fresh even with no snapshot', async () => {
    const root = project();
    await buildCodeIndex({ rootDir: root });
    const guard = await guardLevel(root);
    expect(guard.snapshot).toBeNull();
    expect(guard.stale).toBe(false);
    expect(guard.recommendedLevel).toBe('L0');
  });

  it('reads a just-rebuilt index as fresh when the old snapshot is out of date', async () => {
    const root = project();
    await buildCodeIndex({ rootDir: root });
    await writeSnapshot(root, await computeIdentity(root, { incremental: false }));
    fs.writeFileSync(path.join(root, 'src', 'b.js'), 'export function b() {}\n');
    await buildCodeIndex({ rootDir: root });
    expect((await guardLevel(root)).stale).toBe(false);
  });

  it('still reads stale when a source changed after the build', async () => {
    const root = project();
    await buildCodeIndex({ rootDir: root });
    fs.writeFileSync(path.join(root, 'src', 'c.js'), 'export function c() {}\n');
    expect((await guardLevel(root)).stale).toBe(true);
  });

  it('still reads stale when the codeintel config changed since the snapshot', async () => {
    const root = project();
    await buildCodeIndex({ rootDir: root });
    const identity = await computeIdentity(root, { incremental: false });
    await writeSnapshot(root, { ...identity, identity: 'other', configHash: 'other' });
    const guard = await guardLevel(root);
    expect(guard.stale).toBe(true);
    expect(guard.recommendedLevel).toBe('L4');
  });
});
