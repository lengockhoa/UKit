import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../../src/core/fileOps.js';

// TASK-014 (C79-20, SPEC §5 FR-020): on EXDEV the publish must stay atomic —
// copy the fully-written payload UP to a sibling temp on the destination's
// mount (`<file>.exdev-*`), then same-layer rename onto the target. A direct
// copy onto the live target is the documented last resort only when that
// second rename also throws EXDEV; it must never be the first fallback because
// a crash mid-copy truncates the live file.

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-fileops-exdev-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function exdevError() {
  const error = new Error('EXDEV: cross-device link not permitted');
  error.code = 'EXDEV';
  return error;
}

function leftoverTemps(dir) {
  return fs.readdirSync(dir).filter((name) => name.includes('.tmp-') || name.includes('.exdev-'));
}

describe('writeFileAtomic EXDEV publish (TASK-014)', () => {
  it('publishes atomically via rename when no EXDEV occurs', async () => {
    const dir = mkTmp('happy');
    const filePath = path.join(dir, 'state.json');

    await writeFileAtomic(filePath, '{"ok":true}\n');

    expect(fs.readFileSync(filePath, 'utf8')).toBe('{"ok":true}\n');
    expect(leftoverTemps(dir)).toEqual([]);
  });

  it('copy-up + same-layer rename publishes atomically after a first EXDEV', async () => {
    const dir = mkTmp('copyup');
    const filePath = path.join(dir, 'state.json');

    const realRename = fsp.rename;
    const realCopyFile = fsp.copyFile;
    const renameCalls = [];
    const copyDests = [];
    vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      renameCalls.push([String(from), String(to)]);
      if (String(from).includes('.tmp-')) throw exdevError();
      return realRename(from, to);
    });
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (from, to) => {
      copyDests.push(String(to));
      return realCopyFile(from, to);
    });

    await writeFileAtomic(filePath, '{"exdev":true}\n');

    // Publish path: tmp → target fails EXDEV, sibling .exdev-* → target lands.
    expect(renameCalls).toHaveLength(2);
    expect(renameCalls[1][1]).toBe(filePath);
    expect(renameCalls[1][0]).toContain('.exdev-');
    expect(path.dirname(renameCalls[1][0])).toBe(dir);
    // The copy destination is the sibling temp — never the live target.
    expect(copyDests).toHaveLength(1);
    expect(copyDests[0]).toBe(renameCalls[1][0]);

    expect(fs.readFileSync(filePath, 'utf8')).toBe('{"exdev":true}\n');
    expect(leftoverTemps(dir)).toEqual([]);
  });

  it('falls back to direct copy only when the same-layer rename also throws EXDEV', async () => {
    const dir = mkTmp('double-exdev');
    const filePath = path.join(dir, 'state.json');

    const realRename = fsp.rename;
    const realCopyFile = fsp.copyFile;
    const copyDests = [];
    let renameCalls = 0;
    vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      renameCalls += 1;
      if (String(from).includes('.tmp-') || String(from).includes('.exdev-')) {
        throw exdevError();
      }
      return realRename(from, to);
    });
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (from, to) => {
      copyDests.push(String(to));
      return realCopyFile(from, to);
    });

    await writeFileAtomic(filePath, 'double-exdev\n');

    // Both renames (tmp→target, exdev→target) were attempted and refused.
    expect(renameCalls).toBe(2);
    // Copy-up happened first; the direct copy onto the live target is last.
    expect(copyDests).toHaveLength(2);
    expect(copyDests[0]).toContain('.exdev-');
    expect(copyDests[1]).toBe(filePath);

    expect(fs.readFileSync(filePath, 'utf8')).toBe('double-exdev\n');
    expect(leftoverTemps(dir)).toEqual([]);
  });

  it('never touches the live target when the copy-up write fails mid-copy', async () => {
    const dir = mkTmp('enospc');
    const filePath = path.join(dir, 'state.json');
    fs.writeFileSync(filePath, 'original\n');

    const copyDests = [];
    vi.spyOn(fsp, 'rename').mockImplementation(async () => {
      throw exdevError();
    });
    vi.spyOn(fsp, 'copyFile').mockImplementation(async (from, to) => {
      copyDests.push(String(to));
      const error = new Error('ENOSPC: no space left on device');
      error.code = 'ENOSPC';
      throw error;
    });

    await expect(writeFileAtomic(filePath, 'new-payload\n')).rejects.toMatchObject({
      code: 'ENOSPC',
    });

    // The copy targeted a sibling temp — the live file was never a copy dest
    // and still carries its original bytes.
    expect(copyDests).toHaveLength(1);
    expect(copyDests[0]).toContain('.exdev-');
    expect(copyDests[0]).not.toBe(filePath);
    expect(fs.readFileSync(filePath, 'utf8')).toBe('original\n');
    expect(leftoverTemps(dir)).toEqual([]);
  });
});
