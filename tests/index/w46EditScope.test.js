// V5-18 wave-4: allowed paths, provenance and the installed safe-patch / source-snapshot entries.
// Temp dirs only; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const IDX = path.join(ROOT, 'template_project/.claude/ukit/index');
const { applySafePatch } = await import(path.join(IDX, 'safe-patch.mjs'));
const core = await import(path.join(ROOT, 'template_project/.claude/ukit/runtime/safe-patch-core.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46e-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const run = (script, args, cwd, env = {}) => {
  const r = spawnSync(process.execPath, [path.join(IDX, script), ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 30000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe('V5-18 allowed paths and content preconditions', () => {
  // V5-18 #131 #121 the path must resolve inside the project root before any byte is read
  it('a relative path escaping the root is refused and the outside file is untouched', async () => {
    const d = mk({ 'in.js': 'const a = 1;\n' });
    const outside = path.join(path.dirname(d), `outside-${n}.js`);
    fs.writeFileSync(outside, 'const a = 1;\n');
    await expect(applySafePatch({ projectRoot: d, filePath: `../${path.basename(outside)}`, anchor: 'const a', oldString: '1', newString: '2' }))
      .rejects.toThrow(/Path escapes project root/);
    expect(fs.readFileSync(outside, 'utf8')).toBe('const a = 1;\n');
  });

  // V5-18 #131 an absolute path outside the root is refused too, while one inside the root resolves relative
  it('resolveProjectFile accepts an absolute path inside the root and rejects the root itself', () => {
    const d = mk({ 'src/x.js': 'x\n' });
    expect(core.resolveProjectFile(d, path.join(d, 'src/x.js')).relative).toBe('src/x.js');
    expect(() => core.resolveProjectFile(d, d)).toThrow(/Path escapes project root/);
    expect(core.resolveProjectFile(d, '')).toBeNull();
  });

  // V5-18 #135 #121 a non UTF-8 target is refused instead of being re-encoded
  it('a target with invalid UTF-8 bytes is refused and its bytes stay identical', async () => {
    const d = mk({});
    const f = path.join(d, 'bin.txt');
    const bytes = Buffer.from([0x61, 0x6e, 0x63, 0x68, 0x6f, 0x72, 0x0a, 0xff, 0xfe, 0x41, 0x0a]);
    fs.writeFileSync(f, bytes);
    await expect(applySafePatch({ projectRoot: d, filePath: 'bin.txt', anchor: 'anchor', oldString: 'anchor', newString: 'x' }))
      .rejects.toThrow(/not strict UTF-8/);
    expect(fs.readFileSync(f).equals(bytes)).toBe(true);
  });

  // V5-18 #131 a missing anchor or old text is an outstanding prerequisite named exactly
  it('missing anchor and missing old text are reported as the named missing input', async () => {
    const d = mk({ 'a.js': 'x\n' });
    await expect(applySafePatch({ projectRoot: d, filePath: 'a.js', oldString: 'x' })).rejects.toThrow('Missing --anchor.');
    await expect(applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'x' })).rejects.toThrow('Missing --old.');
  });

  // V5-18 #139 an anchor that is absent or ambiguous is reported with its exact state
  it('anchor status distinguishes not-found from ambiguous', async () => {
    const d = mk({ 'a.js': 'dup\ndup\n' });
    await expect(applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'nope', oldString: 'dup' })).rejects.toThrow('Anchor is not-found');
    await expect(applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'dup', oldString: 'dup' })).rejects.toThrow('Anchor is ambiguous');
  });
});

