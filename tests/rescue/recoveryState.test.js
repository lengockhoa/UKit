// WP-R2 state machine + lease + breaker. Advisor Phase 13 case numbers in titles.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transition, readState, recordFailure, breakerStatus, stateFile, TRANSITIONS, RING_SIZE } from '../../template_project/.claude/ukit/runtime/rescue/recovery-state.mjs';
import * as lease from '../../template_project/.claude/ukit/runtime/rescue/lease.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const T = (o) => transition({ root, ...o });

describe('state machine', () => {
  it('applies an allowed transition atomically and rejects invalid ones', async () => {
    expect((await T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'e1' })).ok).toBe(true);
    expect((await readState({ root })).state).toBe('PRESSURE');
    const bad = await T({ from: 'PRESSURE', to: 'ROLLED_OVER', eventId: 'e2' });
    expect(bad).toMatchObject({ ok: false, code: 'INVALID_TRANSITION' });
    expect(fs.readdirSync(path.dirname(stateFile(root))).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('out-of-order event: stale from -> CONFLICT, state unchanged', async () => {
    await T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'e1' });
    const r = await T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'e2' });
    expect(r).toMatchObject({ ok: false, code: 'CONFLICT', current: 'PRESSURE' });
    expect((await readState({ root })).state).toBe('PRESSURE');
  });
  it('duplicate hook event is idempotent (no second write)', async () => {
    await T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'dup' });
    const v = (await readState({ root })).version;
    const r = await T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'dup' });
    expect(r).toMatchObject({ ok: true, duplicate: true, applied: false });
    expect((await readState({ root })).version).toBe(v);
  });
  it('case 15: 10 parallel transitions with the same eventId write exactly once', async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => T({ from: 'HEALTHY', to: 'PRESSURE', eventId: 'same' })));
    expect(rs.filter((r) => r.applied).length).toBe(1);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect((await readState({ root })).version).toBe(1);
  });
  it('case 15: concurrent distinct events from one state: exactly one wins', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => T({ from: 'HEALTHY', to: 'PRESSURE', eventId: `d${i}` })));
    expect(rs.filter((r) => r.ok).length).toBe(1);
    expect(rs.filter((r) => r.code === 'CONFLICT').length).toBe(5);
  });
  it('case 16: multiple projects fail at once without cross-talk', async () => {
    const roots = Array.from({ length: 4 }, () => fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-p-')));
    try {
      await Promise.all(roots.map((r) => transition({ root: r, from: 'HEALTHY', to: 'PRESSURE', eventId: 'x' })));
      for (const r of roots) expect((await readState({ root: r })).version).toBe(1);
    } finally { roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })); }
  });
  it('dedupe ring is bounded to 64', async () => {
    let from = 'HEALTHY';
    for (let i = 0; i < RING_SIZE + 6; i += 1) {
      const to = from === 'HEALTHY' ? 'PRESSURE' : 'HEALTHY';
      await T({ from, to, eventId: `r${i}` }); from = to;
    }
    expect((await readState({ root })).ring).toHaveLength(RING_SIZE);
  });
  it('case 23: ten consecutive compaction cycles stay consistent', async () => {
    for (let i = 0; i < 10; i += 1) {
      for (const [f, t] of [['HEALTHY', 'PRESSURE'], ['PRESSURE', 'CHECKPOINTED'], ['CHECKPOINTED', 'COMPACTING'], ['COMPACTING', 'HEALTHY']]) {
        expect((await T({ from: f, to: t, eventId: `c${i}${f}` })).ok).toBe(true);
      }
    }
    expect((await readState({ root })).state).toBe('HEALTHY');
  });
  it('case 24: multiple rollovers in one mission, epoch monotonic, stale epoch rejected', async () => {
    const full = ['PRESSURE', 'CHECKPOINTED', 'COMPACTING', 'COMPACT_FAILED', 'RECOVERING', 'RECONSTRUCTED', 'ROLLOVER_PENDING', 'ROLLED_OVER', 'RESTORED', 'HEALTHY'];
    let from = 'HEALTHY';
    for (let round = 1; round <= 3; round += 1) {
      for (const to of full) {
        const r = await T({ missionId: 'm1', from, to, eventId: `m${round}${to}`, epoch: round });
        expect(r.ok, `${from}->${to}`).toBe(true); from = to;
      }
    }
    expect((await readState({ root, missionId: 'm1' })).epoch).toBe(3);
    const stale = await T({ missionId: 'm1', from: 'HEALTHY', to: 'PRESSURE', eventId: 'old', epoch: 1 });
    expect(stale).toMatchObject({ ok: false, code: 'STALE_EPOCH' });
  });
  it('case 25: user cancel during recovery -> PAUSED_OWNER_STOP terminal', async () => {
    for (const [f, t] of [['HEALTHY', 'COMPACT_FAILED'], ['COMPACT_FAILED', 'RECOVERING'], ['RECOVERING', 'PAUSED_OWNER_STOP']]) {
      expect((await T({ from: f, to: t, eventId: `u${t}` })).ok).toBe(true);
    }
    expect(TRANSITIONS.PAUSED_OWNER_STOP).toEqual([]);
    expect((await T({ from: 'PAUSED_OWNER_STOP', to: 'HEALTHY', eventId: 'z' })).code).toBe('INVALID_TRANSITION');
  });
  it('case 26: BLOCKED is terminal and never leaves (no authorization reset)', async () => {
    await T({ from: 'HEALTHY', to: 'BLOCKED', eventId: 'b' });
    expect(TRANSITIONS.BLOCKED).toEqual([]);
    expect((await T({ from: 'BLOCKED', to: 'RECOVERING', eventId: 'b2' })).ok).toBe(false);
    expect((await readState({ root })).state).toBe('BLOCKED');
  });
});

