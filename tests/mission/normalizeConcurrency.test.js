// V5-20 reqs 283/284 (concurrent requesters, same accepted result), 285/364 (lost ack), 386 (cross-task isolation).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup, mkRoot } from './_wp3-helpers.js';
import { requestNormalized, getNormalized, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const SHA = 'b'.repeat(64);
const WORKER = fileURLToPath(new URL('./fixtures/normalizeWorker.mjs', import.meta.url));
const run = (args) => new Promise((resolve, reject) => execFile(process.execPath, [WORKER, ...args], (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(JSON.parse(out)))));
const nDir = (c, sha = SHA) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized', sha);
const counter = () => { const s = { n: 0, produce: async () => { s.n += 1; return 'English text.'; } }; return s; };

describe('concurrent representation requests', () => {
  it('283/284: 5 real processes request the same representation: one producer, identical accepted result', async () => {
    const c = await setup();
    const res = await Promise.all(Array.from({ length: 5 }, () => run([c.projectRoot, c.missionId, SHA])));
    expect(res.every((r) => r.status === 'accepted')).toBe(true);
    expect(new Set(res.map((r) => r.english)).size).toBe(1);
    expect(res.filter((r) => r.produced)).toHaveLength(1);
    expect(fs.readdirSync(path.join(missionDir(c.projectRoot, c.missionId), 'invocations'))).toHaveLength(1);
    expect(getNormalized(c.projectRoot, c.missionId, SHA).english).toBe('English representation.');
  }, 30000);

  it('283/284: in-process parallel requesters invoke produce once and share the bytes', async () => {
    const c = await setup(); const s = counter();
    const res = await Promise.all(Array.from({ length: 6 }, () => requestNormalized({ ...c, sha: SHA, produce: s.produce, waitMs: 3000, pollMs: 5 })));
    expect(s.n).toBe(1);
    expect(new Set(res.map((r) => JSON.stringify(r.record))).size).toBe(1);
  });

  it('284: a requester that finds a live reservation without result reports pending (no wait budget)', async () => {
    const c = await setup(); const s = counter();
    fs.mkdirSync(path.dirname(`${nDir(c)}.json`), { recursive: true });
    fs.writeFileSync(`${nDir(c)}.intent.json`, JSON.stringify({ owner: 'other', ts: Date.now() }));
    const r = await requestNormalized({ ...c, sha: SHA, produce: s.produce, waitMs: 0 });
    expect(r.status).toBe('pending'); expect(s.n).toBe(0);
  });

  it('284: a waiter picks up the result once the producer writes it', async () => {
    const c = await setup(); const s = counter();
    fs.mkdirSync(path.dirname(`${nDir(c)}.json`), { recursive: true });
    fs.writeFileSync(`${nDir(c)}.intent.json`, JSON.stringify({ owner: 'other', ts: Date.now() }));
    setTimeout(() => putNormalized({ ...c, sha: SHA, english: 'From producer.' }), 80);
    const r = await requestNormalized({ ...c, sha: SHA, produce: s.produce, waitMs: 3000, pollMs: 10 });
    expect(r.status).toBe('accepted'); expect(r.record.english).toBe('From producer.'); expect(s.n).toBe(0);
  });
});

describe('lost acknowledgment', () => {
  it('285/364: result accepted but caller crashed before the ack: retry reuses it, invocation count stays 1', async () => {
    const c = await setup(); const s = counter();
    await requestNormalized({ ...c, sha: SHA, produce: s.produce });
    fs.writeFileSync(`${nDir(c)}.intent.json`, JSON.stringify({ owner: 'crashed', ts: Date.now() })); // ack/cleanup never happened
    const retry = await requestNormalized({ ...c, sha: SHA, produce: s.produce });
    expect(retry.status).toBe('accepted'); expect(retry.reused).toBe(true);
    expect(s.n).toBe(1);
    expect(fs.existsSync(`${nDir(c)}.intent.json`)).toBe(false);
  });

  it('364: provider accepted and wrote the result, then the caller lost the response: second request makes no call', async () => {
    const c = await setup(); const s = counter();
    await expect(requestNormalized({ ...c, sha: SHA, produce: async () => { s.n += 1; return 'Accepted.'; } })).resolves.toMatchObject({ status: 'accepted', produced: true });
    const again = await requestNormalized({ ...c, sha: SHA, produce: s.produce });
    expect(again.record.english).toBe('Accepted.'); expect(s.n).toBe(1);
  });

  it('285: reservation without result stays pending until stale, never a blind second call', async () => {
    const c = await setup(); const s = counter();
    fs.mkdirSync(path.dirname(`${nDir(c)}.json`), { recursive: true });
    fs.writeFileSync(`${nDir(c)}.intent.json`, JSON.stringify({ owner: 'crashed', ts: Date.now() - 1000 }));
    const early = await requestNormalized({ ...c, sha: SHA, produce: s.produce, staleMs: 60000 });
    expect(early.status).toBe('pending'); expect(s.n).toBe(0);
    const late = await requestNormalized({ ...c, sha: SHA, produce: s.produce, staleMs: 500 });
    expect(late.status).toBe('accepted'); expect(late.produced).toBe(true); expect(s.n).toBe(1);
  });

  it('285: 5 processes racing to take over one stale reservation still elect a single producer', async () => {
    const c = await setup();
    fs.mkdirSync(path.dirname(`${nDir(c)}.json`), { recursive: true });
    fs.writeFileSync(`${nDir(c)}.intent.json`, JSON.stringify({ owner: 'crashed', ts: Date.now() - 60000 }));
    const res = await Promise.all(Array.from({ length: 5 }, () => run([c.projectRoot, c.missionId, SHA, '5000'])));
    expect(res.every((r) => r.status === 'accepted')).toBe(true);
    expect(res.filter((r) => r.produced)).toHaveLength(1);
    expect(fs.readdirSync(path.join(missionDir(c.projectRoot, c.missionId), 'invocations'))).toHaveLength(1);
    expect(fs.readdirSync(path.dirname(`${nDir(c)}.json`)).filter((f) => /stale|\.tmp$|intent/.test(f))).toEqual([]);
  }, 30000);

  it('285: a failed producer releases the reservation so a later request can retry', async () => {
    const c = await setup(); const s = counter();
    await expect(requestNormalized({ ...c, sha: SHA, produce: async () => { throw new Error('provider down'); } })).rejects.toThrow('provider down');
    const r = await requestNormalized({ ...c, sha: SHA, produce: s.produce });
    expect(r.status).toBe('accepted'); expect(s.n).toBe(1);
  });
});

describe('volumes without hard links', () => {
  it('putNormalized falls back to an exclusive write when link is unsupported, still never overwriting', async () => {
    const c = await setup();
    const spy = vi.spyOn(fs, 'linkSync').mockImplementation(() => { const e = new Error('not supported'); e.code = 'ENOTSUP'; throw e; });
    try {
      const a = putNormalized({ ...c, sha: SHA, english: 'First.' });
      expect(a.ok).toBe(true);
      const b = putNormalized({ ...c, sha: SHA, english: 'Second.' });
      expect(b.ok).toBe(false); expect(b.reason).toBe('budget-exhausted');
      expect(getNormalized(c.projectRoot, c.missionId, SHA).english).toBe('First.');
      expect(spy).toHaveBeenCalled(); // the fallback path really ran
    } finally { spy.mockRestore(); }
    expect(fs.readdirSync(path.dirname(`${nDir(c)}.json`)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});

describe('cross-task isolation', () => {
  it('386: a cached result of another mission (same digest) is never served; own request produces and B stays untouched', async () => {
    const a = await setup('sA'); const b = await setup('sB'); // distinct project roots and missions
    putNormalized({ ...b, sha: SHA, english: 'B result.' });
    const bFile = `${nDir(b)}.json`; const before = fs.readFileSync(bFile, 'utf8');
    const s = counter();
    expect(getNormalized(a.projectRoot, a.missionId, SHA)).toBeNull();
    const r = await requestNormalized({ ...a, sha: SHA, produce: s.produce });
    expect(r.produced).toBe(true); expect(r.record.english).toBe('English text.'); expect(s.n).toBe(1);
    expect(fs.readFileSync(bFile, 'utf8')).toBe(before);
  });

  it('386: a record copied from task B into the slot of task A (same project, same digest) is rejected by identity', async () => {
    const root = mkRoot();
    const A = { projectRoot: root, missionId: 'M-A' }; const B = { projectRoot: root, missionId: 'M-B' };
    putNormalized({ ...B, sha: SHA, english: 'B result.' });
    fs.mkdirSync(path.dirname(`${nDir(A)}.json`), { recursive: true });
    fs.copyFileSync(`${nDir(B)}.json`, `${nDir(A)}.json`);
    expect(getNormalized(A.projectRoot, A.missionId, SHA)).toBeNull();
    expect(getNormalized(B.projectRoot, B.missionId, SHA).english).toBe('B result.');
    const bBefore = fs.readFileSync(`${nDir(B)}.json`, 'utf8');
    const s = counter();
    const r = await requestNormalized({ ...A, sha: SHA, produce: s.produce });
    expect(r.status).toBe('accepted'); expect(r.record.english).toBe('English text.'); expect(s.n).toBe(1);
    expect(fs.readFileSync(`${nDir(B)}.json`, 'utf8')).toBe(bBefore);
  });
});
