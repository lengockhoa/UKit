import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  computeIdentity,
  computeOverlayHash,
  getBranchKey,
  getSnapshotPath,
  readSnapshot,
  writeSnapshot,
  guardLevel,
} from '../../src/core/codeintel/freshness.js';
import { getIndexDir } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-freshness-inc-'));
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

async function writeDirtyJson(relPaths, { saturated = false } = {}) {
  const indexDir = getIndexDir(tmpDir);
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, 'dirty.json'),
    JSON.stringify({
      schemaVersion: 8,
      paths: relPaths,
      saturated,
      updatedAt: new Date().toISOString(),
    }),
  );
}

describe('incremental overlay', () => {
  it('incremental identity equals full identity on a clean git tree with prior snapshot', async () => {
    await initGitRepo();
    await writeFilesManifest(['a.txt']);
    const full = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, full);
    const inc = await computeIdentity(tmpDir, { incremental: true });
    expect(inc.identity).toBe(full.identity);
    expect(inc.overlayHash).toBe(full.overlayHash);
  });

  it('non-git incremental reuses stored entries for unchanged paths and stays consistent with full', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'aaa\n');
    await fs.writeFile(path.join(tmpDir, 'b.txt'), 'bbb\n');
    await writeFilesManifest(['a.txt', 'b.txt']);
    const full = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, full);
    await writeDirtyJson([]);
    const inc = await computeIdentity(tmpDir, { incremental: true });
    expect(inc.overlayHash).toBe(full.overlayHash);
    expect(inc.identity).toBe(full.identity);
  });
});

describe('per-branch snapshot', () => {
  it('writes freshness-<branch>.json for the current branch and isolates other branch keys', async () => {
    await initGitRepo();
    const branch = git(['branch', '--show-current']).stdout.trim();
    expect(branch.length).toBeGreaterThan(0);
    const identity = await computeIdentity(tmpDir);
    await writeSnapshot(tmpDir, identity);
    const indexDir = getIndexDir(tmpDir);
    const branchFile = path.join(indexDir, `freshness-${branch}.json`);
    const onDisk = JSON.parse(await fs.readFile(branchFile, 'utf8'));
    expect(onDisk.identity).toBe(identity.identity);
    // a different branch key resolves to a different path
    const otherPath = getSnapshotPath(tmpDir, { branch: 'feature-x' });
    expect(otherPath).toBe(path.join(indexDir, 'freshness-feature-x.json'));
    await expect(fs.readFile(otherPath, 'utf8')).rejects.toThrow();
    // readSnapshot resolves current branch's file
    expect(await readSnapshot(tmpDir)).toEqual(expect.objectContaining({ identity: identity.identity }));
  });

  it('detached HEAD yields freshness-detached-<head8>.json and getBranchKey returns detached-<8hex>', async () => {
    await initGitRepo();
    const sha = git(['rev-parse', 'HEAD']).stdout.trim();
    git(['checkout', sha]);
    const key = getBranchKey(tmpDir);
    expect(key).toBe(`detached-${sha.slice(0, 8)}`);
    expect(getSnapshotPath(tmpDir)).toBe(
      path.join(getIndexDir(tmpDir), `freshness-detached-${sha.slice(0, 8)}.json`),
    );
  });

  it('non-git dir uses freshness-nogit.json', async () => {
    expect(getBranchKey(tmpDir)).toBe('nogit');
    expect(getSnapshotPath(tmpDir)).toBe(
      path.join(getIndexDir(tmpDir), 'freshness-nogit.json'),
    );
  });
});