describe('circuit breaker', () => {
  it('case 4: at most 2 recovery attempts per fingerprint', async () => {
    const fp = 'fp1';
    await T({ from: 'HEALTHY', to: 'COMPACT_FAILED', eventId: 'a0' });
    for (let i = 1; i <= 2; i += 1) {
      expect((await T({ from: 'COMPACT_FAILED', to: 'RECOVERING', eventId: `a${i}`, fingerprint: fp })).ok).toBe(true);
      await T({ from: 'RECOVERING', to: 'COMPACT_FAILED', eventId: `f${i}` });
    }
    const third = await T({ from: 'COMPACT_FAILED', to: 'RECOVERING', eventId: 'a3', fingerprint: fp });
    expect(third).toMatchObject({ ok: false, code: 'BREAKER_OPEN' });
  });
  it('case 3: 3 same-fingerprint failures in 15 min open the breaker for 15 min, then close', async () => {
    const now = 1_000_000;
    for (let i = 0; i < 3; i += 1) await recordFailure({ root, fingerprint: 'fp', eventId: `x${i}`, now: now + i * 1000 });
    const st = await readState({ root });
    expect(breakerStatus(st, 'fp', now + 5000).open).toBe(true);
    expect(breakerStatus(st, 'fp', now + 2000 + 15 * 60 * 1000 + 1).open).toBe(false);
  });
  it('failures spread beyond 15 min do not open it', async () => {
    const now = 1_000_000;
    for (let i = 0; i < 3; i += 1) await recordFailure({ root, fingerprint: 'fp', eventId: `y${i}`, now: now + i * 16 * 60 * 1000 });
    expect(breakerStatus(await readState({ root }), 'fp', now + 33 * 60 * 1000).open).toBe(false);
  });
  it('duplicate failure event is not double counted', async () => {
    for (let i = 0; i < 5; i += 1) await recordFailure({ root, fingerprint: 'fp', eventId: 'same', now: 5 });
    expect((await readState({ root })).breaker.fp.failures).toHaveLength(1);
  });
});

describe('lease fencing', () => {
  it('acquire/renew/release with epoch; second holder rejected while live', async () => {
    expect(await lease.acquire({ root, holderSessionId: 's1', now: 1000 })).toMatchObject({ ok: true, epoch: 1 });
    expect(await lease.acquire({ root, holderSessionId: 's2', now: 2000 })).toMatchObject({ ok: false, code: 'HELD' });
    expect((await lease.renew({ root, holderSessionId: 's1', epoch: 1, now: 3000 })).ok).toBe(true);
    expect((await lease.release({ root, holderSessionId: 's1', epoch: 1, now: 4000 })).ok).toBe(true);
  });
  it('expires after 10 minutes; takeover bumps epoch; older epoch writer rejected', async () => {
    await lease.acquire({ root, holderSessionId: 's1', now: 0 });
    const b = await lease.acquire({ root, holderSessionId: 's2', now: 10 * 60 * 1000 + 1 });
    expect(b).toMatchObject({ ok: true, epoch: 2 });
    expect(await lease.renew({ root, holderSessionId: 's1', epoch: 1, now: 10 * 60 * 1000 + 2 })).toMatchObject({ ok: false, code: 'STALE_EPOCH' });
    expect(await lease.release({ root, holderSessionId: 's1', epoch: 1 })).toMatchObject({ ok: false });
    expect(await lease.isCurrentEpoch(root, 1)).toBe(false);
  });
  it('case 15: concurrent rollover acquires -> exactly one winner', async () => {
    const rs = await Promise.all(['a', 'b', 'c', 'd'].map((h) => lease.acquire({ root, holderSessionId: h })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
  });
});
