// @test-size small
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planBatches, buildQueue, publishQueue, claimChunk, markChunkDone, undoneChunks, laneMayClaim, splitSerial, serialChunks, markChunkEnded, runningChunks } from '../../scripts/release/core-plan.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-core-queue-')); roots.push(r); return r; };
const files = Array.from({ length: 60 }, (_, i) => `tests/x${i % 6}/f${i}.test.js`);
const timing = { files: Object.fromEntries(files.map((f, i) => [f, { ms: i === 0 ? 60_000 : 1000 + (i % 7) * 500 }])) };
const queueFor = (t = timing, extra = {}) => buildQueue(files, planBatches(files, 1, { timing: t, ...extra }));

describe('core work queue', () => {
  it('chunks cover every file exactly once', () => {
    const q = queueFor();
    const flat = q.flatMap((c) => c.files);
    expect(q.length).toBeGreaterThan(3);
    expect(flat.slice().sort()).toEqual([...files].sort());
  });
  it('is balanced across any lane count: greedy lanes finish within one chunk of each other', () => {
    const q = queueFor();
    const ms = (c) => c.files.reduce((n, f) => n + timing.files[f].ms, 0);
    for (const lanes of [2, 3, 5]) {
      const load = Array(lanes).fill(0);
      for (const c of q) load[load.indexOf(Math.min(...load))] += ms(c); // a free lane claims the next chunk
      expect(Math.max(...load) - Math.min(...load)).toBeLessThanOrEqual(Math.max(...q.map(ms)));
    }
  });
  it('keeps fail-first order: failed file is in the first chunk and listed as priority', () => {
    const t = { files: { ...timing.files, [files[40]]: { ms: 500, failed: true } } };
    const q = queueFor(t);
    expect(q[0].files[0]).toBe(files[40]);
    expect(q[0].priority).toContain(files[40]);
  });
  it('lanes drain the queue exactly once: every chunk claimed by one lane, late lanes get nothing', () => {
    const dir = path.join(tmp(), 'q');
    const q = publishQueue(dir, queueFor());
    const seen = [];
    for (let lane = 0; lane < 3; lane += 1) for (let i = claimChunk(dir, q.length); i !== null; i = claimChunk(dir, q.length)) seen.push(i);
    expect(seen.sort((a, b) => a - b)).toEqual(q.map((_, i) => i));
    expect(claimChunk(dir, q.length)).toBeNull();
  });
  it('undoneChunks: null without a plan, lists chunks lacking a pass marker, empty when all passed', () => {
    const dir = path.join(tmp(), 'q');
    expect(undoneChunks(dir)).toBeNull();
    fs.mkdirSync(dir);
    expect(undoneChunks(dir)).toBeNull();
    const q = publishQueue(dir, queueFor());
    expect(undoneChunks(dir)).toEqual(q.map((_, i) => i));
    claimChunk(dir, q.length); claimChunk(dir, q.length); // claimed but never passed: still undone
    markChunkDone(dir, 0);
    expect(undoneChunks(dir)).toEqual(q.map((_, i) => i).slice(1));
    for (let i = 1; i < q.length; i += 1) markChunkDone(dir, i);
    expect(undoneChunks(dir)).toEqual([]);
  });
  it('laneMayClaim: non-last lanes stop at 70% of the step deadline, the last lane never stops', () => {
    expect(laneMayClaim({ index: 1, count: 5, elapsedMs: 0, stepTimeoutMs: 600_000 })).toBe(true);
    expect(laneMayClaim({ index: 1, count: 5, elapsedMs: 419_999, stepTimeoutMs: 600_000 })).toBe(true);
    expect(laneMayClaim({ index: 4, count: 5, elapsedMs: 420_000, stepTimeoutMs: 600_000 })).toBe(false);
    expect(laneMayClaim({ index: 5, count: 5, elapsedMs: 10_000_000, stepTimeoutMs: 600_000 })).toBe(true);
    expect(laneMayClaim({ index: 2, count: 5, elapsedMs: 420_000, stepTimeoutMs: undefined })).toBe(false); // default 10 min
    expect(laneMayClaim({ index: 2, count: 5, elapsedMs: 100, stepTimeoutMs: '1000' })).toBe(true);
  });
  it('the first published plan wins; later lanes adopt it', () => {
    const dir = path.join(tmp(), 'q');
    const first = publishQueue(dir, [{ files: ['a'], priority: [] }]);
    const second = publishQueue(dir, [{ files: ['b'], priority: [] }]);
    expect(second).toEqual(first);
  });
  it('files marked @test-serial leave the shared chunks and come last, one per chunk', () => {
    const root = tmp();
    for (const [f, text] of [['a.test.js', '// @test-size small\n// @test-serial compares wall times\n'], ['b.test.js', "const s = '// @test-serial';\n"], ['c.test.js', '// @test-serial\n']]) fs.writeFileSync(path.join(root, f), text);
    const { parallel, serial } = splitSerial(['c.test.js', 'a.test.js', 'b.test.js', 'gone.test.js'], root);
    expect(parallel).toEqual(['b.test.js', 'gone.test.js']);
    expect(serialChunks(serial)).toEqual([{ files: ['a.test.js'], priority: [], serial: true }, { files: ['c.test.js'], priority: [], serial: true }]);
  });
  it('a serial chunk waits for claimed chunks that have not ended, and is claimed from its own range', () => {
    const dir = path.join(tmp(), 'q'); fs.mkdirSync(dir);
    expect([claimChunk(dir, 2), claimChunk(dir, 2), claimChunk(dir, 2)]).toEqual([0, 1, null]);
    markChunkEnded(dir, 1); expect(runningChunks(dir)).toEqual([0]);
    markChunkEnded(dir, 0); expect(runningChunks(dir)).toEqual([]);
    expect([claimChunk(dir, 4, 2), claimChunk(dir, 4, 2), claimChunk(dir, 4, 2)]).toEqual([2, 3, null]);
  });
  it('a chunk whose lane was killed does not count as running', () => {
    const dir = path.join(tmp(), 'q'); fs.mkdirSync(dir);
    claimChunk(dir, 2); claimChunk(dir, 2); expect(runningChunks(dir).sort()).toEqual([0, 1]);
    const dead = spawnSync(process.execPath, ['-e', '']).pid; fs.writeFileSync(path.join(dir, 'claim-1', 'pid'), String(dead));
    expect(runningChunks(dir)).toEqual([0]);
  });
  it('refuses a plan that does not cover the list', () => {
    const plan = planBatches(files, 1, { timing });
    expect(() => buildQueue(files.concat('tests/new.test.js'), plan)).toThrow(/cover/);
  });
});
