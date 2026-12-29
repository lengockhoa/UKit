import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildGraph } from '../../template_project/.claude/ukit/index/uve.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const edge = (from, to, raw, optional = false) => ({ from, to, raw, kind: 'py-import', ...(optional ? { optional } : {}) });

describe('a name imported from a Python module', () => {
  const unresolved = (files, imports) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-symbol-'));
    roots.push(root);
    return [...buildGraph(root, { files: files.map((filePath) => ({ filePath })), imports, meta: {} }).unresolved.keys()];
  };

  it('is not a missing file', () => {
    expect(unresolved(['app/__init__.py', 'app/models.py', 'app/admin.py'], [
      edge('app/admin.py', './__init__.py', '.models'),
      edge('app/admin.py', './models.py', '.models'),
      edge('app/admin.py', '.models.M', '.models.M', true),
    ])).toEqual([]);
  });

  it('stays unresolved under a package, where it can be a missing submodule', () => {
    expect(unresolved(['app/__init__.py', 'app/admin.py'], [
      edge('app/admin.py', './__init__.py', '.'),
      edge('app/admin.py', '.signals', '.signals', true),
    ])).toEqual(['app/admin.py']);
  });
});
