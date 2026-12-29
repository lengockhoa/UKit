import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { appendEvent, ensureMission, missionDir, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function mission() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-lock-wait-'));
  roots.push(root);
  return { root, missionId: ensureMission({ projectRoot: root }).missionId };
}

function holdLock(root, missionId) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let entered;
  const inside = new Promise((resolve) => { entered = resolve; });
  const done = withMissionLock(root, missionId, () => { entered(); return held; });
  return { inside, release: async () => { release(); await done; } };
}

describe('one full wait per held mission lock', () => {
  it('spools the next event without waiting again, and writes once the lock is free', async () => {
    const { root, missionId } = mission();
    const lock = holdLock(root, missionId);
    await lock.inside;
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'a' })).spooled).toBe(true);
    // the holder lets go a little later: a second full wait would get the lock, a single try does not
    const freed = new Promise((resolve) => { setTimeout(() => resolve(lock.release()), 200); });
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'b' })).spooled).toBe(true);
    await freed;
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'c' })).ok).toBe(true);
  });

  it('takes over the lock of a holder that died, without waiting for the full stale age', async () => {
    const { root, missionId } = mission();
    const lock = holdLock(root, missionId);
    await lock.inside;
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'a' })).spooled).toBe(true);
    await lock.release();
    const dir = path.join(missionDir(root, missionId), 'mission.lock');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner'), JSON.stringify({ pid: spawnSync(process.execPath, ['-e', '']).pid, token: 'dead', ts: 0 }));
    const past = new Date(Date.now() - 2000);
    fs.utimesSync(dir, past, past);
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'b' })).ok).toBe(true);
  });

  it('gives a caller with its own deadline that deadline', async () => {
    const { root, missionId } = mission();
    const lock = holdLock(root, missionId);
    await lock.inside;
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'a' })).spooled).toBe(true);
    const freed = new Promise((resolve) => { setTimeout(() => resolve(lock.release()), 50); });
    expect((await appendEvent(root, missionId, { kind: 'k', dedupeKey: 'b' }, { deadlineMs: 10_000 })).ok).toBe(true);
    await freed;
  });
});
