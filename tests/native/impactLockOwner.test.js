// @test-size medium
// Req 667: verify lock ownership before reclaiming. Dead same-host owner => immediate reclaim; everything else => age timeout.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { computeImpact, processStartToken, reclaimLock, releaseLock, sweepTombstones, tombPath } from '../../template_project/.claude/ukit/index/lib/impact.mjs';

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
    // release renames the lock to a tombstone (compare-before-delete), so capture the record at rename time
    const q = setup(); let seen = null; const orig = fs.renameSync;
    fs.renameSync = (p, ...a) => { if (String(p) === lockPath(q)) seen = JSON.parse(fs.readFileSync(p, 'utf8')); return orig(p, ...a); };
    try { computeImpact(q); } finally { fs.renameSync = orig; }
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

describe('tombstone cleanup and owner release (JS twin of impact.rs)', () => {
  const tombs = (q) => fs.readdirSync(path.dirname(lockPath(q))).filter((n) => n.includes('.reclaim.'));
  const age = (p, ms) => { const t = new Date(Date.now() - ms); fs.utimesSync(p, t, t); };
  it('a lost reclaim never leaks a tombstone, even when the lock path was taken before the hand-back', () => {
    const q = setup(); const lp = lockPath(q);
    writeLock(q, { pid: deadPid(), host: os.hostname(), token: 'x' });
    const other = JSON.stringify({ pid: deadPid(), host: os.hostname(), token: 'y', at: Date.now(), who: 'C' });
    const live = JSON.stringify({ pid: process.pid, host: os.hostname(), token: processStartToken(process.pid), at: Date.now(), who: 'B' });
    const orig = fs.linkSync;
    // C's record replaces the judged one before A renames; B creates the lock right before A links it back.
    fs.linkSync = (a, b) => { if (String(b) === lp) fs.writeFileSync(lp, live, { flag: 'wx' }); return orig(a, b); };
    let r;
    try { r = reclaimLock(lp, { beforeRename: () => fs.writeFileSync(lp, other) }); } finally { fs.linkSync = orig; }
    expect(r).toBe(false);
    expect(fs.readFileSync(lp, 'utf8')).toBe(live);
    expect(tombs(q)).toEqual([]);
  });
  it('the old owner\'s release does not delete a newer owner\'s lock', () => {
    const q = setup(); const lp = lockPath(q);
    const mine = JSON.stringify({ pid: process.pid, host: os.hostname(), at: Date.now(), who: 'old' });
    const newer = JSON.stringify({ pid: process.pid, host: os.hostname(), at: Date.now(), who: 'newer' });
    fs.writeFileSync(lp, newer); // ours was reclaimed and re-acquired by a newer owner
    expect(releaseLock(lp, mine)).toBe(false);
    expect(fs.readFileSync(lp, 'utf8')).toBe(newer); expect(tombs(q)).toEqual([]);
    expect(releaseLock(lp, newer)).toBe(true);
    expect(fs.existsSync(lp)).toBe(false); expect(tombs(q)).toEqual([]);
  });
  it('acquire sweeps only this lock\'s tombstones older than the staleness window', () => {
    const q = setup(); const lp = lockPath(q); const d = path.dirname(lp);
    const old = `${lp}.reclaim.1.dead`; const young = `${lp}.reclaim.2.young`; const unrelated = path.join(d, 'checkpoint-q.lock.reclaim.1.old');
    for (const p of [old, young, unrelated]) fs.writeFileSync(p, '{}');
    age(old, 15_000); age(unrelated, 15_000);
    expect(computeImpact(q).commit).toBe('committed');
    expect(fs.existsSync(old)).toBe(false); expect(fs.existsSync(young)).toBe(true); expect(fs.existsSync(unrelated)).toBe(true);
    expect(sweepTombstones(lp, 0)).toBe(1); expect(fs.existsSync(young)).toBe(false);
  });
  it('named tombstones age by the creation time in their name, not the mtime inherited through rename', () => {
    const q = setup(); const lp = lockPath(q);
    const fresh = tombPath(lp); const old = `${lp}.reclaim.7.${Date.now() - 15_000}.bb`;
    const future = `${lp}.reclaim.7.${Date.now() + 100_000}.cc`;
    for (const p of [fresh, old, future]) fs.writeFileSync(p, '{}');
    age(fresh, 15_000); // a just-renamed stale lock keeps its old mtime
    age(future, 15_000); // far-future name (corrupt / foreign clock) falls back to mtime
    expect(sweepTombstones(lp)).toBe(2);
    expect(fs.existsSync(fresh)).toBe(true); expect(fs.existsSync(old)).toBe(false); expect(fs.existsSync(future)).toBe(false);
  });
  it('end to end: a stale lock reclaim survives a concurrent sweep while it reads its fresh tombstone', () => {
    const q = setup(); const lp = lockPath(q);
    fs.writeFileSync(lp, JSON.stringify({ pid: 1, at: 0 })); age(lp, 15_000); // stale by age, mtime kept through rename
    const orig = fs.readFileSync; let swept = null;
    fs.readFileSync = (p, ...a) => { if (swept === null && String(p).includes('.reclaim.')) swept = sweepTombstones(lp); return orig(p, ...a); };
    let r; try { r = reclaimLock(lp); } finally { fs.readFileSync = orig; }
    expect(swept).toBe(0); expect(r).toBe(true); expect(tombs(q)).toEqual([]);
  });
  it('release of a lock that is not ours leaves it untouched (no rename)', () => {
    const q = setup(); const lp = lockPath(q);
    const newer = JSON.stringify({ who: 'newer' }); fs.writeFileSync(lp, newer);
    const ino = fs.statSync(lp).ino; const orig = fs.renameSync; let renamed = 0;
    fs.renameSync = (...a) => { renamed++; return orig(...a); };
    try { expect(releaseLock(lp, JSON.stringify({ who: 'old' }))).toBe(false); } finally { fs.renameSync = orig; }
    expect(renamed).toBe(0); expect(fs.readFileSync(lp, 'utf8')).toBe(newer); expect(fs.statSync(lp).ino).toBe(ino); expect(tombs(q)).toEqual([]);
  });
});
