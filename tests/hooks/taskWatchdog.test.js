import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// TASK-024: watchdog state updates must be a lock-scoped read-modify-write. The
// state file is already written atomically (temp + rename), but atomic rename alone
// does not stop last-writer-wins loss: two concurrent Stop hooks can both read
// hardBlocks=0, both bump, and both write 1. Every mutation now goes through
// mutateWatchdogState, which serializes read → updater → write under the shared
// async-lock runtime (TASK-028) and never runs the updater unlocked.

const PROJECT_ROOT = path.resolve(process.cwd());
const RUNTIME_MODULE = path.join(
  PROJECT_ROOT,
  'templates',
  '.claude',
  'ukit',
  'runtime',
  'task-watchdog.mjs',
);

let tmpDir;
let liveProcess = null;

function loadRuntimeModule() {
  return import(pathToFileURL(RUNTIME_MODULE).href);
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function createLock(targetPath, owner, { ageMs = 0 } = {}) {
  const lockPath = `${targetPath}.lock`;
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  await fs.mkdir(lockPath, { recursive: true });
  if (owner) {
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner), 'utf8');
  }
  if (ageMs > 0) {
    const stale = new Date(Date.now() - ageMs);
    await fs.utimes(lockPath, stale, stale);
  }
  return lockPath;
}

// A genuinely live foreign process (the lock validator must see its pid as alive).
function startLiveForeignProcess() {
  liveProcess = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
    stdio: 'ignore',
  });
  return liveProcess.pid;
}

function deadPid() {
  const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
  return exited.pid;
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-watchdog-state-'));
});

afterEach(async () => {
  if (liveProcess) {
    liveProcess.kill();
    liveProcess = null;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('task-watchdog mutateWatchdogState (TASK-024)', () => {
  // Regression: the state-loss mode is reproduced by 16 concurrent workers whose
  // read-modify-write windows overlap (the in-critical-section sleep is the barrier
  // that makes the unlocked interleaving — and therefore the loss — deterministic).
  // Serialized under the lock, every one of the 16 increments must survive.
  it('keeps all of 16 concurrent increments (persisted count is 16, not 1)', async () => {
    const { mutateWatchdogState, bumpHardBlocks } = await loadRuntimeModule();
    const statePath = path.join(tmpDir, 'state.json');

    const results = await Promise.all(
      Array.from({ length: 16 }, () =>
        mutateWatchdogState(
          statePath,
          async (state) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            bumpHardBlocks(state, 'TASK-901');
          },
          { deadlineMs: 30_000 },
        ),
      ),
    );

    expect(results.filter((outcome) => !outcome.ok)).toEqual([]);
    const persisted = await readJson(statePath);
    expect(persisted.hardBlocks['TASK-901']).toBe(16);
    expect(Object.keys(persisted).sort()).toEqual(['firstSeen', 'hardBlocks']);

    // No lock or temp residue after a fully contended run.
    const entries = await fs.readdir(tmpDir);
    expect(entries.filter((name) => name.endsWith('.lock') || name.includes('.tmp'))).toEqual([]);
  }, 30_000);

  it('safely reclaims a stale lock owner under the existing ownership rules', async () => {
    const { mutateWatchdogState } = await loadRuntimeModule();
    const statePath = path.join(tmpDir, 'state.json');
    const lockPath = await createLock(
      statePath,
      { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 60_000 },
      { ageMs: 60_000 },
    );
    let updaterRan = false;

    const outcome = await mutateWatchdogState(
      statePath,
      (state) => {
        updaterRan = true;
        state.hardBlocks['TASK-901'] = 7;
      },
      { deadlineMs: 5000 },
    );

    expect(outcome).toMatchObject({ ok: true });
    expect(updaterRan).toBe(true);
    const persisted = await readJson(statePath);
    expect(persisted.hardBlocks['TASK-901']).toBe(7);
    // Released cleanly after the critical section.
    await expect(fs.access(lockPath)).rejects.toThrow();
  }, 15_000);

  it('returns a typed lock-timeout outcome and never mutates unlocked when the deadline expires', async () => {
    const { mutateWatchdogState } = await loadRuntimeModule();
    const statePath = path.join(tmpDir, 'state.json');
    const before = { firstSeen: { 'TASK-901': 123 }, hardBlocks: { 'TASK-901': 5 } };
    await fs.writeFile(statePath, `${JSON.stringify(before, null, 1)}\n`, 'utf8');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(statePath, { pid, token: 'foreign-live-owner', ts: Date.now() });
    let updaterRan = false;

    const outcome = await mutateWatchdogState(
      statePath,
      (state) => {
        updaterRan = true;
        state.hardBlocks['TASK-901'] += 1;
      },
      { deadlineMs: 0 },
    );

    // Typed fail-open result: the caller picks the policy, the mutation never ran.
    expect(outcome).toMatchObject({ ok: false, reason: 'lock-timeout' });
    expect(updaterRan).toBe(false);
    expect(await readJson(statePath)).toEqual(before);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('foreign-live-owner');
    const entries = await fs.readdir(tmpDir);
    expect(entries.filter((name) => name.includes('.tmp'))).toEqual([]);
  }, 15_000);

  it('persists one update with the existing JSON schema preserved', async () => {
    const { mutateWatchdogState } = await loadRuntimeModule();
    const statePath = path.join(tmpDir, 'state.json');
    const before = { firstSeen: { 'TASK-901': 1000 }, hardBlocks: { 'TASK-901': 1 } };
    await fs.writeFile(statePath, `${JSON.stringify(before, null, 1)}\n`, 'utf8');

    const outcome = await mutateWatchdogState(statePath, (state) => {
      state.hardBlocks['TASK-901'] += 1;
      state.firstSeen['TASK-902'] = 2000;
    });

    const expected = {
      firstSeen: { 'TASK-901': 1000, 'TASK-902': 2000 },
      hardBlocks: { 'TASK-901': 2 },
    };
    expect(outcome).toEqual({ ok: true, state: expected });
    expect(await readJson(statePath)).toEqual(expected);

    const entries = await fs.readdir(tmpDir);
    expect(entries.filter((name) => name.endsWith('.lock') || name.includes('.tmp'))).toEqual([]);
  });

  // Acceptance criterion: temp files are cleaned after success AND failure. A failed
  // rename (state path is a directory) must not leak its temp file beside the state.
  it('cleans up the temp file when the state write fails', async () => {
    const { writeState } = await loadRuntimeModule();
    const statePath = path.join(tmpDir, 'blocked.json');
    await fs.mkdir(statePath, { recursive: true }); // rename onto a directory fails

    await expect(writeState(statePath, { firstSeen: {}, hardBlocks: {} })).resolves.toBeUndefined();

    const entries = await fs.readdir(tmpDir);
    expect(entries.filter((name) => name.includes('.tmp'))).toEqual([]);
  });
});
