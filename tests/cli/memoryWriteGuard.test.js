// TASK-007 (M02-01/M02-04/M02-05, SPEC §5 FR-023/024/025, §9, §10):
// every CLI write routes through mutateMemory; `memory purge` writes a
// tombstone + sweeps the prompt cache; `--user purge` requires --confirm;
// `export` redacts secret-shaped text on both lanes; `episode` is
// idempotent by ledger key; guard rejections print labels only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runMemory } from '../../src/cli/commands/memory.js';
import { getRecord, queryRecords } from '../../src/core/memory/storeV2.js';
import { exportMemory } from '../../src/core/memory/store.js';
import { readPromptCache } from '../../src/core/token/index.js';
import { writeJson } from '../../src/core/fileOps.js';
import * as storeV2 from '../../src/core/memory/storeV2.js';

const SECRET = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWx12345678';

let tmpDir;
let homeDir;

const v2Dir = () => path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
const recordsPath = () => path.join(v2Dir(), 'records.json');
const userRecordsPath = () => path.join(homeDir, '.ukit', 'storage', 'memory', 'v2', 'records.json');
const promptCachePath = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json');

function makeRecord(overrides = {}) {
  return {
    id: `mem_${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
    type: 'derived_fact',
    scope: 'repo',
    text: 'a normal fact',
    provenance: 'manual',
    source_fingerprint: null,
    confidence: 1,
    created_by: 'test',
    created_at: Date.now(),
    valid_until: null,
    status: 'active',
    project_id: 'demo-project',
    meta: {},
    revision: 1,
    ...overrides,
  };
}

async function seedV2(records) {
  await fs.mkdir(v2Dir(), { recursive: true });
  await writeJson(recordsPath(), { schemaVersion: 2, records });
  // Marker prevents the lazy migration from touching the fixture.
  await writeJson(path.join(v2Dir(), 'migrated-from-v1.json'), {
    migratedAt: Date.now(),
    counts: { total: 0, skipped: 0, byType: {} },
    backupDir: null,
  });
}

async function readStoreDoc() {
  return JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
}

async function capture(argv) {
  const output = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
  try {
    await runMemory({ projectRoot: tmpDir, homeDir, argv });
  } finally {
    logSpy.mockRestore();
  }
  return output.join('\n');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wg-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wg-home-'));
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({ name: 'demo-project' }, null, 2),
  );
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await writeJson(path.join(tmpDir, '.ukit', 'storage', 'config.json'), {
    memory: { enabled: true },
    memoryV2: { enabled: true, autoMigrate: true },
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('memory write guard (TASK-007)', () => {
  it('case 1: `memory purge <id>` removes the record, writes a tombstone, sweeps the prompt cache', async () => {
    const record = makeRecord({ id: 'mem_aaaaaaaaaaaa' });
    await seedV2([record]);
    await writeJson(promptCachePath(), {
      entries: [
        {
          requestKey: 'k-purged', updatedAt: 2, hitCount: 0, lastHitAt: null,
          content: 'cached text embedding the purged record',
          metadata: { selectedIds: ['mem_aaaaaaaaaaaa'] },
        },
        {
          requestKey: 'k-keep', updatedAt: 1, hitCount: 0, lastHitAt: null,
          content: 'unrelated',
          metadata: { selectedIds: ['mem_keep'] },
        },
      ],
    });

    const out = await capture(['purge', 'mem_aaaaaaaaaaaa']);
    expect(out).toContain('[UKit] Purged mem_aaaaaaaaaaaa (tombstone recorded).');

    const doc = await readStoreDoc();
    expect(doc.records).toHaveLength(0);
    expect(doc.tombstones.some((t) => t.id === 'mem_aaaaaaaaaaaa')).toBe(true);

    const cache = await readPromptCache(tmpDir);
    expect(cache.entries.map((e) => e.requestKey)).toEqual(['k-keep']);
  });

  it('case 2: `memory --user purge <id>` without --confirm errors and writes nothing', async () => {
    const record = makeRecord({ id: 'mem_bbbbbbbbbbbb', scope: 'user', project_id: null });
    await fs.mkdir(path.dirname(userRecordsPath()), { recursive: true });
    await writeJson(userRecordsPath(), { schemaVersion: 2, records: [record] });

    await expect(
      runMemory({ projectRoot: tmpDir, homeDir, argv: ['--user', 'purge', 'mem_bbbbbbbbbbbb'] }),
    ).rejects.toThrow(/--confirm/);

    const doc = JSON.parse(await fs.readFile(userRecordsPath(), 'utf8'));
    expect(doc.records).toHaveLength(1);
    expect(doc.records[0].id).toBe('mem_bbbbbbbbbbbb');
    expect(doc.tombstones ?? []).toHaveLength(0);
  });

  it('case 2b: `memory --user purge <id> --confirm` purges with a tombstone', async () => {
    const record = makeRecord({ id: 'mem_bbbbbbbbbbbb', scope: 'user', project_id: null });
    await fs.mkdir(path.dirname(userRecordsPath()), { recursive: true });
    await writeJson(userRecordsPath(), { schemaVersion: 2, records: [record] });

    const out = await capture(['--user', 'purge', 'mem_bbbbbbbbbbbb', '--confirm']);
    expect(out).toContain('[UKit] Purged mem_bbbbbbbbbbbb (tombstone recorded).');

    const doc = JSON.parse(await fs.readFile(userRecordsPath(), 'utf8'));
    expect(doc.records).toHaveLength(0);
    expect(doc.tombstones.some((t) => t.id === 'mem_bbbbbbbbbbbb')).toBe(true);
  });

  it('case 3a: export redacts secret-shaped text on the legacy lane', async () => {
    await writeJson(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      {
        id: 'demo-project',
        name: 'demo-project',
        architecture: `uses key ${SECRET}`,
        techStack: [],
        conventions: [`token = ${SECRET}`],
        activeRules: [],
        decisions: [],
        sessions: [],
        updatedAt: 1,
      },
    );

    const out = await capture(['export']);
    expect(out).toContain('[REDACTED:');
    expect(out).not.toContain(SECRET);
  });

  it('case 3b: export redacts secret-shaped text on the v2 lane', async () => {
    await seedV2([
      makeRecord({
        id: 'mem_cccccccccccc',
        type: 'project_rule',
        text: `always use ${SECRET} for auth`,
      }),
    ]);

    const out = await capture(['export']);
    expect(out).toContain('[REDACTED:');
    expect(out).not.toContain(SECRET);
  });

  it('case 3c: store.js exportMemory itself redacts on both lanes (no CLI)', async () => {
    // v2 lane
    await seedV2([
      makeRecord({
        id: 'mem_eeeeeeeeeeee',
        type: 'project_rule',
        text: `always use ${SECRET} for auth`,
      }),
    ]);
    const v2Export = await exportMemory(tmpDir);
    const v2Serialized = JSON.stringify(v2Export);
    expect(v2Serialized).toContain('[REDACTED:');
    expect(v2Serialized).not.toContain(SECRET);

    // legacy lane: v2 disabled so exportMemory takes the file-based path
    await fs.rm(v2Dir(), { recursive: true, force: true });
    await writeJson(path.join(tmpDir, '.ukit', 'storage', 'config.json'), {
      memory: { enabled: true },
      memoryV2: { enabled: false },
    });
    await writeJson(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      {
        id: 'demo-project',
        name: 'demo-project',
        architecture: `uses key ${SECRET}`,
        techStack: [],
        conventions: [],
        activeRules: [],
        decisions: [],
        sessions: [],
        updatedAt: 1,
      },
    );
    const legacyExport = await exportMemory(tmpDir);
    const legacySerialized = JSON.stringify(legacyExport);
    expect(legacySerialized).toContain('[REDACTED:');
    expect(legacySerialized).not.toContain(SECRET);
  });

  it('case 4: `memory episode` twice on the same ledger writes one record', async () => {
    await seedV2([]);
    const ledgerDir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');
    await fs.mkdir(ledgerDir, { recursive: true });
    await writeJson(path.join(ledgerDir, 'sess-a.json'), {
      version: 1,
      sessionKey: 'sess-a',
      sessionId: 'sess-a',
      writeSucceeded: true,
      writeAttempted: true,
      verificationAttempted: true,
      verificationSucceeded: true,
      receipts: [{ ts: 1, kind: 'write', success: true, file: 'src/x.js', command: 'yarn test src/x.js' }],
    });

    await capture(['episode']);
    const second = await capture(['episode']);
    expect(second).toMatch(/already recorded|duplicate/i);

    const episodes = await queryRecords(tmpDir, { type: 'episode' });
    expect(episodes).toHaveLength(1);
  });

  it('case 5: `v2 promote` surfaces a revision conflict and does not promote', async () => {
    const record = makeRecord({ id: 'mem_dddddddddddd', revision: 1 });
    await seedV2([record]);

    // Concurrent writer: after the CLI fetches the record, bump its revision
    // so the guarded update's expectedRevision is stale.
    const originalGet = storeV2.getRecord;
    const getSpy = vi.spyOn(storeV2, 'getRecord').mockImplementation(async (...args) => {
      const fetched = await originalGet(...args);
      const doc = await readStoreDoc();
      doc.records = doc.records.map((r) => (r.id === fetched.id ? { ...r, revision: 99 } : r));
      await writeJson(recordsPath(), doc);
      return fetched;
    });
    try {
      await expect(
        runMemory({ projectRoot: tmpDir, homeDir, argv: ['v2', 'promote', 'mem_dddddddddddd'] }),
      ).rejects.toThrow(/conflict/i);
    } finally {
      getSpy.mockRestore();
    }

    const after = await getRecord(tmpDir, 'mem_dddddddddddd');
    expect(after.type).toBe('derived_fact');
  });

  it('case 6: `memory --user add` with secret-shaped text prints labels only', async () => {
    const out = await capture(['--user', 'add', `my key is ${SECRET}`]);
    expect(out).toMatch(/\[UKit\] rejected: secret-detected \(/);
    expect(out).not.toContain(SECRET);

    await expect(fs.access(userRecordsPath())).rejects.toThrow();
  });
});
