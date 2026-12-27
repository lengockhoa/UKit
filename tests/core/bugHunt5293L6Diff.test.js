import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffInstallPlan } from '../../src/core/diffPlan.js';

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-diff-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

describe('a CRLF checkout is not drift', () => {
  const actionFor = async (name, mergeStrategy) => {
    const targetPath = path.join(dir, name);
    await fs.writeFile(targetPath, 'a\r\nb\r\n');
    const [result] = await diffInstallPlan({ entries: [{ id: name, type: 'config', targetPath, mergeStrategy, renderedContent: 'a\nb\n' }] });
    return result.action;
  };

  it.each(['overwrite_with_backup', 'managed_template'])('%s: unchanged', async (strategy) => {
    expect(await actionFor('doc.md', strategy)).toBe('unchanged');
  });

  it('keeps a CRLF .omp/config.yml the merge would only re-terminate', async () => {
    await fs.mkdir(path.join(dir, '.omp'));
    const yaml = 'tools:\n  approval:\n    bash: allow\ncompaction:\n  enabled: true\n';
    const targetPath = path.join(dir, '.omp', 'config.yml');
    await fs.writeFile(targetPath, yaml.replace(/\n/g, '\r\n'));
    const [result] = await diffInstallPlan({ entries: [{ id: 'omp-config', type: 'config', targetPath, mergeStrategy: 'overwrite_with_backup', renderedContent: yaml }] });
    expect(result.action).toBe('unchanged');
  });

  it('still rewrites a shell script bash could not run', async () => {
    expect(await actionFor('hook.sh', 'overwrite_with_backup')).toBe('update');
  });
});
