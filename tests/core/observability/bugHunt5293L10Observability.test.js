// bughunt lane 10: `ukit telemetry collect` must not lose or mislabel stored rows.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';
import { adaptHookTelemetryEvent } from '../../../src/core/observability/adapters/hookTelemetryAdapter.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';
import { emitSessionBoot } from '../../../template_project/.claude/ukit/runtime/observability-emit.mjs';
import { projectDirName, projectSupport } from '../../../src/core/observability/support/projector.js';

const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l10-'));
  roots.push(dir);
  return dir;
}

function put(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

const HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult\n';
const tsv = (id) => `2026-12-01T00:00:00.000Z\tdecision-plane\troute-shadow\tstage=shadow\t${id} p50 keys=a\taccepted agree=unknown\n`;

describe('ingest keeps every stored row', () => {
  it('stores a backlog wider than the recorder queue', async () => {
    const root = tmp();
    const rows = Array.from({ length: 2500 }, (_, i) => JSON.stringify({ v: 1, ts: Date.now(), hook: `h${i}.sh`, elapsedMs: 1, outcome: 'ok' }));
    put(root, '.ukit/storage/cache/hook-latency/s.jsonl', `${rows.join('\n')}\n`);
    const segments = path.join(root, '.ukit/storage/observability/segments');
    fs.mkdirSync(segments, { recursive: true });
    const recorder = createRecorder({ root: segments, config: { observability: { stage: 'default' } } });
    await ingestStoredTelemetry({ projectRoot: root, recorder, deadlineMs: 30000, flush: () => recorder.flush({ deadlineMs: 15000 }) });

    let stored = 0;
    // eslint-disable-next-line no-unused-vars
    for await (const record of readSegments(segments)) stored += 1;
    expect(stored).toBe(2500);
    expect(recorder.health().dropped_oldest).toBe(0);
  });

  it('reads the rows again when the last flush stored nothing, even after an earlier batch was stored', async () => {
    const root = tmp();
    put(root, '.ukit/storage/decisions.tsv', HEADER + tsv('a1') + tsv('a2') + tsv('a3'));
    let queued = 0; let stored = 0; let healthy = false;
    const recorder = { emit: () => { queued += 1; return { status: 'accepted' }; }, health: () => ({ queue_depth: queued, queue_bound: 2 }) };
    const flush = async () => {
      if (!healthy && stored > 0) return { status: 'error', written: 0 };
      const written = queued; stored += written; queued = 0;
      return { status: 'ok', written };
    };
    const run = () => ingestStoredTelemetry({ projectRoot: root, recorder, sources: ['decision_receipts'], flush });
    await run();
    expect(stored).toBeLessThan(3);
    healthy = true; queued = 0; stored = 0;
    await run();
    expect(stored).toBe(3);
  });

  it('finishes a rotated log, then reads the new one from the start', async () => {
    const root = tmp();
    const got = [];
    const recorder = { emit: (r) => { got.push(r.origin?.checkpoint); return { status: 'accepted' }; } };
    const run = () => ingestStoredTelemetry({ projectRoot: root, recorder, sources: ['decision_receipts'] });
    const file = put(root, '.ukit/storage/decisions.tsv', HEADER + tsv('a1') + tsv('a2'));
    await run();
    fs.appendFileSync(file, tsv('a3'));
    fs.renameSync(file, `${file}.1`);
    fs.writeFileSync(file, HEADER + tsv('b1') + tsv('b2') + tsv('b3') + tsv('b4'));
    got.length = 0;
    await run();
    expect(got).toHaveLength(5);
  });

  it('records failed hook outcomes as tool.failed', () => {
    for (const outcome of ['exit-code', 'signal', 'output-overflow', 'budget-exhausted', 'spawn-unavailable']) {
      const record = adaptHookTelemetryEvent({ v: 1, ts: Date.now(), hook: 'block-dangerous.sh', elapsedMs: 3, outcome });
      expect(record.semantic_name, outcome).toBe('tool.failed');
    }
  });
});

describe('support view upgrade', () => {
  it('keeps the rewritten core files after a redaction_version bump', async () => {
    const home = tmp();
    fs.mkdirSync(path.join(home, 'Documents'));
    const opts = { config: { observability: { stage: 'default' } }, homeDir: home, platform: 'linux', env: {}, projectRoot: '/p' };
    await projectSupport({ records: [] }, opts);
    const dir = path.join(home, 'Documents', 'UKit Support', projectDirName('/p'));
    const manifestPath = path.join(dir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, redaction_version: 'df-redact-old' }));
    await projectSupport({ records: [] }, opts);
    expect(fs.readdirSync(dir).sort()).toEqual(['README.md', 'SUMMARY.md', 'manifest.json', 'records.jsonl']);
  });
});

describe('append after a torn tail', () => {
  const rec = (i) => ({ record_type: 'fact', semantic_name: 'execution.started', schema_version: SCHEMA_VERSION, record_id: `rec-${i}`, trace_id: 't', span_id: `s${i}`, parent_span_id: null, execution_id: 'e', session_id: 's', project_ref: 'p', boot_id: 'b', writer_id: 'w', sequence: i, wall_time_utc: '2026-01-01T00:00:00.010Z', monotonic_ns: i, importance: 'normal', privacy_class: 'private', payload: { operation: 'task' } });

  it('keeps the next record readable in the segment store', async () => {
    const root = tmp();
    await appendRecord(root, rec(1));
    fs.appendFileSync(path.join(root, 'active.jsonl'), '{"schema_version":"par');
    await appendRecord(root, rec(2));
    const ids = [];
    for await (const record of readSegments(root)) ids.push(record.record_id);
    expect(ids).toEqual(['rec-1', 'rec-2']);
  });

  it('keeps the hook emitter record on its own line', async () => {
    const root = tmp();
    const active = put(root, '.ukit/storage/observability/segments/active.jsonl', '{"torn');
    const result = await emitSessionBoot({ projectRoot: root, sessionId: 's1', engine: 'codex' });
    expect(result.status).toBe('written');
    const lines = fs.readFileSync(active, 'utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1]).semantic_name).toBeTruthy();
  });
});
