import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { applySafePatch } from '../../template_project/.claude/ukit/index/safe-patch.mjs';

let root;

afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('safe patch on a file with mixed line endings', () => {
  it('takes LF text for CRLF lines and leaves the other lines as they were', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uve-sp-'));
    fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1;\r\nconst b = 2;\r\nconst c = 3;\nx\r\n');

    await applySafePatch({
      projectRoot: root,
      filePath: 'a.js',
      anchor: 'const a = 1;\nconst b = 2;',
      oldString: 'const a = 1;\nconst b = 2;',
      newString: 'const a = 9;\nconst b = 8;',
    });

    expect(fs.readFileSync(path.join(root, 'a.js'), 'utf8')).toBe('const a = 9;\r\nconst b = 8;\r\nconst c = 3;\nx\r\n');
  });

  const patch = async (text, oldString, newString, anchor = oldString) => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uve-sp-'));
    fs.writeFileSync(path.join(root, 'a.js'), text);
    await applySafePatch({ projectRoot: root, filePath: 'a.js', anchor, oldString, newString });
    return fs.readFileSync(path.join(root, 'a.js'), 'utf8');
  };

  it('keeps the ending of each line of a block that mixes them', async () => {
    expect(await patch('a\r\nb\nc\r\nz\n', 'a\nb\nc', 'A\nb\nc', 'a')).toBe('A\r\nb\nc\r\nz\n');
  });

  it('keeps the endings around a line added inside the block', async () => {
    expect(await patch('a\r\nb\nc\r\nz\n', 'a\nb\nc', 'a\nnew\nb\nc', 'a')).toBe('a\r\nnew\nb\nc\r\nz\n');
  });

  it.each([
    ['a line inserted', 'a\r\nb\r\nc\nd\r\n', 'A\nx\nb\nc\nD'],
    ['a line deleted', 'a\r\nb\nc\r\nd\r\n', 'A\nc\nD'],
    ['one inserted and one deleted', 'a\nb\r\nc\nd\r\n', 'A\nx\nb\nD'],
  ])('refuses when both ends change and a kept line would take another ending: %s', async (_label, text, newString) => {
    await expect(patch(text, 'a\nb\nc\nd', newString, 'a')).rejects.toThrow('expected exactly 1');
    expect(fs.readFileSync(path.join(root, 'a.js'), 'utf8')).toBe(text);
  });

  it('refuses a block that is found at two overlapping places', async () => {
    await expect(patch('x\r\ny\nx\ny\r\nx', 'x\ny\nx', 'Z', 'x\r\ny')).rejects.toThrow('expected exactly 1');
  });
});
