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
