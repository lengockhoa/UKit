import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// windows-latest CI (shadow run 48440246895): mkdir of a lock dir that another process is still
// removing fails with EPERM, not EEXIST. withAsyncLock threw it, the caller's update was lost
// (cacheUtilsConcurrency / stateFileLocks). On win32 EPERM/EACCES on the acquire is contention.
const MOD = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/async-lock.mjs')).href;

describe('lock contention on win32', () => {
  afterEach(() => vi.restoreAllMocks());

  it('isLockContention: EEXIST everywhere; EPERM/EACCES only on win32', async () => {
    const { isLockContention } = await import(MOD);
    const e = (code) => Object.assign(new Error(code), { code });
    expect(isLockContention(e('EEXIST'), 'linux')).toBe(true);
    expect(isLockContention(e('EPERM'), 'win32')).toBe(true);
    expect(isLockContention(e('EACCES'), 'win32')).toBe(true);
    expect(isLockContention(e('EPERM'), 'linux')).toBe(false);
    expect(isLockContention(e('EPERM'), 'darwin')).toBe(false);
    expect(isLockContention(e('ENOENT'), 'win32')).toBe(false);
    expect(isLockContention(undefined, 'win32')).toBe(false);
  });

  it.runIf(process.platform !== 'win32')('off win32 an EPERM acquire still throws (real permission error, not swallowed)', async () => {
    const { withAsyncLock } = await import(MOD);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lock-eperm-'));
    const target = path.join(dir, 'state.json');
    const real = fs.mkdir;
    vi.spyOn(fs, 'mkdir').mockImplementation(async (p, o) => {
      if (p === `${target}.lock`) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return real(p, o);
    });
    await expect(withAsyncLock(target, { deadlineMs: 200 }, async () => 1)).rejects.toMatchObject({ code: 'EPERM' });
  });

  it('on win32 a transient EPERM acquire waits and then enters the lock', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lock-eperm-'));
    const target = path.join(dir, 'state.json');
    const real = fs.mkdir;
    let fails = 2;
    vi.spyOn(fs, 'mkdir').mockImplementation(async (p, o) => {
      if (p === `${target}.lock` && fails > 0) { fails -= 1; throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); }
      return real(p, o);
    });
    const desc = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const { withAsyncLock } = await import(`${MOD}?win32-${Date.now()}`);
      const r = await withAsyncLock(target, { deadlineMs: 2000 }, async () => 'ran');
      expect(r).toEqual({ ok: true, value: 'ran' });
      expect(fails).toBe(0);
    } finally {
      Object.defineProperty(process, 'platform', desc);
    }
  });

  it('on win32 a persistent EPERM ends busy with the cause named, never runs the callback', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lock-eperm-'));
    const target = path.join(dir, 'state.json');
    const real = fs.mkdir;
    vi.spyOn(fs, 'mkdir').mockImplementation(async (p, o) => {
      if (p === `${target}.lock`) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return real(p, o);
    });
    const desc = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const { withAsyncLock } = await import(`${MOD}?win32-perm-${Date.now()}`);
      let ran = false;
      const r = await withAsyncLock(target, { deadlineMs: 150 }, async () => { ran = true; });
      expect(r).toMatchObject({ ok: false, reason: 'busy', cause: 'EPERM' });
      expect(ran).toBe(false);
    } finally {
      Object.defineProperty(process, 'platform', desc);
    }
  });
});
