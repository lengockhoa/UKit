import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { validateSupportBundle } from '../../../src/core/observability/support/import.js';
import { buildManifest } from '../../../src/core/observability/support/manifest.js';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function supportDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-import-'));
  dirs.push(dir);
  const files = { 'README.md': '# view\n', 'records.jsonl': '' };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(buildManifest({ files })));
  return dir;
}

describe('support folder import reads only what the manifest lists', () => {
  it('ignores a file of the user instead of refusing the folder', async () => {
    const dir = supportDir();
    fs.writeFileSync(path.join(dir, 'my-notes.txt'), 'mine\n');
    const res = await validateSupportBundle({ path: dir });
    expect(res.ok).toBe(true);
    expect(Object.keys(res.bundle.contents).sort()).toEqual(['README.md', 'records.jsonl']);
  });

  it('does not import an unlisted digest as evidence', async () => {
    const dir = supportDir();
    fs.writeFileSync(path.join(dir, 'digest-0000000000000000.md'), 'failed=true\n');
    const res = await validateSupportBundle({ path: dir });
    expect(res.ok).toBe(true);
    expect(res.bundle.digests).toEqual([]);
    expect(res.bundle.contents['digest-0000000000000000.md']).toBeUndefined();
  });

  it('is not refused over a big file that is not part of the view', async () => {
    const dir = supportDir();
    const big = path.join(dir, 'video.mov');
    fs.writeFileSync(big, '');
    fs.truncateSync(big, 17 * 1024 * 1024);
    const res = await validateSupportBundle({ path: dir });
    expect(res.ok).toBe(true);
    expect(res.bundle.report.files).toBe(2);
  });
});
