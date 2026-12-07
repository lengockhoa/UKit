import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import {
  readCompactPressureState,
  updateCompactPressureFromPrompt,
} from '../../src/core/compact/threshold.js';
import {
  readCompactPressureState as mirrorReadCompactPressureState,
  updateCompactPressureFromPrompt as mirrorUpdateCompactPressureFromPrompt,
} from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const RESET_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'reset-compact-pressure.sh');

let tmpDir;

async function pressurePath() {
  return path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json');
}

async function readRawPressure() {
  return JSON.parse(await fs.readFile(await pressurePath(), 'utf8'));
}

async function writeRawPressure(value) {
  const filePath = await pressurePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}


// Producer that writes a complete SessionStart payload but never sends EOF —
// the hook's staged-input bound (UKIT_HOOK_STAGE_MS) must cut the wait.
function runResetHookHeldStdin(payload, holdMs = 15_000, extraEnv = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(RESET_HOOK, [], {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    try { child.stdin.write(payload); } catch {}
    const holder = setTimeout(() => { try { child.stdin.end(); } catch {} }, holdMs);
    child.on('close', (code) => {
      clearTimeout(holder);
      resolve({ code, elapsedMs: Date.now() - started, stdout, stderr });
    });
  });
}
function runResetHook(input, extraEnv = {}) {
  return execFileSync(RESET_HOOK, [], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, ...extraEnv },
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-session-pressure-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('session-scoped compact-pressure (P1: SessionStart must not wipe sibling sessions)', () => {
  it('SessionStart reset of session B keeps session A record and pressure totals', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessionTokens: 1234,
      sessions: {
        'session-a': {
          updatedAt: Date.now(),
          sessionTokens: 1234,
          estimatedTotalTokens: 1234,
          recentPrompts: [{ timestamp: Date.now(), tokens: 100, summary: 'work' }],
        },
      },
    });

    runResetHook(JSON.stringify({ session_id: 'session-b' }));

    const raw = await readRawPressure();
    // session A survives intact — its near-cap warnings must keep firing
    expect(raw.sessions['session-a']).toBeTruthy();
    expect(raw.sessions['session-a'].sessionTokens).toBe(1234);
    expect(raw.sessions['session-b']).toBeUndefined();

    const stateA = await readCompactPressureState(tmpDir, { sessionId: 'session-a' });
    expect(stateA.sessionTokens).toBe(1234);
    // session B reads fresh, not A's totals
    const stateB = await readCompactPressureState(tmpDir, { sessionId: 'session-b' });
    expect(stateB.sessionTokens).toBe(0);
  });

  it('removing the last session leaves a valid empty document', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: {
        'session-a': { updatedAt: Date.now(), sessionTokens: 500 },
      },
    });

    runResetHook(JSON.stringify({ session_id: 'session-a' }));

    const raw = await readRawPressure();
    expect(raw.sessions).toEqual({});
    const state = await readCompactPressureState(tmpDir, {});
    expect(state.sessionTokens).toBe(0);
  });

  it('reset deletes a transcript-keyed record when session_start carries a real id (omp divergence)', async () => {
    // TASK-008 fix round: omp prompt/tool events without session_id write the
    // record under the transcript-path key; a later session_start that DOES
    // carry a real id must still clear it — the targeted delete covers both.
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: {
        '/tmp/sess-abc.jsonl': { updatedAt: Date.now(), sessionTokens: 4321 },
        'session-other': { updatedAt: Date.now(), sessionTokens: 999 },
      },
    });

    runResetHook(JSON.stringify({ session_id: 'sess-real', transcript_path: '/tmp/sess-abc.jsonl' }));

    const raw = await readRawPressure();
    expect(raw.sessions['/tmp/sess-abc.jsonl']).toBeUndefined();
    expect(raw.sessions['session-other']).toBeTruthy();
    expect(raw.sessions['session-other'].sessionTokens).toBe(999);
  });

  it('without a session id the reset hook keeps the whole-file escape hatch', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: {
        'session-a': { updatedAt: Date.now(), sessionTokens: 999 },
      },
    });

    runResetHook('{}');

    await expect(fs.access(await pressurePath())).rejects.toThrow();
  });

  it('a brand-new session never inherits a sibling session totals', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: {
        'session-a': { updatedAt: Date.now(), sessionTokens: 424_000 },
      },
    });

    const fresh = await readCompactPressureState(tmpDir, { sessionId: 'session-new' });
    expect(fresh.sessionTokens).toBe(0);
    // readers without a session id still see the newest record (display paths)
    const newest = await readCompactPressureState(tmpDir, {});
    expect(newest.sessionTokens).toBe(424_000);
  });

  it('legacy flat file is preserved under the default bucket and upgraded in place', async () => {
    await writeRawPressure({
      updatedAt: Date.now(),
      sessionTokens: 700,
      recentPrompts: [],
    });

    await updateCompactPressureFromPrompt(tmpDir, {
      promptText: 'upgrade continuity prompt',
      sessionId: 'session-x',
    });

    const raw = await readRawPressure();
    expect(raw.v).toBe(2);
    expect(raw.sessions.default.sessionTokens).toBe(700);
    expect(raw.sessions['session-x']).toBeTruthy();
    expect(raw.sessions['session-x'].sessionTokens).toBeGreaterThan(0);

    // readers without a session id see the NEWEST record (session-x here) — the legacy
    // 700-token record stays preserved inside its bucket, asserted above.
    const newest = await readCompactPressureState(tmpDir, {});
    expect(newest.sessionTokens).toBeGreaterThan(0);
    expect(newest.sessionTokens).toBeLessThan(700);
    expect(newest.sessionTokens).toBe(raw.sessions['session-x'].sessionTokens);
  });

  it('concurrent src and mirror mutations keep every session record intact', async () => {
    const callsPerSession = 15;
    const promptText = 'concurrent session pressure';

    await Promise.all([
      ...Array.from({ length: callsPerSession }, (_, i) =>
        updateCompactPressureFromPrompt(tmpDir, { promptText: `${promptText} a${i}`, sessionId: 'session-a' })),
      ...Array.from({ length: callsPerSession }, (_, i) =>
        mirrorUpdateCompactPressureFromPrompt(tmpDir, { promptText: `${promptText} b${i}`, sessionId: 'session-b' })),
    ]);

    const stateA = await readCompactPressureState(tmpDir, { sessionId: 'session-a' });
    const stateB = await mirrorReadCompactPressureState(tmpDir, { sessionId: 'session-b' });

    const expectedA = Math.ceil(`${promptText} a14`.length / 4) * callsPerSession;
    expect(stateA.sessionTokens).toBeGreaterThanOrEqual(expectedA);
    expect(stateB.sessionTokens).toBeGreaterThanOrEqual(Math.ceil(`${promptText} b14`.length / 4) * callsPerSession);

    // the two sessions never bleed into each other's totals
    const raw = await readRawPressure();
    expect(Object.keys(raw.sessions).sort()).toEqual(['session-a', 'session-b']);
  });

  it('prunes stale sessions beyond the retention cap', async () => {
    const sessions = {};
    for (let i = 0; i < 12; i += 1) {
      sessions[`old-${i}`] = { updatedAt: Date.now() - (12 - i) * 1000, sessionTokens: i };
    }
    await writeRawPressure({ v: 2, updatedAt: Date.now(), sessions });

    await updateCompactPressureFromPrompt(tmpDir, { promptText: 'prune check', sessionId: 'session-live' });

    const raw = await readRawPressure();
    expect(Object.keys(raw.sessions).length).toBeLessThanOrEqual(8);
    expect(raw.sessions['session-live']).toBeTruthy();
  });

  it('leaves no lock directory behind after hook runs', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: { 'session-a': { updatedAt: Date.now(), sessionTokens: 1 } },
    });

    runResetHook(JSON.stringify({ session_id: 'session-a' }));

    await expect(fs.access(`${await pressurePath()}.lock`)).rejects.toThrow();
  });

  it('does not reclaim a stale-looking compact-pressure lock owned by a live process', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: { 'session-a': { updatedAt: Date.now(), sessionTokens: 1 } },
    });
    const lockPath = `${await pressurePath()}.lock`;
    const owner = { pid: process.pid, token: 'live-pressure-token', ts: Date.now() };
    await fs.mkdir(lockPath);
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner));
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, stale, stale);

    runResetHook(JSON.stringify({ session_id: 'session-a' }), { UKIT_PRESSURE_LOCK_WAIT_MS: '300' });

    expect(JSON.parse(await fs.readFile(path.join(lockPath, 'owner'), 'utf8'))).toEqual(owner);
  }, 10_000);

  it('a lock held past the wait bound skips the mutation — no unlocked write (W2-D04)', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: {
        'session-a': { updatedAt: Date.now(), sessionTokens: 111 },
        'session-b': { updatedAt: Date.now(), sessionTokens: 222 },
      },
    });
    const lockPath = `${await pressurePath()}.lock`;
    await fs.mkdir(lockPath);
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify({
      pid: process.pid, token: 'held-lock-token', ts: Date.now(),
    }));
    // Fresh mtime: the stale-reclaim path must not fire, so the hook waits the
    // full 5s bound and then must NOT fall through to an unlocked mutation.

    const stdout = runResetHook(JSON.stringify({ session_id: 'session-b' }), { UKIT_PRESSURE_LOCK_WAIT_MS: '300' });

    // Fail closed: session-b survives the reset attempt, session-a is untouched,
    // and the held lock is left exactly as the owner wrote it.
    const raw = await readRawPressure();
    expect(raw.sessions['session-a'].sessionTokens).toBe(111);
    expect(raw.sessions['session-b'].sessionTokens).toBe(222);
    expect(JSON.parse(await fs.readFile(path.join(lockPath, 'owner'), 'utf8'))).toEqual({
      pid: process.pid, token: 'held-lock-token', ts: expect.any(Number),
    });
    expect(stdout).toContain('UKit reset-compact-pressure:');
  }, 15_000);

  it('UKIT_PRESSURE_RESET_FORCE=1 keeps the unlocked escape hatch explicit', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: { 'session-b': { updatedAt: Date.now(), sessionTokens: 222 } },
    });
    const lockPath = `${await pressurePath()}.lock`;
    await fs.mkdir(lockPath);
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify({
      pid: process.pid, token: 'held-lock-token', ts: Date.now(),
    }));

    runResetHook(JSON.stringify({ session_id: 'session-b' }), {
      UKIT_PRESSURE_RESET_FORCE: '1',
      UKIT_PRESSURE_LOCK_WAIT_MS: '300',
    });

    const raw = await readRawPressure();
    expect(raw.sessions['session-b']).toBeUndefined();
  }, 15_000);

  it('a producer that holds the pipe open is cut by the staging bound (W2-D05)', async () => {
    await writeRawPressure({
      v: 2,
      updatedAt: Date.now(),
      sessions: { 'session-a': { updatedAt: Date.now(), sessionTokens: 555 } },
    });

    const result = await runResetHookHeldStdin(
      JSON.stringify({ session_id: 'session-a' }),
      15_000,
      { UKIT_HOOK_STAGE_MS: '300' },
    );

    expect(result.code).toBe(0);
    // Staging bound (default 2s) must beat the producer's 15s hold; the old
    // direct stdin read blocked on EOF forever. A payload that cannot be proven
    // complete is degraded: the reset is announced and skipped (fail closed),
    // matching the shared hook-input.sh posture.
    expect(result.elapsedMs).toBeLessThan(12_000);
    expect(result.stdout).toContain('UKit reset-compact-pressure:');
    const raw = await readRawPressure();
    expect(raw.sessions['session-a'].sessionTokens).toBe(555);
  }, 20_000);
});

