// TASK-007 — memory.write / memory.retrieved / retrieval.query emits
// (SPEC §5 DF2-FR08, §6). Metadata-only payloads: counts, kinds, opaque
// sha256 refs, durations — record text and query text never leave the
// process.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { mutateMemory } from '../../../src/core/memory/mutateMemory.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { mutateRecordStore } from '../../../src/core/memory/recordStore.js';
import { createRecord } from '../../../src/core/memory/records.js';
import { getRecorder, resetForTests, segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';

const ON = { observability: { stage: 'default' } };
const OFF = { observability: { stage: 'off' } };

let tmpDir;

const recordsPath = () => path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json');

beforeEach(async () => {
  resetForTests();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-memit-'));
});

afterEach(() => {
  resetForTests();
  vi.restoreAllMocks();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function writeConfig(node) {
  const dir = path.join(tmpDir, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  // autoMigrate off: lazy migration is a storeV2 concern; these tests only
  // exercise emit paths and must not race a mid-test migration.
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ memoryV2: { autoMigrate: false }, ...node }, null, 2),
  );
}

// Seeds the v2 store through the raw record-store layer WITHOUT telemetry
// options, so pre-state writes never pollute the emit assertions.
async function seedRecords(records) {
  await mutateRecordStore(recordsPath(), (existing) => ({
    result: 'seeded',
    records: [...existing, ...records],
  }));
}

// Memoized recorder for this root + a spy collecting every record emit()
// sees AFTER envelope fill (records as the recorder would queue them).
function stage(config) {
  const recorder = getRecorder({ projectRoot: tmpDir, config });
  const emitted = [];
  const original = recorder.emit.bind(recorder);
  const spy = vi.spyOn(recorder, 'emit').mockImplementation((record) => {
    emitted.push(record); // pre-sanitize view of what the call site emitted
    return original(record); // call through so flush() has queued records
  });
  return {
    recorder,
    emitted,
    spy,
    async persisted() {
      spy.mockRestore();
      // Production provisions .ukit/storage/observability via
      // startLifecycle's crash capture; the test flush needs it up front.
      fs.mkdirSync(segmentsRoot(tmpDir), { recursive: true });
      await recorder.flush({ deadlineMs: 5_000 });
      const file = path.join(segmentsRoot(tmpDir), 'active.jsonl');
      if (!fs.existsSync(file)) return [];
      return fs.readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line));
    },
  };
}

const addPayload = (overrides = {}) => ({
  type: 'derived_fact',
  scope: 'repo',
  text: 'vitest runs the tests',
  provenance: 'test-fixture',
  createdBy: 'tester',
  ...overrides,
});

