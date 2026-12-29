// A name imported from a Python module reads as a file that is not there, so the test runs. That also covers loading the graph
// cannot see (`python -m`, runpy, pkgutil, dotted strings, pickle), so it stays until those have a fallback of their own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildGraph } from '../../template_project/.claude/ukit/index/uve.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const edge = (from, to, raw, optional = false) => ({ from, to, raw, kind: 'py-import', ...(optional ? { optional } : {}) });

describe('a name imported from a Python module', () => {
  it('keeps the importer in every selection', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-symbol-'));
    roots.push(root);
    const files = ['app/__init__.py', 'app/models.py', 'app/admin.py'].map((filePath) => ({ filePath }));
    const imports = [
      edge('app/admin.py', './__init__.py', '.models'),
      edge('app/admin.py', './models.py', '.models'),
      edge('app/admin.py', '.models.M', '.models.M', true),
    ];

    expect([...buildGraph(root, { files, imports, meta: {} }).unresolved.keys()]).toEqual(['app/admin.py']);
  });
});