describe('V5-18 patch provenance and installed entry', () => {
  // V5-18 #130 #139 the result carries the before and after digests of the real bytes
  it('a successful patch returns before and after sha256 that match the bytes on disk', async () => {
    const d = mk({ 'p.js': 'const port = 80;\n' });
    const f = path.join(d, 'p.js');
    const before = sha(fs.readFileSync(f));
    const r = await applySafePatch({ projectRoot: d, filePath: 'p.js', anchor: 'const port', oldString: '80', newString: '8080', expectSha: before });
    expect(r.status).toBe('patched');
    expect(r.file).toBe('p.js');
    expect(r.sha256.before).toBe(before);
    expect(r.sha256.after).toBe(sha(fs.readFileSync(f)));
    expect(r.sha256.after).not.toBe(before);
  });

  // V5-18 #140 #134 the installed CLI resolves the file against CLAUDE_PROJECT_DIR and writes it
  it('the safe-patch CLI patches relative to CLAUDE_PROJECT_DIR and prints json provenance', () => {
    const d = mk({ 'cfg/app.js': 'export const mode = "dev";\n' });
    const other = mk({});
    const r = run('safe-patch.mjs', ['--file', 'cfg/app.js', '--anchor', 'export const mode', '--old', '"dev"', '--new', '"prod"', '--json'], other, { CLAUDE_PROJECT_DIR: d });
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    expect(j.file).toBe('cfg/app.js');
    expect(fs.readFileSync(path.join(d, 'cfg/app.js'), 'utf8')).toBe('export const mode = "prod";\n');
    expect(j.sha256.after).toBe(sha(fs.readFileSync(path.join(d, 'cfg/app.js'))));
  });

  // V5-18 #135 #58 a stale expect-sha through the CLI exits 1 with the stale message and no write
  it('the safe-patch CLI refuses a stale expect-sha with exit 1', () => {
    const d = mk({ 'a.js': 'let v = 1;\n' });
    const r = run('safe-patch.mjs', ['--file', 'a.js', '--anchor', 'let v', '--old', '1', '--new', '2', '--expect-sha', '0'.repeat(64)], d, { CLAUDE_PROJECT_DIR: d });
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Stale snapshot: file changed since expectSha was taken/);
    expect(fs.readFileSync(path.join(d, 'a.js'), 'utf8')).toBe('let v = 1;\n');
  });

  // V5-18 #139 missing required flags yield the usage text instead of a partial edit
  it('the safe-patch CLI without its required flags names them, fails and changes nothing', () => {
    const d = mk({ 'a.js': 'x\n' });
    const r = run('safe-patch.mjs', ['--file', 'a.js'], d, { CLAUDE_PROJECT_DIR: d });
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Missing .*nothing was written\. Usage: node \.claude\/ukit\/index\/safe-patch\.mjs/);
    expect(fs.readFileSync(path.join(d, 'a.js'), 'utf8')).toBe('x\n');
  });
});

describe('V5-18 source snapshot entry', () => {
  // V5-18 #130 #128 the snapshot records origin, sha256 and byte count of the exact original
  it('a snapshot records origin, sha and bytes and passes --check', () => {
    const d = mk({ 'req.md': 'REQ-1 keep bytes\r\nREQ-2 é\n' });
    const orig = fs.readFileSync(path.join(d, 'req.md'));
    const w = run('source-snapshot.mjs', ['req.md', 'snap/SOURCE.md'], d);
    expect(w.code).toBe(0);
    const snap = fs.readFileSync(path.join(d, 'snap/SOURCE.md'), 'utf8');
    expect(snap).toContain(`- SHA-256: ${sha(orig)}`);
    expect(snap).toContain(`- Bytes: ${orig.length}`);
    expect(snap).toMatch(new RegExp(`- Origin: \\S*${path.basename(d)}/req\\.md\\n`));
    const c = run('source-snapshot.mjs', ['--check', 'snap/SOURCE.md', 'req.md'], d);
    expect(c.code).toBe(0);
    expect(c.out).toMatch(/ok — copy matches recorded sha256 .* and the live original/);
  });

  // V5-18 #185 #134 an existing snapshot is never overwritten (exit 3) and keeps its bytes
  it('a second snapshot to the same path exits 3 and keeps the first snapshot', () => {
    const d = mk({ 'a.md': 'first\n' });
    expect(run('source-snapshot.mjs', ['a.md', 'S.md'], d).code).toBe(0);
    const first = fs.readFileSync(path.join(d, 'S.md'));
    fs.writeFileSync(path.join(d, 'a.md'), 'second\n');
    const r = run('source-snapshot.mjs', ['a.md', 'S.md'], d);
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/refuses overwrite/);
    expect(fs.readFileSync(path.join(d, 'S.md')).equals(first)).toBe(true);
  });

  // V5-18 #183 #135 drift of the live original after the snapshot is detected with exit 1
  it('--check reports DRIFT when the live original changed after the snapshot', () => {
    const d = mk({ 'a.md': 'v1\n' });
    run('source-snapshot.mjs', ['a.md', 'S.md'], d);
    fs.writeFileSync(path.join(d, 'a.md'), 'v2\n');
    const r = run('source-snapshot.mjs', ['--check', 'S.md', 'a.md'], d);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/DRIFT/);
  });

  // V5-18 #183 a tampered embedded copy is detected as a sha mismatch
  it('--check reports a sha256 mismatch when the embedded copy was edited', () => {
    const d = mk({ 'a.md': 'v1\n' });
    run('source-snapshot.mjs', ['a.md', 'S.md'], d);
    fs.appendFileSync(path.join(d, 'S.md'), 'tamper\n');
    const r = run('source-snapshot.mjs', ['--check', 'S.md'], d);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/sha256 MISMATCH/);
  });

  // V5-18 #58 an unreadable original is a usage or read error with exit 2 and no snapshot created
  it('a missing original exits 2 and creates no snapshot', () => {
    const d = mk({});
    const r = run('source-snapshot.mjs', ['nope.md', 'S.md'], d);
    expect(r.code).toBe(2);
    expect(fs.existsSync(path.join(d, 'S.md'))).toBe(false);
  });
});
