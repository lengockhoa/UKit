import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fileFingerprint, resolveRecordFreshness } from '../../src/core/memory/memoryFreshness.js';

let tmp;

function record(overrides = {}) {
  return {
    id: 'mem_abcdef123456',
    type: 'derived_fact',
    scope: 'repo',
    status: 'active',
    text: 'demo',
    created_at: 1000,
    revision: 1,
    evidence: [],
    ...overrides,
  };
}

async function writeTmp(rel, content = 'x') {
  const abs = path.join(tmp, rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, content);
  return abs;
}

beforeEach(async () => {
  tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-fresh-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fsp.rm(tmp, { recursive: true, force: true });
});

describe('fileFingerprint', () => {
  it('returns fs:<mtimeMs>:<size> and null on error', async () => {
    const abs = await writeTmp('a.txt', 'hello');
    const fp = await fileFingerprint(abs);
    const st = await fsp.stat(abs);
    expect(fp).toBe(`fs:${st.mtimeMs}:${st.size}`);
    expect(await fileFingerprint(path.join(tmp, 'nope'))).toBeNull();
  });
});

describe('resolveRecordFreshness', () => {
  it('1. file evidence + matching fs: fingerprint → fresh', async () => {
    const abs = await writeTmp('src/x.js', 'code');
    const fp = await fileFingerprint(abs);
    const rec = record({
      evidence: [{ kind: 'file', locator: 'src/x.js', observed_at: 1, fingerprint: fp }],
    });
    const res = await resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res.state).toBe('fresh');
  });

  it('2. file evidence, file deleted → stale/file-missing', async () => {
    const rec = record({
      evidence: [{ kind: 'file', locator: 'gone.js', observed_at: 1, fingerprint: 'fs:1:1' }],
    });
    const res = await resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'stale', detail: 'file-missing' });
  });

  it('3. file evidence, content appended → stale/file-changed', async () => {
    const abs = await writeTmp('f.js', 'a');
    const fp = await fileFingerprint(abs);
    await fsp.appendFile(abs, 'more-content');
    const rec = record({
      evidence: [{ kind: 'file', locator: 'f.js', observed_at: 1, fingerprint: fp }],
    });
    const res = await resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'stale', detail: 'file-changed' });
  });

  it('4. file evidence without fingerprint → unknown/file-unverified', async () => {
    await writeTmp('f.js', 'a');
    const rec = record({
      evidence: [{ kind: 'file', locator: 'f.js', observed_at: 1 }],
    });
    const res = await resolveRecordFreshness(rec, { projectRoot: tmp });
    expect(res).toEqual({ state: 'unknown', detail: 'file-unverified' });
  });

  it('5. escaping/absolute-outside locators → unknown/locator-unverifiable, never stat outside root', async () => {
    const statSpy = vi.spyOn(fsp, 'stat');
    const outside = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-outside-'));
    try {
      for (const locator of ['../../etc/x', outside]) {
        statSpy.mockClear();
        const rec = record({
          evidence: [{ kind: 'file', locator, observed_at: 1, fingerprint: 'fs:1:1' }],
        });
        const res = await resolveRecordFreshness(rec, { projectRoot: tmp });
        expect(res).toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
        for (const call of statSpy.mock.calls) {
          expect(String(call[0]).startsWith(tmp + path.sep) || String(call[0]) === tmp).toBe(true);
        }
      }
    } finally {
      await fsp.rm(outside, { recursive: true, force: true });
    }
  });

  it('6. record with evidence: [] → unknown/no-evidence', async () => {
    const res = await resolveRecordFreshness(record(), { projectRoot: tmp });
    expect(res).toEqual({ state: 'unknown', detail: 'no-evidence' });
  });

  it('7. command evidence + moved watermark → stale/watermark-stale; absent → unknown/watermark-missing', async () => {
    const rec = record({
      evidence: [{ kind: 'command', locator: 'sha-old', observed_at: 5 }],
    });
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp, watermarks: { command: 'sha-new' } }))
      .toEqual({ state: 'stale', detail: 'watermark-stale' });
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp, watermarks: { command: 'sha-old' } }))
      .toEqual({ state: 'fresh', detail: 'watermark-match' });
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp }))
      .toEqual({ state: 'unknown', detail: 'watermark-missing' });
  });

  it('7b. commit:<sha> evidence written by learn is fresh at that HEAD and stale after HEAD moves', async () => {
    const head = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
    const rec = record({ evidence: [{ kind: 'command', locator: `commit:${head}` }] });
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp, watermarks: { command: head } }))
      .toEqual({ state: 'fresh', detail: 'watermark-match' });
    const short = record({ evidence: [{ kind: 'command', locator: `commit:${head.slice(0, 7).toUpperCase()}` }] });
    expect((await resolveRecordFreshness(short, { projectRoot: tmp, watermarks: { command: head } })).state).toBe('fresh');
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp, watermarks: { command: 'ffffffffffffffffffffffffffffffffffffffff' } }))
      .toEqual({ state: 'stale', detail: 'watermark-stale' });
    const tooShort = record({ evidence: [{ kind: 'command', locator: 'commit:a1b2' }] });
    expect((await resolveRecordFreshness(tooShort, { projectRoot: tmp, watermarks: { command: head } })).state).toBe('stale');
  });

  it('8. aggregate: unknown wins over fresh; stale wins over all', async () => {
    const abs = await writeTmp('f.js', 'a');
    const fp = await fileFingerprint(abs);
    const freshEntry = { kind: 'file', locator: 'f.js', observed_at: 1, fingerprint: fp };
    const unknownEntry = { kind: 'command', locator: 'sha', observed_at: 1 };
    const staleEntry = { kind: 'file', locator: 'gone.js', observed_at: 1, fingerprint: 'fs:1:1' };

    expect((await resolveRecordFreshness(record({ evidence: [freshEntry, unknownEntry] }), { projectRoot: tmp })).state)
      .toBe('unknown');
    const res = await resolveRecordFreshness(record({ evidence: [freshEntry, unknownEntry, staleEntry] }), { projectRoot: tmp });
    expect(res.state).toBe('stale');
  });

  it('9. sha1: fingerprint — changed → stale/file-changed; unchanged → fresh', async () => {
    const abs = await writeTmp('h.js', 'content');
    const sha = `sha1:${crypto.createHash('sha1').update('content').digest('hex')}`;
    const rec = record({
      evidence: [{ kind: 'file', locator: 'h.js', observed_at: 1, fingerprint: sha }],
    });
    expect((await resolveRecordFreshness(rec, { projectRoot: tmp })).state).toBe('fresh');
    await fsp.writeFile(abs, 'different');
    expect(await resolveRecordFreshness(rec, { projectRoot: tmp }))
      .toEqual({ state: 'stale', detail: 'file-changed' });
  });

  it('10. bounded: ≤8 stat calls, fs error → unknown, never rejects', async () => {
    const entries = [];
    for (let i = 0; i < 8; i += 1) {
      await writeTmp(`f${i}.js`, 'x');
      entries.push({ kind: 'file', locator: `f${i}.js`, observed_at: 1, fingerprint: 'fs:1:1' });
    }
    // Simulate EACCES on one entry.
    const realStat = fsp.stat;
    const statSpy = vi.spyOn(fsp, 'stat');
    statSpy.mockImplementation(async (p, ...rest) => {
      if (String(p).endsWith('f3.js')) {
        const err = new Error('EACCES');
        err.code = 'EACCES';
        throw err;
      }
      return realStat.call(fsp, p, ...rest);
    });
    const res = await resolveRecordFreshness(record({ evidence: entries }), { projectRoot: tmp });
    expect(statSpy.mock.calls.length).toBeLessThanOrEqual(8);
    expect(res.state).toBe('stale'); // other entries have wrong fingerprints
    expect(res.detail).toBe('file-changed');

    // All-error variant resolves, never rejects.
    statSpy.mockImplementation(async () => {
      const err = new Error('EACCES');
      err.code = 'EACCES';
      throw err;
    });
    const res2 = await resolveRecordFreshness(record({ evidence: entries.slice(0, 1) }), { projectRoot: tmp });
    expect(res2.state).toBe('unknown');
  });

  it('11. in-project symlink to an outside target → unknown/locator-unverifiable, never stat/read the target', async (t) => {
    if (process.platform === 'win32') return t.skip('symlink fixture is POSIX-only');
    const outside = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-outside-'));
    const outsideFile = path.join(outside, 'passwd-like');
    await fsp.writeFile(outsideFile, 'root:x:0:0');
    try {
      await fsp.symlink(outsideFile, path.join(tmp, 'escape'));
      const statSpy = vi.spyOn(fsp, 'stat');
      const readSpy = vi.spyOn(fsp, 'readFile');
      for (const fingerprint of ['fs:1:1', `sha1:${'0'.repeat(40)}`]) {
        statSpy.mockClear();
        readSpy.mockClear();
        const res = await resolveRecordFreshness(
          record({ evidence: [{ kind: 'file', locator: 'escape', observed_at: 1, fingerprint }] }),
          { projectRoot: tmp },
        );
        expect(res).toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
        for (const call of [...statSpy.mock.calls, ...readSpy.mock.calls]) {
          expect(String(call[0])).not.toBe(outsideFile);
        }
      }
    } finally {
      await fsp.rm(outside, { recursive: true, force: true });
    }
  });
});
