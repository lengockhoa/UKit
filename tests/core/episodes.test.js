import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  safeSegment,
  resolveLedger,
  episodeText,
  writeEpisode,
  backfillEpisodes,
} from '../../src/core/memory/episodes.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-episodes-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-episodes-home-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

const ledgerDir = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');

async function writeLedger(name, ledger, mtime = null) {
  await fs.mkdir(ledgerDir(), { recursive: true });
  const filePath = path.join(ledgerDir(), `${name}.json`);
  await fs.writeFile(filePath, JSON.stringify(ledger, null, 2));
  if (mtime) await fs.utimes(filePath, mtime, mtime);
  return filePath;
}

function ledgerFixture(overrides = {}) {
  return {
    version: 1,
    sessionKey: 'sess-a',
    sessionId: 'sess-a',
    writeSucceeded: true,
    writeAttempted: true,
    verificationAttempted: true,
    verificationSucceeded: true,
    receipts: [{ ts: 1, kind: 'write', success: true, command: 'yarn test src/x.js' }],
    ...overrides,
  };
}

async function seedEmptyV2() {
  const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2Dir, { recursive: true });
  await fs.writeFile(path.join(v2Dir, 'records.json'), JSON.stringify({
    schemaVersion: 2, records: [],
  }, null, 2));
  await fs.writeFile(path.join(v2Dir, 'migrated-from-v1.json'), JSON.stringify({
    migratedAt: Date.now(),
    counts: { total: 0, skipped: 0, byType: {} },
    backupDir: null,
  }, null, 2));
}

describe('safeSegment', () => {
  it('sanitizes session ids into ledger file segments', () => {
    expect(safeSegment('abc-123_ok')).toBe('abc-123_ok');
    expect(safeSegment('a/b:c*d')).toBe('a_b_c_d');
    expect(safeSegment('')).toBe('default');
    expect(safeSegment(null)).toBe('default');
  });
});

describe('resolveLedger', () => {
  it('returns the ledger for an explicit session id', async () => {
    await writeLedger('sess-a', ledgerFixture());
    const { ledger, ledgerKey } = await resolveLedger(tmpDir, 'sess-a');
    expect(ledger.sessionId).toBe('sess-a');
    expect(ledgerKey).toBe('sess-a.json');
  });

  it('falls back to the most-recent ledger when no session id is given', async () => {
    const old = new Date(Date.now() - 60_000);
    await writeLedger('sess-old', ledgerFixture({ sessionId: 'sess-old' }), old);
    await writeLedger('sess-new', ledgerFixture({ sessionId: 'sess-new' }));
    const { ledger } = await resolveLedger(tmpDir, null);
    expect(ledger.sessionId).toBe('sess-new');
  });

  it('returns null when no ledger exists', async () => {
    const { ledger } = await resolveLedger(tmpDir, 'missing');
    expect(ledger).toBeNull();
  });
});

describe('episodeText', () => {
  it('summarizes write/verify/receipts and truncates to 300 chars', () => {
    const text = episodeText(ledgerFixture(), 'sess-a');
    expect(text).toContain('Session sess-a: writeOk, verify=ok, 1 receipts');
    const long = episodeText(
      ledgerFixture({ receipts: [{ command: `x${'y'.repeat(400)}` }] }), 's',
    );
    expect(long.length).toBeLessThanOrEqual(300);
  });
});

describe('writeEpisode', () => {
  it('records one episode keyed by the ledger file name, deduped on rerun', async () => {
    await seedEmptyV2();
    const ledger = ledgerFixture();
    const first = await writeEpisode(tmpDir, { ledger, ledgerKey: 'sess-a.json', homeDir });
    expect(first.status).toBe('recorded');
    expect(first.sessionId).toBe('sess-a');

    const second = await writeEpisode(tmpDir, { ledger, ledgerKey: 'sess-a.json', homeDir });
    expect(second.status).toBe('duplicate');

    const episodes = await queryRecords(tmpDir, { type: 'episode', homeDir });
    expect(episodes).toHaveLength(1);
    expect(episodes[0].meta.ledgerKey).toBe('sess-a.json');
  });
});

describe('backfillEpisodes', () => {
  it('records every idle ledger and skips live/duplicate/empty ones', async () => {
    await seedEmptyV2();
    const now = Date.now();
    const idle = new Date(now - 20 * 60 * 1000);
    await writeLedger('sess-a', ledgerFixture({ sessionId: 'sess-a' }), idle);
    await writeLedger('sess-b', ledgerFixture({ sessionId: 'sess-b' }), idle);
    await writeLedger('sess-live', ledgerFixture({ sessionId: 'sess-live' })); // fresh mtime
    await writeLedger('sess-empty', ledgerFixture({ sessionId: 'sess-empty', receipts: [], writeSucceeded: false }), idle);

    const summary = await backfillEpisodes(tmpDir, { homeDir, now });
    expect(summary.scanned).toBe(4);
    expect(summary.recorded).toBe(2);
    expect(summary.failed).toBe(0);

    const episodes = await queryRecords(tmpDir, { type: 'episode', homeDir });
    expect(episodes.map((e) => e.meta.sessionId).sort()).toEqual(['sess-a', 'sess-b']);

    // Rerun is a no-op: every ledger already has an episode or stays skipped.
    const again = await backfillEpisodes(tmpDir, { homeDir, now });
    expect(again.recorded).toBe(0);
  });

  it('reports disabled when autoWrite is off or memoryV2 disabled', async () => {
    const res = await backfillEpisodes(tmpDir, {
      config: { learning: { episodes: { autoWrite: false } } },
      homeDir,
    });
    expect(res.reason).toBe('disabled');
    expect(res.recorded).toBe(0);
  });
});
