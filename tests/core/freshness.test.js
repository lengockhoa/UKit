import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  computeIdentity,
  readSnapshot,
  writeSnapshot,
  guardLevel,
} from '../../src/core/codeintel/freshness.js';
import { getIndexDir } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-freshness-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function git(args) {
  return spawnSync('git', args, { cwd: tmpDir, encoding: 'utf8', timeout: 10000 });
}

async function initGitRepo() {
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  await fs.writeFile(path.join(tmpDir, 'a.txt'), 'hello\n');
  git(['add', '.']);
  git(['commit', '-m', 'init']);
}

async function writeFilesManifest(relPaths) {
  const indexDir = getIndexDir(tmpDir);
  await fs.mkdir(indexDir, { recursive: true });
  const items = relPaths.map((filePath) => ({ filePath }));
  await fs.writeFile(
    path.join(indexDir, 'files.json'),
    JSON.stringify({ schemaVersion: 8, items }),
  );
}

describe('computeIdentity', () => {
  it('returns identity with 40-hex headSha in a git repo and is deterministic', async () => {
    await initGitRepo();
    const first = await computeIdentity(tmpDir);
    expect(first.identity).toMatch(/^[0-9a-f]{40}$/);
    expect(first.headSha).toMatch(/^[0-9a-f]{40}$/);
    expect(first.overlayHash).toMatch(/^[0-9a-f]{40}$/);
    expect(first.configHash).toMatch(/^[0-9a-f]{40}$/);
    const second = await computeIdentity(tmpDir);
    expect(second.identity).toBe(first.identity);
    expect(second).toEqual(first);
  });

  it('falls back to headSha "nogit" outside a git repo without throwing', async () => {
    const result = await computeIdentity(tmpDir);
    expect(result.headSha).toBe('nogit');
    expect(result.identity).toMatch(/^[0-9a-f]{40}$/);
    expect(result.overlayHash).toMatch(/^[0-9a-f]{40}$/);
    expect(result.configHash).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('guardLevel', () => {
  it('detects dirty overlay changes and recommends L1 or L2', async () => {
    await initGitRepo();
    const identity = await computeIdentity(tmpDir);
    await writeSnapshot(tmpDir, { ...identity, capturedAt: new Date().toISOString() });
    // dirty the overlay vs HEAD
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'changed\n');
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(true);
    expect(['L1', 'L2']).toContain(guard.recommendedLevel);
  });

  it('recommends >= L1 and reports snapshot null when freshness.json is missing', async () => {
    const guard = await guardLevel(tmpDir);
    expect(guard.snapshot).toBeNull();
    expect(guard.stale).toBe(true);
    expect(['L1', 'L2', 'L3', 'L4']).toContain(guard.recommendedLevel);
  });

  it('never recommends above maxLevel L0 even when stale', async () => {
    await initGitRepo();
    const identity = await computeIdentity(tmpDir);
    await writeSnapshot(tmpDir, { ...identity, capturedAt: new Date().toISOString() });
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'changed\n');
    const guard = await guardLevel(tmpDir, { maxLevel: 'L0' });
    expect(guard.stale).toBe(true);
    expect(guard.recommendedLevel).toBe('L0');
  });
});
describe('non-git manifest coverage (C92-F-01)', () => {
  // Contract: the overlay live-stats every indexed path — coverage is bounded
  // by the manifest itself (an index-built artifact), not by a silent count
  // cap. An edit anywhere in the tree must change repo identity.
  const manifestPaths = (n) => Array.from({ length: n }, (_, i) => `src/f${i}.js`);

  it('edit inside the verified set is detected; re-snapshot returns to fresh', async () => {
    const paths = manifestPaths(2100);
    paths.splice(99, 1, 'edited-in.js'); // index 99, inside the verified set
    await fs.writeFile(path.join(tmpDir, 'edited-in.js'), 'v0\n');
    await writeFilesManifest(paths);
    const before = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, before);
    expect((await guardLevel(tmpDir)).stale).toBe(false);
    await fs.writeFile(path.join(tmpDir, 'edited-in.js'), 'v1-longer-content\n');
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(true);
    expect(guard.recommendedLevel).not.toBe('L0');
    await writeSnapshot(tmpDir, await computeIdentity(tmpDir, { incremental: false }));
    expect((await guardLevel(tmpDir)).stale).toBe(false);
  });

  it('edit past manifest index 1999 is detected (regression: cap hid the tail)', async () => {
    const paths = manifestPaths(2099);
    paths.push('tail-victim.js'); // manifest index 2099 — beyond the old cap
    await fs.writeFile(path.join(tmpDir, 'tail-victim.js'), 'v0\n');
    await writeFilesManifest(paths);
    const before = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, before);
    await fs.writeFile(path.join(tmpDir, 'tail-victim.js'), 'v1-different-length\n');
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(true);
  });

  it('manifests of 2000 and 2001 files behave identically — no cliff at index 2000', async () => {
    // Exactly 2000 files: last indexed file (index 1999) stays covered.
    await fs.writeFile(path.join(tmpDir, 'last.js'), 'v0\n');
    await writeFilesManifest([...manifestPaths(1999), 'last.js']);
    await writeSnapshot(tmpDir, await computeIdentity(tmpDir, { incremental: false }));
    await fs.writeFile(path.join(tmpDir, 'last.js'), 'v1-longer\n');
    expect((await guardLevel(tmpDir)).stale).toBe(true);

    // 2001 files: index 2000 sat past the old cap. Edit it FIRST so the run
    // proves the boundary file is covered, then confirm index 1999 too.
    await fs.writeFile(path.join(tmpDir, 'edge1999.js'), 'v0\n');
    await fs.writeFile(path.join(tmpDir, 'edge2000.js'), 'v0\n');
    await writeFilesManifest([...manifestPaths(1999), 'edge1999.js', 'edge2000.js']);
    await writeSnapshot(tmpDir, await computeIdentity(tmpDir, { incremental: false }));
    await fs.writeFile(path.join(tmpDir, 'edge2000.js'), 'v1-longer\n');
    expect((await guardLevel(tmpDir)).stale).toBe(true);
    await fs.writeFile(path.join(tmpDir, 'edge1999.js'), 'v1-longer\n');
    expect((await guardLevel(tmpDir)).stale).toBe(true);
  });

  it('overlay covers the whole manifest — every indexed path is live-stated', async () => {
    // Perf-bound contract: no truncation. Total stats are bounded by the
    // manifest size (index-built), executed in bounded batches. An indexed
    // path that does not exist yet still gets a live-stat token.
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await writeFilesManifest(manifestPaths(2100));
    const before = await computeIdentity(tmpDir, { incremental: false });
    expect(Object.keys(before.overlayEntries)).toHaveLength(2100);
    expect(before.overlayEntries['src/f2099.js']).toBe('deleted:0');
    await writeSnapshot(tmpDir, before);
    // A previously-missing indexed file appearing flips its live stat → stale.
    await fs.writeFile(path.join(tmpDir, 'src/f2099.js'), 'now exists\n');
    expect((await guardLevel(tmpDir)).stale).toBe(true);
  });
});

