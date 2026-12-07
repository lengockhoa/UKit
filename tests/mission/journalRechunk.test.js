import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appendEvent, appendJsonlSync, ensureMission, maintainMissionLocked, missionDir, readEvents, readEventsTail, readJsonl, rechunkOversizedSegments } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-rechunk-')); roots.push(d); return d; };
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const CAP = 200;
const line = (i, pad = 30) => `${JSON.stringify({ i, p: 'x'.repeat(pad) })}\n`;
const segs = (dir, stem = 'journal') => fs.readdirSync(dir).filter((n) => new RegExp(`^${stem}\\.(\\d{4}\\.)?jsonl$`).test(n)).sort((a, b) => (a.includes('.0') ? 0 : 1) - (b.includes('.0') ? 0 : 1) || a.localeCompare(b));
const allBytes = (dir, stem = 'journal') => Buffer.concat(segs(dir, stem).map((n) => fs.readFileSync(path.join(dir, n))));
const mk = () => { const dir = tmp(); return { dir, base: path.join(dir, 'journal') }; };
const lines = (a, b, pad) => Array.from({ length: b - a }, (_, k) => line(a + k, pad)).join('');

describe('rechunkOversizedSegments', () => {
  it('splits a 3x-cap segment into <=cap chunks with identical bytes', () => {
    const { dir, base } = mk();
    const body = lines(0, 20); fs.writeFileSync(`${base}.0000.jsonl`, body);
    expect(body.length).toBeGreaterThan(CAP * 3);
    const r = rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(r.split).toBe(1);
    const names = segs(dir);
    expect(names.length).toBeGreaterThanOrEqual(4);
    for (const n of names) expect(fs.statSync(path.join(dir, n)).size).toBeLessThanOrEqual(CAP);
    expect(allBytes(dir).toString()).toBe(body);
  });

  it('preserves order across several oversized and small segments, renumbering later ones', () => {
    const { dir, base } = mk();
    const parts = [lines(0, 10), lines(10, 12, 5), lines(12, 30), lines(30, 31, 5)];
    parts.forEach((p, i) => fs.writeFileSync(`${base}.${String(i).padStart(4, '0')}.jsonl`, p));
    fs.writeFileSync(`${base}.jsonl`, lines(31, 33, 5));
    const before = Buffer.concat([...parts.map((p) => Buffer.from(p)), Buffer.from(lines(31, 33, 5))]);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(allBytes(dir).equals(before)).toBe(true);
    const idx = readJsonl(base).map((o) => o.i);
    expect(idx).toEqual(Array.from({ length: 33 }, (_, i) => i));
    const rot = fs.readdirSync(dir).filter((n) => /\.\d{4}\.jsonl$/.test(n)).sort();
    expect(rot.map((n) => Number(n.match(/\.(\d{4})\./)[1]))).toEqual(rot.map((_, i) => i));
  });

  it('readJsonl returns identical events before and after', () => {
    const { base } = mk();
    fs.writeFileSync(`${base}.0000.jsonl`, lines(0, 25));
    const before = readJsonl(base);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(readJsonl(base)).toEqual(before);
  });

  it('keeps torn/corrupt lines byte-for-byte, including an unterminated tail', () => {
    const { dir, base } = mk();
    const body = `${lines(0, 5)}{"i":5,"p":"torn\nnot json at all\n${lines(6, 9)}{"i":9,"trunc`;
    fs.writeFileSync(`${base}.0000.jsonl`, body);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(allBytes(dir).toString()).toBe(body);
    expect(readJsonl(base).map((o) => o.i)).toEqual([0, 1, 2, 3, 4, 6, 7, 8]);
  });

  it('a single line larger than the cap stays alone in its own chunk', () => {
    const { dir, base } = mk();
    const big = line(1, CAP * 2);
    const body = line(0, 5) + big + line(2, 5);
    fs.writeFileSync(`${base}.0000.jsonl`, body);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    const names = segs(dir);
    expect(names.map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).filter((c) => c === big)).toHaveLength(1);
    expect(allBytes(dir).toString()).toBe(body);
  });

  it('is a no-op with no writes when nothing exceeds the cap', () => {
    const { dir, base } = mk();
    fs.writeFileSync(`${base}.0000.jsonl`, lines(0, 3, 5));
    fs.writeFileSync(`${base}.jsonl`, lines(3, 5, 5));
    const snap = fs.readdirSync(dir).map((n) => [n, fs.statSync(path.join(dir, n)).mtimeMs]);
    const r = rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(r).toMatchObject({ changed: false, split: 0 });
    expect(fs.readdirSync(dir).map((n) => [n, fs.statSync(path.join(dir, n)).mtimeMs])).toEqual(snap);
  });

  it('does not touch a live segment under the cap', () => {
    const { dir, base } = mk();
    fs.writeFileSync(`${base}.0000.jsonl`, lines(0, 15));
    const live = lines(15, 18, 5); fs.writeFileSync(`${base}.jsonl`, live);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(fs.readFileSync(`${base}.jsonl`, 'utf8')).toBe(live);
    expect(segs(dir).at(-1)).toBe('journal.jsonl');
  });

  it('rotates then splits a live segment that is over the cap', () => {
    const { dir, base } = mk();
    const body = lines(0, 15); fs.writeFileSync(`${base}.jsonl`, body);
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(fs.existsSync(`${base}.jsonl`)).toBe(false);
    expect(allBytes(dir).toString()).toBe(body);
    for (const n of segs(dir)) expect(fs.statSync(path.join(dir, n)).size).toBeLessThanOrEqual(CAP);
    expect(appendJsonlSync(base, { i: 99 }, { maxBytes: CAP })).toBe(true);
    expect(readJsonl(base).at(-1).i).toBe(99);
  });

  it('second run is idempotent', () => {
    const { dir, base } = mk();
    fs.writeFileSync(`${base}.0000.jsonl`, lines(0, 20));
    rechunkOversizedSegments(base, { maxBytes: CAP });
    const names = fs.readdirSync(dir).sort();
    expect(rechunkOversizedSegments(base, { maxBytes: CAP }).changed).toBe(false);
    expect(fs.readdirSync(dir).sort()).toEqual(names);
  });
});

