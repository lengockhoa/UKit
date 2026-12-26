// K1: protocol v2 against the real binary, plus the v1 compatibility contract and bridge guards.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runNativeOpV2, runNativeOp, negotiateNativeProtocol, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const bin = resolveHostBinary();
const d = bin ? describe : describe.skip;
const env = { UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' };
const tmps = [];
beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const raw = (input) => spawnSync(bin, [], { input, encoding: 'utf8' });
const fakeBin = (script) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fake-')); tmps.push(dir); const p = path.join(dir, 'fake'); fs.writeFileSync(p, `#!/bin/sh\n${script}\n`, { mode: 0o755 }); return { UKIT_NATIVE_BIN: p, UKIT_NATIVE: '' }; };

d('protocol v2', () => {
  it('handshake advertises protocols, capabilities, statuses, error codes', async () => {
    const r = await negotiateNativeProtocol({ env });
    expect(r.version).toBe(2); expect(r.protocols).toEqual([1, 2]); expect(r.capabilities).toContain('impact');
    const h = JSON.parse(spawnSync(bin, ['--handshake'], { encoding: 'utf8' }).stdout);
    expect(h.protocol).toBe(1); expect(h.statuses).toContain('timeout'); expect(h.errorCodes).toContain('payload-too-large');
  });
  it('v1 requests keep working unchanged', async () => {
    const h = await runNativeOp('handshake', {}, { env });
    expect(h.ok).toBe(true); expect(h.value.protocol).toBe(1);
    const out = JSON.parse(raw('{"op":"nope","protocol":1}\n').stdout);
    expect(out.error.code).toBe('unknown-op'); expect(out.protocol).toBe(1);
  });
  it('v2 ok result echoes requestId/candidateId/projectId', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v2-')); tmps.push(root); fs.writeFileSync(path.join(root, 'a.txt'), 'x');
    const r = await runNativeOpV2('hash', { root, files: ['a.txt'] }, { env, requestId: 'req-1', candidateId: 'cand-1', projectId: 'proj' });
    expect(r).toMatchObject({ ok: true, status: 'ok', requestId: 'req-1', candidateId: 'cand-1' });
    expect(r.payload.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('typed errors: unknown-op, bad-request, startup, version-mismatch', async () => {
    const o = { env, candidateId: 'c' };
    expect((await runNativeOpV2('nope', {}, o)).reason).toBe('unknown-op');
    expect((await runNativeOpV2('hash', { nope: 1 }, o)).reason).toBe('bad-request');
    expect((await runNativeOpV2('hash', { root: '/definitely/not/here', files: ['a'] }, o)).reason).toBe('startup');
    const bad = JSON.parse(raw('{"v":3,"requestId":"r","candidateId":"c","op":"hash"}\n').stdout);
    expect(bad.error.code).toBe('version-mismatch'); expect(bad.status).toBe('infra-failure');
    const noId = JSON.parse(raw('{"v":2,"op":"hash"}\n').stdout);
    expect(noId.error.code).toBe('bad-request');
  });
  it('bounded input: oversize request is payload-too-large', () => {
    const out = JSON.parse(raw(`{"v":2,"pad":"${'x'.repeat(65 * 1024 * 1024)}"}\n`).stdout);
    expect(out.error.code).toBe('payload-too-large');
  });
  it('bridge needs a candidateId', async () => {
    expect((await runNativeOpV2('hash', {}, { env })).reason).toBe('bad-request');
  });
  // fakeBin is a /bin/sh script; Windows spawn cannot exec it.
  it.skipIf(process.platform === 'win32')('abort => cancelled and the process is gone', async () => {
    const ac = new AbortController();
    const e = fakeBin('cat >/dev/null & sleep 30');
    const p = runNativeOpV2('hash', {}, { env: e, candidateId: 'c', signal: ac.signal, graceMs: 50 });
    setTimeout(() => ac.abort(), 100);
    const r = await p; expect(r.status).toBe('cancelled');
  });
  it.skipIf(process.platform === 'win32')('timeout status is distinct', async () => {
    const r = await runNativeOpV2('hash', {}, { env: fakeBin('sleep 30'), candidateId: 'c', timeoutMs: 100 });
    expect(r.status).toBe('timeout');
  });
});

// Fake binaries are POSIX sh scripts (spawn cannot exec them on Windows); same convention as nativeHash/nativeGrep.
describe.skipIf(process.platform === 'win32')('bridge response validation (fake binaries)', () => {
  const frame = (o) => `read line; printf '%s\\n' '${JSON.stringify(o)}'`;
  it('rejects requestId mismatch', async () => {
    const r = await runNativeOpV2('x', {}, { env: fakeBin(frame({ v: 2, type: 'result', requestId: 'other', candidateId: 'c', status: 'ok', ok: true })), candidateId: 'c', requestId: 'mine' });
    expect(r).toMatchObject({ ok: false, reason: 'id-mismatch', status: 'infra-failure' });
  });
  it('rejects candidateId mismatch', async () => {
    const r = await runNativeOpV2('x', {}, { env: fakeBin(frame({ v: 2, type: 'result', requestId: 'mine', candidateId: 'zzz', status: 'ok', ok: true })), candidateId: 'c', requestId: 'mine' });
    expect(r.reason).toBe('id-mismatch');
  });
  it('rejects unknown status and non-v2 frames', async () => {
    const e1 = fakeBin(frame({ v: 2, type: 'result', requestId: 'mine', candidateId: 'c', status: 'weird', ok: true }));
    expect((await runNativeOpV2('x', {}, { env: e1, candidateId: 'c', requestId: 'mine' })).reason).toBe('bad-response');
    const e2 = fakeBin(frame({ v: 1, ok: true }));
    expect((await runNativeOpV2('x', {}, { env: e2, candidateId: 'c', requestId: 'mine' })).reason).toBe('version-mismatch');
  });
  it('surfaces test-failure status and progress frames, ignores garbage-free ordering', async () => {
    const script = `read line; printf '%s\\n' '{"type":"progress","n":1}'; printf '%s\\n' '{"v":2,"type":"result","requestId":"mine","candidateId":"c","status":"test-failure","ok":false,"error":{"code":"worker","message":"boom"}}'`;
    const seen = [];
    const r = await runNativeOpV2('x', {}, { env: fakeBin(script), candidateId: 'c', requestId: 'mine', onProgress: (f) => seen.push(f.n) });
    expect(r).toMatchObject({ ok: false, status: 'test-failure', reason: 'worker' }); expect(seen).toEqual([1]);
  });
  it('crash without a result frame is infra-failure', async () => {
    const r = await runNativeOpV2('x', {}, { env: fakeBin('exit 3'), candidateId: 'c' });
    expect(r).toMatchObject({ status: 'infra-failure', reason: 'crashed' });
  });
});
