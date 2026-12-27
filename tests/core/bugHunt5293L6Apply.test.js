import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyDiffResults } from '../../src/core/applyPlan.js';

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-apply-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('update keeps the owner file mode', () => {
  const update = async (before, templateMode) => {
    const target = path.join(dir, 'f');
    await fs.writeFile(target, 'old');
    await fs.chmod(target, before);
    await applyDiffResults([{ id: 'f', type: 'config', action: 'update', exists: true, targetPath: target, mergeStrategy: 'overwrite_with_backup', renderedContent: 'new', existingContent: 'old', mode: templateMode }], { projectRoot: dir });
    return (await fs.stat(target)).mode & 0o777;
  };

  it('does not widen a 0600 file', async () => {
    expect(await update(0o600, 0o644)).toBe(0o600);
  });

  it('still makes a shipped script executable', async () => {
    expect(await update(0o644, 0o755)).toBe(0o755);
  });
});
