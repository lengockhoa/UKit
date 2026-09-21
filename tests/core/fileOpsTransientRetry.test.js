import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../../src/core/fileOps.js';

// TASK-001 (C44): writeFileAtomic must retry transient fs errors (EAGAIN et al.)
// on the temp write, the rename, and the EXDEV copy+rm fallback — the same
// transient-open EAGAIN observed on the external APFS volume during handoff
// state-file writes.

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-fileops-retry-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function transientError(code = 'EAGAIN') {
  const error = new Error(`${code}: simulated transient fs error`);
  error.code = code;
  return error;
}

describe('writeFileAtomic transient retry (TASK-001)', () => {
  it('retries EAGAIN on rename and commits the file with correct content', async () => {
    const dir = mkTmp('rename');
    const filePath = path.join(dir, 'state.json');

    const realRename = fsp.rename;
    let failuresLeft = 1;
    vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        throw transientError('EAGAIN');
      }
      return realRename(from, to);
    });

    await writeFileAtomic(filePath, '{"ok":true}\n');

    expect(fs.readFileSync(filePath, 'utf8')).toBe('{"ok":true}\n');
    // No temp file is left behind after the retried commit.
    expect(fs.readdirSync(dir).filter((name) => name.includes('.tmp-'))).toEqual([]);
  });

  it('retries EAGAIN on the temp writeFile and commits', async () => {
    const dir = mkTmp('tempwrite');
    const filePath = path.join(dir, 'state.json');

    const realWriteFile = fsp.writeFile;
    let failuresLeft = 1;
    vi.spyOn(fsp, 'writeFile').mockImplementation(async (file, ...rest) => {
      if (String(file).includes('.tmp-') && failuresLeft > 0) {
        failuresLeft -= 1;
        throw transientError('EAGAIN');
      }
      return realWriteFile(file, ...rest);
    });

    await writeFileAtomic(filePath, 'payload\n');
    expect(fs.readFileSync(filePath, 'utf8')).toBe('payload\n');
  });
});