describe('rechunk crash recovery', () => {
  it('orphan temp chunks (crash before the marker) are dropped; originals intact', () => {
    const { dir, base } = mk();
    const body = lines(0, 3, 5); fs.writeFileSync(`${base}.0000.jsonl`, body);
    fs.writeFileSync(`${base}.rechunk-0.tmp`, 'partial');
    const r = rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(r.recovered).toBe(true);
    expect(fs.readdirSync(dir).some((n) => n.endsWith('.tmp'))).toBe(false);
    expect(allBytes(dir).toString()).toBe(body);
  });

  it('a marker left mid-swap is rolled forward with no loss or duplication', () => {
    const { dir, base } = mk();
    const parts = [lines(0, 12), lines(12, 14, 5), lines(14, 16, 5)];
    parts.forEach((p, i) => fs.writeFileSync(`${base}.${String(i).padStart(4, '0')}.jsonl`, p));
    const before = Buffer.concat(parts.map((p) => Buffer.from(p)));
    // Run the real algorithm but crash after the first rename: emulate by intercepting fs.renameSync once the marker exists.
    const orig = fs.renameSync; let renames = 0;
    fs.renameSync = (a, b) => { if (String(a).endsWith('.tmp') && String(b).endsWith('.0000.jsonl') === false && String(a).includes('rechunk-') === false) return orig(a, b); if (String(a).includes('rechunk-') || /\.\d{4}\.jsonl$/.test(String(a))) { renames += 1; if (renames === 3) throw new Error('crash'); } return orig(a, b); };
    try { rechunkOversizedSegments(base, { maxBytes: CAP }); } finally { fs.renameSync = orig; }
    expect(fs.existsSync(`${base}.rechunk.json`)).toBe(true); // interrupted mid-swap
    const r = rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(r.recovered).toBe(true);
    expect(fs.existsSync(`${base}.rechunk.json`)).toBe(false);
    expect(allBytes(dir).equals(before)).toBe(true);
    expect(readJsonl(base).map((o) => o.i)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });

  it('a marker whose swap already completed is just cleared', () => {
    const { dir, base } = mk();
    const body = lines(0, 3, 5); fs.writeFileSync(`${base}.0000.jsonl`, body);
    fs.writeFileSync(`${base}.rechunk.json`, JSON.stringify({ v: 1, ops: [{ from: 'journal.rechunk-0.tmp', to: 'journal.0000.jsonl' }] }));
    rechunkOversizedSegments(base, { maxBytes: CAP });
    expect(fs.existsSync(`${base}.rechunk.json`)).toBe(false);
    expect(allBytes(dir).toString()).toBe(body);
  });
});

describe('mission events integration', () => {
  it('readEvents and readEventsTail are identical after maintainMissionLocked', async () => {
    const projectRoot = tmp();
    const { missionId } = ensureMission({ projectRoot, sessionKey: 's1' });
    for (let i = 0; i < 12; i += 1) await appendEvent(projectRoot, missionId, { kind: 'note', dedupeKey: `k${i}`, data: { i, pad: 'y'.repeat(60) } });
    const dir = missionDir(projectRoot, missionId);
    const before = readEvents(projectRoot, missionId); const tailBefore = readEventsTail(projectRoot, missionId, 4);
    expect(before).toHaveLength(12);
    const out = maintainMissionLocked(projectRoot, missionId, { maxBytes: 300 });
    expect(out.length).toBe(1);
    expect(fs.readdirSync(dir).filter((n) => /^events\./.test(n)).length).toBeGreaterThan(1);
    expect(readEvents(projectRoot, missionId)).toEqual(before);
    expect(readEventsTail(projectRoot, missionId, 4)).toEqual(tailBefore);
  });
});
