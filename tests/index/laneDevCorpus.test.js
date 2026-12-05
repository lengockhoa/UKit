import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute, ROUTE_EXECUTION_MODES } from '../../src/index/taskRouting.js';
import { LANE_DEV_CORPUS } from '../fixtures/laneDevCorpus.js';

let tmpDir;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lane-dev-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest' } }));
  const files = new Set(LANE_DEV_CORPUS.map((e) => e.targetFile).filter(Boolean));
  files.add('src/db/migrations/001_init.sql');
  for (const rel of files) {
    await fs.mkdir(path.dirname(path.join(tmpDir, rel)), { recursive: true });
    await fs.writeFile(path.join(tmpDir, rel), rel.endsWith('.json') ? '{ "version": "1.0.0" }\n' : 'export default true;\n');
  }
  await buildCodeIndex({ rootDir: tmpDir });
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('LANE_DEV_CORPUS', () => {
  it('has a valid shape, unique ids and every lane covered', () => {
    const ids = new Set();
    for (const e of LANE_DEV_CORPUS) {
      expect(ids.has(e.id), e.id).toBe(false);
      ids.add(e.id);
      expect(['en', 'vi']).toContain(e.lang);
      expect(ROUTE_EXECUTION_MODES, e.id).toContain(e.expectedMode);
    }
    for (const mode of ROUTE_EXECUTION_MODES) {
      expect(LANE_DEV_CORPUS.filter((e) => e.expectedMode === mode).length, mode).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(LANE_DEV_CORPUS.map((e) => [e.id, e]))('%s routes to its labelled lane', async (_id, entry) => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: entry.prompt,
      commandText: '',
      targetFile: entry.targetFile,
      commandNamespace: '.codex',
    });
    expect([entry.prompt, route.routingContext.executionMode]).toEqual([entry.prompt, entry.expectedMode]);
  });
});