describe('porcelain parsing (NUL-safe, quotePath=false)', () => {
  it('modified ASCII path is tracked as an overlay entry', async () => {
    await initGitRepo();
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'changed\n');
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual(['a.txt']);
    expect(overlayEntries['a.txt']).not.toBe('deleted:0');
  });

  it('non-ASCII filename parses as literal UTF-8 path (no octal escapes)', async () => {
    await initGitRepo();
    const rel = 'tài liệu.md';
    await fs.writeFile(path.join(tmpDir, rel), 'hello\n');
    git(['add', '--', rel]);
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual([rel]);
    expect(overlayEntries[rel]).not.toBe('deleted:0');
  });

  it('rename entry tracks the NEW path; orig path is consumed, not emitted', async () => {
    await initGitRepo();
    git(['mv', 'a.txt', 'b.txt']);
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual(['b.txt']);
    expect(overlayEntries['b.txt']).not.toBe('deleted:0');
    expect(overlayEntries['a.txt']).toBeUndefined();
  });

  it('clean tree yields empty overlay entries', async () => {
    await initGitRepo();
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual([]);
  });

  it('spaces in path are preserved whole', async () => {
    await initGitRepo();
    const rel = 'dir/my file.js';
    await fs.mkdir(path.join(tmpDir, 'dir'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, rel), 'x\n');
    git(['add', '--', rel]);
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual([rel]);
    expect(overlayEntries[rel]).not.toBe('deleted:0');
  });
});

describe('snapshot read/write', () => {
  it('readSnapshot returns null when missing and round-trips written snapshots', async () => {
    expect(await readSnapshot(tmpDir)).toBeNull();
    const identity = await computeIdentity(tmpDir);
    await writeSnapshot(tmpDir, identity);
    const snapshotPath = path.join(getIndexDir(tmpDir), 'freshness.json');
    const onDisk = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
    expect(onDisk.identity).toBe(identity.identity);
    expect(await readSnapshot(tmpDir)).toEqual(identity);
  });
});
