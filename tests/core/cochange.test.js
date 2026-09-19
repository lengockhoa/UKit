import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import {
  mineCoChanges,
  readCoChanges,
  coChangeEdges,
  COCHANGE_SCHEMA_VERSION,
} from '../../src/core/codeintel/cochange.js';
import { getArtifactPath, INDEX_ARTIFACTS } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cochange-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function git(rootDir, args) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' });
}

async function initRepo(rootDir) {
  git(rootDir, ['init', '-q']);
  git(rootDir, ['config', 'user.email', 'test@example.com']);
  git(rootDir, ['config', 'user.name', 'Test']);
  git(rootDir, ['config', 'commit.gpgsign', 'false']);
}

async function commitFiles(rootDir, files, message) {
  for (const rel of files) {
    const abs = path.join(rootDir, rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, `// ${message} ${rel}\n`);
    git(rootDir, ['add', rel]);
  }
  git(rootDir, ['commit', '-q', '-m', message]);
}

describe('mineCoChanges', () => {
  it('parses history into sorted a|b pairs with counts, lastSha, fileCounts, and writes artifact', async () => {
    await initRepo(tmpDir);
    await commitFiles(tmpDir, ['src/a.js', 'src/b.js'], 'c1');
    await commitFiles(tmpDir, ['src/a.js', 'src/b.js', 'src/c.js'], 'c2');
    const c2Sha = git(tmpDir, ['rev-parse', 'HEAD']).trim();
    await commitFiles(tmpDir, ['src/c.js'], 'c3');
    const headSha = git(tmpDir, ['rev-parse', 'HEAD']).trim();

    const artifact = await mineCoChanges(tmpDir);
    expect(artifact).toBeTruthy();
    expect(artifact.schemaVersion).toBe(COCHANGE_SCHEMA_VERSION);
    expect(artifact.headSha).toBe(headSha);
    expect(typeof artifact.generatedAt).toBe('string');
    expect(artifact.truncated).toBe(false);

    // a|b co-committed twice; a|c, b|c once.
    const pairMap = new Map(artifact.pairs.map((p) => [`${p.a}|${p.b}`, p]));
    expect(pairMap.get('src/a.js|src/b.js').count).toBe(2);
    expect(pairMap.get('src/a.js|src/b.js').lastSha).toBe(c2Sha);
    expect(pairMap.get('src/a.js|src/c.js').lastSha).toBe(c2Sha);
    expect(pairMap.get('src/a.js|src/c.js').count).toBe(1);
    expect(pairMap.get('src/b.js|src/c.js').count).toBe(1);

    // pairs sorted a|b asc
    const keys = artifact.pairs.map((p) => `${p.a}|${p.b}`);
    expect(keys).toEqual([...keys].sort());
    for (const p of artifact.pairs) {
      expect(p.a < p.b).toBe(true);
    }

    expect(artifact.fileCounts['src/a.js']).toBe(2);
    expect(artifact.fileCounts['src/b.js']).toBe(2);
    expect(artifact.fileCounts['src/c.js']).toBe(2);

    // artifact written to .cache/index/cochange.json
    const onDisk = JSON.parse(
      await fs.readFile(getArtifactPath(tmpDir, INDEX_ARTIFACTS.cochange), 'utf8'),
    );
    expect(onDisk.schemaVersion).toBe(COCHANGE_SCHEMA_VERSION);
    expect(onDisk.pairs.length).toBe(artifact.pairs.length);
  });

  it('returns null in a non-git dir, writes nothing, never throws', async () => {
    const artifact = await mineCoChanges(tmpDir);
    expect(artifact).toBeNull();
    await expect(
      fs.stat(getArtifactPath(tmpDir, INDEX_ARTIFACTS.cochange)),
    ).rejects.toThrow();
  });

  it('skips giant commits (>50 files) and reports truncated when -n bounds history', async () => {
    await initRepo(tmpDir);
    await commitFiles(tmpDir, ['src/a.js', 'src/b.js'], 'c1');
    // giant commit: 60 files — must not produce pairs
    const giant = Array.from({ length: 60 }, (_, i) => `src/g${i}.js`);
    await commitFiles(tmpDir, giant, 'giant');
    await commitFiles(tmpDir, ['src/a.js', 'src/c.js'], 'c3');

    const artifact = await mineCoChanges(tmpDir, { maxCommits: 2 });
    expect(artifact).toBeTruthy();
    expect(artifact.truncated).toBe(true);
    const keys = artifact.pairs.map((p) => `${p.a}|${p.b}`);
    // last 2 commits: giant (skipped) + c3 → only a|c pair
    expect(keys).toEqual(['src/a.js|src/c.js']);
    expect(keys.some((k) => k.includes('g0'))).toBe(false);
  });
});

describe('coChangeEdges', () => {
  it('emits kind:cochange edges for peers at/above minCount with scaled confidence', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(
      getArtifactPath(tmpDir, INDEX_ARTIFACTS.cochange),
      JSON.stringify({
        schemaVersion: COCHANGE_SCHEMA_VERSION,
        generatedAt: '2026-09-19T00:00:00Z',
        headSha: 'abc123',
        pairs: [
          { a: 'src/a.js', b: 'src/b.js', count: 3, lastSha: 'abc123' },
          { a: 'src/a.js', b: 'src/c.js', count: 1, lastSha: 'abc123' },
        ],
        fileCounts: { 'src/a.js': 4, 'src/b.js': 3, 'src/c.js': 1 },
        truncated: false,
      }),
    );

    const edges = await coChangeEdges(tmpDir, ['src/a.js'], { minCount: 2 });
    expect(edges.length).toBe(1);
    expect(edges[0]).toMatchObject({
      from: 'src/a.js',
      to: 'src/b.js',
      kind: 'cochange',
      provider: 'git-cochange',
      evidence: 'cochange.json',
      snapshot: 'abc123',
    });
    expect(edges[0].confidence).toBeCloseTo(0.3);

    // minCount 1 includes the weak pair; both directions of the pair work
    const all = await coChangeEdges(tmpDir, ['src/a.js'], { minCount: 1 });
    expect(all.length).toBe(2);
    const fromB = await coChangeEdges(tmpDir, ['src/b.js'], { minCount: 1 });
    expect(fromB[0].to).toBe('src/a.js');

    // confidence caps at 1
    const big = await coChangeEdges(tmpDir, ['src/a.js'], { minCount: 1 });
    expect(big.every((e) => e.confidence <= 1)).toBe(true);
  });

  it('returns [] when artifact missing', async () => {
    expect(await coChangeEdges(tmpDir, ['src/a.js'])).toEqual([]);
  });
});

describe('readCoChanges', () => {
  it('returns null on stale schemaVersion', async () => {
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(
      getArtifactPath(tmpDir, INDEX_ARTIFACTS.cochange),
      JSON.stringify({ schemaVersion: 999, pairs: [] }),
    );
    expect(await readCoChanges(tmpDir)).toBeNull();
  });
});
