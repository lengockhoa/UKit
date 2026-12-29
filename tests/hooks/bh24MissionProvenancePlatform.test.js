import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindHandoffRun, claimHandoffResume } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

// Windows cannot flush a directory handle and exFAT/FAT have no hard links: a handoff must still bind and resume there.
let dir;
const platform = process.platform;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-prov-')); });
afterEach(async () => {
  vi.restoreAllMocks();
  Object.defineProperty(process, 'platform', { value: platform });
  await fs.rm(dir, { recursive: true, force: true });
});

const fail = (code) => Object.assign(new Error(`${code}: simulated`), { code });
const id = (n) => ({ projectRoot: dir, sessionId: `s${n}`, taskInstanceId: `t${n}`, routeGeneration: `g${n}`, runId: 'handoff-a' });

async function bindAndResume() {
  await bindHandoffRun(id(1));
  await bindHandoffRun(id(1));
  expect((await claimHandoffResume(id(2))).generation).toBe(1);
  await expect(bindHandoffRun(id(3))).rejects.toThrow('handoff provenance conflict');
}

function refuseDirectorySync(code) {
  const open = fs.open;
  vi.spyOn(fs, 'open').mockImplementation(async (file, flags, ...rest) => {
    const handle = await open(file, flags, ...rest);
    if (flags === 'r' && (await handle.stat()).isDirectory()) handle.sync = async () => { throw fail(code); };
    return handle;
  });
}

describe('handoff authority on limited platforms', () => {
  it('binds and resumes where Windows refuses to flush a directory', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    refuseDirectorySync('EPERM');
    await bindAndResume();
  });

  it('still fails closed when a directory flush fails elsewhere', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    refuseDirectorySync('EPERM');
    await expect(bindHandoffRun(id(1))).rejects.toThrow('EPERM');
  });

  it('binds and resumes on a volume without hard links', async () => {
    vi.spyOn(fs, 'link').mockRejectedValue(fail('ENOTSUP'));
    await bindAndResume();
  });
});
