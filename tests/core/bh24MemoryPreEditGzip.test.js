import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { execSync } from 'node:child_process';

import { backupIfNeeded } from '../../template_project/.claude/ukit/index/pre-edit-backup.mjs';
import { verifyPostEdit } from '../../template_project/.claude/ukit/index/post-edit-verify.mjs';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('a large pre-edit backup', () => {
  it('is stored gzipped, gives back the exact bytes and still serves the delta check', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-gz-'));
    const file = path.join(root, 'my scripts/big.mjs');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const before = Array.from({ length: 4000 }, (_, i) => `const giá_trị${i} = ${i};\r\n`).join('');
    await fs.writeFile(file, before);
    const payload = { tool_name: 'Edit', tool_input: { file_path: file } };

    const backed = await backupIfNeeded({ projectRoot: root, payload });
    expect(backed.rollbackPath).toMatch(/-before\.gz$/);
    const stored = await fs.readFile(path.join(root, backed.rollbackPath));
    expect(stored.length).toBeLessThan(Buffer.byteLength(before) / 2);
    expect(gunzipSync(stored).toString('utf8')).toBe(before);

    await fs.writeFile(file, `${before}const thêm = 1;\r\n`);
    const verified = await verifyPostEdit({ projectRoot: root, payload });
    expect(verified.status).toBe('ok');

    // The command in the BLOCKED message writes the copy back without gzip or `>`.
    const good = await fs.readFile(file);
    await backupIfNeeded({ projectRoot: root, payload });
    await fs.writeFile(file, good.toString('utf8').replace(/giá_trị/g, 'other'));
    const blocked = await verifyPostEdit({ projectRoot: root, payload });
    expect(blocked.status).toBe('blocked');
    execSync(blocked.message.match(/writes it back: (node -e .*)\)\./)[1], { cwd: os.tmpdir(), timeout: 20000 });
    expect((await fs.readFile(file)).equals(good)).toBe(true);
  });
});