describe('sessionless writes get a dedicated bucket (C90-16)', () => {
  it('a sessionless prompt never mutates a sibling session record', async () => {
    const now = Date.now();
    await writeRawPressure({
      v: 2,
      updatedAt: now,
      sessions: {
        'session-a': { updatedAt: now, sessionTokens: 1000, estimatedTotalTokens: 1000 },
        'session-b': { updatedAt: now + 1, sessionTokens: 2000, estimatedTotalTokens: 2000 },
      },
    });

    // No sessionId on the payload/config — the writer used to pick the NEWEST
    // sibling record (session-b) and accumulate this session's tokens on it.
    await updateCompactPressureFromPrompt(tmpDir, { promptText: 'sessionless work' });

    const raw = await readRawPressure();
    expect(raw.sessions['session-a']).toEqual({
      updatedAt: now, sessionTokens: 1000, estimatedTotalTokens: 1000,
    });
    expect(raw.sessions['session-b']).toEqual({
      updatedAt: now + 1, sessionTokens: 2000, estimatedTotalTokens: 2000,
    });
    expect(raw.sessions._sessionless).toBeTruthy();
    expect(raw.sessions._sessionless.sessionTokens).toBeGreaterThan(0);
  });

  it('mirror runtime sends sessionless writes to the same bucket', async () => {
    const now = Date.now();
    await writeRawPressure({
      v: 2,
      updatedAt: now,
      sessions: {
        'session-a': { updatedAt: now, sessionTokens: 1000 },
      },
    });

    await mirrorUpdateCompactPressureFromPrompt(tmpDir, { promptText: 'sessionless work' });

    const raw = await readRawPressure();
    expect(raw.sessions['session-a']).toEqual({ updatedAt: now, sessionTokens: 1000 });
    expect(raw.sessions._sessionless?.sessionTokens).toBeGreaterThan(0);
  });

  it('a sessioned write after sessionless writes lands on its own session', async () => {
    await updateCompactPressureFromPrompt(tmpDir, { promptText: 'sessionless first' });
    await updateCompactPressureFromPrompt(tmpDir, {
      promptText: 'owned session prompt',
      sessionId: 'session-owned',
    });

    const raw = await readRawPressure();
    const expectedOwned = Math.ceil('owned session prompt'.length / 4);
    const expectedSessionless = Math.ceil('sessionless first'.length / 4);
    expect(raw.sessions['session-owned'].sessionTokens).toBe(expectedOwned);
    expect(raw.sessions._sessionless.sessionTokens).toBe(expectedSessionless);

    // Sessionless reads still resolve a coherent newest record for display.
    const state = await readCompactPressureState(tmpDir, {});
    expect(state.sessionTokens).toBe(expectedOwned);
  });
});
