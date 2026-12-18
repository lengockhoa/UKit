// @test-size small
// b27 lane B: the safe-patch CLI receipt is reconciled against real file bytes, the authorized target, the text profile
// and a re-checked digest; refused or raced patches never report `patched`. 6 cases, ~13 spawns of the real CLI.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAFE_PATCH, dropBase, makeBase, makeProject, readBytes, safePatch, sha256 } from './_b-helpers.js';

const { applySafePatch } = await import(SAFE_PATCH);

let base; let n = 0;
beforeAll(() => { base = makeBase('receipt'); });
afterAll(() => dropBase(base));
const project = (files) => makeProject(base, `p${n++}`, files);

describe('safe-patch receipt and current-target authorization', () => {
  it('[V5-18:331] succeeds only on the authorized current target and the receipt names the observed operation', () => {
    const d = project({ 't.js': 'const a = 1;\nconst b = 2;\n' });
    const outside = path.join(base, `outside-${n++}.txt`);
    fs.writeFileSync(outside, 'secret = 1\n');
    const before = sha256(readBytes(d, 't.js'));

    const ok = safePatch(d, ['--file', 't.js', '--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 5', '--expect-sha', before, '--json']);
    expect(ok.code).toBe(0);
    const receipt = JSON.parse(ok.stdout);
    expect(receipt).toMatchObject({ status: 'patched', file: 't.js', anchor: 'const a', sha256: { before } });
    expect(receipt.sha256.after).toBe(sha256(readBytes(d, 't.js')));
    expect(readBytes(d, 't.js').toString()).toBe('const a = 5;\nconst b = 2;\n');

    // the same (now stale) digest no longer authorizes the target: refused, bytes unchanged
    const stale = safePatch(d, ['--file', 't.js', '--anchor', 'const b', '--old', 'b = 2', '--new', 'b = 9', '--expect-sha', before, '--json']);
    expect(stale.code).toBe(1);
    expect(stale.stderr).toContain('Stale snapshot: file changed since expectSha was taken');
    expect(stale.stdout).toBe('');
    expect(readBytes(d, 't.js').toString()).toBe('const a = 5;\nconst b = 2;\n');

    // a path outside the project root is not an authorized target; the outside file is untouched
    const escape = safePatch(d, ['--file', path.relative(d, outside), '--anchor', 'secret', '--old', 'secret = 1', '--new', 'secret = 2', '--json']);
    expect(escape.code).toBe(1);
    expect(escape.stderr).toContain('Path escapes project root');
    expect(fs.readFileSync(outside, 'utf8')).toBe('secret = 1\n');
  });

  it('[V5-18:330] receipt sha, file and scope reconcile with the bytes on disk and the requested change only', () => {
    const original = 'export const one = 1;\nexport const two = 2;\nexport const three = 3;\n';
    const sibling = 'export const keep = true;\n';
    const d = project({ 'src/deep/t.js': original, 'src/deep/sibling.js': sibling });
    const r = safePatch(d, ['--file', 'src/deep/t.js', '--anchor', 'const two', '--old', 'two = 2', '--new', 'two = 22', '--json']);
    expect(r.code).toBe(0);
    const receipt = JSON.parse(r.stdout);
    const disk = readBytes(d, 'src/deep/t.js');
    expect(receipt.file).toBe('src/deep/t.js'); // requested scope, relative and normalized
    expect(receipt.sha256.before).toBe(sha256(Buffer.from(original)));
    expect(receipt.sha256.after).toBe(sha256(disk)); // receipt == actual result
    expect(disk.toString()).toBe(original.replace('two = 2', 'two = 22')); // nothing else in the file moved
    expect(readBytes(d, 'src/deep/sibling.js').toString()).toBe(sibling); // outside the requested scope: untouched
  });

  it('[V5-18:333] CRLF, BOM and missing final newline are kept byte-for-byte, LF files stay LF, dollar text is literal', () => {
    const crlf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('const a = 1;\r\nconst b = 2;')]);
    const lf = Buffer.from('const a = 1;\nconst b = 2;\n');
    const d = project({ 'crlf.js': crlf, 'lf.js': lf });

    const r1 = JSON.parse(safePatch(d, ['--file', 'crlf.js', '--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 7', '--json']).stdout);
    const expected = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('const a = 7;\r\nconst b = 2;')]);
    expect(readBytes(d, 'crlf.js').equals(expected)).toBe(true);
    const { sha256: _b, size: _bs, ...profileBefore } = r1.before.profile; const { sha256: _a, size: _as, ...profileAfter } = r1.after.profile;
    expect(profileBefore).toEqual(profileAfter); // text profile before == after (only content digest and size differ)
    expect(r1.after.profile).toMatchObject({ newline: 'CRLF', hasBom: true, hasFinalNewline: false });

    const r2 = JSON.parse(safePatch(d, ['--file', 'lf.js', '--anchor', 'const b', '--old', 'b = 2', '--new', 'b = `$&-${x}`', '--json']).stdout);
    expect(readBytes(d, 'lf.js').toString()).toBe('const a = 1;\nconst b = `$&-${x}`;\n');
    expect(r2.after.profile).toMatchObject({ newline: 'LF', hasBom: false, hasFinalNewline: true });
  });

  it('[V5-18:335] a digest from before an outside edit is not reused; the re-read digest is accepted for a new run', () => {
    const d = project({ 't.js': 'const a = 1;\nconst b = 2;\n' });
    const first = JSON.parse(safePatch(d, ['--file', 't.js', '--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 2', '--json']).stdout);
    fs.writeFileSync(path.join(d, 't.js'), 'const a = 2;\nconst b = 2; // edited by someone else\n');
    const edited = readBytes(d, 't.js');

    // the accepted result of the first run (its receipt sha) is invalidated by the outside edit
    const reuse = safePatch(d, ['--file', 't.js', '--anchor', 'const a', '--old', 'a = 2', '--new', 'a = 3', '--expect-sha', first.sha256.after, '--json']);
    expect(reuse.code).toBe(1);
    expect(reuse.stderr).toContain('Stale snapshot');
    expect(readBytes(d, 't.js').equals(edited)).toBe(true);

    const fresh = safePatch(d, ['--file', 't.js', '--anchor', 'const a', '--old', 'a = 2', '--new', 'a = 3', '--expect-sha', sha256(edited), '--json']);
    expect(fresh.code).toBe(0);
    expect(readBytes(d, 't.js').toString()).toBe('const a = 3;\nconst b = 2; // edited by someone else\n');
  });

  it('[V5-18:337] a material input change between preparation and write is refused and the newer bytes survive', async () => {
    const d = project({ 't.js': 'const a = 1;\nconst b = 2;\n' });
    const raced = 'const a = 1;\nconst b = 99; // other writer\n';
    await expect(applySafePatch({
      projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5',
      beforeCommit: () => fs.writeFileSync(path.join(d, 't.js'), raced),
    })).rejects.toThrow(/changed while the patch was being prepared/);
    expect(readBytes(d, 't.js').toString()).toBe(raced);

    // a symlink swapped in at the target after the checks is also refused; the link target stays untouched
    if (process.platform !== 'win32') {
      const outside = path.join(base, `linked-${n++}.js`);
      fs.writeFileSync(outside, 'const a = 1;\n');
      const d2 = project({ 'u.js': 'const a = 1;\n' });
      await expect(applySafePatch({
        projectRoot: d2, filePath: 'u.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5',
        beforeCommit: () => { fs.rmSync(path.join(d2, 'u.js')); fs.symlinkSync(outside, path.join(d2, 'u.js')); },
      })).rejects.toThrow(/Path escapes project root|changed while the patch was being prepared/);
      expect(fs.readFileSync(outside, 'utf8')).toBe('const a = 1;\n');
    }
  });

  it('[V5-18:338] a refused patch never reports patched and leaves the file digest as it was until a real patch lands', () => {
    const d = project({ 't.js': 'x = 1;\nx = 1;\ny = 2;\n' });
    const digest = sha256(readBytes(d, 't.js'));
    const refusals = [
      ['--anchor', 'x = 1', '--old', 'x = 1'], // ambiguous anchor
      ['--anchor', 'zzz', '--old', 'y = 2'], // anchor not found
      ['--anchor', 'y = 2', '--old', 'y = 2', '--expect-sha', 'f'.repeat(64)], // digest mismatch
    ];
    for (const extra of refusals) {
      const r = safePatch(d, ['--file', 't.js', '--new', 'y = 3', '--json', ...extra]);
      expect(r.code).toBe(1);
      expect(r.stdout).not.toContain('patched');
      expect(r.stderr).toMatch(/^\[ukit:safe-patch\] ERROR: /);
      expect(sha256(readBytes(d, 't.js'))).toBe(digest);
    }
    const done = safePatch(d, ['--file', 't.js', '--anchor', 'y = 2', '--old', 'y = 2', '--new', 'y = 3', '--json']);
    expect(JSON.parse(done.stdout).status).toBe('patched');
    expect(readBytes(d, 't.js').toString()).toBe('x = 1;\nx = 1;\ny = 3;\n');
  });
});
