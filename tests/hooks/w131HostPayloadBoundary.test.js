// @test-size small
import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MOD = path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'runtime', 'hook-input.mjs');
const { readHookInput } = await import(MOD);
const stream = (...parts) => Readable.from(parts.map((p) => Buffer.from(p)));

describe('hook stdin observed boundary', () => {
  it('names a real file holding every received byte only under the temp-file policy, never a fixed label', async () => {
    const body = JSON.stringify({ prompt: 'line1\nline2\nline3' });
    const plain = await readHookInput({ stdin: stream(body.slice(0, 10), body.slice(10)), maxBytes: 4096, tempRoot: os.tmpdir() });
    expect(plain.observed.completePayloadPath).toBeNull();
    expect(plain.observed.complete).toBe(true);
    expect(plain.observed.receivedBytes).toBe(Buffer.byteLength(body));
    const kept = await readHookInput({ stdin: stream(body.slice(0, 10), body.slice(10)), maxBytes: 4096, overflowPolicy: 'temp-file', tempRoot: os.tmpdir() });
    expect(fs.readFileSync(kept.observed.completePayloadPath, 'utf8')).toBe(body);
    fs.rmSync(path.dirname(kept.observed.completePayloadPath), { recursive: true, force: true });
    const cut = await readHookInput({ stdin: stream('c'.repeat(100)), maxBytes: 40, overflowPolicy: 'temp-file', tempRoot: os.tmpdir() });
    expect(cut.observed.complete).toBe(false);
    expect(cut.observed.completePayloadPath).toBeNull();
    fs.rmSync(path.dirname(cut.tempPath), { recursive: true, force: true });
  });

  it('reports no complete path when the payload was cut', async () => {
    const r = await readHookInput({ stdin: stream('a'.repeat(100)), maxBytes: 40 });
    expect(r.observed.completePayloadPath).toBeNull();
    expect(r.observed.complete).toBe(false);
  });

  // V5-01 #46
  it('reports the byte truncation at the hook-stdin boundary with dropped byte count', async () => {
    const r = await readHookInput({ stdin: stream('b'.repeat(100)), maxBytes: 40 });
    expect(r.observed.transformations).toEqual([{ boundary: 'hook-stdin', kind: 'byte-truncation', droppedBytes: 60 }]);
    expect(r.observed.deliveredBytes).toBe(40);
  });

  it('marks host-side changes before stdin as not observable instead of claiming none', async () => {
    const r = await readHookInput({ stdin: stream('[Pasted text #1 +20 lines]'), maxBytes: 4096 });
    expect(r.observed.transformations).toEqual([]);
    expect(r.observed.hostTransformations).toBe('not-observable');
    expect(r.text).toBe('[Pasted text #1 +20 lines]');
  });

  it('counts dropped bytes against the multibyte-safe cut', async () => {
    const r = await readHookInput({ stdin: stream('€€€€'), maxBytes: 7 });
    expect(r.observed.deliveredBytes).toBe(6);
    expect(r.observed.transformations[0].droppedBytes).toBe(6);
  });
});
