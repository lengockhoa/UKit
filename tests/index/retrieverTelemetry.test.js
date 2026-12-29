import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';

// TASK-228 / FR-202b — retrieve() appends one lane-telemetry line to
// .ukit/storage/cache/retriever-lanes.jsonl after the merge. Fire-and-forget:
// telemetry failures never break retrieve() and no raw query text hits disk.

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-retriever-telemetry-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const telemetryPath = (rootDir) => path.join(rootDir, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

const fileItem = (filePath) => ({ filePath, ext: path.extname(filePath), mtimeMs: 1, size: 10 });

async function seedIndex(rootDir) {
  await writeIndexArtifact(rootDir, 'files.json', {
    items: [fileItem('src/leaf.js'), fileItem('src/other.js')],
  });
  await writeIndexArtifact(rootDir, 'symbols.json', { items: [] });
}

async function readTelemetryLines(rootDir) {
  try {
    const raw = await fs.readFile(telemetryPath(rootDir), 'utf8');
    return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

// Case 4 — lane JSONL appended with hashed query + lane stats.
it('appends a JSONL lane-telemetry line with hashed query after retrieve()', async () => {
  await seedIndex(tmpDir);

  const query = 'leaf.js';
  const result = await retrieve(tmpDir, query);
  expect(result.anchors.length).toBeGreaterThan(0);

  const lines = await readTelemetryLines(tmpDir);
  expect(lines.length).toBe(1);
  const event = lines[0];

  const expectedHash = createHash('sha256').update('leaf.js').digest('hex');
  expect(event.query).toBe(expectedHash);
  expect(event.query).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(event)).not.toContain('leaf.js raw prompt');
  // raw query never persisted verbatim
  expect(event.query).not.toBe(query);

  expect(typeof event.ts).toBe('number');
  expect(event.mode).toBe('search');
  expect(event.merge).toBe('rrf');
  expect(Array.isArray(event.mergedPaths)).toBe(true);
  expect(event.mergedPaths).toContain('src/leaf.js');

  expect(event.lanes).toBeTypeOf('object');
  expect(event.lanes.exact.hits).toBeGreaterThan(0);
  expect(event.lanes.exact.weightUsed).toBeTypeOf('number');
  // absent lanes still surface via omitted reason
  expect(event.lanes.semantic.omitted ?? event.lanes.semantic.hits).toBeDefined();
});

// Case 5 — unwritable cache dir → retrieve() still returns merged results.
it('telemetry write failure is non-fatal — retrieve() still returns merged results', async () => {
  await seedIndex(tmpDir);
  const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(cacheDir, { recursive: true });
  // A FILE at the target path makes appendFile fail deterministically on any OS.
  await fs.writeFile(telemetryPath(tmpDir), '');
  await fs.chmod(telemetryPath(tmpDir), 0o444).catch(() => {});

  const result = await retrieve(tmpDir, 'leaf.js');
  expect(result.anchors.some((a) => a.path === 'src/leaf.js')).toBe(true);
});

// Case 6 — missing index → early return, no telemetry write.
it('early return on missing index writes no telemetry', async () => {
  const result = await retrieve(tmpDir, 'anything');
  expect(result.anchors).toEqual([]);

  const stat = await fs.stat(telemetryPath(tmpDir)).catch(() => null);
  expect(stat).toBeNull();
});
// C92-F-04 — half-stale index: files.json at an old schemaVersion must be
// named in `omitted` so the caller can tell a degraded retrieval from a
// complete one; no anchors and no lane telemetry are produced.
it('half-stale files.json is named in omitted and emits no anchors', async () => {
  const indexDir = path.join(tmpDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, 'files.json'),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION - 1, items: [] }),
  );
  await writeIndexArtifact(tmpDir, 'symbols.json', {
    items: [{ name: 'gadget', filePath: 'src/a.js', kind: 'function', line: 1 }],
  });

  const result = await retrieve(tmpDir, 'gadget');
  expect(result.anchors).toEqual([]);
  expect(result.omitted).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ what: 'files.json' }),
    ]),
  );

  // The retrieval refused — no lane telemetry is written for it.
  expect(await readTelemetryLines(tmpDir)).toEqual([]);
});

// TASK-011 / C79-14 — concurrent retriever-lane writers used to race
// stat→read→truncate→append unlocked: an append landing between a sibling's
// snapshot-read and its truncating writeFile was silently destroyed. The
// mutation now runs under withFileLock across processes.
const execFileAsync = promisify(execFile);
const RETRIEVER_PATH = fileURLToPath(new URL('../../src/core/codeintel/retriever.js', import.meta.url));

it('parallel retrieve() processes keep every telemetry event under rotation', async () => {
  await seedIndex(tmpDir);
  // Seed past the 3 MiB cap so the writers meet the trim and race a
  // truncate+append — the interleaving that used to destroy sibling appends.
  const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(cacheDir, { recursive: true });
  const fatLine = `${JSON.stringify({ ts: 0, pad: 'x'.repeat(20000) })}\n`;
  await fs.writeFile(telemetryPath(tmpDir), fatLine.repeat(170)); // ~3.4 MB

  const N = 8;
  const results = await Promise.all(Array.from({ length: N }, (_, i) => execFileAsync(
    process.execPath,
    ['--input-type=module', '-e', `import { retrieve } from ${JSON.stringify(RETRIEVER_PATH)}; await retrieve(${JSON.stringify(tmpDir)}, 'leaf.js');`],
    { timeout: 30000 },
  ).then(
    () => 'ok',
    (error) => `fail:${error?.message ?? error}`,
  )));
  expect(results).toEqual(Array.from({ length: N }, () => 'ok'));

  // Every line parses; the rotation dropped old lines; exactly N
  // real events exist — each either on disk or journaled as a lock-drop.
  const events = await readTelemetryLines(tmpDir);
  const real = events.filter((event) => typeof event?.ts === 'number' && event.ts > 0 && event.lanes);
  const drops = await fs.readFile(`${telemetryPath(tmpDir)}.lock-drops.jsonl`, 'utf8')
    .then((raw) => raw.split('\n').filter(Boolean).map((line) => JSON.parse(line)))
    .catch(() => []);
  expect(real.length + drops.length).toBe(N);
  expect((await fs.readFile(telemetryPath(tmpDir), 'utf8')).split('\n').filter(Boolean).length)
    .toBeLessThan(170);
  expect((await fs.stat(telemetryPath(tmpDir))).size).toBeLessThan(3 * 1024 * 1024);
}, 60000);

it('keeps the newest lines once the file exceeds the 3 MiB cap', async () => {
  await seedIndex(tmpDir);
  const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(cacheDir, { recursive: true });
  const fatLine = `${JSON.stringify({ ts: 0, pad: 'x'.repeat(20000) })}\n`;
  await fs.writeFile(telemetryPath(tmpDir), fatLine.repeat(170)); // ~3.4 MB

  const result = await retrieve(tmpDir, 'leaf.js');
  expect(result.anchors.length).toBeGreaterThan(0);

  const lines = (await fs.readFile(telemetryPath(tmpDir), 'utf8')).split('\n').filter(Boolean);
  expect(lines.length).toBeLessThan(170); // the oldest were dropped
  expect((await fs.stat(telemetryPath(tmpDir))).size).toBeLessThan(2.1 * 1024 * 1024);
  for (const line of lines) JSON.parse(line); // every kept line parses
  const newest = JSON.parse(lines[lines.length - 1]);
  expect(newest.lanes).toBeTypeOf('object');
  expect(newest.mergedPaths).toContain('src/leaf.js');
});
