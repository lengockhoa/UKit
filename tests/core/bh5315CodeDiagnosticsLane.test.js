import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { compileContext } from '../../src/core/codeintel/compiler.js';
import { computeIdentity, writeSnapshot } from '../../src/core/codeintel/freshness.js';

// No shipped hook writes .cache/index/dirty.json, so the diagnostics lane of
// `ukit code` (on by default, also `--diagnostics`) never checked a file.
const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'ignore' });

function project({ withGit }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh5315-diag-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = 1;\n');
  fs.writeFileSync(path.join(root, 'src', 'ok.js'), 'const ok = 2;\n');
  if (withGit) {
    git(root, 'init', '-q');
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'i');
  }
  return root;
}

const diagnosticsOf = (packet) => packet.next_actions.filter((a) => a && a.kind === 'diagnostic');

describe('code diagnostics lane without a dirty.json', () => {
  it('reports a syntax error in a file changed since the index (git)', async () => {
    const root = project({ withGit: true });
    await buildCodeIndex({ rootDir: root });
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = (;\n');
    const packet = await compileContext(root, 'a', { diagnostics: true });
    const diags = diagnosticsOf(packet);
    expect(diags.map((d) => d.file)).toEqual(['src/a.js']);
    expect(diags[0].severity).toBe('error');
  });

  it('reports a file changed since the snapshot without git, and only that one', async () => {
    const root = project({ withGit: false });
    await buildCodeIndex({ rootDir: root });
    await writeSnapshot(root, await computeIdentity(root, { incremental: false }));
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = (;\n');
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(root, 'src', 'a.js'), future, future);
    const packet = await compileContext(root, 'a', { diagnostics: true });
    expect(diagnosticsOf(packet).map((d) => d.file)).toEqual(['src/a.js']);
  });

  it('checks nothing without git and without a snapshot', async () => {
    const root = project({ withGit: false });
    await buildCodeIndex({ rootDir: root });
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = (;\n');
    const packet = await compileContext(root, 'a', { diagnostics: true });
    expect(diagnosticsOf(packet)).toEqual([]);
  });

  it('stays off when diagnostics are disabled', async () => {
    const root = project({ withGit: true });
    await buildCodeIndex({ rootDir: root });
    fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const a = (;\n');
    const packet = await compileContext(root, 'a', { diagnostics: false });
    expect(diagnosticsOf(packet)).toEqual([]);
  });
});
