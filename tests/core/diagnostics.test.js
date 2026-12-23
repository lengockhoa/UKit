// @test-serial: it asserts a wall-clock limit of a few hundred ms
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
    const fakeExec = () => Promise.reject(
      Object.assign(new Error('timed out'), { killed: true, signal: 'SIGTERM', stderr: '', stdout: '' }),
    );
    // timeoutMs is a TOTAL deadline now — 500ms leaves room for the check's
    // own timeout path to surface instead of the deadline cutoff.
    const diags = await runDiagnostics(tmpDir, ['src/ok.js'], { timeoutMs: 500, _exec: fakeExec });
    expect(diags.length).toBe(1);
    expect(diags[0].severity).toBe('warning');
    expect(diags[0].file).toBe('src/ok.js');
    expect(diags[0].message).toContain('timed out');
  });

  it('honours a TOTAL deadline and yields the event loop (C92-F-06)', async () => {
    for (let i = 0; i < 50; i += 1) {
      await writeFile(`src/d${i}.js`, 'export const x = 1;\n');
    }
    // Checks that outrun the budget and refuse to die on their own — only the
    // total deadline can cut the run short.
    const slowExec = () => new Promise((_, reject) => {
      const t = setTimeout(() => reject(
        Object.assign(new Error('killed'), { killed: true, signal: 'SIGTERM', stderr: '', stdout: '' }),
      ), 10_000);
      t.unref?.();
    });

    let ticks = 0;
    const interval = setInterval(() => { ticks += 1; }, 10);
    const started = Date.now();
    let diags;
    try {
      diags = await runDiagnostics(
        tmpDir,
        Array.from({ length: 50 }, (_, i) => `src/d${i}.js`),
        { timeoutMs: 150, _exec: slowExec },
      );
    } finally {
      clearInterval(interval);
    }
    const elapsed = Date.now() - started;

    // Total deadline, not 50 × timeoutMs: every file reports (timeout for the
    // in-flight checks, skipped for the ones that never started) and the run
    // ends within the total budget plus slack.
    expect(diags).toHaveLength(50);
    expect(diags.every((d) => d.severity === 'warning')).toBe(true);
    expect(diags.some((d) => d.source === 'deadline')).toBe(true);
    expect(elapsed).toBeLessThan(2150);
    // The event loop stays alive while checks run (spawnSync blocked it).
    expect(ticks).toBeGreaterThan(3);
  });

  it('empty dirty set returns no diagnostics and spawns nothing (edge:empty)', async () => {
    let spawned = 0;
    const counting = async () => {
      spawned += 1;
      return { stdout: '', stderr: '' };
    };
    expect(await runDiagnostics(tmpDir, [], { _exec: counting })).toEqual([]);
    expect(await runDiagnostics(tmpDir, ['docs/a.md', 'img/b.png'], { _exec: counting })).toEqual([]);
    expect(spawned).toBe(0);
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

  it('refuses dirty-set entries that escape the project root (guard)', async () => {
    // Tampered dirty.json: a '../' entry and an absolute entry. The out-of-tree
    // file itself is malformed so the old unguarded read would surface its
    // parse error — a guard diagnostic must appear instead, and no 'json' or
    // 'syntax' verdict may ever be produced for it.
    const escapePath = path.join(tmpDir, '..', `ukit-escape-${process.pid}.json`);
    await fs.writeFile(escapePath, '{ "a": ');
    try {
      const counting = async () => ({ stdout: '', stderr: '' });
      const diags = await runDiagnostics(tmpDir, [
        `../ukit-escape-${process.pid}.json`,
        escapePath, // absolute → refused even though it exists
      ], { _exec: counting });
      expect(diags).toHaveLength(2);
      for (const d of diags) {
        expect(d.severity).toBe('warning');
        expect(d.source).toBe('guard');
        expect(d.message).toContain('project root');
      }
    } finally {
      await fs.rm(escapePath, { force: true });
    }
  });

  it('still checks legitimate in-tree dirty-set entries after the guard', async () => {
    await writeFile('src/broken.js', 'function (\n');
    await writeFile('data/bad.json', '{ "a": ');
    let spawned = 0;
    const counting = async () => {
      spawned += 1;
      throw Object.assign(new Error('spawn'), { code: 'ENOENT' });
    };
    const diags = await runDiagnostics(
      tmpDir,
      ['src/broken.js', 'data/bad.json'],
      { _exec: counting },
    );
    // Legit entries reach their checks: .js spawns a syntax check, .json is
    // read + parsed — both surface real diagnostics, none are 'guard' refusals.
    expect(spawned).toBe(1);
    expect(diags).toHaveLength(2);
    expect(diags[0]).toMatchObject({ file: 'src/broken.js', source: 'syntax' });
    expect(diags[1]).toMatchObject({ file: 'data/bad.json', source: 'json', severity: 'error' });
  });

  it('refuses entries that resolve outside the root through a symlink', async () => {
    // Lexical containment is not enough: a dirty-set entry that is a symlink
    // to outside content — or a path resolving through a symlinked directory —
    // passes resolveProjectRelativePath yet reads out-of-tree bytes.
    const outer = path.join(tmpDir, '..', `ukit-sym-escape-${process.pid}`);
    await fs.mkdir(outer, { recursive: true });
    await fs.writeFile(path.join(outer, 'evil.json'), '{ "outside": '); // malformed on purpose
    await fs.writeFile(path.join(outer, 'evil.js'), 'function (\n');
    await fs.symlink(path.join(outer, 'evil.json'), path.join(tmpDir, 'link-out.json'));
    await fs.symlink(outer, path.join(tmpDir, 'link-dir'), 'dir');
    let spawned = 0;
    const counting = async () => {
      spawned += 1;
      return { stdout: '', stderr: '' };
    };
    try {
      const diags = await runDiagnostics(tmpDir, ['link-out.json', 'link-dir/evil.js'], { _exec: counting });
      expect(diags).toHaveLength(2);
      for (const d of diags) {
        expect(d.severity).toBe('warning');
        expect(d.source).toBe('guard');
        expect(d.message).toContain('project root');
      }
      expect(spawned).toBe(0); // the outside .js check was never spawned
    } finally {
      await fs.rm(outer, { recursive: true, force: true });
    }
  });

  it('checks in-tree symlinks normally — only out-of-tree escapes are refused', async () => {
    await writeFile('real/bad.json', '{ "x": ');
    await fs.symlink(path.join(tmpDir, 'real'), path.join(tmpDir, 'link-real'), 'dir');

    const diags = await runDiagnostics(tmpDir, ['link-real/bad.json']);

    expect(diags).toHaveLength(1);
    expect(diags[0].file).toBe('link-real/bad.json');
    expect(diags[0].source).toBe('json');
    expect(diags[0].severity).toBe('error');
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

  it('never lets a tampered dirty.json entry read outside the root into next_actions', async () => {
    // Out-of-tree malformed JSON: unguarded reads surfaced ITS parse error
    // (and file existence) inside packet.next_actions.
    const escapePath = path.join(tmpDir, '..', `ukit-escape-${process.pid}.json`);
    await fs.writeFile(escapePath, '{ "a": ');
    try {
      await writeDirty([`../ukit-escape-${process.pid}.json`]);
      const packet = await compileContext(tmpDir, 'fix dirty', { diagnostics: true });
      expect(validatePacket(packet).ok).toBe(true);
      const diags = packet.next_actions.filter(
        (n) => n && typeof n === 'object' && n.kind === 'diagnostic',
      );
      expect(diags).toHaveLength(1);
      expect(diags[0].message).toContain('project root');
      // No out-of-tree JSON parse verdict can appear.
      expect(diags[0].message).not.toContain('position');
    } finally {
      await fs.rm(escapePath, { force: true });
    }
  });

  it('never lets a symlinked dirty entry read outside the root into next_actions', async () => {
    // Packet-level proof of the symlink escape: the outside file is malformed
    // JSON, so an unguarded read would surface ITS parse error (and file
    // existence) inside packet.next_actions.
    const escapePath = path.join(tmpDir, '..', `ukit-symlink-escape-${process.pid}.json`);
    await fs.writeFile(escapePath, '{ "outside": ');
    await fs.symlink(escapePath, path.join(tmpDir, 'link-out.json'));
    try {
      await writeDirty(['link-out.json']);
      const packet = await compileContext(tmpDir, 'fix dirty', { diagnostics: true });
      expect(validatePacket(packet).ok).toBe(true);
      const diags = packet.next_actions.filter(
        (n) => n && typeof n === 'object' && n.kind === 'diagnostic',
      );
      expect(diags).toHaveLength(1);
      expect(diags[0].file).toBe('link-out.json');
      // next_actions entries carry {kind,file,message,severity} — the guard
      // refusal surfaces as the message, never as a 'json' parse verdict.
      expect(diags[0].message).toContain('project root');
      expect(diags[0].severity).toBe('warning');
      // No out-of-tree JSON parse verdict can appear.
      expect(diags[0].message).not.toContain('position');
    } finally {
      await fs.rm(escapePath, { force: true });
    }
  });
});
