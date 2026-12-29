import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { readSegments } from '../../../src/core/observability/segments/readSegments.js';

const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const rec = (n) => ({
  record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: `r-${n}`,
  trace_id: 't', span_id: `s-${n}`, parent_span_id: null, execution_id: 'e', session_id: 's',
  project_ref: 'p', boot_id: 'b', writer_id: 'w', sequence: n, wall_time_utc: '2026-01-01T00:00:00.000Z',
  monotonic_ns: n, importance: 'normal', privacy_class: 'private', payload: {},
});

async function read(root) {
  const stream = readSegments(root);
  const ids = [];
  for await (const record of stream) ids.push(record.record_id);
  return { ids, coverage: stream.coverage };
}

describe('a reader never quarantines a segment that is still being sealed', () => {
  it.each([['zstd', undefined], ['plain', {}]])('%s seal: read before the meta commit keeps every row', async (_name, zlib) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-seal-'));
    roots.push(root);
    const policy = { maxSegmentBytes: 1000, ...(zlib ? { zlib } : {}) };
    await appendRecord(root, rec(1), policy);
    await appendRecord(root, rec(2), policy);
    const write = fs.promises.writeFile;
    let during = null;
    vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (file, ...rest) => {
      if (String(file).endsWith('.meta.json') && !during) during = await read(root);
      return write(file, ...rest);
    });
    expect((await appendRecord(root, rec(3), policy)).ok).toBe(true);

    expect(during.coverage.quarantined_segments).toBe(0);
    expect(during.coverage.degraded.map((d) => d.reason)).toContain('seal_in_progress');
    expect((await read(root)).ids).toEqual(['r-1', 'r-2', 'r-3']);
  });

  it('still quarantines a meta-less segment whose claim is old', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-seal-'));
    roots.push(root);
    fs.writeFileSync(path.join(root, 'seg-000001-b-w.jsonl'), `${JSON.stringify(rec(1))}\n`);
    const claim = path.join(root, 'seg-000001.claim');
    fs.writeFileSync(claim, '');
    const old = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(claim, old, old);
    expect((await read(root)).coverage.quarantined_segments).toBe(1);
  });
});
