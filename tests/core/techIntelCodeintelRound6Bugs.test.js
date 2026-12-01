import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { impactSet } from '../../src/core/codeintel/impact.js';
import { mineCoChanges } from '../../src/core/codeintel/cochange.js';
import { scanManifest } from '../../src/core/codeintel/manifest.js';
import { runDiagnostics } from '../../src/core/codeintel/diagnostics.js';
import { TypeScriptSemanticProvider } from '../../src/core/codeintel/semanticProvider.js';

let tmpDir;
let outerDir;

beforeEach(async () => {
  outerDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r6-'));
  tmpDir = path.join(outerDir, 'proj');
  await fs.mkdir(tmpDir);
});

afterEach(async () => {
  await fs.rm(outerDir, { recursive: true, force: true });
});

function git(rootDir, args) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' });
}

describe('round 6: codeintel bugs', () => {
  it('semantic: symbol starting with $ is located (\\b fails before $)', async () => {
    await fs.writeFile(path.join(tmpDir, 'a.js'), 'const $el = 1;\nuse($el);\n');
    const positions = [];
    const ts = {
      createLanguageService: () => ({
        getDefinitionAtPosition: (fileName, pos) => {
          positions.push(pos);
          return [{ fileName, textSpan: { start: pos, length: 3 } }];
        },
        dispose() {},
      }),
    };
    const provider = new TypeScriptSemanticProvider({ projectRoot: tmpDir, loader: async () => ts });
    const edges = await provider.resolve('$el', { file: 'a.js', mode: 'definition' });
    expect(positions.length).toBeGreaterThan(0);
    expect(edges.length).toBeGreaterThan(0);
  });

  it('semantic: ctx.file outside the project root is never read', async () => {
    const secret = path.join(outerDir, 'secret.ts');
    await fs.writeFile(secret, 'const leak = 1;\n');
    const read = [];
    const ts = {
      createLanguageService: (host) => ({
        getDefinitionAtPosition: (fileName) => {
          read.push(host.readFile(fileName));
          return [{ fileName, textSpan: { start: 0, length: 3 } }];
        },
        dispose() {},
      }),
    };
    const provider = new TypeScriptSemanticProvider({ projectRoot: tmpDir, loader: async () => ts });
    const edges = await provider.resolve('leak', { file: '../secret.ts', mode: 'definition' });
    expect(read).toEqual([]);
    expect((edges ?? []).length).toBe(0);
  });

  it('cochange: file names containing | do not merge distinct pairs', async () => {
    git(tmpDir, ['init', '-q']);
    git(tmpDir, ['config', 'user.email', 't@example.com']);
    git(tmpDir, ['config', 'user.name', 'T']);
    git(tmpDir, ['config', 'commit.gpgsign', 'false']);
    const commit = async (files, msg) => {
      for (const f of files) await fs.writeFile(path.join(tmpDir, f), `${msg} ${f}\n`);
      git(tmpDir, ['add', '-A']);
      git(tmpDir, ['commit', '-q', '-m', msg]);
    };
    // pair1 = ("x|y","z"), pair2 = ("x","y|z"): both stringify to "x|y|z"
    await commit(['x|y', 'z'], 'one');
    await commit(['x', 'y|z'], 'two');
    const artifact = await mineCoChanges(tmpDir);
    expect(artifact.pairs.length).toBe(2);
    expect(artifact.pairs.every((p) => p.count === 1)).toBe(true);
  });

  it('impact: no edge points at a node dropped by maxNodes', async () => {
    const dir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(dir, { recursive: true });
    const write = (name, payload) => fs.writeFile(
      path.join(dir, name), JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }),
    );
    await write('files.json', { items: ['src/a.js', 'src/b.js', 'src/c.js'].map((filePath) => ({ filePath })) });
    await write('imports.json', {
      items: [
        { from: 'src/b.js', to: './a.js', kind: 'import' },
        { from: 'src/c.js', to: './a.js', kind: 'import' },
      ],
    });
    const result = await impactSet(tmpDir, ['src/a.js'], { depth: 2, maxNodes: 1, direction: 'dependents' });
    const known = new Set([...result.nodes.map((n) => n.file), 'src/a.js']);
    expect(result.truncated).toBe(true);
    for (const e of result.edges) {
      expect(known.has(e.to)).toBe(true);
    }
  });

  it('manifest: .gitignore ** matches across directories', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'docs/**/gen.js\n');
    await fs.mkdir(path.join(tmpDir, 'docs/a/b'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs/a/b/gen.js'), 'x');
    await fs.writeFile(path.join(tmpDir, 'docs/a/b/keep.js'), 'x');
    const { files } = await scanManifest(tmpDir);
    const paths = files.map((f) => f.path);
    expect(paths).toContain('docs/a/b/keep.js');
    expect(paths).not.toContain('docs/a/b/gen.js');
  });

  it('manifest: .gitignore ? matches exactly one character', async () => {
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'tmp?.log\n');
    await fs.writeFile(path.join(tmpDir, 'tmp1.log'), 'x');
    await fs.writeFile(path.join(tmpDir, 'tmp12.log'), 'x');
    const paths = (await scanManifest(tmpDir)).files.map((f) => f.path);
    expect(paths).not.toContain('tmp1.log');
    expect(paths).toContain('tmp12.log');
  });

  it('diagnostics: valid JSON with a UTF-8 BOM is not reported as an error', async () => {
    await fs.writeFile(path.join(tmpDir, 'c.json'), '﻿{"a":1}\n');
    const out = await runDiagnostics(tmpDir, ['c.json']);
    const list = Array.isArray(out) ? out : (out.diagnostics ?? []);
    expect(list).toEqual([]);
  });
});
