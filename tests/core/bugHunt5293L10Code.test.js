import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runCode } from '../../src/cli/commands/code.js';
import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

function seed() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l10-code-'));
  roots.push(root);
  const artifacts = {
    [INDEX_ARTIFACTS.files]: ['src/a.js', 'src/b.js', 'src/usesA.js', 'src/usesB.js'].map((filePath) => ({ filePath })),
    [INDEX_ARTIFACTS.symbols]: [{ name: 'toggle', type: 'function', filePath: 'src/a.js', line: 1 }],
    [INDEX_ARTIFACTS.imports]: [
      { from: 'src/usesA.js', to: './a.js', kind: 'import' },
      { from: 'src/usesB.js', to: './b.js', kind: 'import' },
    ],
  };
  for (const [name, items] of Object.entries(artifacts)) {
    const file = getArtifactPath(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, items }));
  }
  return root;
}

async function packet(root, argv) {
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(line);
  try {
    await runCode({ projectRoot: root, argv });
  } finally {
    console.log = original;
  }
  return JSON.parse(lines.join('\n'));
}

describe('ukit code', () => {
  it('searches a query that reads like a trivial edit word', async () => {
    const result = await packet(seed(), ['search', 'toggle', '--json']);
    expect(result.anchors.map((a) => a.path)).toContain('src/a.js');
  });

  it.each([[[]], [['--depth', '1']]])('reports only the dependents of the named file %j', async (extra) => {
    const result = await packet(seed(), ['impact', 'src/a.js', ...extra, '--json']);
    const edges = JSON.stringify(result.relations);
    expect(edges).toContain('src/usesA.js');
    expect(edges).not.toContain('src/usesB.js');
  });
});
