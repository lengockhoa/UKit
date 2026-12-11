// @test-size small
import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';

const MOD = path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'runtime', 'hook-input.mjs');
const { readHookInput } = await import(MOD);
const stream = (...parts) => Readable.from(parts.map((p) => Buffer.from(p)));

describe('hook stdin observed boundary', () => {
  // V5-01 #43
  it('identifies stdin as the host path that exposes the complete multiline payload', async () => {
    const body = JSON.stringify({ prompt: 'line1\nline2\nline3', attachments: [{ name: 'a.txt', text: 'x\ny' }] });
    const r = await readHookInput({ stdin: stream(body.slice(0, 20), body.slice(20)), maxBytes: 4096, tempRoot: os.tmpdir() });
    expect(r.observed.completePayloadPath).toBe('stdin');
    expect(r.observed.complete).toBe(true);
    expect(JSON.parse(r.text).prompt.split('\n')).toHaveLength(3);
    expect(r.observed.receivedBytes).toBe(Buffer.byteLength(body));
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

  it('claims no transformation for an untouched payload (host-side changes are not asserted)', async () => {
    const r = await readHookInput({ stdin: stream('[Pasted text #1 +20 lines]'), maxBytes: 4096 });
    expect(r.observed.transformations).toEqual([]);
    expect(r.text).toBe('[Pasted text #1 +20 lines]');
  });

  it('counts dropped bytes against the multibyte-safe cut', async () => {
    const r = await readHookInput({ stdin: stream('€€€€'), maxBytes: 7 });
    expect(r.observed.deliveredBytes).toBe(6);
    expect(r.observed.transformations[0].droppedBytes).toBe(6);
  });
});
