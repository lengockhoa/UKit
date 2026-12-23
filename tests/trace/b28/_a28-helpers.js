// Shared helpers for the b28 lane A trace files (no test cases here). Reuses the b27
// real-CLI fixture and adds: a barrier race runner that can run ANY index CLI (refresh or
// query) with a custom child env, and a lock-holder child for cross-process attribution.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  cleanTmp, cli, field, git, hits, idx, indexDir, indexFingerprint, makeRepo, mkTmp, query,
  refresh, symbol, write, read, filesById, sha256, symbolRows, symbolNames, BASE_FILES, SOURCE_INDEX_DIR, REPO,
} from '../b27/_indexFixture.js';

export {
  cleanTmp, cli, field, git, hits, idx, indexDir, indexFingerprint, makeRepo, mkTmp, query,
  refresh, symbol, write, read, filesById, sha256, symbolRows, symbolNames, BASE_FILES, SOURCE_INDEX_DIR, REPO,
};

/** The real tests-map artifact is stored on disk as `tests-map.json` (artifact key
 * `testsMap` maps there in index-core), so a dedicated reader instead of the naive idx(). */
export const testsMapDoc = (root) => JSON.parse(fs.readFileSync(path.join(indexDir(root), 'tests-map.json'), 'utf8'));

export const B28_DIR = path.join(REPO, 'tests', 'trace', 'b28');
export const RACE_CHILD = path.join(B28_DIR, '_a28-race-child.mjs');
export const HOLDER_CHILD = path.join(B28_DIR, '_a28-holder-child.mjs');

export const BASE_ENV = {
  PATH: process.env.PATH,
  HOME: mkTmp('ukit-b28-home-'),
  UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9',
  UKIT_INDEX_EMBED_AUTO: '0',
};

export const newBarrier = () => mkTmp('ukit-b28-barrier-');

/** Spawn one barrier-released child that then runs a real index CLI module. mode is
 * 'query <text>' or 'refresh'; extraEnv is merged over BASE_ENV. Resolves {code, out, err, pid}. */
export function spawnRacer(barrier, mode, root, { extraEnv = {}, cliName = 'query-index.mjs' } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [RACE_CHILD, barrier, mode, cliName, root], {
      cwd: B28_DIR,
      env: { ...BASE_ENV, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err, pid: p.pid }));
  });
}

/** Release the barrier once every racer has signalled ready-<pid>. */
export async function waitBarrier(barrier, racers, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (!racers.every((r) => fs.existsSync(path.join(barrier, `ready-${r.pid}`)))) {
    if (Date.now() > deadline) throw new Error('barrier timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
  fs.writeFileSync(path.join(barrier, 'go'), '1');
}

/** Cross-process lock holder: a real separate process that acquires the REAL index-build
 * lock (same path + owner protocol index-core uses) through the real async-lock module,
 * signals ready, waits for `go`, then releases. */
export function spawnLockHolder(root) {
  const readyDir = mkTmp('ukit-b28-holder-');
  const child = spawn(process.execPath, [HOLDER_CHILD, root, readyDir], {
    cwd: B28_DIR,
    env: { ...BASE_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  return { child, readyDir, errText: () => err };
}

export async function waitHolderReady(readyDir, timeoutMs = 15000) {
  const ownerPath = path.join(readyDir, 'owner.json');
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // the holder may have created the file but not finished writing it
    try { return JSON.parse(fs.readFileSync(ownerPath, 'utf8')); } catch { /* not ready yet */ }
    if (Date.now() > deadline) throw new Error('holder never signalled ready');
    await new Promise((r) => setTimeout(r, 10));
  }
}

export const releaseHolder = (readyDir) => fs.writeFileSync(path.join(readyDir, 'go'), '1');

/** Spawn a process and resolve {code, out, err, pid} — for contenders whose pid must be known. */
export function runProc(args, { extraEnv = {}, cwd = B28_DIR } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, {
      cwd,
      env: { ...BASE_ENV, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err, pid: p.pid }));
  });
}
