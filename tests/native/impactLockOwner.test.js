// @test-size medium
// Req 667: verify lock ownership before reclaiming. Dead same-host owner => immediate reclaim; everything else => age timeout.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { computeImpact, processStartToken, reclaimLock } from '../../template_project/.claude/ukit/index/lib/impact.mjs';

const tmps = [];
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const setup = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-lock-'))); tmps.push(root);
  fs.writeFileSync(path.join(root, 'a.js'), 'a'); fs.writeFileSync(path.join(root, 'b.js'), 'b');
  const q = { root, stateDir: path.join(root, '.state'), projectId: 'p', edges: [{ from: 'a.js', to: './b', kind: 'import' }], files: ['a.js', 'b.js'] };
  computeImpact(q); fs.writeFileSync(path.join(root, 'b.js'), 'b2'); return q;
};
const lockPath = (q) => path.join(q.stateDir, 'cache/checkpoint-p.lock');
const writeLock = (q, rec) => fs.writeFileSync(lockPath(q), JSON.stringify({ at: Date.now(), ...rec }));
const deadPid = () => { const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8', timeout: 30_000 }); return Number(r.stdout); };
const timed = (q) => { const t0 = Date.now(); const r = computeImpact(q); return { r, ms: Date.now() - t0 }; };

describe('owner-verified lock reclaim (JS twin)', () => {
  it('dead pid on this host is reclaimed in under 1 s', () => {
    const q = setup(); writeLock(q, { pid: deadPid(), host: os.hostname(), token: 'x' });
    const { r, ms } = timed(q); expect(r.commit).toBe('committed'); expect(ms).toBeLessThan(1000);
  });
  it('live owner (matching pid and token) is not stolen: commit is locked', () => {
    const q = setup(); writeLock(q, { pid: process.pid, host: os.hostname(), token: processStartToken(process.pid) });
    expect(computeImpact(q).commit).toBe('locked'); expect(fs.existsSync(lockPath(q))).toBe(true);
  });
  it('live pid with no token or another host is not stolen (timeout fallback)', () => {
    for (const rec of [{ pid: process.pid, host: os.hostname() }, { pid: deadPid(), host: 'some-other-host', token: 'x' }, { pid: 1 }]) {
      const q = setup(); writeLock(q, rec); expect(computeImpact(q).commit).toBe('locked');
    }
  });
  it.skipIf(process.platform === 'win32')('pid reuse: live pid whose start token differs from the recorded one is reclaimed immediately', () => {
    expect(processStartToken(process.pid)).toBeTruthy();
    const q = setup(); writeLock(q, { pid: process.pid, host: os.hostname(), token: 'token-of-a-previous-process' });
    const { r, ms } = timed(q); expect(r.commit).toBe('committed'); expect(ms).toBeLessThan(1000);
  });
  it('the lock this implementation writes records pid, host and token', () => {
    const q = setup(); let seen = null; const orig = fs.unlinkSync;
    fs.unlinkSync = (p, ...a) => { if (String(p) === lockPath(q)) seen = JSON.parse(fs.readFileSync(p, 'utf8')); return orig(p, ...a); };
    try { computeImpact(q); } finally { fs.unlinkSync = orig; }
    expect(seen).toMatchObject({ pid: process.pid, host: os.hostname() }); if (process.platform !== 'win32') expect(seen.token).toBeTruthy();
  });
  it.skipIf(process.platform === 'win32')('start token is independent of the caller locale and TZ (cross-engine agreement)', () => {
    const base = processStartToken(process.pid);
    const save = { TZ: process.env.TZ, LC_ALL: process.env.LC_ALL };
    try {
      process.env.TZ = 'Asia/Ho_Chi_Minh'; process.env.LC_ALL = 'de_DE.UTF-8';
      expect(processStartToken(process.pid)).toBe(base);
    } finally {
      for (const [k, v] of Object.entries(save)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  });
});

describe('atomic lock reclaim: two reclaimers (JS twin)', () => {
  const tombs = (q) => fs.readdirSync(path.dirname(lockPath(q))).filter((n) => n.includes('.reclaim.'));
  it('a reclaimer that judged a dead owner but lost the race does not delete the winner\'s live lock', () => {
    const q = setup(); const lp = lockPath(q);
    writeLock(q, { pid: deadPid(), host: os.hostname(), token: 'x' });
    const live = JSON.stringify({ pid: process.pid, host: os.hostname(), token: processStartToken(process.pid), at: Date.now(), who: 'B' });
    let bWon = false;
    // A paused between "owner is dead" and the rename; B reclaims and acquires in that window.
    const aResult = reclaimLock(lp, { beforeRename: () => { bWon = reclaimLock(lp); const fd = fs.openSync(lp, 'wx'); fs.writeSync(fd, live); fs.closeSync(fd); } });
    expect(bWon).toBe(true);
    expect(aResult).toBe(false);                       // A's reclaim failed
    expect(fs.readFileSync(lp, 'utf8')).toBe(live);    // B still holds the lock
    expect(() => fs.closeSync(fs.openSync(lp, 'wx'))).toThrow(); // A cannot acquire over B
    expect(tombs(q)).toEqual([]);                      // lock was handed back, no tombstone left
  });
  it('exactly one of two reclaimers of the same dead lock succeeds', () => {
    const q = setup(); const lp = lockPath(q);
    writeLock(q, { pid: deadPid(), host: os.hostname(), token: 'x' });
    let inner = null;
    const outer = reclaimLock(lp, { beforeRename: () => { inner = reclaimLock(lp); } });
    expect([inner, outer].filter(Boolean)).toHaveLength(1);
    expect(fs.existsSync(lp)).toBe(false); expect(tombs(q)).toEqual([]);
  });
  it('live owner lock is never touched by reclaim', () => {
    const q = setup(); writeLock(q, { pid: process.pid, host: os.hostname(), token: processStartToken(process.pid) });
    expect(reclaimLock(lockPath(q))).toBe(false); expect(fs.existsSync(lockPath(q))).toBe(true); expect(tombs(q)).toEqual([]);
  });
});
