// @test-size small
// Proves the update path honours an explicit user-owned/skip entry: the diff names it as skipped, the apply step does not write it,
// and the user's bytes stay identical while a normal managed entry is still updated. Cases: 1.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffInstallPlan } from '../../../src/core/diffPlan.js';
import { applyDiffResults } from '../../../src/core/applyPlan.js';

let tmp;
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'b25e-excl-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('explicit exclusions on update', () => {
  it('[V5-09:484 V5-10:484] a user-owned skip entry is named as skipped by the update diff and never written, while a managed entry still updates', async () => {
    const owned = path.join(tmp, 'CLAUDE.md');
    const managed = path.join(tmp, 'managed.md');
    await fs.writeFile(owned, '# my own rules\n');
    await fs.writeFile(managed, '# old managed\n');
    const mk = (id, targetPath, renderedContent, mergeStrategy) => ({ id, targetPath, renderedContent, mergeStrategy });
    const plan = { entries: [mk('owned', owned, '# template rules\n', 'skip'), mk('managed', managed, '# new managed\n', 'overwrite_with_backup')] };
    const results = await diffInstallPlan(plan);
    expect(results.map((r) => [r.id, r.targetPath, r.action])).toEqual([['owned', owned, 'skip'], ['managed', managed, 'update']]);
    const applied = await applyDiffResults(results, { backupRoot: path.join(tmp, 'backup'), projectRoot: tmp });
    expect(await fs.readFile(owned, 'utf8')).toBe('# my own rules\n');
    expect(await fs.readFile(managed, 'utf8')).toBe('# new managed\n');
    const written = applied.writes.map((w) => (typeof w === 'string' ? w : w.targetPath ?? w.path ?? JSON.stringify(w)));
    expect(written.some((w) => w.includes('CLAUDE.md'))).toBe(false);
    expect(written.some((w) => w.includes('managed.md'))).toBe(true);
  });
});