describe('non-git live-stat invariant (C26)', () => {
  it('no dirty.json → full live stat: editing a file post-snapshot is detected stale', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'aaa\n');
    await writeFilesManifest(['a.txt']);
    const before = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, before);
    // ensure mtime differs
    await new Promise((r) => setTimeout(r, 20));
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'edited-longer-content\n');
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(true);
  });

  it('dirty.json lists edited path → incremental detects stale, unchanged entries reused', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'aaa\n');
    await fs.writeFile(path.join(tmpDir, 'b.txt'), 'bbb\n');
    await writeFilesManifest(['a.txt', 'b.txt']);
    const before = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, before);
    await new Promise((r) => setTimeout(r, 20));
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'changed content\n');
    await writeDirtyJson(['a.txt']);
    const after = await computeIdentity(tmpDir, { incremental: true });
    expect(after.identity).not.toBe(before.identity);
    const snap = await readSnapshot(tmpDir);
    expect(snap.overlayEntries['b.txt']).toBe(before.overlayEntries['b.txt']);
  });

  it('dirty.json saturated → falls back to full live scan', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'aaa\n');
    await writeFilesManifest(['a.txt']);
    const before = await computeIdentity(tmpDir, { incremental: false });
    await writeSnapshot(tmpDir, before);
    await writeDirtyJson(['nonexistent.txt'], { saturated: true });
    const full = await computeIdentity(tmpDir, { incremental: false });
    const inc = await computeIdentity(tmpDir, { incremental: true });
    expect(inc.overlayHash).toBe(full.overlayHash);
  });

  it('saturated dirty set never justifies reusing an unlisted path — victim edit detected (C92-F-05)', async () => {
    // dirty.json as a saturating notifyEdit merge left it: saturated:true and
    // 'zzz-victim.js' dropped from paths entirely.
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'aaa\n');
    await fs.writeFile(path.join(tmpDir, 'zzz-victim.js'), 'v0\n');
    await writeFilesManifest(['a.txt', 'zzz-victim.js']);
    await writeDirtyJson(['a.txt'], { saturated: true });
    const before = await computeIdentity(tmpDir, { incremental: true });
    await writeSnapshot(tmpDir, before);
    expect(before.overlayEntries['zzz-victim.js']).toBeDefined();
    // Editing a path missing from a saturated dirty set must still invalidate.
    await fs.writeFile(path.join(tmpDir, 'zzz-victim.js'), 'v1-different-length\n');
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(true);
    expect(guard.identity.overlayEntries['zzz-victim.js']).not.toBe(
      before.overlayEntries['zzz-victim.js'],
    );
  });
});

describe('legacy read-compat', () => {
  it('only legacy freshness.json (C26 shape, no overlayEntries) → readSnapshot reads it, guardLevel works', async () => {
    await initGitRepo();
    const identity = await computeIdentity(tmpDir);
    const legacy = { identity: identity.identity, headSha: identity.headSha, overlayHash: identity.overlayHash, configHash: identity.configHash };
    const indexDir = getIndexDir(tmpDir);
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, 'freshness.json'), JSON.stringify(legacy));
    const snap = await readSnapshot(tmpDir);
    expect(snap).not.toBeNull();
    expect(snap.identity).toBe(identity.identity);
    const guard = await guardLevel(tmpDir);
    expect(guard.stale).toBe(false);
    expect(guard.recommendedLevel).toBe('L0');
  });
});

describe('computeOverlayHash opts', () => {
  it('computeOverlayHash stays a string hash and accepts additive opts', async () => {
    await initGitRepo();
    const hash = await computeOverlayHash(tmpDir, 'nogit', { incremental: true });
    expect(hash).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('porcelain parsing staleness regression (C79-16)', () => {
  it('modified non-ASCII tracked path gets a live stat → verdict flips on edit', async () => {
    await initGitRepo();
    const rel = 'tài liệu.md';
    await fs.writeFile(path.join(tmpDir, rel), 'v1\n');
    git(['add', '--', rel]);
    git(['commit', '-m', 'add non-ascii']);
    const clean = await computeIdentity(tmpDir);
    expect(clean.overlayEntries[rel]).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    await fs.writeFile(path.join(tmpDir, rel), 'v2-different-length\n');
    const dirty = await computeIdentity(tmpDir);
    expect(dirty.overlayEntries[rel]).toBeDefined();
    expect(dirty.overlayEntries[rel]).not.toBe('deleted:0');
    expect(dirty.overlayHash).not.toBe(clean.overlayHash);
  });

  it('rename emits only the new path; orig record consumed, not misparsed as a path', async () => {
    await initGitRepo();
    git(['mv', 'a.txt', 'b.txt']);
    const { overlayEntries } = await computeIdentity(tmpDir);
    expect(Object.keys(overlayEntries)).toEqual(['b.txt']);
    expect(overlayEntries['b.txt']).not.toBe('deleted:0');
    // NUL-parse bug: orig record "a.txt" must not leak as a key (e.g. sliced to "xt")
    expect(Object.keys(overlayEntries).some((k) => k.includes('a.txt'))).toBe(false);
  });
});
