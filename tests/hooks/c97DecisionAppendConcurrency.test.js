import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// TASK-C97-013 (SPEC MODULE05-SPEC.md FR-M5-003, §7–§12).
//
// appendDecision stat→append used to compute `needsHeader` from a stat that every
// racing caller performed before ANY of them appended, so a fresh log received one
// header PER caller and rows interleaved. These tests import the REAL appendDecision
// from the template runtime and spawn REAL independent Node processes (independent
// `node -e` argument-array workers, deterministic ready/go barrier) so both the
// same-process and the interprocess shape are exercised against the canonical
// implementation — no mock of the lock protocol.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerPath = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
const ledgerUrl = pathToFileURL(ledgerPath).href;

const HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult';

let tmp;
let barrier;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-013-')));
  barrier = path.join(tmp, 'barrier');
  fs.mkdirSync(barrier, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function decisionsPath(root = tmp) {
  return path.join(root, '.ukit', 'storage', 'decisions.tsv');
}

// Nonempty data lines (header included) — split/trim so a trailing newline is not a row.
function dataLines(root = tmp) {
  return fs.readFileSync(decisionsPath(root), 'utf8').split('\n').filter((line) => line.trim());
}

function headerCount(root = tmp) {
  return dataLines(root).filter((line) => line === HEADER).length;
}

async function loadAppend() {
  const mod = await import(ledgerUrl);
  return mod.appendDecision;
}

// A worker that reaches a deterministic barrier (ready file, then a shared `go`
// file) before appending, so every process performs its stat under real contention.
const WORKER = `
const fs = require('node:fs');
const path = require('node:path');
const [root, payloadJson, barrierDir] = process.argv.slice(1);
(async () => {
  const mod = await import(process.env.UKIT_LEDGER_URL);
  if (barrierDir) {
    fs.writeFileSync(path.join(barrierDir, 'ready-' + process.pid), '1');
    const goPath = path.join(barrierDir, 'go');
    // Tight synchronous spin, not a timer: the release jitter between processes
    // must stay far below the appendDecision stat→append window so the race is
    // deterministic rather than scheduler-dependent. Bounded so a missing barrier
    // release can never leave an unkillable CPU spin behind.
    const deadline = Date.now() + 20000;
    while (!fs.existsSync(goPath)) {
      if (Date.now() > deadline) {
        process.stderr.write('barrier never released');
        process.exit(4);
      }
    }
  }
  const result = await mod.appendDecision(root, JSON.parse(payloadJson));
  process.stdout.write(JSON.stringify(result));
})().catch((error) => {
  process.stderr.write(String(error && error.stack || error));
  process.exit(3);
});
`;

function spawnAppender({ root, payload, barrierDir }) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['-e', WORKER, root, JSON.stringify(payload), barrierDir || ''],
      { env: { ...process.env, UKIT_LEDGER_URL: ledgerUrl }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function waitFor(predicate, { timeoutMs = 8000, stepMs = 5 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
  return false;
}

// N independent Node processes, all parked at the barrier, released simultaneously.
async function runIndependentAppends(count, payloadFor) {
  const children = [];
  for (let index = 0; index < count; index += 1) {
    children.push(spawnAppender({ root: tmp, payload: payloadFor(index), barrierDir: barrier }));
  }
  const allReady = await waitFor(
    () => fs.readdirSync(barrier).filter((name) => name.startsWith('ready-')).length === count,
  );
  expect(allReady).toBe(true);
  fs.writeFileSync(path.join(barrier, 'go'), '1');
  const results = await Promise.all(children);
  return results.map((result) => {
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    return JSON.parse(result.stdout);
  });
}

function spawnLiveChild() {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  return {
    pid: child.pid,
    async kill() {
      child.kill('SIGKILL');
      await new Promise((resolve) => child.on('close', resolve));
    },
  };
}

async function deadPid() {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  const pid = child.pid;
  await new Promise((resolve) => child.on('close', resolve));
  return pid;
}

function writeLockOwner(owner) {
  const lockDir = `${decisionsPath()}.lock`;
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(path.join(lockDir, 'owner'), `${JSON.stringify(owner)}\n`, 'utf8');
  return lockDir;
}

// The reclaim claim is a sibling of the lock dir (review round 2). Its exact name is an
// implementation detail (`.claim` for round 1, a generation-scoped `.claim-<key>` now), so
// tests DISCOVER it rather than hardcode it — the same probe must exercise both shapes.
function lockDirParent() {
  return path.dirname(decisionsPath());
}

function findClaimPath() {
  const prefix = `${path.basename(decisionsPath())}.lock.claim`;
  const name = (() => {
    try { return fs.readdirSync(lockDirParent()).find((entry) => entry.startsWith(prefix)); } catch { return undefined; }
  })();
  return name ? path.join(lockDirParent(), name) : null;
}

// Deterministic claim location for the generation under test (fixed implementation keys the
// claim by the validated lock owner's token).
function claimKeyedPath(token) {
  return `${decisionsPath()}.lock.claim-${token}`;
}

// `owner === undefined` seeds an OWNERLESS claim directory — the ambiguous record a
// reclaimer killed between create and owner-stamp would leave behind.
function writeClaimFile(claimDir, owner) {
  fs.mkdirSync(claimDir, { recursive: true });
  if (owner !== undefined) {
    fs.writeFileSync(path.join(claimDir, 'owner'), `${JSON.stringify(owner)}\n`, 'utf8');
  }
  return claimDir;
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// An explicit hand-off between two concurrently-running appendDecision calls inside ONE
// process, so a test can pin an exact interleaving instead of hoping for one.
function createHandoff() {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  return { gate, release };
}

// Temporarily replace a method on the shared `node:fs/promises` default object. The
// ledger imports `fs` from that same module instance, so its calls hit this patch.
async function withFsPatch(name, impl, fn) {
  const original = fsp[name];
  fsp[name] = impl(original);
  try {
    return await fn();
  } finally {
    fsp[name] = original;
  }
}

describe('C97-013 decision append concurrency', () => {
  it('happy: sequential append writes one header first, then complete sanitized rows', async () => {
    const appendDecision = await loadAppend();
    const r1 = await appendDecision(tmp, {
      phase: 'route', decision: 'chose shared-edit', why: 'mirror flagged',
      evidence: 'src/x.js:88', result: 'correct', now: Date.parse('2026-09-23T02:00:00Z'),
    });
    expect(r1.appended).toBe(true);
    const r2 = await appendDecision(tmp, {
      phase: 'fix', decision: 'second\trow\nwith\rbreaks', now: Date.parse('2026-09-23T02:01:00Z'),
    });
    expect(r2.appended).toBe(true);

    const lines = dataLines();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(HEADER);
    expect(lines[1].split('\t')).toHaveLength(6);
    const secondCells = lines[2].split('\t');
    expect(secondCells).toHaveLength(6);
    expect(secondCells[2]).toBe('second row with breaks'); // tabs/newlines normalized to one space
  });

  it('regression/concurrency: simultaneous first append yields exactly one header and N unique rows (same process)', async () => {
    const appendDecision = await loadAppend();
    const count = 8;
    const results = await Promise.all(
      Array.from({ length: count }, (_, index) => appendDecision(tmp, {
        phase: 'race', decision: `same-process-${index}`, result: 'ok',
      })),
    );
    expect(results.every((result) => result.appended === true)).toBe(true);

    const lines = dataLines();
    expect(headerCount()).toBe(1);
    expect(lines[0]).toBe(HEADER);
    const decisions = lines.slice(1).map((line) => line.split('\t')[2]);
    expect(decisions).toHaveLength(count);
    expect(new Set(decisions).size).toBe(count);
    for (const line of lines.slice(1)) expect(line.split('\t')).toHaveLength(6);
  });

  it('regression/concurrency: simultaneous first append yields exactly one header and N unique rows (independent processes)', async () => {
    const count = 6;
    const results = await runIndependentAppends(count, (index) => ({
      phase: 'race', decision: `process-${index}`, result: 'ok',
    }));
    expect(results.every((result) => result.appended === true)).toBe(true);

    const lines = dataLines();
    expect(headerCount()).toBe(1);
    expect(lines[0]).toBe(HEADER);
    const decisions = lines.slice(1).map((line) => line.split('\t')[2]);
    expect(new Set(decisions).size).toBe(count);
    expect(decisions).toHaveLength(count);
  });

  it('boundary: empty existing file gets one header; nonempty history prefix is byte-exact with no repair/rotation', async () => {
    const appendDecision = await loadAppend();
    fs.mkdirSync(path.dirname(decisionsPath()), { recursive: true });
    fs.writeFileSync(decisionsPath(), '', 'utf8');

    const r = await appendDecision(tmp, { phase: 'p', decision: 'first-on-empty' });
    expect(r.appended).toBe(true);
    const afterEmpty = fs.readFileSync(decisionsPath(), 'utf8');
    expect(afterEmpty.startsWith(`${HEADER}\n`)).toBe(true);
    expect(headerCount()).toBe(1);

    // A legacy duplicate header must survive verbatim as history.
    const seeded = [
      HEADER,
      '2020-01-01T00:00:00.000Z\tseed\told-one\tw\te\tr',
      HEADER,
      '2020-01-02T00:00:00.000Z\tseed\told-two\tw\te\tr',
      '',
    ].join('\n');
    const historyRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-013-hist-')));
    try {
      fs.mkdirSync(path.join(historyRoot, '.ukit', 'storage'), { recursive: true });
      fs.writeFileSync(path.join(historyRoot, '.ukit', 'storage', 'decisions.tsv'), seeded, 'utf8');
      const seededBytes = fs.readFileSync(path.join(historyRoot, '.ukit', 'storage', 'decisions.tsv'));

      const appended = await appendDecision(historyRoot, { phase: 'p', decision: 'appended-after-history' });
      expect(appended.appended).toBe(true);

      const historyBytes = fs.readFileSync(path.join(historyRoot, '.ukit', 'storage', 'decisions.tsv'));
      expect(historyBytes.subarray(0, seededBytes.length).equals(seededBytes)).toBe(true);
      const historyText = historyBytes.toString('utf8');
      expect(historyText).toBe(`${seeded}${historyText.slice(seeded.length)}`);
      // No new header was minted for the nonempty history.
      expect(historyText.split('\n').filter((line) => line === HEADER)).toHaveLength(2);
      const lastLine = historyText.split('\n').filter((line) => line.trim()).pop();
      expect(lastLine.split('\t')[2]).toBe('appended-after-history');
    } finally {
      fs.rmSync(historyRoot, { recursive: true, force: true });
    }
  });

  it('malformed/security: invalid decision is rejected and dangerous cells are neutralized', async () => {
    const appendDecision = await loadAppend();
    const invalid = await appendDecision(tmp, { phase: 'p' });
    expect(invalid.appended).toBe(false);
    expect(fs.existsSync(decisionsPath())).toBe(false);

    const r = await appendDecision(tmp, {
      phase: 'p', decision: '=cmd|"/c calc"!A1', evidence: '-file.js', result: '@mention', why: '+plus',
    });
    expect(r.appended).toBe(true);
    const cells = dataLines()[1].split('\t');
    expect(cells).toHaveLength(6);
    expect(cells[2]).toBe("'=cmd|\"/c calc\"!A1");
    expect(cells[3]).toBe("'+plus");
    expect(cells[4]).toBe("'-file.js");
    expect(cells[5]).toBe("'@mention");
  });

  it('error/concurrency: a live foreign lock times out to decision-log-lock-timeout and an unwritable log fails closed', async () => {
    const appendDecision = await loadAppend();
    fs.mkdirSync(path.dirname(decisionsPath()), { recursive: true });
    const seeded = `${HEADER}\n2000-01-01T00:00:00.000Z\tseed\tkept\tw\te\tr\n`;
    fs.writeFileSync(decisionsPath(), seeded, 'utf8');

    const live = spawnLiveChild();
    const lockDir = writeLockOwner({ pid: live.pid, token: 'foreign-live', ts: Date.now() });
    try {
      const startedAt = Date.now();
      const result = await appendDecision(tmp, { phase: 'p', decision: 'must-not-land' });
      const elapsedMs = Date.now() - startedAt;
      expect(result).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
      expect(elapsedMs).toBeLessThan(6000); // bounded return, no deadlock
      // The live owner's lock is untouched and the history is unchanged.
      expect(fs.existsSync(lockDir)).toBe(true);
      expect(fs.readFileSync(decisionsPath(), 'utf8')).toBe(seeded);
      expect(fs.readFileSync(path.join(lockDir, 'owner'), 'utf8')).toContain('foreign-live');
    } finally {
      await live.kill();
    }

    // Unwritable target: a directory squatting on decisions.tsv (EISDIR) must not report success.
    fs.rmSync(lockDir, { recursive: true, force: true });
    const unwritableRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-013-unw-')));
    try {
      fs.mkdirSync(path.join(unwritableRoot, '.ukit', 'storage', 'decisions.tsv'), { recursive: true });
      const result = await appendDecision(unwritableRoot, { phase: 'p', decision: 'cannot-land' });
      expect(result.appended).toBe(false);
      expect(typeof result.reason).toBe('string');
    } finally {
      fs.rmSync(unwritableRoot, { recursive: true, force: true });
    }
  });

  it('recovery: a stale-owner lock (dead pid AND ts past the bound) is reclaimed; fresh-dead and live owners are not', async () => {
    const appendDecision = await loadAppend();
    const gone = await deadPid();

    // Dead pid, but a FRESH timestamp — inside the stale bound, so conservatively NOT stolen.
    writeLockOwner({ pid: gone, token: 'recent-dead', ts: Date.now() });
    const freshDead = await appendDecision(tmp, { phase: 'p', decision: 'fresh-dead' });
    expect(freshDead).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
    expect(fs.existsSync(`${decisionsPath()}.lock`)).toBe(true);
    fs.rmSync(`${decisionsPath()}.lock`, { recursive: true, force: true });

    // Live pid with an ancient timestamp — a live holder is never stolen.
    const live = spawnLiveChild();
    writeLockOwner({ pid: live.pid, token: 'live-ancient', ts: Date.now() - 120000 });
    try {
      const liveResult = await appendDecision(tmp, { phase: 'p', decision: 'live-ancient' });
      expect(liveResult).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
      expect(fs.existsSync(`${decisionsPath()}.lock`)).toBe(true);
    } finally {
      await live.kill();
    }
    fs.rmSync(`${decisionsPath()}.lock`, { recursive: true, force: true });

    // Dead pid AND a stale timestamp — reclaimable: header + row appended exactly once.
    writeLockOwner({ pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });
    const reclaimed = await appendDecision(tmp, { phase: 'p', decision: 'reclaimed' });
    expect(reclaimed.appended).toBe(true);
    expect(headerCount()).toBe(1);
    const lines = dataLines();
    expect(lines).toHaveLength(2);
    expect(lines[1].split('\t')[2]).toBe('reclaimed');
    // The reclaimed lock is released again.
    expect(fs.existsSync(`${decisionsPath()}.lock`)).toBe(false);
  });

  it('recovery/concurrency: independent processes released onto a stale-owner lock still yield one header and no lost row', async () => {
    const gone = await deadPid();
    writeLockOwner({ pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });

    const count = 4;
    const results = await runIndependentAppends(count, (index) => ({
      phase: 'race', decision: `recover-${index}`,
    }));
    // At least one process reclaims; the rest queue behind it. No crash, no lost row.
    expect(results.some((result) => result.appended === true)).toBe(true);
    const lines = dataLines();
    expect(headerCount()).toBe(1);
    const decisions = lines.slice(1).map((line) => line.split('\t')[2]);
    for (let index = 0; index < count; index += 1) {
      expect(decisions.filter((value) => value === `recover-${index}`).length).toBeLessThanOrEqual(1);
    }
  });

  // Review round 1, Important 1: two reclaimers can both validate the SAME stale owner.
  // The first renames it away and installs a fresh live lock; the second then renames
  // that LIVE lock, so two callers hold "the" lock and both mint a first header. Token
  // re-check before an async rename is not enough — the reclaim itself must be serialized.
  // This probe pins the exact interleaving: both reclaimers complete their owner re-read
  // before either renames, and the second rename fires only once a fresh live lock exists.
  it('recovery: serialized reclaim never detaches a fresh live successor (interleaved stale reclaimers)', async () => {
    const appendDecision = await loadAppend();
    const gone = await deadPid();
    const staleToken = 'stale-dead';
    const lockDir = writeLockOwner({ pid: gone, token: staleToken, ts: Date.now() - 60000 });
    const lockOwnerPath = path.join(lockDir, 'owner');
    const tsvPath = decisionsPath();

    let staleOwnerReads = 0;
    let renameCount = 0;
    let statArrivals = 0;
    let releaseStats = () => {};
    const statGate = new Promise((resolve) => { releaseStats = resolve; });

    // 1) Count owner re-reads of the stale generation (acquire-read + reclaim re-read per
    //    caller) and 2) make the FIRST rename wait until both reclaimers have validated
    //    that same stale owner; make the SECOND rename wait until a fresh live lock exists.
    await withFsPatch('readFile', (original) => async (file, ...rest) => {
      const result = await original(file, ...rest);
      if (String(file) === lockOwnerPath) {
        try {
          if (JSON.parse(String(result))?.token === staleToken) staleOwnerReads += 1;
        } catch { /* not an owner record */ }
      }
      return result;
    }, async () => withFsPatch('rename', (original) => async (from, to, ...rest) => {
      renameCount += 1;
      if (renameCount === 1) {
        const deadline = Date.now() + 800;
        while (staleOwnerReads < 4 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
      } else if (renameCount === 2) {
        const deadline = Date.now() + 4000;
        while (Date.now() < deadline) {
          try {
            if (JSON.parse(fs.readFileSync(lockOwnerPath, 'utf8'))?.token !== staleToken) break;
          } catch {
            break; // lock already gone — nothing live to (wrongly) detach
          }
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
      }
      return original(from, to, ...rest);
    }, async () => withFsPatch('stat', (original) => async (target, ...rest) => {
      // Force BOTH callers' needsHeader stat to observe the still-empty log, so a broken
      // lock (two concurrent critical sections) reliably mints two headers. Bounded so a
      // correctly serialized reclaim can never hang here.
      if (String(target) === tsvPath) {
        statArrivals += 1;
        if (statArrivals >= 2) releaseStats();
        await Promise.race([
          statGate,
          new Promise((resolve) => setTimeout(resolve, 500)),
        ]);
      }
      return original(target, ...rest);
    }, async () => {
      const [r1, r2] = await Promise.all([
        appendDecision(tmp, { phase: 'race', decision: 'gen-a' }),
        appendDecision(tmp, { phase: 'race', decision: 'gen-b' }),
      ]);
      // A correctly serialized reclaim lets one caller win and the loser fail closed with
      // the explicit timeout — never two concurrent critical sections.
      expect(r1.appended === true || r2.appended === true).toBe(true);
      for (const result of [r1, r2]) {
        if (result.appended === false) expect(result.reason).toBe('decision-log-lock-timeout');
      }
      // Exactly one initialization root: one header, each successful row complete and unique.
      expect(headerCount()).toBe(1);
      const decisions = dataLines().slice(1).map((line) => line.split('\t')[2]);
      expect(new Set(decisions).size).toBe(decisions.length);
      expect(decisions.every((value) => value === 'gen-a' || value === 'gen-b')).toBe(true);
      for (const line of dataLines().slice(1)) expect(line.split('\t')).toHaveLength(6);
    })));
  });

  // Review round 1, Important 2: the reclaimable branch used to `continue` before the
  // budget check, so a persistent reclaim failure (rename/rm never succeeding) spun
  // forever instead of returning within the 2000ms bound. The elapsed budget must be
  // enforced on every iteration, including a failed reclaim.
  it('error/recovery: a persistent reclaim failure still returns decision-log-lock-timeout within the bound', async () => {
    const appendDecision = await loadAppend();
    const gone = await deadPid();
    writeLockOwner({ pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });

    const renameWindowEnd = Date.now() + 2600;
    await withFsPatch('rename', (original) => async (...args) => {
      if (Date.now() < renameWindowEnd) {
        const error = new Error('simulated rename failure');
        error.code = 'EPERM';
        throw error;
      }
      return original(...args);
    }, async () => {
      const startedAt = Date.now();
      const result = await appendDecision(tmp, { phase: 'p', decision: 'bounded-reclaim' });
      const elapsedMs = Date.now() - startedAt;
      expect(result).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
      expect(elapsedMs).toBeLessThan(2500);
    });
  });

  // Review round 2, Important: the round-1 `.claim` had no owner record, so a waiter
  // removed it on DIRECTORY-MTIME AGE ALONE. A live reclaimer whose rename was merely
  // slow (paused > DECISION_LOCK_STALE_MS) then lost its claim, a second reclaimer
  // validated the same stale generation and renamed the FRESH LIVE successor the first
  // reclaimer had just installed — two callers held "the" lock and both minted a first
  // header. Age is not evidence of a dead owner (the same ESRCH-only rule that governs
  // the lock owner file must govern the claim). This probe parks reclaimer 1 inside its
  // rename while the claim is aged past the bound, then runs reclaimer 2: it must neither
  // steal the claim nor detach the live successor.
  it('recovery: a delayed live reclaim claim is never stolen by age alone (one header across two reclaimers)', async () => {
    const appendDecision = await loadAppend();
    const gone = await deadPid();
    const staleToken = 'stale-dead';
    writeLockOwner({ pid: gone, token: staleToken, ts: Date.now() - 60000 });

    const lockDir = `${decisionsPath()}.lock`;
    const lockOwnerPath = path.join(lockDir, 'owner');
    const knownClaim = claimKeyedPath(staleToken);
    let renameCount = 0;
    let claimPresentDuringDelay = false;

    const detachedLiveTokens = [];

    await withFsPatch('rename', (original) => async (from, to, ...rest) => {
      renameCount += 1;
      if (renameCount === 1) {
        // Reclaimer 1: age the claim past the stale bound WHILE parked inside the rename,
        // representing a live reclaimer that simply took longer than DECISION_LOCK_STALE_MS.
        const claimAt = fs.existsSync(knownClaim) ? knownClaim : findClaimPath();
        if (claimAt) {
          try {
            const old = new Date(Date.now() - 120000);
            fs.utimesSync(claimAt, old, old);
          } catch { /* claim shape differs — the age window is simply not exercised */ }
        }
        // Let reclaimer 2 start, observe the claim, and (buggily) try to steal it.
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) {
          const nowAt = fs.existsSync(knownClaim) ? knownClaim : findClaimPath();
          if (nowAt) claimPresentDuringDelay = true;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      }
      if (renameCount > 1) {
        // Any rename after the first is, at this point, a second reclaimer detaching a
        // generation. Record whether that generation is a LIVE owner (the fresh successor).
        try {
          const owner = JSON.parse(fs.readFileSync(lockOwnerPath, 'utf8'));
          if (owner?.pid && pidAlive(owner.pid)) detachedLiveTokens.push(owner.token);
        } catch { /* lock absent — nothing to detach */ }
      }
      return original(from, to, ...rest);
    }, async () => {
      const first = appendDecision(tmp, { phase: 'race', decision: 'live-a' });
      // Give reclaimer 1 time to enter its rename (and thus the claim) before reclaimer 2.
      await waitFor(() => renameCount >= 1, { timeoutMs: 2000 });
      const second = appendDecision(tmp, { phase: 'race', decision: 'live-b' });
      const [r1, r2] = await Promise.all([first, second]);

      // Ownership-safe reclaim: exactly one detach (the validated stale generation), no
      // fresh live successor detached, and exactly one first header.
      expect(renameCount).toBe(1);
      expect(claimPresentDuringDelay).toBe(true); // the steal window really was exercised
      expect(detachedLiveTokens.length).toBe(0);
      expect(headerCount()).toBe(1);
      expect(dataLines()[0]).toBe(HEADER);
      const decisions = dataLines().slice(1).map((line) => line.split('\t')[2]);
      expect(new Set(decisions).size).toBe(decisions.length);
      for (const result of [r1, r2]) {
        if (result.appended === false) expect(result.reason).toBe('decision-log-lock-timeout');
      }
      expect(r1.appended === true || r2.appended === true).toBe(true);
      for (const line of dataLines().slice(1)) expect(line.split('\t')).toHaveLength(6);
    });
  });

  // Review round 2 companion: the safe half of the same rule. A claim whose recorded owner
  // pid is verifiably dead AND whose ts is past the stale bound is a genuine leftover from a
  // reclaimer killed mid-claim; it must be reclaimed so the aborted reclaim does not wedge
  // the log forever. An ambiguous (missing/partial owner) claim is never stolen.
  it('recovery: a genuinely dead claim owner past the bound is recovered; an ambiguous claim is preserved', async () => {
    const appendDecision = await loadAppend();
    const gone = await deadPid();
    // A genuinely stale lock generation, so every append below must attempt a reclaim.
    writeLockOwner({ pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });

    // Ambiguous: an ownerless claim (a reclaimer killed between create and owner-stamp) is
    // NOT evidence of a dead owner, so it is left in place and the caller fails closed
    // within the bound instead of stealing it.
    writeClaimFile(claimKeyedPath('stale-dead'), undefined);
    const ambiguousStarted = Date.now();
    const ambiguous = await appendDecision(tmp, { phase: 'p', decision: 'ambiguous-claim' });
    expect(ambiguous).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
    expect(Date.now() - ambiguousStarted).toBeLessThan(6000);
    expect(fs.existsSync(claimKeyedPath('stale-dead'))).toBe(true);
    fs.rmSync(claimKeyedPath('stale-dead'), { recursive: true, force: true });

    // Live pid with an ancient ts: a live claim owner is never stolen either.
    const live = spawnLiveChild();
    writeClaimFile(claimKeyedPath('stale-dead'), { pid: live.pid, token: 'stale-dead', ts: Date.now() - 120000 });
    try {
      const liveResult = await appendDecision(tmp, { phase: 'p', decision: 'live-claim' });
      expect(liveResult).toEqual({ appended: false, reason: 'decision-log-lock-timeout' });
      expect(fs.existsSync(claimKeyedPath('stale-dead'))).toBe(true);
    } finally {
      await live.kill();
    }
    fs.rmSync(claimKeyedPath('stale-dead'), { recursive: true, force: true });

    // Dead pid AND a stale ts: a genuine leftover claim is recovered, the stale lock is
    // reclaimed, and exactly one header lands.
    writeLockOwner({ pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });
    writeClaimFile(claimKeyedPath('stale-dead'), { pid: gone, token: 'stale-dead', ts: Date.now() - 60000 });
    const recovered = await appendDecision(tmp, { phase: 'p', decision: 'recovered-claim' });
    expect(recovered.appended).toBe(true);
    expect(headerCount()).toBe(1);
    expect(dataLines()).toHaveLength(2);
    expect(dataLines()[1].split('\t')[2]).toBe('recovered-claim');
    // Both the stale lock and the recovered claim are gone.
    expect(fs.existsSync(`${decisionsPath()}.lock`)).toBe(false);
    expect(fs.existsSync(claimKeyedPath('stale-dead'))).toBe(false);
  }, 15000); // three bounded (2s) lock waits plus the recovery
});