describe('memory/retrieval telemetry emits (DF2-FR08)', () => {
  it('v2 write → exactly one memory.write record, metadata-only', async () => {
    await writeConfig(ON);
    const s = stage(ON);
    const res = await mutateMemory(
      { kind: 'project', projectRoot: tmpDir },
      { op: 'add', payload: addPayload() },
    );
    expect(res.status).toBe('ok');

    const writes = s.emitted.filter((r) => r.semantic_name === 'memory.write');
    expect(writes).toHaveLength(1);
    const payload = writes[0].payload;
    expect(payload.op).toBe('add');
    expect(payload.record_count).toBe(1);
    expect(payload.changed_count).toBe(1);
    expect(payload.kinds.derived_fact).toBe(1);
    expect(Array.isArray(payload.record_refs)).toBe(true);
    expect(payload.record_refs).toHaveLength(1);
    expect(payload.record_refs[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(writes[0])).not.toContain('vitest runs the tests');

    // The sanitized record that reaches disk is content-free too.
    const persisted = await s.persisted();
    const persistedWrites = persisted.filter((r) => r.semantic_name === 'memory.write');
    expect(persistedWrites).toHaveLength(1);
    expect(JSON.stringify(persistedWrites[0])).not.toContain('vitest runs the tests');
  });

  it('retrieval query → one retrieval.query + one memory.retrieved per hit', async () => {
    await writeConfig(ON);
    const a = createRecord(addPayload({ projectId: 'p1' }));
    const b = createRecord({ ...addPayload({ projectId: 'p1' }), type: 'episode', scope: 'session' });
    await seedRecords([a, b]);
    const s = stage(ON);

    const results = await search('tests', 'all', 10, { projectRoot: tmpDir, projectId: 'p1', index: false });
    expect(results).toHaveLength(2);

    const queries = s.emitted.filter((r) => r.semantic_name === 'retrieval.query');
    const retrieved = s.emitted.filter((r) => r.semantic_name === 'memory.retrieved');
    expect(queries).toHaveLength(1);
    expect(retrieved).toHaveLength(results.length);
    const qp = queries[0].payload;
    expect(qp.returned_count).toBe(results.length);
    expect(typeof qp.duration_ms).toBe('number');
    expect(qp.duration_ms).toBeGreaterThanOrEqual(0);
    expect(qp.candidate_count).toBeGreaterThanOrEqual(qp.returned_count);
    expect(JSON.stringify(queries[0])).not.toContain('tests"');
    for (const rec of retrieved) {
      expect(rec.payload.record_ref).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof rec.payload.kind).toBe('string');
      expect(JSON.stringify(rec)).not.toContain('vitest runs the tests');
    }
  });

  it('zero-hit query → retrieval.query with returned=0, no memory.retrieved', async () => {
    await writeConfig(ON);
    const s = stage(ON);
    const results = await search('nothing-matches', 'all', 10, { projectRoot: tmpDir, index: false });
    expect(results).toEqual([]);

    const queries = s.emitted.filter((r) => r.semantic_name === 'retrieval.query');
    const retrieved = s.emitted.filter((r) => r.semantic_name === 'memory.retrieved');
    expect(queries).toHaveLength(1);
    expect(queries[0].payload.returned_count).toBe(0);
    expect(retrieved).toHaveLength(0);
  });

  it('planted secret-like record → no raw value in emitted JSON', async () => {
    await writeConfig(ON);
    const secret = 'sk-live-FAKEKEY0123456789abcdef';
    await seedRecords([
      createRecord(addPayload({ projectId: 'p1', text: `api key rotated: ${secret}` })),
      createRecord(addPayload({ projectId: 'p1', text: 'tests should run green' })),
    ]);
    const s = stage(ON);

    const res = await mutateMemory(
      { kind: 'project', projectRoot: tmpDir },
      { op: 'add', payload: addPayload({ text: 'tests cover telemetry' }) },
    );
    expect(res.status).toBe('ok');
    await search('tests', 'all', 10, { projectRoot: tmpDir, projectId: 'p1', index: false });
    expect(s.emitted.length).toBeGreaterThan(0);
    const blob = JSON.stringify(s.emitted);
    expect(blob).not.toContain(secret);
    expect(blob).not.toContain('sk-live-');
    expect(blob).not.toContain('api key rotated');

    const persisted = await s.persisted();
    expect(JSON.stringify(persisted)).not.toContain('sk-live-');
  });

  it('stage off → zero emits, hot path short-circuits before recorder', async () => {
    await writeConfig(OFF);
    const s = stage(OFF);

    const res = await mutateMemory(
      { kind: 'project', projectRoot: tmpDir },
      { op: 'add', payload: addPayload() },
    );
    expect(res.status).toBe('ok');
    await search('tests', 'all', 10, { projectRoot: tmpDir, index: false });

    expect(s.spy).not.toHaveBeenCalled();
    expect(s.emitted).toHaveLength(0);
    expect(s.recorder.health().accepted).toBe(0);
  });

  it('throwing recorder emit → write and read paths unaffected', async () => {
    await writeConfig(ON);
    const s = stage(ON);
    s.spy.mockRestore();
    vi.spyOn(s.recorder, 'emit').mockImplementation(() => {
      throw new Error('recorder exploded');
    });

    const res = await mutateMemory(
      { kind: 'project', projectRoot: tmpDir },
      { op: 'add', payload: addPayload() },
    );
    expect(res.status).toBe('ok');
    expect(res.record?.id).toMatch(/^mem_/);

    const results = await search('tests', 'all', 10, { projectRoot: tmpDir, projectId: 'p1', index: false });
    expect(Array.isArray(results)).toBe(true);
  });
});
