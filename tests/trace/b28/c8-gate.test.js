// @test-size medium
// b28 lane C: the repository release verifier's stored-data gates — the candidate fingerprint (earlier
// evidence vs the current bytes), the freeze marker gate, the core work queue pass markers, and the
// concurrency lock a second verifier run must honor. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

let candidateState; let freeze; let corePlan;
const gitRoot = (dir) => { execFileSync('git', ['init', '-q'], { cwd: dir }); return dir; };
const gitCommitAll = (dir, msg) => {
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.email=b28@test', '-c', 'user.name=b28', 'commit', '-qm', msg], { cwd: dir });
};

beforeAll(async () => {
  candidateState = await import(pathToFileURL(path.join(REPO, 'scripts', 'release', 'candidate-state.mjs')).href);
  freeze = await import(pathToFileURL(path.join(REPO, 'scripts', 'release', 'freeze.mjs')).href);
  corePlan = await import(pathToFileURL(path.join(REPO, 'scripts', 'release', 'core-plan.mjs')).href);
});
afterAll(() => { cleanTmp(); });

describe('b28 lane C: release verifier and platform gates recheck stored data against current behavior', () => {
  it('[V5-10:178] stored candidate evidence is rechecked against the current bytes: drift is detected and runtime receipts are excluded', () => {
    const root = gitRoot(mkTmp('ukit-b28-c8-fp-'));
    fs.writeFileSync(path.join(root, 'managed.txt'), 'release bytes v1\n');
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'runtime.json'), '{}\n');
    fs.mkdirSync(path.join(root, 'docs', 'memory', 'topics'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs', 'memory', 'topics', 'hook-note.md'), 'hook derived\n');
    gitCommitAll(root, 'c8 candidate');
    const fp1 = candidateState.candidateFingerprint(root);
    // a managed byte changes: the stored fingerprint no longer applies to the current candidate
    fs.writeFileSync(path.join(root, 'managed.txt'), 'release bytes v2\n');
    expect(candidateState.candidateFingerprint(root)).not.toBe(fp1);
    fs.writeFileSync(path.join(root, 'managed.txt'), 'release bytes v1\n'); // restored: same candidate again
    expect(candidateState.candidateFingerprint(root)).toBe(fp1);
    // a new tracked-class byte (untracked, not excluded) is also drift
    fs.writeFileSync(path.join(root, 'new.txt'), 'untracked\n');
    expect(candidateState.candidateFingerprint(root)).not.toBe(fp1);
    fs.unlinkSync(path.join(root, 'new.txt'));
    // runtime receipts (.ukit/storage, hook topic notes) are outputs of verification, not candidate inputs
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'cache', 'runtime.json'), '{"rewritten":"mid-gate"}\n');
    fs.writeFileSync(path.join(root, 'docs', 'memory', 'topics', 'hook-note.md'), 'hook derived v2\n');
    expect(candidateState.candidateFingerprint(root)).toBe(fp1);
  }, 60000);

  it('[V5-10:178] the freeze platform gate honors a live verifier marker and ignores stale or expired ones', () => {
    const root = mkTmp('ukit-b28-c8-freeze-');
    expect(freeze.activeFreeze(root)).toBeNull(); // no stored marker: generators run freely
    const thaw = freeze.engageFreeze(root, { candidate: 'c8' });
    const live = freeze.activeFreeze(root);
    expect(live).not.toBeNull(); // a live verifier owns the candidate: generators must defer
    expect(live.candidate).toBe('c8');
    thaw();
    expect(freeze.activeFreeze(root)).toBeNull(); // thawed: the gate releases ownership
    // a stale marker from an earlier (dead) owner does not block the current run
    const staleDir = path.join(root, '.ukit', 'storage');
    fs.writeFileSync(path.join(staleDir, 'release-freeze.json'), `${JSON.stringify({ pid: 2147483000, startedAt: new Date().toISOString() })}\n`);
    expect(freeze.activeFreeze(root)).toBeNull();
    // an expired TTL marker does not block either
    fs.writeFileSync(path.join(staleDir, 'release-freeze.json'), `${JSON.stringify({ pid: process.pid, startedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString() })}\n`);
    expect(freeze.activeFreeze(root)).toBeNull();
  }, 60000);

  it('[V5-10:178] the core work queue pass markers gate: unrun chunks can never become a PASS', () => {
    const dir = mkTmp('ukit-b28-c8-queue-');
    fs.mkdirSync(dir, { recursive: true });
    expect(corePlan.undoneChunks(dir)).toBeNull(); // queue never published: the verifier refuses PASS
    const chunks = [['tests/a.test.js'], ['tests/b.test.js', 'tests/c.test.js'], ['tests/d.test.js']];
    corePlan.publishQueue(dir, chunks);
    expect(corePlan.undoneChunks(dir)).toEqual([0, 1, 2]); // no lane has claimed/completed anything
    fs.mkdirSync(path.join(dir, 'done-0'));
    expect(corePlan.undoneChunks(dir)).toEqual([1, 2]); // only a real done marker retires a chunk
    fs.mkdirSync(path.join(dir, 'done-2'));
    expect(corePlan.undoneChunks(dir)).toEqual([1]);
    fs.mkdirSync(path.join(dir, 'done-1'));
    expect(corePlan.undoneChunks(dir)).toEqual([]); // every chunk has a pass marker: the gate can read green
  }, 60000);

  it('[V5-10:178] a stored live lock makes a second release verifier refuse instead of starting a duplicate run', () => {
    const lockName = `ukit-release-verify-${crypto.createHash('sha1').update(REPO).digest('hex').slice(0, 10)}.lock`;
    const lockPath = path.join(os.tmpdir(), lockName);
    const hadLock = fs.existsSync(lockPath);
    if (!hadLock) fs.writeFileSync(lockPath, String(process.pid)); // this test process is alive: the lock is live
    const env = { ...process.env };
    delete env.VITEST; // the verifier skips the lock under vitest; the spawned child must run as a real verifier
    delete env.UKIT_RELEASE_VERIFY_ACTIVE;
    delete env.UKIT_VERIFY_NO_LOCK;
    let r;
    try {
      r = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'release', 'verify-release.mjs')], { cwd: REPO, encoding: 'utf8', timeout: 60000, env });
    } finally {
      if (!hadLock) { try { fs.unlinkSync(lockPath); } catch { /* released by exit hook */ } }
    }
    expect(r.status, `stdout: ${r.stdout?.slice(-300)} stderr: ${r.stderr?.slice(-300)}`).toBe(3);
    expect(`${r.stdout ?? ''}${r.stderr ?? ''}`).toContain('another release:verify is already running');
  }, 90000);
});
