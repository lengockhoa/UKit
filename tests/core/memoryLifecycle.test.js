import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { runMigration } from '../../src/core/memory/migrate.js';
import { getRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { deletePromptCacheEntries, readPromptCache } from '../../src/core/token/index.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

let projectRoot;
const paths = () => buildRuntimePaths(projectRoot);
const projectTarget = () => ({ kind: 'project', projectRoot });

// Same scheme as migrate.js fingerprint(type, text) — tombstones written by
// purge carry the record's source_fingerprint, so a v1 legacy file whose
// migrated record was purged must collide on this fingerprint.
function v1Fingerprint(type, text) {
  const normalized = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha1').update(`v1:${type}:${normalized}`).digest('hex');
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lifecycle-'));
  await writeJson(paths().configPath, { memoryV2: { autoMigrate: false } });
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
});

describe('memory lifecycle — forget/purge/tombstone/cache sweep (M02-05)', () => {
  it('case 1: forgetMemoryItem on a v2 project record archives via mutateMemory and unlinks the legacy mirror', async () => {
    const added = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: {
        type: 'project_rule', scope: 'repo', text: 'use pnpm',
        createdBy: 'tester', projectId: 'p1',
      },
    });
    expect(added.status).toBe('ok');
    const mirrorPath = path.join(paths().projectsDir, 'p1.json');
    await writeJson(mirrorPath, { id: 'p1', conventions: ['use pnpm'] });

    const res = await forgetMemoryItem(projectRoot, 'project:p1');
    expect(res.removed).toBe(true);
    expect((await getRecord(projectRoot, added.record.id)).status).toBe('archived');
    expect(await pathExists(mirrorPath)).toBe(false);
  });

  it('case 2: purged record never resurrects via re-migration of a v1 legacy file', async () => {
    const text = 'never resurrect me';
    const fp = v1Fingerprint('project_rule', text);
    const added = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: {
        type: 'project_rule', scope: 'repo', text,
        createdBy: 'tester', sourceFingerprint: fp,
      },
    });
    const purged = await mutateMemory(projectTarget(), {
      op: 'purge', payload: { id: added.record.id },
    });
    expect(purged.status).toBe('ok');

    // A v1 legacy file carrying the same text arrives after the purge.
    await writeJson(path.join(paths().projectsDir, 'p9.json'), {
      id: 'p9', conventions: [text],
    });
    const result = await runMigration(projectRoot);
    expect(result.migrated).toBe(0);

    const records = await loadRecords(projectRoot);
    expect(records).toHaveLength(0);
    const store = await readRecordStore(paths().memoryV2RecordsPath);
    expect(store.tombstones.some((t) => t.fingerprint === fp)).toBe(true);
    // Tombstone carries id+fingerprint+ts only — no record body.
    const tombstone = store.tombstones.find((t) => t.fingerprint === fp);
    expect(Object.keys(tombstone).sort()).toEqual(['fingerprint', 'id', 'purged_at']);
  });

  it('case 3: purged record never resurrects via mutateMemory restore op', async () => {
    const added = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: {
        type: 'derived_fact', scope: 'repo', text: 'secret fact',
        createdBy: 'tester', sourceFingerprint: 'fp-purged',
      },
    });
    await mutateMemory(projectTarget(), { op: 'purge', payload: { id: added.record.id } });

    const restored = await mutateMemory(projectTarget(), {
      op: 'restore',
      payload: {
        records: [{
          type: 'derived_fact', scope: 'repo', text: 'secret fact',
          source_fingerprint: 'fp-purged', provenance: 'legacy:test',
        }],
      },
    });
    expect(restored.status).toBe('ok');
    expect(restored.added).toBe(0);
    expect(await loadRecords(projectRoot)).toHaveLength(0);
  });

  it('case 4: deletePromptCacheEntries drops entries whose metadata.selectedIds intersect purged ids', async () => {
    const cachePath = paths().promptCachePath;
    await writeJson(cachePath, {
      entries: [
        {
          requestKey: 'k-purged', updatedAt: 2, hitCount: 0, lastHitAt: null,
          content: 'cached text mentioning the purged record',
          metadata: { selectedIds: ['mem_aaaaaaaaaaaa', 'mem_keep'] },
        },
        {
          requestKey: 'k-keep', updatedAt: 1, hitCount: 0, lastHitAt: null,
          content: 'unrelated',
          metadata: { selectedIds: ['mem_keep'] },
        },
      ],
    });

    const res = await deletePromptCacheEntries(projectRoot, { selectedIds: ['mem_aaaaaaaaaaaa'] });
    expect(res.removed).toBe(1);
    const cache = await readPromptCache(projectRoot);
    expect(cache.entries.map((e) => e.requestKey)).toEqual(['k-keep']);

    // Empty/absent cache → {removed:0}, never throws.
    await fs.rm(cachePath, { force: true });
    expect(await deletePromptCacheEntries(projectRoot, { selectedIds: ['x'] })).toEqual({ removed: 0 });
    expect(await deletePromptCacheEntries(projectRoot, { selectedIds: [] })).toEqual({ removed: 0 });
  });

  it('case 5: forgetMemoryItem("user:user") archives user-scope records and resets user.json', async () => {
    const added = await mutateMemory(projectTarget(), {
      op: 'add',
      payload: { type: 'procedure', scope: 'user', text: 'always rebase', createdBy: 'tester' },
    });
    expect(added.status).toBe('ok');
    await writeJson(paths().userMemoryPath, {
      preferences: { tone: 'blunt' }, rules: ['rule one'], updatedAt: 1,
    });

    const res = await forgetMemoryItem(projectRoot, 'user:user');
    expect(res.removed).toBe(true);
    expect(res.type).toBe('user');
    expect((await getRecord(projectRoot, added.record.id)).status).toBe('archived');
    const user = JSON.parse(await fs.readFile(paths().userMemoryPath, 'utf8'));
    expect(user.preferences).toEqual({});
    expect(user.rules).toEqual([]);
  });

  it('case 6: migrated records carry trust_tier legacy-unverified', async () => {
    await writeJson(path.join(paths().projectsDir, 'p1.json'), {
      id: 'p1', conventions: ['conventional commits'], updatedAt: 1713650000000,
    });
    const result = await runMigration(projectRoot);
    expect(result.migrated).toBe(1);
    const records = await loadRecords(projectRoot);
    expect(records).toHaveLength(1);
    expect(records[0].trust_tier).toBe('legacy-unverified');
  });
});
