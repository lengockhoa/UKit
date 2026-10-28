import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { alreadyCoordinatedThisStop, publishStopDecision, stopCoordinationInput } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-admission-'));
  const statePath = path.join(root, '.ukit/storage/cache/stop-coordinator/state.json');
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  return { root, statePath, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

describe('Stop evaluator claim admission', () => {
  it('does not evict an in-flight owner when all 64 claim slots are live', async () => {
    const f = fixture();
    try {
      const now = Date.now();
      const stopClaims = Object.fromEntries(Array.from({ length: 64 }, (_, index) => {
        const key = `live-${index}`;
        return [key, { key, ts: now, token: key, pid: process.pid }];
      }));
      fs.writeFileSync(f.statePath, JSON.stringify({ stopClaims, handoff: { count: 7 } }));
      const denied = await alreadyCoordinatedThisStop({ projectRoot: f.root, sessionKey: 'overflow', now,
        dedupeWindowMs: 2000, lockBudgetMs: 100, replayOnlyBlocked: true, claimToken: 'overflow' });
      expect(denied).toBe(true);
      const state = JSON.parse(fs.readFileSync(f.statePath, 'utf8'));
      expect(state.stopClaims).toEqual(stopClaims);
      expect(state.handoff).toEqual({ count: 7 });
      // Completing one genuine owner frees a reusable slot; capacity is not a permanent lockout.
      await publishStopDecision({ projectRoot: f.root, key: 'live-0', claimToken: 'live-0',
        decision: { decision: null }, now, lockBudgetMs: 100 });
      expect(await alreadyCoordinatedThisStop({ projectRoot: f.root, sessionKey: 'overflow', now,
        dedupeWindowMs: 2000, lockBudgetMs: 100, replayOnlyBlocked: true, claimToken: 'overflow' })).toBe(false);
      const admitted = JSON.parse(fs.readFileSync(f.statePath, 'utf8'));
      expect(admitted.stopClaims.overflow.token).toBe('overflow');
      expect(Object.keys(admitted.stopClaims)).toHaveLength(64);
    } finally { f.cleanup(); }
  });

  it.each(['oversize', 'nested'])('unknown %s task inventories disable cached-decision reuse', async (kind) => {
    const f = fixture();
    try {
      const tasks = path.join(f.root, 'docs/AI_HANDOFF/tasks');
      fs.mkdirSync(tasks, { recursive: true });
      if (kind === 'nested') fs.mkdirSync(path.join(tasks, 'nested'));
      else for (let index = 0; index < 513; index += 1) fs.writeFileSync(path.join(tasks, `${index}.md`), 'pending');
      const input = () => stopCoordinationInput({ projectRoot: f.root, payload: { session_id: 'inventory' } });
      expect((await input()).key).not.toBe((await input()).key);
    } finally { f.cleanup(); }
  });

  it('unavailable storage is not mistaken for a competing evaluator', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-no-storage-'));
    try {
      fs.writeFileSync(path.join(root, '.ukit'), 'not a directory');
      expect(await alreadyCoordinatedThisStop({ projectRoot: root, sessionKey: 'unavailable', now: Date.now(),
        dedupeWindowMs: 2000, lockBudgetMs: 0, replayOnlyBlocked: true })).toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('does not admit a decision-aware evaluator without acquiring the claim lock', async () => {
    const f = fixture();
    try {
      fs.mkdirSync(`${f.statePath}.lock`);
      fs.writeFileSync(path.join(`${f.statePath}.lock`, 'owner'), JSON.stringify({ pid: process.pid, token: 'held', ts: Date.now() }));
      const options = { projectRoot: f.root, sessionKey: 'contended', now: Date.now(), dedupeWindowMs: 2000, lockBudgetMs: 0 };
      expect(await alreadyCoordinatedThisStop({ ...options, replayOnlyBlocked: true })).toBe(true);
      // Legacy window-only callers retain their documented fail-open behavior.
      expect(await alreadyCoordinatedThisStop(options)).toBe(false);
      expect(fs.existsSync(f.statePath)).toBe(false);
    } finally { f.cleanup(); }
  });

  describe('claim owner identity (PID reuse)', () => {
    const live = (child) => new Promise((resolve) => { child.once('spawn', resolve); });
    const options = (f, now) => ({ projectRoot: f.root, sessionKey: 'reuse', now, dedupeWindowMs: 2000, lockBudgetMs: 1000, replayOnlyBlocked: true });

    it('a live PID that started after the claim was written is a reused PID, not the owner', async () => {
      const f = fixture();
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
      try {
        await live(child);
        const now = Date.now();
        // The claim predates the process by 20s: a process that did not exist when the claim was written cannot own it.
        fs.writeFileSync(f.statePath, JSON.stringify({ stopClaims: { reuse: { key: 'reuse', ts: now - 20_000, token: 'dead-owner', pid: child.pid } } }));
        expect(await alreadyCoordinatedThisStop({ ...options(f, now), claimToken: 'new-owner' })).toBe(false);
        expect(JSON.parse(fs.readFileSync(f.statePath, 'utf8')).stopClaims.reuse.token).toBe('new-owner');
      } finally { child.kill('SIGKILL'); f.cleanup(); }
    });

    it('a live PID that was already running when the claim was written still owns it', async () => {
      const f = fixture();
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
      try {
        await live(child);
        const now = Date.now();
        fs.writeFileSync(f.statePath, JSON.stringify({ stopClaims: { reuse: { key: 'reuse', ts: now - 1000, token: 'live-owner', pid: child.pid } } }));
        expect(await alreadyCoordinatedThisStop({ ...options(f, now), claimToken: 'rival' })).toBe(true);
        expect(JSON.parse(fs.readFileSync(f.statePath, 'utf8')).stopClaims.reuse.token).toBe('live-owner');
      } finally { child.kill('SIGKILL'); f.cleanup(); }
    });

    it('a claim older than the 30s expiry never blocks, even for a live PID', async () => {
      const f = fixture();
      try {
        const now = Date.now();
        fs.writeFileSync(f.statePath, JSON.stringify({ stopClaims: { reuse: { key: 'reuse', ts: now - 31_000, token: 'old', pid: process.pid } } }));
        expect(await alreadyCoordinatedThisStop({ ...options(f, now), claimToken: 'fresh' })).toBe(false);
      } finally { f.cleanup(); }
    });
  });
});
