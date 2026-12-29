import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { searchAnchor } from '../../template_project/.claude/ukit/index/anchor-search.mjs';
import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe('safe patch on a CRLF file', () => {
  it('accepts an anchor over two lines written with LF', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-patch-')));
    roots.push(root);
    fs.writeFileSync(path.join(root, 'a.js'), 'function a() {\r\n  return 1;\r\n}\r\n');
    await applySafePatch({ projectRoot: root, filePath: 'a.js', anchor: 'function a() {\n  return', oldString: 'return 1;', newString: 'return 2;' });
    expect(fs.readFileSync(path.join(root, 'a.js'), 'utf8')).toBe('function a() {\r\n  return 2;\r\n}\r\n');
  });

  it('finds the same kind of anchor with anchor search', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-anchor-')));
    roots.push(root);
    fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1;\r\nconst b = 2;\r\n');
    const found = await searchAnchor({ projectRoot: root, filePath: 'a.js', query: 'const a = 1;\nconst b = 2;' });
    expect(found).toMatchObject({ status: 'unique', count: 1 });
  });
});
