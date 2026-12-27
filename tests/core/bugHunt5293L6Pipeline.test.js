import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-pipe-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe('prune respects retained adapter files', () => {
  it('keeps an unmodified .omp agent the owner did not agree to remove', async () => {
    const rel = '.omp/agents/code-reviewer.md';
    await fs.mkdir(path.join(dir, '.omp/agents'), { recursive: true });
    await fs.writeFile(path.join(dir, rel), 'agent');
    const h = createHash('sha256').update('agent').digest('hex');
    const result = await pruneObsoleteManagedPaths({
      installMetaData: { tool: 'ukit', files: [{ p: rel, t: 'config', h }] },
      projectRoot: dir,
      managedRelativePaths: [],
      retainedRelativePaths: [rel],
      backupRoot: path.join(dir, 'backups'),
    });
    expect(result.removed).toBe(0);
    expect(await fs.readFile(path.join(dir, rel), 'utf8')).toBe('agent');
  });
});
