import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

// TASK-001 (C44): transient filesystem errors (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE)
// observed on the external APFS volume must be retried inside the caller's
// existing budget instead of escaping as raw errno throws. The shared helper
// lives in async-lock.mjs (one backoff policy, no drift) and is applied to the
// lock protocol, writeFileAtomic, and the stale-spec-check target reads.

const PROJECT_ROOT = path.resolve(process.cwd());
const ASYNC_LOCK_MODULE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'async-lock.mjs',
);
const STALE_SPEC_MODULE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'stale-spec-check.mjs',
);

function loadLockModule() {
  return import(pathToFileURL(ASYNC_LOCK_MODULE).href);
}

function loadStaleSpecModule() {
  return import(pathToFileURL(STALE_SPEC_MODULE).href);
}

function transientError(code = 'EAGAIN') {
  const error = new Error(`${code}: simulated transient fs error`);
  error.code = code;
  return error;
}

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-transient-retry-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('withTransientFsRetry (TASK-001)', () => {
  it('returns the op result on first success and calls op once', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const op = vi.fn(async () => 'ok');

    await expect(withTransientFsRetry(op)).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('retries a transient EAGAIN once then resolves the value', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const op = vi.fn()
      .mockRejectedValueOnce(transientError('EAGAIN'))
      .mockResolvedValue('ok');

    await expect(withTransientFsRetry(op)).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(2);
  });

  it('throws a non-transient code immediately without retrying', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const op = vi.fn(async () => {
      throw transientError('EACCES');
    });

    await expect(withTransientFsRetry(op)).rejects.toMatchObject({ code: 'EACCES' });
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('aborts when the deadline is shorter than one backoff and rethrows the last error', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const op = vi.fn(async () => {
      throw transientError('EAGAIN');
    });

    const startedAt = Date.now();
    await expect(
      withTransientFsRetry(op, { deadlineMs: 5, baseDelayMs: 50 }),
    ).rejects.toMatchObject({ code: 'EAGAIN' });
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('stops retrying when the signal aborts mid-backoff', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const controller = new AbortController();
    const op = vi.fn(async () => {
      controller.abort();
      throw transientError('EAGAIN');
    });

    await expect(
      withTransientFsRetry(op, { signal: controller.signal, baseDelayMs: 500 }),
    ).rejects.toMatchObject({ code: 'EAGAIN' });
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('rejects immediately on a pre-aborted signal without calling op', async () => {
    const { withTransientFsRetry } = await loadLockModule();
    const controller = new AbortController();
    controller.abort();
    const op = vi.fn(async () => 'ok');

    await expect(
      withTransientFsRetry(op, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(op).not.toHaveBeenCalled();
  });
});

describe('checkStaleSpec transient target reads (TASK-001)', () => {
  const TARGET_CONTENT = 'hello world\n';

  async function makeProject() {
    const projectRoot = path.join(tmpDir, 'project');
    await fs.mkdir(projectRoot, { recursive: true });
    const target = path.join(projectRoot, 'src', 'thing.js');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, TARGET_CONTENT, 'utf8');
    return { projectRoot, target };
  }

  function editPayload(target) {
    return {
      tool_name: 'Edit',
      tool_input: { file_path: target, old_string: 'hello' },
    };
  }

  it('retries EAGAIN on analyzeTextFile and still returns a verdict', async () => {
    const { checkStaleSpec } = await loadStaleSpecModule();
    const { projectRoot, target } = await makeProject();

    const realReadFile = fs.readFile;
    let failuresLeft = 2;
    vi.spyOn(fs, 'readFile').mockImplementation(async (filePath, ...rest) => {
      if (String(filePath) === target && failuresLeft > 0) {
        failuresLeft -= 1;
        throw transientError('EAGAIN');
      }
      return realReadFile(filePath, ...rest);
    });

    const verdict = await checkStaleSpec({ projectRoot, payload: editPayload(target) });
    expect(verdict).toMatchObject({ status: 'ok', specStatus: 'exact' });
  });

  it('retries EAGAIN on the existence probe and still returns a verdict', async () => {
    const { checkStaleSpec } = await loadStaleSpecModule();
    const { projectRoot, target } = await makeProject();

    const realAccess = fs.access;
    let failuresLeft = 1;
    vi.spyOn(fs, 'access').mockImplementation(async (filePath, ...rest) => {
      if (String(filePath) === target && failuresLeft > 0) {
        failuresLeft -= 1;
        throw transientError('EAGAIN');
      }
      return realAccess(filePath, ...rest);
    });

    const verdict = await checkStaleSpec({ projectRoot, payload: editPayload(target) });
    // A transient EAGAIN must not silently degrade "exists" into "new-file" —
    // that would skip the stale-spec check on a file that is actually there.
    expect(verdict).toMatchObject({ status: 'ok', specStatus: 'exact' });
  });
});
