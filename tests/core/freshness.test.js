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
