// @test-size small
// b27 lane B: what a user of the safe-patch CLI actually sees when a precondition cannot pass (exact stderr, exit code,
// bytes untouched) and the exact success line. 4 cases, ~12 spawns of the real CLI.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dropBase, makeBase, makeProject, readBytes, safePatch, sha256 } from './_b-helpers.js';

let base; let n = 0;
beforeAll(() => { base = makeBase('refusal'); });
afterAll(() => dropBase(base));
const project = (files) => makeProject(base, `p${n++}`, files);
const listing = (d) => fs.readdirSync(d).sort();

describe('safe-patch diagnostics and refusals', () => {
  it('[V5-18:334] an absent anchor exits 1 with the exact error and leaves bytes and directory untouched', () => {
    const original = 'const a = 1;\nconst b = 2;\n';
    const d = project({ 't.js': original });
    const files = listing(d);
    const r = safePatch(d, ['--file', 't.js', '--anchor', 'const missing', '--old', 'a = 1', '--new', 'a = 2']);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('[ukit:safe-patch] ERROR: Anchor is not-found; expected unique anchor before patching.\n');
    expect(readBytes(d, 't.js').toString()).toBe(original);
    expect(listing(d).filter((f) => f !== '.ukit')).toEqual(files); // no temp/backup file left behind
  });

  it('[V5-18:339] the normal-workflow output is exact on a CRLF+BOM file and every refusal names its precondition', () => {
    const d = project({
      'win.txt': Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('alpha = 1\r\nbeta = 2\r\n')]),
      'rep.js': 'k = 1;\nk = 1;\n',
    });
    const ok = safePatch(d, ['--file', 'win.txt', '--anchor', 'alpha', '--old', 'alpha = 1', '--new', 'alpha = 5']);
    expect(ok.code).toBe(0);
    expect(ok.stderr).toBe('');
    expect(ok.stdout).toBe('[ukit:safe-patch] patched win.txt anchor="alpha" newline=CRLF bom=yes\n');

    const digest = sha256(readBytes(d, 'rep.js'));
    const cases = [
      [['--file', '../escape.txt', '--anchor', 'x', '--old', 'x'], 'Path escapes project root: ../escape.txt'], // allowed path
      [['--file', 'rep.js', '--anchor', 'k = 1', '--old', 'k = 1'], 'Anchor is ambiguous; expected unique anchor before patching.'],
      [['--file', 'rep.js', '--anchor', 'k = 1;\nk', '--old', 'k = 1'], 'Patch old text occurrence is 2; expected exactly 1.'], // occurrence
      [['--file', 'rep.js', '--anchor', 'k = 1;\nk', '--old', 'k', '--expect-sha', '0'.repeat(64)], 'Stale snapshot: file changed since expectSha was taken; re-read before patching.'], // revision
    ];
    for (const [args, message] of cases) {
      const r = safePatch(d, [...args, '--new', 'z']);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`[ukit:safe-patch] ERROR: ${message}\n`);
      expect(sha256(readBytes(d, 'rep.js'))).toBe(digest);
    }
  });

  it('[V5-18:328] a target that is not strict UTF-8 text is refused with its scope condition and not modified', () => {
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x3d, 0x20, 0x31, 0x0a]); // "caf\xe9 = 1" is invalid UTF-8
    const binary = Buffer.from([0x00, 0x01, 0x02, 0x61, 0x3d, 0x31, 0x00, 0xff]);
    const d = project({ 'l.txt': latin1, 'b.bin': binary });
    for (const [file, bytes] of [['l.txt', latin1], ['b.bin', binary]]) {
      const r = safePatch(d, ['--file', file, '--anchor', '=', '--old', '=', '--new', '+']);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe('[ukit:safe-patch] ERROR: Target is not strict UTF-8 text; refusing safe patch.\n');
      expect(r.stdout).toBe('');
      expect(readBytes(d, file).equals(bytes)).toBe(true);
      // --json classifies it explicitly as inapplicable with the scope condition; exit code semantics are unchanged
      const j = safePatch(d, ['--file', file, '--anchor', '=', '--old', '=', '--new', '+', '--json']);
      expect(j.code).toBe(1);
      expect(j.stderr).toBe('[ukit:safe-patch] ERROR: Target is not strict UTF-8 text; refusing safe patch.\n');
      expect(JSON.parse(j.stdout)).toMatchObject({
        status: 'inapplicable',
        reason: 'not-strict-utf8-text',
        scope: file === 'b.bin' ? 'target:binary-like-bytes' : 'target:invalid-utf8-bytes',
        file,
      });
      expect(readBytes(d, file).equals(bytes)).toBe(true);
    }
    // an applicable-but-failing precondition is NOT classified inapplicable
    const t = project({ 't.js': 'a = 1;\n' });
    const miss = safePatch(t, ['--file', 't.js', '--anchor', 'zzz', '--old', 'a', '--new', 'b', '--json']);
    expect(miss.code).toBe(1);
    expect(miss.stdout).toBe('');
  });

  it('[V5-18:332] repeated old text is refused instead of silently choosing one, and a distinct case edits only the selected one', () => {
    const original = 'if (a) {\n  return 1;\n}\nif (b) {\n  return 1;\n}\n';
    const d = project({ 't.js': original });
    const refused = safePatch(d, ['--file', 't.js', '--anchor', 'if (a)', '--old', 'return 1;', '--new', 'return 2;']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toBe('[ukit:safe-patch] ERROR: Patch old text occurrence is 2; expected exactly 1.\n');
    expect(readBytes(d, 't.js').toString()).toBe(original);

    // widening the old text to the selected case makes it unique: exactly that case changes, the other is untouched
    const selected = safePatch(d, ['--file', 't.js', '--anchor', 'if (b)', '--old', 'if (b) {\n  return 1;', '--new', 'if (b) {\n  return 2;', '--json']);
    expect(selected.code).toBe(0);
    expect(readBytes(d, 't.js').toString()).toBe('if (a) {\n  return 1;\n}\nif (b) {\n  return 2;\n}\n');
    expect(path.basename(JSON.parse(selected.stdout).file)).toBe('t.js');
  });
});
