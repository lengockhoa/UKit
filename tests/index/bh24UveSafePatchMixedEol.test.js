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
});
