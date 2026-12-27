import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { mineCoChanges, coChangeEdges } from '../../src/core/codeintel/cochange.js';
import { runDiagnostics } from '../../src/core/codeintel/diagnostics.js';

const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

function tmp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l10-lanes-'));
  roots.push(root);
  return root;
}

function put(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });

describe('codeintel lanes', () => {
  it('co-change peers are found when the project is a repo subfolder', async () => {
    const repo = tmp();
    git(repo, 'init', '-q');
    const root = path.join(repo, 'pkg/app');
    for (const n of [1, 2]) {
      put(root, 'src/a.js', `${n}\n`);
      put(root, 'src/b.js', `${n}\n`);
      git(repo, 'add', '.');
      git(repo, 'commit', '-qm', `c${n}`);
    }
    await mineCoChanges(root);
    const edges = await coChangeEdges(root, ['src/a.js']);
    expect(edges.map((e) => e.to)).toEqual(['src/b.js']);
  });

  it('does not report comments in JSONC config files as errors', async () => {
    const root = tmp();
    put(root, 'tsconfig.json', '{\n  // paths\n  "compilerOptions": { "strict": true, /* x */ "outDir": "d", },\n}\n');
    put(root, '.vscode/settings.json', '{\n  // editor\n  "editor.tabSize": 2\n}\n');
    put(root, 'bad.json', '{ "a": }\n');
    const found = await runDiagnostics(root, ['tsconfig.json', '.vscode/settings.json', 'bad.json']);
    expect(found.map((d) => d.file)).toEqual(['bad.json']);
  });
});
