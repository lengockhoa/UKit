// Regression for the event store after a crash mid-append (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendEvent, readJournal, registerContinuation, recoverContinuations } from '../../../src/core/agentRuntime/eventStore.js';
import { appendEvidence, readEvidence, evidenceFilePath } from '../../../src/core/agentRuntime/shadowRun.js';
import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';

const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const store = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-store-')); dirs.push(d); return d; };
const event = (seq) => ({ contractVersion: CONTRACT_VERSION, eventId: `e${seq}`, operationId: 'op1', seq, eventType: 'operation.transition', observedAt: new Date().toISOString(), producerVersion: 'test', privacyClass: 'internal', artifactRefs: [], safePayload: {} });
const seqs = async (dir) => { const out = []; for await (const e of readJournal(dir, 'op1')) out.push(e.seq); return out; };

describe('event store after a torn append', () => {
  it.each([
    ['half a record', '{"eventId":"e2","opera', [1, 2, 3]],
    ['a whole record missing only its newline', JSON.stringify(event(2)), [1, 2, 3]],
  ])('keeps the journal readable after %s', async (_name, tail, expected) => {
    const dir = store();
    await appendEvent(dir, event(1));
    fs.appendFileSync(path.join(dir, 'events', 'op1.jsonl'), tail);
    await appendEvent(dir, event(2));
    await appendEvent(dir, event(3));
    expect(await seqs(dir)).toEqual(expected);
  });

  it('keeps continuations readable after a torn append', async () => {
    const dir = store();
    const continuation = (id) => ({ continuationId: id, operationId: 'op1', nodeId: 'n', consumptionKey: id });
    await registerContinuation(dir, continuation('a'));
    const file = path.join(dir, fs.readdirSync(dir).find((n) => n.includes('continuation')));
    fs.appendFileSync(file, '{"continuationId":"x"');
    await registerContinuation(dir, continuation('b'));
    await registerContinuation(dir, continuation('c'));
    expect((await recoverContinuations(dir)).map((c) => c.continuationId)).toEqual(['a', 'b', 'c']);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('appends evidence to a write-only file', async () => {
    const root = store();
    await appendEvidence(root, { n: 1 });
    fs.chmodSync(evidenceFilePath(root), 0o200);
    const result = await appendEvidence(root, { n: 2 });
    fs.chmodSync(evidenceFilePath(root), 0o600);
    expect(result.ok).toBe(true);
    expect((await readEvidence(root)).runs).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('keeps the next evidence record after a torn append', async () => {
    const root = store();
    await appendEvidence(root, { n: 1 });
    fs.appendFileSync(evidenceFilePath(root), '{"n":2,"torn');
    await appendEvidence(root, { n: 3 });
    expect((await readEvidence(root)).runs).toEqual([{ n: 1 }, { n: 3 }]);
  });
});
