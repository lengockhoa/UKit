import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'node:fs';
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
  EventStoreError,
} from '../../../src/core/agentRuntime/eventStore.js';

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
