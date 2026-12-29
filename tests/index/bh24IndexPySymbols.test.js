// A `from module import name` the index cannot match to a file stays a doubt: the project may load what no import shows, so
// the importer runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildGraph } from '../../template_project/.claude/ukit/index/uve.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const edge = (from, to, raw, optional = false) => ({ from, to, raw, kind: 'py-import', ...(optional ? { optional } : {}) });

function unresolvedIn(adminSource) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-symbol-'));
  roots.push(root);
  const sources = { 'app/__init__.py': '', 'app/models.py': 'class M: pass\n', 'app/admin.py': adminSource };
  fs.mkdirSync(path.join(root, 'app'));
  for (const [file, body] of Object.entries(sources)) fs.writeFileSync(path.join(root, file), body);
  const files = Object.keys(sources).map((filePath) => ({ filePath }));
  const imports = [
    edge('app/admin.py', './__init__.py', '.models'),
    edge('app/admin.py', './models.py', '.models'),
    edge('app/admin.py', '.models.M', '.models.M', true),
  ];
  return [...buildGraph(root, { files, imports, meta: {} }).unresolved.keys()];
}

describe('a name imported from a Python module', () => {
  it.each([
    '',
    'import asyncio, sys\nasyncio.create_subprocess_exec(sys.executable, "-m", "app.cli")\n',
  ])('keeps the importer in every selection (%j)', (line) => {
    expect(unresolvedIn(`from .models import M\n${line}`)).toEqual(['app/admin.py']);
  });
});
