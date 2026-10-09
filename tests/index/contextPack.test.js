import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildContextPack } from '../../src/index/contextPack.js';
import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { clearIndexArtifactCache } from '../../src/index/queryIndex.js';
import { clearRelatedTestArtifactCache } from '../../src/index/relatedTests.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-contextpack-'));
});

afterEach(async () => {
  clearIndexArtifactCache(tmpDir);
  clearRelatedTestArtifactCache(tmpDir);
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const FIXTURE_FILES = [
  { filePath: 'src/service/payment.js', content: 'export function chargeOrder() {\n  return 1;\n}\n' },
  { filePath: 'src/service/refund.js', content: 'export function refundOrder() {\n  return 2;\n}\n' },
  { filePath: 'tests/payment.test.js', content: "import { chargeOrder } from '../src/service/payment.js';\n" },
];

// Writes source files to disk, then builds a tiny but schema-current fixture
// index whose sourceFingerprint matches what discovery would see, so the default
// fixture reads as fresh. Staleness is only produced by real disk drift (test 5).
async function writeFixtureIndex(rootDir, { extraRelations = [] } = {}) {
  const stats = new Map();
  for (const file of FIXTURE_FILES) {
    const absolutePath = path.join(rootDir, file.filePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, file.content);
    stats.set(file.filePath, await fs.stat(absolutePath));
  }

  const items = FIXTURE_FILES.map((file) => ({
    filePath: file.filePath,
    mtimeMs: stats.get(file.filePath).mtimeMs,
    size: stats.get(file.filePath).size,
  }));

  let newestMtimeMs = 0;
  for (const item of items) {
    newestMtimeMs = Math.max(newestMtimeMs, item.mtimeMs);
  }

  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  const generatedAt = '2026-01-01T00:00:00.000Z';
  const artifacts = {
    'files.json': {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir,
      items,
    },
    'symbols.json': {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir,
      items: [
        { filePath: 'src/service/payment.js', line: 1, name: 'chargeOrder', type: 'function', signature: 'chargeOrder()' },
        { filePath: 'src/service/refund.js', line: 1, name: 'refundOrder', type: 'function', signature: 'refundOrder()' },
      ],
    },
    'relations.json': {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir,
      items: [
        { filePath: 'src/service/payment.js', relations: { tests: ['tests/payment.test.js'] } },
        ...extraRelations,
      ],
    },
    'meta.json': {
      schemaVersion: INDEX_SCHEMA_VERSION,
      generatedAt,
      rootDir,
      sourceFingerprint: { fileCount: items.length, newestMtimeMs, digest: 'fixture-digest' },
    },
  };

  for (const [name, payload] of Object.entries(artifacts)) {
    await fs.writeFile(path.join(indexDir, name), JSON.stringify(payload));
  }

  return items;
}

describe('buildContextPack', () => {
  it('case 1: resolves a path target with outline and related tests', async () => {
    await writeFixtureIndex(tmpDir);

    const pack = await buildContextPack({ rootDir: tmpDir, targets: ['src/service/payment.js'] });

    expect(pack.ok).toBe(true);
    expect(pack.fallback).toBeNull();
    expect(pack.files[0].path).toBe('src/service/payment.js');
    expect(pack.files[0].reason).toBe('target');
    expect(pack.files[0].outline).toEqual([
      { line: 1, name: 'chargeOrder', type: 'function', signature: 'chargeOrder()' },
    ]);
    expect(pack.files[0].bytes).toBeGreaterThan(0);
    const related = pack.files.find((entry) => entry.path === 'tests/payment.test.js');
    expect(related?.reason).toBe('related-test');
    // Direct target outranks its related test.
    expect(pack.files.map((entry) => entry.path)[0]).toBe('src/service/payment.js');
    expect(pack.bytes).toBe(pack.files.reduce((sum, entry) => sum + entry.bytes, 0));
    expect(pack.bytes).toBeLessThanOrEqual(12000);
    expect(pack.files.length).toBeLessThanOrEqual(8);
  });

  it('case 2: resolves a symbol target to its defining file', async () => {
    await writeFixtureIndex(tmpDir);

    const pack = await buildContextPack({ rootDir: tmpDir, targets: ['chargeOrder'] });

    expect(pack.ok).toBe(true);
    expect(pack.files[0].path).toBe('src/service/payment.js');
    expect(pack.files[0].reason).toBe('target-symbol');
    expect(pack.files[0].outline.some((row) => row.name === 'chargeOrder')).toBe(true);
  });

  it('case 3: never exceeds maxFiles/maxBytes; drops lowest score first and flags overBudget for required overflow', async () => {
    await writeFixtureIndex(tmpDir);

    // (a) maxFiles=2 keeps both required targets, drops the lowest-scored
    // related-test extras, and stays within byte budget.
    const bounded = await buildContextPack({
      rootDir: tmpDir,
      targets: ['src/service/payment.js', 'src/service/refund.js'],
      maxFiles: 2,
    });
    expect(bounded.truncated).toBe(true);
    expect(bounded.overBudget).toBe(false);
    expect(bounded.files.map((entry) => entry.path).sort()).toEqual([
      'src/service/payment.js',
      'src/service/refund.js',
    ]);
    expect(bounded.bytes).toBeLessThanOrEqual(12000);

    // (b) maxFiles=1: required items are never dropped — the pack flags
    // overBudget instead (quality > tokens) and still lists both targets.
    // The related-test extra cannot fit either, so truncated fires alongside.
    const squeezed = await buildContextPack({
      rootDir: tmpDir,
      targets: ['src/service/payment.js', 'src/service/refund.js'],
      maxFiles: 1,
    });
    expect(squeezed.overBudget).toBe(true);
    expect(squeezed.truncated).toBe(true);
    expect(squeezed.files.length).toBe(2);

    // (c) maxBytes smaller than a single required entry: overBudget, nothing dropped.
    const starved = await buildContextPack({
      rootDir: tmpDir,
      targets: ['src/service/payment.js'],
      maxBytes: 1,
    });
    expect(starved.overBudget).toBe(true);
    expect(starved.files.map((entry) => entry.path)).toEqual(['src/service/payment.js']);
  });

  it('case 4: identical inputs produce byte-identical JSON', async () => {
    await writeFixtureIndex(tmpDir);

    const first = await buildContextPack({ rootDir: tmpDir, targets: ['chargeOrder', 'src/service/refund.js'] });
    clearIndexArtifactCache(tmpDir);
    clearRelatedTestArtifactCache(tmpDir);
    const second = await buildContextPack({ rootDir: tmpDir, targets: ['chargeOrder', 'src/service/refund.js'] });

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify(first)).not.toMatch(/generatedAt|Date|random/i);
  });

  it('case 5: source drift makes the pack stale but still produced', async () => {
    await writeFixtureIndex(tmpDir);
    // Disk drift after the index was written: discovery now sees one more file.
    await fs.writeFile(path.join(tmpDir, 'src', 'extra.js'), 'export const extra = 1;\n');

    const pack = await buildContextPack({ rootDir: tmpDir, targets: ['src/service/payment.js'] });

    expect(pack.ok).toBe(true);
    expect(pack.stale).toBe(true);
    expect(pack.files.length).toBeGreaterThan(0);
    expect(pack.fingerprint).toEqual({
      fileCount: FIXTURE_FILES.length,
      newestMtimeMs: expect.any(Number),
      digest: 'fixture-digest',
    });
  });

  it('case 6: missing or corrupt index falls back to path-only without throwing', async () => {
    // (a) no index at all
    const missing = await buildContextPack({ rootDir: tmpDir, targets: ['src/a.js'] });
    expect(missing.ok).toBe(true);
    expect(missing.fallback).toBe('path-only');
    expect(missing.stale).toBe(false);
    expect(missing.fingerprint).toBeNull();
    expect(missing.files).toEqual([
      { path: 'src/a.js', reason: 'path-only', outline: [], bytes: expect.any(Number) },
    ]);

    // (b) corrupt artifacts
    const indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, 'files.json'), '{corrupt');
    await fs.writeFile(path.join(indexDir, 'meta.json'), 'not-json');
    const corrupt = await buildContextPack({ rootDir: tmpDir, targets: ['src/a.js'] });
    expect(corrupt.ok).toBe(true);
    expect(corrupt.fallback).toBe('path-only');
    expect(corrupt.files.map((entry) => entry.path)).toEqual(['src/a.js']);
  });

  it('case 7: sensitive paths are excluded and unresolved targets fall back to raw paths', async () => {
    await writeFixtureIndex(tmpDir);

    const pack = await buildContextPack({
      rootDir: tmpDir,
      targets: ['src/service/payment.js', '.env', 'config/secrets.key', 'totally-missing-symbol-xyz'],
    });

    expect(pack.ok).toBe(true);
    const paths = pack.files.map((entry) => entry.path);
    expect(paths).not.toContain('.env');
    expect(paths).not.toContain('config/secrets.key');
    expect(paths).toContain('src/service/payment.js');
    expect(paths).toContain('totally-missing-symbol-xyz');
    const unresolved = pack.files.find((entry) => entry.path === 'totally-missing-symbol-xyz');
    expect(unresolved.reason).toBe('unresolved-target');
    expect(unresolved.outline).toEqual([]);
    expect(pack.fallback).toBe('path-only');
  });

  it('case 7b: credential-style files and cloud/keystore dirs are excluded (review fix)', async () => {
    await writeFixtureIndex(tmpDir);
    const secret = [
      'credentials', 'credentials.json', '.npmrc', 'home/.aws/config', 'deploy/app.jks',
      'deploy/app.keystore', '.netrc', 'home/.gnupg/pubring.kbx',
    ];

    const pack = await buildContextPack({
      rootDir: tmpDir,
      targets: ['src/service/payment.js', ...secret],
    });

    const paths = pack.files.map((entry) => entry.path);
    for (const p of secret) expect(paths).not.toContain(p);
    expect(paths).toContain('src/service/payment.js');
  });
});
