// @test-size medium
// b27 fix lane R1 (V5-18:099): the indexer stays the sole writer of canonical index state under the build lock while a caller
// contributes only scoped changed-file hints that the indexer validates. Real refresh-index CLI processes on a temp git repo
// (a live foreign lock holder is a real OS process). Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { SOURCE_INDEX_DIR, cleanTmp, field, filesById, idx, indexDir, makeRepo, refresh, symbolNames, write } from './_indexFixture.js';

afterEach(cleanTmp);

describe('b27 R1: owner of incremental index changes', () => {
  it('[V5-18:099] caller hints are scoped evidence: a hinted edit is absorbed by the indexer, unsafe hints are rejected and never widen what is written', () => {
    const root = makeRepo();
    expect(refresh(root).status).toBe(0);
    const before = filesById(root);
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    write(root, 'src/delta.js', 'export function dropOther() {\n  return 5;\n}\n'); // edited too, but NOT contributed as evidence
    const hinted = refresh(root, ['--changed', 'src/beta.js']);
    expect(field(hinted.out, 'mode')).toBe('incremental');
    expect(field(hinted.out, 'parsed')).toBe('1'); // only the hinted file is trusted as changed
    expect(symbolNames(root)).toContain('renderGizmo');
    expect(symbolNames(root)).toContain('dropLever'); // the unhinted edit is not claimed by the hint
    expect(filesById(root)['src/delta.js']).toEqual(before['src/delta.js']);
    // unsafe contributions (escape, absolute) are rejected by the indexer, which falls back to its own complete discovery
    for (const hint of ['../outside.js', path.resolve(root, 'src/beta.js')]) {
      const unsafe = refresh(root, ['--changed', hint]);
      expect(field(unsafe.out, 'incrementalFallbackReason')).toBe('unsafe-changed-file-hints');
      expect(field(unsafe.out, 'mode')).toBe('full');
    }
    expect(symbolNames(root)).toContain('dropOther'); // the indexer, not the hint, decided scope: canonical state is complete
    expect(symbolNames(root)).not.toContain('dropLever');
  });

  it('[V5-18:099] discriminator: while another live process owns the build lock a hinted refresh waits and writes nothing; once released the indexer writes', async () => {
    const root = makeRepo();
    expect(refresh(root).status).toBe(0);
    const generation = idx(root, 'meta').generatedAt;
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore' }); // live foreign owner
    try {
      const lock = path.join(indexDir(root), 'index-build.lock');
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), `${JSON.stringify({ pid: holder.pid, token: 'other-owner', ts: Date.now() })}\n`);
      const blocked = spawn(process.execPath, [path.join(SOURCE_INDEX_DIR, 'refresh-index.mjs'), '--changed', 'src/beta.js', '--root', root], { stdio: 'ignore' });
      try {
        // event wait bounded by a deadline: the contender must NOT exit (it waits on the owner's lock instead of writing)
        await expect(once(blocked, 'exit', { signal: AbortSignal.timeout(2500) })).rejects.toMatchObject({ name: 'AbortError' });
        expect(blocked.exitCode).toBeNull();
      } finally {
        blocked.kill();
      }
      expect(idx(root, 'meta').generatedAt).toBe(generation); // no second writer touched canonical state
      expect(symbolNames(root)).not.toContain('renderGizmo');
      expect(fs.existsSync(lock)).toBe(true); // the owner's lock was not stolen
    } finally {
      holder.kill();
    }
    await new Promise((resolve) => holder.once('exit', resolve));
    fs.rmSync(path.join(indexDir(root), 'index-build.lock'), { recursive: true, force: true }); // owner gone
    const owned = refresh(root, ['--changed', 'src/beta.js']);
    expect(owned.status).toBe(0);
    expect(symbolNames(root)).toContain('renderGizmo');
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(false); // the writer releases what it took
  }, 20000);
});
