import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

import { summarizeFile } from '../../src/core/codeintel/summaries.js';
import { mineCoChanges } from '../../src/core/codeintel/cochange.js';
import { summarizeTrace } from '../../src/core/observability/analytics/summary.js';
import { asIsoTime } from '../../src/core/observability/adapters/common.js';

let tmpDir;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r3-'));
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('round 3 runtime bugs', () => {
  it('summaries: word cut landing exactly on a boundary keeps the last whole word', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.txt'), '/** hello world foo bar. */\n');
    const r = await summarizeFile(tmpDir, 'a.txt', { maxChars: 11 });
    expect(r.summary).toBe('hello world');
  });

  it('cochange: file counts survive file names that collide with Object.prototype members', async () => {
    const git = (...a) => spawnSync('git', a, { cwd: tmpDir, encoding: 'utf8' });
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    git('config', 'commit.gpgsign', 'false');
    await fs.writeFile(path.join(tmpDir, 'constructor'), '1');
    await fs.writeFile(path.join(tmpDir, 'b'), '1');
    git('add', '.');
    git('commit', '-q', '-m', 'one');
    const art = await mineCoChanges(tmpDir);
    expect(art.fileCounts.constructor).toBe(1);
  });

  it('summarizeTrace: invalid dropped_count (NaN/negative) does not corrupt the totals', () => {
    const mk = (n, v) => ({
      record_id: `r${n}`, trace_id: 't', sequence: n, semantic_name: 'telemetry.dropped',
      payload: { dropped_count: v, reason_code: 'QUEUE_FULL' },
    });
    const s = summarizeTrace([mk(1, 3), mk(2, Number.NaN), mk(3, -5)]);
    expect(Number.isFinite(s.drops.dropped_count)).toBe(true);
    expect(s.drops.dropped_count).toBeGreaterThanOrEqual(0);
  });

  it('asIsoTime: string timestamps with an offset are normalized to UTC ISO', () => {
    expect(asIsoTime('2026-01-01T00:00:00+07:00')).toBe('2025-12-31T17:00:00.000Z');
  });
});
