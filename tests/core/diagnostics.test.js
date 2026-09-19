import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { runDiagnostics } from '../../src/core/codeintel/diagnostics.js';
import { compileContext } from '../../src/core/codeintel/compiler.js';
import { validatePacket } from '../../src/core/codeintel/packet.js';
import { getDirtyPath } from '../../src/core/codeintel/invalidation.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-diagnostics-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeFile(relPath, content) {
  const abs = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content);
  return relPath;
}

async function writeDirty(paths) {
  const dirtyPath = getDirtyPath(tmpDir);
  await fs.mkdir(path.dirname(dirtyPath), { recursive: true });
  await fs.writeFile(
    dirtyPath,
    JSON.stringify({ schemaVersion: 1, paths, saturated: false, updatedAt: '2026-01-01T00:00:00Z' }),
  );
}

describe('runDiagnostics', () => {
  it('reports a syntax diagnostic for a broken .js file', async () => {
    await writeFile('src/broken.js', 'function (\n');
    const diags = await runDiagnostics(tmpDir, ['src/broken.js']);
    expect(diags.length).toBe(1);
    expect(diags[0].file).toBe('src/broken.js');
    expect(diags[0].severity).toBe('error');
    expect(diags[0].source).toBe('syntax');
    expect(typeof diags[0].message).toBe('string');
    expect(diags[0].message.length).toBeGreaterThan(0);
  });

  it('reports a json diagnostic for a malformed .json file', async () => {
    await writeFile('data/bad.json', '{ "a": ');
    const diags = await runDiagnostics(tmpDir, ['data/bad.json']);
    expect(diags.length).toBe(1);
    expect(diags[0].source).toBe('json');
    expect(diags[0].severity).toBe('error');
    expect(diags[0].file).toBe('data/bad.json');
  });

  it('emits a warning diagnostic (never hangs, never throws) when the spawn times out', async () => {
    await writeFile('src/ok.js', 'export const x = 1;\n');
    const fakeSpawn = () => ({ status: null, signal: 'SIGTERM', error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }), stderr: '', stdout: '' });
    const diags = await runDiagnostics(tmpDir, ['src/ok.js'], { timeoutMs: 1, _spawn: fakeSpawn });
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe('warning');
    expect(diags[0].file).toBe('src/ok.js');
  });

  it('skips non-js/json extensions and missing files silently', async () => {
    await writeFile('docs/readme.md', '# hi\n');
    const diags = await runDiagnostics(tmpDir, ['docs/readme.md', 'img/logo.png', 'src/missing.js']);
    expect(diags).toEqual([]);
  });

  it('returns no diagnostics for clean files and preserves input order', async () => {
    await writeFile('src/a.js', 'export const a = 1;\n');
    await writeFile('src/b.mjs', 'export const b = 2;\n');
    await writeFile('data/ok.json', '{"a":1}\n');
    const diags = await runDiagnostics(tmpDir, ['src/a.js', 'src/b.mjs', 'data/ok.json']);
    expect(diags).toEqual([]);
  });
});

describe('compileContext diagnostics next_actions', () => {
  it('adds {kind:"stale"} and {kind:"diagnostic"} entries when dirty set has a broken file', async () => {
    await writeFile('src/broken.js', 'function (\n');
    await writeDirty(['src/broken.js']);

    const packet = await compileContext(tmpDir, 'fix broken', { diagnostics: true });

    expect(validatePacket(packet).ok).toBe(true);
    const stale = packet.next_actions.filter((n) => n && typeof n === 'object' && n.kind === 'stale');
    const diag = packet.next_actions.filter((n) => n && typeof n === 'object' && n.kind === 'diagnostic');
    expect(stale.length).toBe(1);
    expect(stale[0].files).toContain('src/broken.js');
    expect(diag.length).toBeGreaterThan(0);
    expect(diag[0].file).toBe('src/broken.js');
    expect(diag[0].severity).toBe('error');
    // legacy string entries (if any) remain strings — mixed array is legal
    for (const n of packet.next_actions) {
      expect(typeof n === 'string' || (n && typeof n === 'object')).toBe(true);
    }
  });

  it('leaves next_actions without object entries on a clean project', async () => {
    const packet = await compileContext(tmpDir, 'clean task', { diagnostics: true });
    const objects = packet.next_actions.filter((n) => n && typeof n === 'object');
    expect(objects).toEqual([]);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('skips diagnostics when diagnostics:false', async () => {
    await writeFile('src/broken.js', 'function (\n');
    await writeDirty(['src/broken.js']);
    const packet = await compileContext(tmpDir, 'fix broken', { diagnostics: false });
    const objects = packet.next_actions.filter((n) => n && typeof n === 'object');
    expect(objects).toEqual([]);
  });
});
