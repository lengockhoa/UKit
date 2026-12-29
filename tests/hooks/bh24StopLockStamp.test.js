import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

let root;
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

describe('a lock whose owner file cannot be written', () => {
  it('says the storage failed, so the caller does not wait for a holder that is not there', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-stamp-'));
    vi.spyOn(fs, 'writeFile').mockRejectedValue(Object.assign(new Error('full'), { code: 'ENOSPC' }));
    let ran = false;
    const outcome = await withAsyncLock(path.join(root, 'state.json'), {}, async () => { ran = true; });
    expect(outcome).toMatchObject({ ok: false, reason: 'busy', unstamped: 'ENOSPC' });
    expect(ran).toBe(false);
    await expect(fs.access(path.join(root, 'state.json.lock'))).rejects.toThrow();
  });
});
