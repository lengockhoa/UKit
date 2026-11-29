// Volumes without hard links (exFAT/FAT32, some network shares): linkSync fails with EPERM/ENOTSUP.
// The embed lock must still be acquirable (O_EXCL fallback) and still exclusive.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';

vi.mock('node:fs', async (orig) => {
  const real = await orig();
  const linkSync = () => { const e = new Error('link not supported'); e.code = 'EPERM'; throw e; };
  return { ...real, default: { ...real.default, linkSync }, linkSync };
});

const realFs = await vi.importActual('node:fs');
const { acquireEmbedLock, releaseEmbedLock } = await import('../../src/index/semanticLane.js');

let dir;
beforeEach(() => { dir = realFs.mkdtempSync(path.join(os.tmpdir(), 'ukit-nolink-')); });
afterEach(() => { realFs.rmSync(dir, { recursive: true, force: true }); });

describe('embed lock without hard links', () => {
  it('acquires via the exclusive-write fallback and stays exclusive', () => {
    const a = acquireEmbedLock(dir);
    expect(a).toBeTruthy();
    expect(acquireEmbedLock(dir)).toBeNull(); // live holder (this pid) is never stolen
    expect(releaseEmbedLock(dir, a)).toBe(true);
    const b = acquireEmbedLock(dir);
    expect(b).toBeTruthy();
    releaseEmbedLock(dir, b);
  });

  it('takes over a dead-pid lock via the fallback reaper mutex', () => {
    realFs.writeFileSync(path.join(dir, 'embed.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, token: 'dead' }));
    const t = acquireEmbedLock(dir);
    expect(t).toBeTruthy();
    expect(JSON.parse(realFs.readFileSync(path.join(dir, 'embed.lock'), 'utf8')).token).toBe(t);
    expect(realFs.readdirSync(dir).filter((f) => f !== 'embed.lock')).toEqual([]);
  });
});
