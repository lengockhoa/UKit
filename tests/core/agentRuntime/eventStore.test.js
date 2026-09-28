import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import {
  appendEvent,
  readJournal,
  migrateJournal,
  registerContinuation,
  consumeContinuation,
  recoverContinuations,
  writeOperationState,
  deriveOperationState,
  resolveRunArtifact,
  EventStoreError,
} from '../../../src/core/agentRuntime/eventStore.js';
import { writeRunArtifact } from '../../../src/core/agentRuntime/artifacts.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-eventstore-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function validEvent(overrides = {}) {
  return {
    eventId: `evt-${Math.random().toString(36).slice(2)}`,
    operationId: 'op-1',
    seq: 1,
    eventType: 'operation.transition',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { from: 'queued', to: 'starting' },
    ...overrides,
  };
}

async function readAll(iter) {
  const out = [];
  for await (const e of iter) out.push(e);
  return out;
}

const journalPath = (operationId) =>
  path.join(dir, 'events', `${operationId}.jsonl`);

describe('journal append/read', () => {
  it('appends 3 events then reads ordered seq 1..3 with cursor=3', async () => {
    const r1 = await appendEvent(dir, validEvent({ seq: 1 }));
    const r2 = await appendEvent(dir, validEvent({ seq: 2 }));
    const r3 = await appendEvent(dir, validEvent({ seq: 3 }));
    expect(r1.seq).toBe(1);
    expect(r2.seq).toBe(2);
    expect(r3.seq).toBe(3);

    const events = await readAll(readJournal(dir, 'op-1'));
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('discards a truncated tail line; last good seq is the cursor', async () => {
    await appendEvent(dir, validEvent({ seq: 1 }));
    await appendEvent(dir, validEvent({ seq: 2 }));
    // simulate crash mid-line: partial JSON without newline
    await fs.appendFile(journalPath('op-1'), '{"eventId":"evt-x","seq":3');

    const events = await readAll(readJournal(dir, 'op-1'));
    expect(events.map((e) => e.seq)).toEqual([1, 2]);
    // cursor recovered: next append lands at seq 3
    const r = await appendEvent(dir, validEvent({ seq: 3 }));
    expect(r.seq).toBe(3);
  });

  it('rejects corrupt journal line mid-file with typed error, no partial state', async () => {
    await appendEvent(dir, validEvent({ seq: 1 }));
    await fs.appendFile(journalPath('op-1'), 'not-json\n');

    // reads fail closed with a typed error
    await expect(readAll(readJournal(dir, 'op-1'))).rejects.toMatchObject({
      name: 'EventStoreError',
      code: 'journal_corrupt',
    });
    // appends also fail closed — no partial state accepted past corruption
    await expect(appendEvent(dir, validEvent({ seq: 2 }))).rejects.toMatchObject({
      code: 'journal_corrupt',
    });
  });

  it('treats duplicate eventId/seq as idempotent no-op', async () => {
    const ev = validEvent({ seq: 1 });
    await appendEvent(dir, ev);
    const dup = await appendEvent(dir, { ...ev });
    expect(dup.duplicate).toBe(true);
    const events = await readAll(readJournal(dir, 'op-1'));
    expect(events).toHaveLength(1);
  });

  it('rejects gap seq as out_of_order', async () => {
    await appendEvent(dir, validEvent({ seq: 1 }));
    await expect(
      appendEvent(dir, validEvent({ seq: 5 })),
    ).rejects.toMatchObject({ code: 'out_of_order' });
  });
});
describe('journal append locking', () => {
  it('rejects a concurrent same-seq append as out_of_order; journal stays readable', async () => {
    // pre-created empty journal: both racers load an identical cursor, so only
    // the per-journal lock + post-lock revalidation can stop the loser from
    // committing a second seq-1 line (unlocked: two lines -> journal_corrupt
    // on every later read/append)
    await fs.mkdir(path.dirname(journalPath('op-1')), { recursive: true });
    await fs.writeFile(journalPath('op-1'), '');
    const evA = validEvent({ eventId: 'ev-A', seq: 1 });
    const evB = validEvent({ eventId: 'ev-B', seq: 1 });

    const results = await Promise.allSettled([
      appendEvent(dir, evA),
      appendEvent(dir, evB),
    ]);
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({
      name: 'EventStoreError',
      code: 'out_of_order',
    });

    // journal remains readable and holds exactly one committed event
    const events = await readAll(readJournal(dir, 'op-1'));
    expect(events).toHaveLength(1);
    expect([evA.eventId, evB.eventId]).toContain(events[0].eventId);
  });

  it('fails journal_lock_timeout when the journal lock stays held past maxWaitMs', async () => {
    // unstamped `.lock` dir: ownerless and fresh, so it is never reclaimable
    // inside a short wait budget — appendEvent must time out typed, never
    // run the append unlocked
    await fs.mkdir(`${journalPath('op-1')}.lock`, { recursive: true });
    await expect(
      appendEvent(dir, validEvent({ seq: 1 }), { lockMaxWaitMs: 50 }),
    ).rejects.toMatchObject({ name: 'EventStoreError', code: 'journal_lock_timeout' });
  });
});

describe('guarded state — journal is truth', () => {
  it('replay derives state from journal when state file write never happened', async () => {
    const transitions = [
      { seq: 1, from: 'queued', to: 'starting' },
      { seq: 2, from: 'starting', to: 'running' },
    ];
    for (const t of transitions) {
      await appendEvent(dir, validEvent({ seq: t.seq, safePayload: { from: t.from, to: t.to } }));
    }
    // crash window: event append durable, state file write never ran
    await expect(
      writeOperationState(dir, 'op-1', { state: 'running' }, {
        hooks: { beforeWrite: () => { throw new Error('injected crash'); } },
      }),
    ).rejects.toThrow('injected crash');

    const derived = await deriveOperationState(dir, 'op-1');
    expect(derived.state).toBe('running');
  });
});

describe('continuations', () => {
  const cont = () => ({
    continuationId: 'cont-1',
    planVersion: 1,
    nodeId: 'node-a',
    operationId: 'op-1',
    afterSeq: 2,
    selector: { eventType: 'operation.transition' },
    consumptionKey: 'ck-1',
  });

  it('marks registered-but-never-fired continuation orphaned on recovery', async () => {
    await registerContinuation(dir, cont());
    // op never started → no journal for op-1
    const recovered = await recoverContinuations(dir);
    const c = recovered.find((x) => x.continuationId === 'cont-1');
    expect(c.status).toBe('orphaned');
  });

  it('re-delivery of same event is idempotent no-op via consumptionKey', async () => {
    await registerContinuation(dir, cont());
    const ev = validEvent({ seq: 2 });
    const first = await consumeContinuation(dir, 'cont-1', ev);
    expect(first.consumed).toBe(true);
    const second = await consumeContinuation(dir, 'cont-1', ev);
    expect(second.consumed).toBe(false);
    expect(second.duplicate).toBe(true);
  });

  it('reads a clean continuations.jsonl', async () => {
    await registerContinuation(dir, cont());
    await registerContinuation(dir, { ...cont(), continuationId: 'cont-2', consumptionKey: 'ck-2' });
    const records = await recoverContinuations(dir);
    expect(records.map((r) => r.continuationId)).toEqual(['cont-1', 'cont-2']);
  });

  it('discards a crash-torn tail line; mid-file corruption throws typed', async () => {
    const file = path.join(dir, 'continuations.jsonl');
    // torn tail: truncated JSON, no trailing newline → recoverable
    await fs.writeFile(file, `${JSON.stringify(cont())}\n{"continuationId":"cont-x"`);
    const recovered = await recoverContinuations(dir);
    expect(recovered.map((r) => r.continuationId)).toEqual(['cont-1']);

    // mid-file corrupt line is real corruption → fail closed
    await fs.writeFile(file, `{bad}\n${JSON.stringify(cont())}\n`);
    await expect(recoverContinuations(dir)).rejects.toMatchObject({
      name: 'EventStoreError',
      code: 'journal_corrupt',
    });
    await expect(consumeContinuation(dir, 'cont-1', validEvent({ seq: 2 })))
      .rejects.toMatchObject({ code: 'journal_corrupt' });
  });
});

describe('migrateJournal v0→v1', () => {
  async function writeV0Journal(jdir) {
    await fs.mkdir(jdir, { recursive: true });
    const v0lines = [
      JSON.stringify({ id: 'e1', op: 'op-1', n: 1, kind: 'transition', at: '2026-09-25T00:00:00.000Z', data: { from: 'queued', to: 'starting' } }),
      JSON.stringify({ id: 'e2', op: 'op-1', n: 2, kind: 'transition', at: '2026-09-25T00:00:01.000Z', data: { from: 'starting', to: 'running' } }),
    ];
    await fs.writeFile(path.join(jdir, 'op-1.jsonl'), v0lines.join('\n') + '\n');
  }

  it('produces byte-identical output across 3 runs on same input', async () => {
    const src = path.join(dir, 'v0');
    await writeV0Journal(src);
    const outputs = [];
    for (let i = 0; i < 3; i += 1) {
      const out = path.join(dir, `out-${i}`);
      await migrateJournal(src, out, { from: 0, to: 1 });
      outputs.push(await fs.readFile(path.join(out, 'op-1.jsonl'), 'utf8'));
    }
    expect(outputs[1]).toBe(outputs[0]);
    expect(outputs[2]).toBe(outputs[0]);
  });

  it('fails closed on corrupt input — typed error, no partial output', async () => {
    const src = path.join(dir, 'v0bad');
    await fs.mkdir(src, { recursive: true });
    await fs.writeFile(path.join(src, 'op-1.jsonl'), '{"id":"e1"}\ngarbage\n');
    const out = path.join(dir, 'out-bad');
    await expect(
      migrateJournal(src, out, { from: 0, to: 1 }),
    ).rejects.toMatchObject({ code: 'journal_corrupt' });
    // no partial output left behind
    await expect(fs.access(out)).rejects.toThrow();
  });

  it('raced unlink between readdir and readFile surfaces a typed error', async () => {
    const src = path.join(dir, 'v0race');
    await writeV0Journal(src);
    const target = path.join(src, 'op-1.jsonl');
    const enoent = Object.assign(new Error(`ENOENT: no such file, open '${target}'`), { code: 'ENOENT' });
    const realReadFile = fs.readFile;
    const spy = vi.spyOn(fs, 'readFile').mockImplementation(async (p, ...rest) => {
      if (String(p) === target) throw enoent;
      return realReadFile(p, ...rest);
    });
    try {
      await expect(
        migrateJournal(src, path.join(dir, 'out-race'), { from: 0, to: 1 }),
      ).rejects.toMatchObject({ name: 'EventStoreError', code: 'journal_missing' });
    } finally {
      spy.mockRestore();
    }
  });
});

// --- TASK-C89-003: bounded result refs + resolveRunArtifact (SPEC §5) ------
// Refs are scoped to one run root, canonicalized, checksum-verified, and
// authorized per caller. A missing/truncated/corrupt original resolves typed
// 'unavailable' — never silent bytes, never a false 'complete' upstream.

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const caller = { runId: 'run-a', role: 'owner' };

describe('resolveRunArtifact', () => {
  it('integration: full report → run artifact → ref resolves to same bytes+sha256', async () => {
    const report = Buffer.from('# evidence\n' + 'r'.repeat(20_000), 'utf8');
    const ref = await writeRunArtifact(dir, 'op-1.report.md', report);
    const resolved = await resolveRunArtifact(
      { ...ref, runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(Buffer.from(resolved.bytes).equals(report)).toBe(true);
    expect(resolved.sha256).toBe(sha256(report));
  });

  it.each([
    ['relative escape', '../outside.bin'],
    ['absolute escape', null], // replaced below by an outside path
  ])('rejects a ref that escapes the run root (%s)', async (_label, refPath) => {
    const outside = path.join(dir, '..', `outside-${process.pid}.bin`);
    const p = refPath ?? outside;
    const resolved = await resolveRunArtifact(
      { path: p, sha256: '0'.repeat(64), runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(resolved.status).toBe('unavailable');
    expect(resolved.reason).toBe('path_escape');
    expect(resolved.bytes).toBeUndefined();
  });

  it('rejects a cross-run ref for a different runId — no read', async () => {
    const ref = await writeRunArtifact(dir, 'op-9.bin', Buffer.from('data'));
    const resolved = await resolveRunArtifact(
      { ...ref, runId: 'run-b' },
      { runRoot: dir, caller },
    );
    expect(resolved.status).toBe('unavailable');
    expect(resolved.reason).toBe('cross_run');
  });

  it('rejects a ref with no caller authorization', async () => {
    const ref = await writeRunArtifact(dir, 'op-9.bin', Buffer.from('data'));
    for (const badCaller of [undefined, {}, { runId: null }]) {
      const resolved = await resolveRunArtifact(
        { ...ref, runId: 'run-a' },
        { runRoot: dir, caller: badCaller },
      );
      expect(resolved.status).toBe('unavailable');
      expect(resolved.reason).toBe('unauthorized');
    }
  });

  it('checksum mismatch → typed unavailable, never corrupt bytes', async () => {
    const ref = await writeRunArtifact(dir, 'op-2.bin', Buffer.from('original'));
    await fs.writeFile(ref.path, 'tampered'); // same length, different bytes → checksum mismatch
    const resolved = await resolveRunArtifact(
      { ...ref, runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(resolved.status).toBe('unavailable');
    expect(resolved.reason).toBe('checksum_mismatch');
  });

  it('missing file → unavailable missing; ref without sha256 → malformed_ref', async () => {
    const missing = await resolveRunArtifact(
      { path: path.join(dir, 'gone.bin'), sha256: '0'.repeat(64), runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(missing).toMatchObject({ status: 'unavailable', reason: 'missing' });

    const ref = await writeRunArtifact(dir, 'op-3.bin', Buffer.from('x'));
    const noHash = await resolveRunArtifact(
      { path: ref.path, runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(noHash).toMatchObject({ status: 'unavailable', reason: 'malformed_ref' });
  });

  it('sensitive ref resolves for its owner run only — redacted otherwise', async () => {
    const ref = await writeRunArtifact(dir, 'op-4.env', Buffer.from('SECRET_KEY=abc'));
    const sensitive = { ...ref, runId: 'run-a', sensitivity: 'sensitive' };

    const ownerRead = await resolveRunArtifact(sensitive, { runRoot: dir, caller });
    expect(Buffer.from(ownerRead.bytes).toString()).toBe('SECRET_KEY=abc');

    const reviewer = await resolveRunArtifact(sensitive, {
      runRoot: dir,
      caller: { runId: 'run-a', role: 'reviewer' },
    });
    expect(reviewer).toMatchObject({ status: 'unavailable', reason: 'redacted' });
  });

  it('regression: append/read of legacy events is byte-stable with refs present', async () => {
    const ref = await writeRunArtifact(dir, 'op-1.report.md', Buffer.from('x'));
    await appendEvent(dir, validEvent({
      seq: 1,
      artifactRefs: [{ ...ref, runId: 'run-a' }],
    }));
    const events = await readAll(readJournal(dir, 'op-1'));
    expect(events).toHaveLength(1);
    expect(events[0].artifactRefs[0].sha256).toBe(ref.sha256);
  });
});

// --- TASK-C91-010: operationId path safety + bounded artifact reads --------
// W2-B2: operationId joins verbatim into events/<id>.jsonl / state/<id>.json —
// `../..`, separators, and `..` segments must reject before any path math so
// no journal/state file can land outside the store on either write or
// read-back. W2-B3: resolveRunArtifact stats before readFile so an oversized
// artifact is refused without paying the allocation.

describe('operationId path safety (W2-B2)', () => {
  it('rejects traversal operationIds on write and read-back paths', async () => {
    const ids = ['../escaped', '../../escaped', 'a/b', '..', 'a..b', 'a\\b', 'a b', 'a\nb'];
    for (const id of ids) {
      await expect(
        appendEvent(dir, validEvent({ operationId: id, seq: 1 })),
      ).rejects.toMatchObject({ code: 'invalid_operation_id' });
      await expect(
        writeOperationState(dir, id, { state: 'running' }),
      ).rejects.toMatchObject({ code: 'invalid_operation_id' });
      await expect(readAll(readJournal(dir, id))).rejects.toMatchObject({
        code: 'invalid_operation_id',
      });
    }
    // Nothing may be created inside or outside the store for those ids.
    const insideEvents = await fs.readdir(path.join(dir, 'events')).catch(() => []);
    expect(insideEvents).toEqual([]);
    const insideState = await fs.readdir(path.join(dir, 'state')).catch(() => []);
    expect(insideState).toEqual([]);
    const escaped = await fs.readdir(dir).catch(() => []);
    expect(escaped.filter((f) => f.startsWith('escaped'))).toEqual([]);
  });

  it('keeps colon-bearing engine operationIds working (<pi>:<node>)', async () => {
    await appendEvent(dir, validEvent({ operationId: 'pi-1:node-a', seq: 1 }));
    const events = await readAll(readJournal(dir, 'pi-1:node-a'));
    expect(events.map((e) => e.seq)).toEqual([1]);
    await writeOperationState(dir, 'pi-1:node-a', { state: 'running' });
    const state = await fs.readFile(
      path.join(dir, 'state', 'pi-1:node-a.json'),
      'utf8',
    );
    expect(JSON.parse(state).state).toBe('running');
  });
});

describe('resolveRunArtifact size bound (W2-B3)', () => {
  it('refuses an artifact over the byte cap via stat before reading', async () => {
    const body = Buffer.from('x'.repeat(256));
    const ref = await writeRunArtifact(dir, 'op-big.bin', body);
    const resolved = await resolveRunArtifact(
      { ...ref, runId: 'run-a' },
      { runRoot: dir, caller, maxBytes: 16 },
    );
    expect(resolved).toMatchObject({ status: 'unavailable', reason: 'too_large' });
    expect(resolved.bytes).toBeUndefined();
  });

  it('a ref declaring a different on-disk size is still refused', async () => {
    const ref = await writeRunArtifact(dir, 'op-size.bin', Buffer.from('abc'));
    const resolved = await resolveRunArtifact(
      { ...ref, bytes: 2, runId: 'run-a' },
      { runRoot: dir, caller },
    );
    expect(resolved).toMatchObject({ status: 'unavailable', reason: 'bytes_mismatch' });
  });
});

describe('concurrent state writes (C90-15)', () => {
  it('parallel writeOperationState calls both resolve; no tmp litter remains', async () => {
    await Promise.all([
      writeOperationState(dir, 'op-conc', { state: 'starting' }),
      writeOperationState(dir, 'op-conc', { state: 'running' }),
    ]);
    const stateDir = path.join(dir, 'state');
    const files = await fs.readdir(stateDir);
    expect(files).toEqual(['op-conc.json']);
    const raw = await fs.readFile(path.join(stateDir, 'op-conc.json'), 'utf8');
    expect(['starting', 'running']).toContain(JSON.parse(raw).state);
  });
});
