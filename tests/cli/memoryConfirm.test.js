// 3.5.3 gap tests: `ukit memory v2 confirm`, write-time anchor capture in
// mutateMemory (git commit + non-git fallback, capture failure never fails a write).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runMemory } from '../../src/cli/commands/memory.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { loadMarkdownDocs, resetMarkdownCacheForTests } from '../../src/core/memory/recallEngine.js';
import { withValidity, loadAnchors, anchorKey } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

let root;
let home;
const BIN = path.join(process.cwd(), 'bin', 'ukit');
const target = () => ({ kind: 'project', projectRoot: root, homeDir: home });
const abs = (rel) => path.join(root, rel);
const put = async (rel, text) => {
  await fs.mkdir(path.dirname(abs(rel)), { recursive: true });
  await fs.writeFile(abs(rel), text);
};
const addNote = (text) => mutateMemory(target(), {
  op: 'add', payload: { type: 'derived_fact', scope: 'repo', text, createdBy: 'tester' },
});
const docOf = (rec) => ({ id: `record:${rec.id}`, type: rec.type, provenance: rec.provenance, text: rec.text, evidence: rec.evidence });
const validityOf = async (doc) => (await withValidity(root, [doc]))[0].validity;
const capture = async (fn) => {
  const out = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((...a) => out.push(a.join(' ')));
  try { await fn(); } finally { spy.mockRestore(); }
  return out.join('\n');
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-confirm-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-confirm-home-'));
  await put('package.json', JSON.stringify({ name: 'demo-project' }));
  await put('.ukit/storage/config.json', JSON.stringify({ memoryV2: { autoMigrate: false } }));
  await put('src/a.js', 'export const a = 1;\n');
  resetMarkdownCacheForTests();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe('mutateMemory write-time anchor capture', () => {
  it('a project add anchors the note to the file it names (non-git fallback: commit null)', async () => {
    const res = await addNote('src/a.js exports the constant a');
    expect(res.status).toBe('ok');
    const { anchors } = await loadAnchors(root);
    const entry = anchors[anchorKey(docOf(res.record))];
    expect(entry.commit).toBeNull();
    expect(entry.files['src/a.js'].sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(await validityOf(docOf(res.record))).toBeUndefined();
    await put('src/a.js', 'export const a = 2;\n');
    expect(await validityOf(docOf(res.record))).toBe('changed');
  });

  it('records the git HEAD commit when the project is a git repo', async () => {
    const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    git('add', '.');
    expect(git('commit', '-q', '-m', 'init').status).toBe(0);
    const head = git('rev-parse', 'HEAD').stdout.trim();
    const res = await addNote('src/a.js exports the constant a');
    const entry = (await loadAnchors(root)).anchors[anchorKey(docOf(res.record))];
    expect(entry.commit).toBe(head);
  });

  it('a note naming no file creates no anchor store', async () => {
    const res = await addNote('prefer small diffs');
    expect(res.status).toBe('ok');
    await expect(fs.access(abs('.ukit/storage/memory/v2/anchors.json'))).rejects.toThrow();
  });

  it('a capture failure never fails the write', async () => {
    // A directory where the sidecar file belongs makes the capture write fail.
    await fs.mkdir(abs('.ukit/storage/memory/v2/anchors.json'), { recursive: true });
    const res = await addNote('src/a.js exports the constant a');
    expect(res.status).toBe('ok');
    expect(res.record.text).toContain('src/a.js');
  });
});

describe('ukit memory v2 confirm', () => {
  it('re-anchors a record: marker present after an edit, gone after confirm', async () => {
    const res = await addNote('src/a.js exports the constant a');
    const doc = docOf(res.record);
    await put('src/a.js', 'export const a = 3;\n');
    expect(await validityOf(doc)).toBe('changed');
    const before = (await loadAnchors(root)).anchors[anchorKey(doc)].files['src/a.js'].sha1;

    const out = await capture(() => runMemory({ projectRoot: root, homeDir: home, argv: ['v2', 'confirm', res.record.id] }));
    expect(out).toContain(`confirmed ${res.record.id}`);
    const after = (await loadAnchors(root)).anchors[anchorKey(doc)].files['src/a.js'].sha1;
    expect(after).not.toBe(before);
    expect(await validityOf(doc)).toBeUndefined();
  });

  it('re-anchors a markdown bullet addressed as path:line', async () => {
    await put('docs/MEMORY.md', '# Memory\n\n- src/a.js is the entry module for the demo\n- unrelated note without files\n');
    const [bullet] = (await loadMarkdownDocs(root)).filter((d) => d.text.includes('src/a.js'));
    expect(bullet.provenance).toMatch(/^docs\/MEMORY\.md:\d+$/);
    expect((await withValidity(root, [bullet], { capture: true }))[0].validity).toBeUndefined();
    await put('src/a.js', 'export const a = 4;\n');
    expect((await withValidity(root, [bullet]))[0].validity).toBe('changed');

    const out = await capture(() => runMemory({ projectRoot: root, homeDir: home, argv: ['v2', 'confirm', bullet.provenance] }));
    expect(out).toContain('anchored to current source state');
    expect((await withValidity(root, [bullet]))[0].validity).toBeUndefined();
  });

  it('a note that names no file reports nothing to anchor', async () => {
    const res = await addNote('prefer small diffs');
    const out = await capture(() => runMemory({ projectRoot: root, homeDir: home, argv: ['v2', 'confirm', res.record.id] }));
    expect(out).toContain('nothing to anchor');
  });

  it('an unknown id throws a clear error, and the real binary exits non-zero', async () => {
    await expect(runMemory({ projectRoot: root, homeDir: home, argv: ['v2', 'confirm', 'mem_000000000000'] }))
      .rejects.toThrow('Memory item not found: mem_000000000000');
    await expect(runMemory({ projectRoot: root, homeDir: home, argv: ['v2', 'confirm'] }))
      .rejects.toThrow('Usage: ukit memory v2 confirm');

    const res = spawnSync(process.execPath, [BIN, 'memory', 'v2', 'confirm', 'mem_000000000000'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('Memory item not found: mem_000000000000');
  });
});
