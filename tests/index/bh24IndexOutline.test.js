// The file outline accepts ./x and absolute paths, not only the stored relative one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCodeIndex, getFileOutline } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

let root;
beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-outline-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/main.js'), 'export function main() {}\n');
  await buildCodeIndex({ rootDir: root });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('getFileOutline paths', () => {
  it.each([['./src/main.js', () => './src/main.js'], ['an absolute path', () => path.join(root, 'src/main.js')]])('reads %s', async (_label, filePath) => {
    const rows = await getFileOutline({ rootDir: root, filePath: filePath() });
    expect(rows.map((row) => row.name)).toEqual(['main']);
  });
});
