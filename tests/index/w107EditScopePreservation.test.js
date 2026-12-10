// @test-size small
// V5-18 wave 10 (agent 7): a task-scoped edit changes only its target and preserves unrelated user work and bytes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const INDEX = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/index');
const { applySafePatch } = await import(path.join(INDEX, 'safe-patch.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'w107-scope-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`);
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const snapshot = (d) => Object.fromEntries(fs.readdirSync(d, { recursive: true }).filter((f) => fs.statSync(path.join(d, f)).isFile()).map((f) => [f, sha(path.join(d, f))]));

describe('scoped edit preserves unrelated work', () => {
  // V5-18 #19
  it('a patch changes the target file only: sibling files and uncommitted user work keep identical digests', async () => {
    const d = mk({ 'src/a.js': 'const a = 1;\n', 'src/user-wip.js': '// my uncommitted work\nlet x = 9;\n', 'README.md': 'hello\n' });
    const before = snapshot(d);
    const r = await applySafePatch({ projectRoot: d, filePath: 'src/a.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 2' });
    expect(r.status).toBe('patched');
    const after = snapshot(d);
    const changed = Object.keys(after).filter((f) => after[f] !== before[f]);
    expect(changed).toEqual([path.join('src', 'a.js')]);
  });
  // V5-18 #19
  it('inside the target file every byte outside the patched span (CRLF, trailing text, BOM) is preserved', async () => {
    const original = '﻿line one\r\nconst a = 1;\r\nline three\r\nunrelated user text   \r\n';
    const d = mk({ 'f.js': original });
    await applySafePatch({ projectRoot: d, filePath: 'f.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5' });
    expect(fs.readFileSync(path.join(d, 'f.js'), 'utf8')).toBe(original.replace('a = 1', 'a = 5'));
  });
  // V5-18 #19
  it('a refused patch (outside the assigned root, stale snapshot) leaves the user files byte-identical', async () => {
    const d = mk({ 'a.js': 'const a = 1;\n', 'b.js': 'const b = 1;\n' });
    const outside = mk({ 'o.js': 'const a = 1;\n' });
    const before = [snapshot(d), snapshot(outside)];
    await expect(applySafePatch({ projectRoot: d, filePath: path.join(outside, 'o.js'), anchor: 'const a', oldString: 'a = 1', newString: 'a = 2' })).rejects.toThrow(/escapes project root/);
    await expect(applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 2', expectSha: '0'.repeat(64) })).rejects.toThrow(/Stale snapshot/);
    expect([snapshot(d), snapshot(outside)]).toEqual(before);
  });
});
