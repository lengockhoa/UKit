// R-745b1ef4: generation CAS, owner lock, reader pins vs GC, concurrent processes. Both engines share the format.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { computeImpact, gcImpactCache, pinCheckpoint, KEEP_GENERATIONS } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const bin = process.platform === 'win32' ? null : resolveHostBinary();
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ckpt-'))); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const setup = () => { const root = mk(); fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b'); return { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] }; };
const gen = (st) => JSON.parse(fs.readFileSync(path.join(st, 'cache/checkpoint-p.json'), 'utf8')).graphRevision;

describe('impact checkpoint protocol (JS twin)', () => {
  it('generation increments by exactly one per commit and reports commit=committed', () => {
    const q = setup(); expect(computeImpact(q).commit).toBe('committed'); expect(gen(q.stateDir)).toBe(1);
    fs.writeFileSync(path.join(q.root, 'b.js'), 'b2'); const r = computeImpact(q); expect(r.state.graphRevision).toBe(2);
  });
  it('a live owner lock blocks the commit (locked) and leaves the old pointer untouched', () => {
    const q = setup(); computeImpact(q);
    fs.writeFileSync(path.join(q.stateDir, 'cache/checkpoint-p.lock'), '{}');
    fs.writeFileSync(path.join(q.root, 'b.js'), 'b2');
    // lock is fresh, so acquisition times out after ~1s of retries
    const r = computeImpact(q); expect(r.commit).toBe('locked'); expect(gen(q.stateDir)).toBe(1);
  });
  it('a stale lock from a crashed owner is broken', () => {
    const q = setup(); computeImpact(q);
    const lp = path.join(q.stateDir, 'cache/checkpoint-p.lock'); fs.writeFileSync(lp, '{}'); const old = new Date(Date.now() - 60_000); fs.utimesSync(lp, old, old);
    expect(computeImpact(q).commit).toBe('committed');
  });
  it('GC keeps leased and recent-generation segments, removes the rest; recovery stays warm', () => {
    const q = setup(); computeImpact(q);
    const lease = pinCheckpoint(q.stateDir, 'p'); const pinned = JSON.parse(fs.readFileSync(lease, 'utf8')).segmentSha256;
    for (let i = 0; i < KEEP_GENERATIONS + 2; i++) { fs.writeFileSync(path.join(q.root, 'b.js'), `b${i}`); computeImpact(q); }
    gcImpactCache(q.stateDir, 0);
    const segs = fs.readdirSync(path.join(q.stateDir, 'cache/segments'));
    expect(segs).toContain(`${pinned}.json`); expect(segs.length).toBe(KEEP_GENERATIONS + 1);
    fs.unlinkSync(lease); gcImpactCache(q.stateDir, 0);
    expect(fs.readdirSync(path.join(q.stateDir, 'cache/segments')).length).toBe(KEEP_GENERATIONS);
    expect(computeImpact(q).cold).toBe(false);
  });
  it('GC grace protects a segment a writer just wrote but has not yet pointed to', () => {
    const q = setup(); computeImpact(q);
    const orphan = path.join(q.stateDir, 'cache/segments/inflight.json'); fs.writeFileSync(orphan, '{}');
    expect(gcImpactCache(q.stateDir)).toBe(0); expect(fs.existsSync(orphan)).toBe(true);
    expect(gcImpactCache(q.stateDir, 0)).toBe(1);
  });
  it('recovery never fabricates test evidence', () => {
    const q = setup(); computeImpact(q); fs.writeFileSync(path.join(q.stateDir, 'cache/checkpoint-p.json'), '{x');
    const r = computeImpact(q); expect(r.cold).toBe(true); expect(r.evidence).toEqual({ testResults: null, source: 'graph-state-only' }); expect(r.provenUnaffected).toEqual([]);
    expect(fs.readFileSync(path.join(q.stateDir, 'cache/segments', fs.readdirSync(path.join(q.stateDir, 'cache/segments'))[0]), 'utf8')).not.toMatch(/pass|fail/i);
  });
});

(bin ? describe : describe.skip)('impact checkpoint protocol (native, processes)', () => {
  const run = (q, extra = {}) => new Promise((res) => {
    const c = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }); let out = ''; c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => res(JSON.parse(out.trim().split('\n').pop()))); c.stdin.end(`${JSON.stringify({ v: 2, requestId: 'r', candidateId: 'c', projectId: 'p', op: 'impact', payload: { ...q, ...extra } })}\n`);
  });
  it('8 concurrent writers: generation advances only by committed writers, no torn state, losers report superseded/locked', async () => {
    const q = setup(); await run(q);
    const rs = await Promise.all(Array.from({ length: 8 }, () => run(q)));
    const commits = rs.map((r) => r.payload.commit);
    expect(commits.every((c) => ['committed', 'superseded', 'locked'].includes(c))).toBe(true);
    expect(commits.filter((c) => c === 'committed').length).toBeGreaterThanOrEqual(1);
    expect(gen(q.stateDir)).toBe(1 + commits.filter((c) => c === 'committed').length);
    expect(computeImpact(q).cold).toBe(false);
  });
  it('JS reader pin protects the segment from native GC', async () => {
    const q = setup(); await run(q); const lease = pinCheckpoint(q.stateDir, 'p'); const pinned = JSON.parse(fs.readFileSync(lease, 'utf8')).segmentSha256;
    for (let i = 0; i < KEEP_GENERATIONS + 2; i++) { fs.writeFileSync(path.join(q.root, 'b.js'), `n${i}`); await run(q, { gc: true }); }
    expect(fs.existsSync(path.join(q.stateDir, 'cache/segments', `${pinned}.json`))).toBe(true);
  });
});
