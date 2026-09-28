import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyDiffResults } from '../../src/core/applyPlan.js';

// TASK-C91-024 (W2-C8) — a post-write chmod failure must stay inside apply's
// error-tolerance policy: the write already committed atomically, so aborting
// the install at that point leaves a misleading half-failed run. Warn and keep
// going; the file content is already correct.

const tmpDirs = [];
async function mkTmp(prefix) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `ukit-apply-tol-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}

let warnSpy;

beforeEach(() => {
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  warnSpy.mockRestore();
  vi.restoreAllMocks();
  for (const dir of tmpDirs.splice(0)) {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

function entry(overrides = {}) {
  return {
    id: 'script.sh',
    targetPath: null, // filled by callers
    renderedContent: '#!/bin/sh\necho hi\n',
    mergeStrategy: 'overwrite_with_backup',
    type: 'file',
    action: 'create',
    exists: false,
    mode: 0o755,
    ...overrides,
  };
}

describe('applyDiffResults — post-write chmod tolerance (W2-C8)', () => {
  it('chmod EPERM after a successful atomic write warns and does not abort', async () => {
    const dir = await mkTmp('eperm');
    const targetA = path.join(dir, 'a.sh');
    const targetB = path.join(dir, 'b.sh');

    vi.spyOn(fsp, 'chmod').mockRejectedValue(Object.assign(new Error('EPERM'), { code: 'EPERM' }));

    const diffResults = [
      entry({ id: 'a.sh', targetPath: targetA }),
      entry({ id: 'b.sh', targetPath: targetB }),
    ];

    const { writes } = await applyDiffResults(diffResults, { projectRoot: dir });

    // Both writes committed despite chmod failing on each.
    expect(writes).toHaveLength(2);
    await expect(fsp.readFile(targetA, 'utf8')).resolves.toBe('#!/bin/sh\necho hi\n');
    await expect(fsp.readFile(targetB, 'utf8')).resolves.toBe('#!/bin/sh\necho hi\n');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('chmod'));
  });

  it('chmod ENOENT (target raced away) warns and does not abort', async () => {
    const dir = await mkTmp('enoent');
    const target = path.join(dir, 'gone.sh');
    vi.spyOn(fsp, 'chmod').mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    const { writes } = await applyDiffResults(
      [entry({ targetPath: target })],
      { projectRoot: dir },
    );

    expect(writes).toHaveLength(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('chmod'));
  });

  it('successful chmod still applies the requested mode', async () => {
    if (process.platform === 'win32') return;
    const dir = await mkTmp('mode');
    const target = path.join(dir, 'ok.sh');

    await applyDiffResults([entry({ targetPath: target })], { projectRoot: dir });

    const stat = await fsp.stat(target);
    // eslint-disable-next-line no-bitwise
    expect(stat.mode & 0o777).toBe(0o755);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
