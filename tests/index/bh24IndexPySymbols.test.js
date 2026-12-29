// A name imported from a Python module is not a missing file. In a project that writes a way of loading a module no import shows
// (`python -m`, runpy, pickle, dotted settings strings), the doubt stays and the importer runs.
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
  it('is no doubt in a project that only imports', () => {
    expect(unresolvedIn('from .models import M\n')).toEqual([]);
  });

  it.each([
    'import pickle\n',
    'import subprocess\n',
    'from importlib import import_module\n',
    'HOOK = import_string("app.models.M")\n',
  ])('stays a doubt when the project writes %j', (line) => {
    expect(unresolvedIn(`from .models import M\n${line}`)).toEqual(['app/admin.py']);
  });
});
