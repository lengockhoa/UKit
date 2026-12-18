import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ensureMission, appendJsonlSync, readJsonl, appendEvent, readEvents, missionDir, withMissionLock, SPOOL_CAP, drainSpool,
} from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-store-')); roots.push(d); return d; };
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

describe('mission store', () => {
  it('ensureMission is stable across calls', () => {
    const root = tmp();
    const a = ensureMission({ projectRoot: root, sessionKey: 's1' });
    const b = ensureMission({ projectRoot: root, sessionKey: 's2' });
    expect(a.created).toBe(true);
    expect(b.missionId).toBe(a.missionId);
    expect(b.created).toBe(false);
  });

  it('rotates segments and never loses the earliest line', () => {
    const root = tmp();
    const base = path.join(root, 'j');
    for (let i = 0; i < 40; i += 1) appendJsonlSync(base, { i }, { maxBytes: 64 });
    const files = fs.readdirSync(root).filter((f) => f.endsWith('.jsonl'));
    expect(files.length).toBeGreaterThanOrEqual(5);
    const rows = readJsonl(base);
    expect(rows).toHaveLength(40);
    expect(rows[0]).toEqual({ i: 0 });
    expect(rows[39]).toEqual({ i: 39 });
  });

  it('recovers from a torn last line', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    await appendEvent(root, missionId, { kind: 'x', dedupeKey: 'a' });
    const live = path.join(missionDir(root, missionId), 'events.jsonl');
    fs.appendFileSync(live, '{"v":1,"seq":99,"id":"torn","ki');
    expect(readEvents(root, missionId)).toHaveLength(1);
    const r = await appendEvent(root, missionId, { kind: 'x', dedupeKey: 'b' });
    expect(r.ok).toBe(true);
    const ev = readEvents(root, missionId);
    expect(ev.map((e) => e.seq)).toEqual([1, 2]);
    expect(fs.readFileSync(live, 'utf8').endsWith('\n')).toBe(true);
  });

  it('duplicate events are idempotent and seq is monotonic', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    const r1 = await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'same' });
    const r2 = await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'same' });
    expect(r1.duplicate).toBe(false);
    expect(r2.duplicate).toBe(true);
    const all = await Promise.all([1, 2, 3, 4, 5].map((n) => appendEvent(root, missionId, { kind: 'k', dedupeKey: `n${n}` }, { deadlineMs: 10_000 })));
    // Generous deadline: under host contention the 600 ms default can expire and fail open (spooled); this test checks ordering, not the deadline.
    expect(all.every((r) => r.ok)).toBe(true);
    expect(readEvents(root, missionId).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('spool is bounded when the lock stays busy', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    let release;
    const held = new Promise((r) => { release = r; });
    const holder = withMissionLock(root, missionId, () => held);
    await new Promise((r) => setTimeout(r, 50));
    for (let i = 0; i < SPOOL_CAP + 20; i += 1) {
      const r = await appendEvent(root, missionId, { kind: 'k', dedupeKey: `s${i}` }, { deadlineMs: 0 });
      expect(r.ok).toBe(false);
      expect(r.spooled).toBe(true);
    }
    release();
    await holder;
    const lines = fs.readFileSync(path.join(missionDir(root, missionId), 'pending.jsonl'), 'utf8').split('\n').filter(Boolean);
    expect(lines.length).toBe(SPOOL_CAP);
    expect(JSON.parse(lines[0]).dedupeKey).toBe('s20');
  }, 30000);
  it('drain keeps the spooled time, claims the file atomically and applies a leftover claim', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    const dir = missionDir(root, missionId);
    let release;
    const held = new Promise((r) => { release = r; });
    const holder = withMissionLock(root, missionId, () => held);
    await new Promise((r) => setTimeout(r, 50));
    const before = Date.now();
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'late' }, { deadlineMs: 0 })).spooled).toBe(true);
    release();
    await holder;
    // a claim left by a crashed drain is still applied
    fs.writeFileSync(path.join(dir, 'pending.draining-1-1.jsonl'), `${JSON.stringify({ kind: 'k', dedupeKey: 'orphan' })}\n`);
    expect(await drainSpool(root, missionId)).toBe(2);
    const ev = readEvents(root, missionId).filter((e) => e.kind === 'k');
    expect(ev).toHaveLength(2);
    const late = ev.find((e) => e.spooledAt != null);
    expect(late.spooledAt).toBeGreaterThanOrEqual(before);
    expect(late.spooledAt).toBeLessThanOrEqual(late.ts);
    expect(fs.readdirSync(dir).filter((n) => n.startsWith('pending'))).toEqual([]);
    expect(await drainSpool(root, missionId)).toBe(0);
  }, 30000);
  it('drain removes a stale spool temp file but keeps a fresh one', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root });
    const dir = missionDir(root, missionId);
    const stale = path.join(dir, 'pending.jsonl.1.1.tmp');
    const fresh = path.join(dir, 'pending.jsonl.2.2.tmp');
    fs.writeFileSync(stale, 'x\n'); fs.writeFileSync(fresh, 'y\n');
    const old = (Date.now() - 120_000) / 1000;
    fs.utimesSync(stale, old, old);
    fs.writeFileSync(path.join(dir, 'pending.jsonl'), `${JSON.stringify({ kind: 'k', dedupeKey: 'a' })}\n`);
    expect(await drainSpool(root, missionId)).toBe(1);
    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
  });
});
