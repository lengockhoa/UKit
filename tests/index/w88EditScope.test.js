// W8-8: concurrent edit scope, provenance chain and snapshot identity (V5-18).
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const IDX = path.join(ROOT, 'template_project/.claude/ukit/index');
const { applySafePatch } = await import(path.join(IDX, 'safe-patch.mjs'));
const { searchAnchor } = await import(path.join(IDX, 'anchor-search.mjs'));
const core = await import(path.join(IDX, 'lib/index-core.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w88e-'))); });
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

describe('V5-18 concurrent patches stay attributable and scoped', () => {
  // V5-18 #151 #212
  it('two concurrent patches on different files each return their own file, anchor and digests', async () => {
    const d = mk({ 'a.js': 'const a = 1;\n', 'b.js': 'const b = 1;\n' });
    const [ba, bb] = [sha(fs.readFileSync(path.join(d, 'a.js'))), sha(fs.readFileSync(path.join(d, 'b.js')))];
    const [ra, rb] = await Promise.all([
      applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'const a', oldString: '1', newString: '2' }),
      applySafePatch({ projectRoot: d, filePath: 'b.js', anchor: 'const b', oldString: '1', newString: '3' }),
    ]);
    expect([ra.file, ra.anchor, ra.sha256.before]).toEqual(['a.js', 'const a', ba]);
    expect([rb.file, rb.anchor, rb.sha256.before]).toEqual(['b.js', 'const b', bb]);
    expect(ra.sha256.after).toBe(sha(fs.readFileSync(path.join(d, 'a.js'))));
    expect(fs.readFileSync(path.join(d, 'b.js'), 'utf8')).toBe('const b = 3;\n');
  });

  // V5-18 #153
  it('a patch overtaken by a concurrent write is refused and only the winner change is on disk', async () => {
    const d = mk({ 'c.js': 'const x = 10;\nconst y = 20;\n' });
    // The winner is a writer outside safe-patch (an editor, a formatter): a second safe-patch cannot enter the
    // critical section any more (S28 file lock), so the digest re-check is what refuses the overtaken patch.
    const loser = applySafePatch({
      projectRoot: d, filePath: 'c.js', anchor: 'const x', oldString: '10', newString: '9',
      beforeCommit: async () => { fs.writeFileSync(path.join(d, 'c.js'), 'const x = 10;\nconst y = 2;\n'); },
    });
    await expect(loser).rejects.toThrow('Stale snapshot: file changed while the patch was being prepared; re-read before patching.');
    expect(fs.readFileSync(path.join(d, 'c.js'), 'utf8')).toBe('const x = 10;\nconst y = 2;\n');
  });

  // V5-18 #154
  it('a decision bound to one digest is refused once the content moved and accepted again on the new digest', async () => {
    const d = mk({ 'k.js': 'let k = 1;\n' });
    const decided = sha(fs.readFileSync(path.join(d, 'k.js')));
    fs.writeFileSync(path.join(d, 'k.js'), 'let k = 1; // edited elsewhere\n');
    await expect(applySafePatch({ projectRoot: d, filePath: 'k.js', anchor: 'let k', oldString: '1;', newString: '2;', expectSha: decided }))
      .rejects.toThrow('Stale snapshot: file changed since expectSha was taken');
    const current = sha(fs.readFileSync(path.join(d, 'k.js')));
    const r = await applySafePatch({ projectRoot: d, filePath: 'k.js', anchor: 'let k', oldString: '1;', newString: '2;', expectSha: current });
    expect(r.sha256.before).toBe(current);
    expect(fs.readFileSync(path.join(d, 'k.js'), 'utf8')).toBe('let k = 2; // edited elsewhere\n');
  });

  // V5-18 #233
  it('an anchor that was unique at decision time and became ambiguous before execution is refused', async () => {
    const d = mk({ 'u.js': 'function only() {}\nconst v = 1;\n' });
    const decision = await searchAnchor({ projectRoot: d, filePath: 'u.js', query: 'function only' });
    expect(decision.status).toBe('unique');
    fs.appendFileSync(path.join(d, 'u.js'), 'function only() {}\n');
    await expect(applySafePatch({ projectRoot: d, filePath: 'u.js', anchor: 'function only', oldString: 'const v = 1', newString: 'const v = 2' }))
      .rejects.toThrow('Anchor is ambiguous; expected unique anchor before patching.');
    expect(fs.readFileSync(path.join(d, 'u.js'), 'utf8')).toBe('function only() {}\nconst v = 1;\nfunction only() {}\n');
  });

  // V5-18 #233
  it('a file that turns binary between decision and execution is refused with the UTF-8 condition', async () => {
    const d = mk({ 't.js': 'const t = 1;\n' });
    await expect(applySafePatch({
      projectRoot: d, filePath: 't.js', anchor: 'const t', oldString: '1', newString: '2',
      beforeCommit: async () => { /* race: file replaced after analysis */ fs.writeFileSync(path.join(d, 't.js'), Buffer.from([0xff, 0xfe, 0x00, 0x01])); },
    })).rejects.toThrow('Stale snapshot: file changed while the patch was being prepared');
    expect([...fs.readFileSync(path.join(d, 't.js'))]).toEqual([0xff, 0xfe, 0x00, 0x01]);
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'x', oldString: 'x', newString: 'y' })).rejects.toThrow('Target is not strict UTF-8 text; refusing safe patch.');
  });
});

describe('V5-18 patch result records trigger, input, return and side effects', () => {
  // V5-18 #152 #236
  it('the result names the anchor trigger, the CRLF+BOM input profile and the digest of the bytes it wrote', async () => {
    const d = mk({});
    const f = path.join(d, 'w.txt');
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('name=old\r\nkeep=1\r\n')]));
    const r = await applySafePatch({ projectRoot: d, filePath: 'w.txt', anchor: 'name=', oldString: 'old', newString: 'new' });
    expect(r.anchor).toBe('name=');
    expect(r.before.profile).toMatchObject({ hasBom: true, newline: 'CRLF', hasFinalNewline: true });
    expect(r.after.profile).toMatchObject({ hasBom: true, newline: 'CRLF' });
    expect(r.after.profile.sha256).toBe(r.sha256.after);
    expect(sha(fs.readFileSync(f))).toBe(r.sha256.after);
    expect(fs.readFileSync(f).subarray(3).toString()).toBe('name=new\r\nkeep=1\r\n');
  });

  // V5-18 #72
  it('LF patch text lands as CRLF in a CRLF file and stays LF in an LF file', async () => {
    const d = mk({ 'crlf.txt': 'a=1\r\nb=2\r\n', 'lf.txt': 'a=1\nb=2\n' });
    for (const f of ['crlf.txt', 'lf.txt']) {
      await applySafePatch({ projectRoot: d, filePath: f, anchor: 'a=1', oldString: 'a=1\nb=2', newString: 'a=1\nc=3\nb=2' });
    }
    expect(fs.readFileSync(path.join(d, 'crlf.txt'), 'utf8')).toBe('a=1\r\nc=3\r\nb=2\r\n');
    expect(fs.readFileSync(path.join(d, 'lf.txt'), 'utf8')).toBe('a=1\nc=3\nb=2\n');
  });

  // V5-18 #235
  it('only the replaced span changes: prefix and suffix bytes are identical and the length delta equals the text delta', async () => {
    const d = mk({ 's.js': 'head();\nconst limit = 10;\ntail();\n' });
    const before = fs.readFileSync(path.join(d, 's.js'), 'utf8');
    await applySafePatch({ projectRoot: d, filePath: 's.js', anchor: 'const limit', oldString: '10', newString: '1000' });
    const after = fs.readFileSync(path.join(d, 's.js'), 'utf8');
    const i = before.indexOf('10');
    expect(after.slice(0, i)).toBe(before.slice(0, i));
    expect(after.slice(i + 4)).toBe(before.slice(i + 2));
    expect(after.length - before.length).toBe(2);
  });

  // V5-18 #78
  it('the after digest of one patch is the exact precondition for the next caller and the before digest is refused', async () => {
    const d = mk({ 'chain.js': 'let n = 1;\n' });
    const first = await applySafePatch({ projectRoot: d, filePath: 'chain.js', anchor: 'let n', oldString: '1', newString: '2' });
    await expect(applySafePatch({ projectRoot: d, filePath: 'chain.js', anchor: 'let n', oldString: '2', newString: '3', expectSha: first.sha256.before }))
      .rejects.toThrow('Stale snapshot: file changed since expectSha was taken');
    const second = await applySafePatch({ projectRoot: d, filePath: 'chain.js', anchor: 'let n', oldString: '2', newString: '3', expectSha: first.sha256.after.toUpperCase() });
    expect(second.sha256.before).toBe(first.sha256.after);
    expect(fs.readFileSync(path.join(d, 'chain.js'), 'utf8')).toBe('let n = 3;\n');
  });

  // V5-18 #238
  it('the ready condition for a patch is an exact digest match: one flipped hex digit is not ready', async () => {
    const d = mk({ 'r.js': 'let r = 1;\n' });
    const cur = sha(fs.readFileSync(path.join(d, 'r.js')));
    const flipped = `${cur.slice(0, -1)}${cur.endsWith('0') ? '1' : '0'}`;
    await expect(applySafePatch({ projectRoot: d, filePath: 'r.js', anchor: 'let r', oldString: '1', newString: '2', expectSha: flipped })).rejects.toThrow('Stale snapshot');
    expect(fs.readFileSync(path.join(d, 'r.js'), 'utf8')).toBe('let r = 1;\n');
    expect((await applySafePatch({ projectRoot: d, filePath: 'r.js', anchor: 'let r', oldString: '1', newString: '2', expectSha: cur })).status).toBe('patched');
  });

  // V5-18 #230
  it('each unmet prerequisite is named by its own message so the next caller knows what is outstanding', async () => {
    const d = mk({ 'm.js': 'dup\ndup\nsolo\n' });
    const msg = async (o) => { try { await applySafePatch({ projectRoot: d, filePath: 'm.js', ...o }); return 'patched'; } catch (e) { return e.message; } };
    expect(await msg({ anchor: 'solo', oldString: 'dup', newString: 'x' })).toBe('Patch old text occurrence is 2; expected exactly 1.');
    expect(await msg({ anchor: 'dup', oldString: 'solo', newString: 'x' })).toBe('Anchor is ambiguous; expected unique anchor before patching.');
    expect(await msg({ anchor: 'gone', oldString: 'solo', newString: 'x' })).toBe('Anchor is not-found; expected unique anchor before patching.');
    expect(await msg({ anchor: 'solo', oldString: 'solo', newString: 'x', expectSha: '0'.repeat(64) })).toMatch(/re-read before patching\.$/);
    expect(fs.readFileSync(path.join(d, 'm.js'), 'utf8')).toBe('dup\ndup\nsolo\n');
  });
});

describe('V5-18 validation happens before the downstream write', () => {
  // V5-18 #218
  it('a stale digest is refused before the pre-commit stage runs', async () => {
    const d = mk({ 'v.js': 'let v = 1;\n' });
    let reached = false;
    await expect(applySafePatch({ projectRoot: d, filePath: 'v.js', anchor: 'let v', oldString: '1', newString: '2', expectSha: '0'.repeat(64), beforeCommit: () => { reached = true; } })).rejects.toThrow('Stale snapshot');
    expect(reached).toBe(false);
  });

  // V5-18 #218 #70
  it.skipIf(process.platform === 'win32')('a symlink swapped in right before the write is refused and the outside target is untouched', async () => {
    const d = mk({ 'link.js': 'let q = 1;\n' });
    const outside = path.join(base, `outside-${n++}.js`);
    fs.writeFileSync(outside, 'let q = 1;\n'); // identical bytes: the digest re-check passes, only containment can refuse
    await expect(applySafePatch({
      projectRoot: d, filePath: 'link.js', anchor: 'let q', oldString: '1', newString: '2',
      beforeCommit: () => { fs.rmSync(path.join(d, 'link.js')); fs.symlinkSync(outside, path.join(d, 'link.js')); },
    })).rejects.toThrow('Path escapes project root: link.js');
    expect(fs.readFileSync(outside, 'utf8')).toBe('let q = 1;\n');
  });
});

describe('V5-18 installed entries reach the same canonical edit and inspector logic', () => {
  // V5-18 #213 #231
  it('the safe-patch CLI run from a foreign cwd resolves CLAUDE_PROJECT_DIR, writes the file and prints the full provenance record', () => {
    const d = mk({ 'src/cfg.js': 'export const level = "info";\n' });
    const elsewhere = mk({});
    const r = run('safe-patch.mjs', ['--file', 'src/cfg.js', '--anchor', 'export const level', '--old', '"info"', '--new', '"warn"', '--json'], elsewhere, { CLAUDE_PROJECT_DIR: d });
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    // V5-17 provenance: the receipt retains the command and the evidence-owner stamp alongside the edit record.
    expect(Object.keys(j).sort()).toEqual(['after', 'anchor', 'before', 'command', 'evidenceOwner', 'file', 'sha256', 'status']);
    expect(j).toMatchObject({ status: 'patched', file: 'src/cfg.js', anchor: 'export const level' });
    expect(String(j.command)).toContain('safe-patch --file src/cfg.js');
    expect(j.evidenceOwner).toMatchObject({ engine: expect.any(String) });
    expect(fs.existsSync(path.join(elsewhere, 'src'))).toBe(false);
    expect(fs.readFileSync(path.join(d, 'src/cfg.js'), 'utf8')).toBe('export const level = "warn";\n');
    const bad = run('safe-patch.mjs', ['--file', 'src/cfg.js', '--anchor', 'nope', '--old', 'x', '--new', 'y'], elsewhere, { CLAUDE_PROJECT_DIR: d });
    expect(bad.code).toBe(1);
    expect(bad.err).toBe('[ukit:safe-patch] ERROR: Anchor is not-found; expected unique anchor before patching.\n');
  });

  // V5-18 #214
  it('the CLI and the library produce the identical digests and profile for the same edit, and the anchor CLI equals searchAnchor', async () => {
    const files = { 'x.js': '﻿const z = 1;\r\nconst w = 2;\r\n' };
    const viaCli = mk(files); const viaLib = mk(files);
    const r = run('safe-patch.mjs', ['--file', 'x.js', '--anchor', 'const z', '--old', '1', '--new', '5', '--json'], viaCli, { CLAUDE_PROJECT_DIR: viaCli });
    const lib = await applySafePatch({ projectRoot: viaLib, filePath: 'x.js', anchor: 'const z', oldString: '1', newString: '5' });
    expect(JSON.parse(r.out)).toEqual(JSON.parse(JSON.stringify(lib)));
    const a = run('anchor-search.mjs', ['--file', 'x.js', '--query', 'const w', '--json'], viaCli, { CLAUDE_PROJECT_DIR: viaCli });
    expect(JSON.parse(a.out)).toEqual(JSON.parse(JSON.stringify(await searchAnchor({ projectRoot: viaCli, filePath: 'x.js', query: 'const w' }))));
  });

  // V5-18 #215
  it('the patch binds to the candidate root: the same relative file in a sibling root is untouched', () => {
    const a = mk({ 'app.js': 'let m = 1;\n' }); const b = mk({ 'app.js': 'let m = 1;\n' });
    const r = run('safe-patch.mjs', ['--file', 'app.js', '--anchor', 'let m', '--old', '1', '--new', '2'], b, { CLAUDE_PROJECT_DIR: a });
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(a, 'app.js'), 'utf8')).toBe('let m = 2;\n');
    expect(fs.readFileSync(path.join(b, 'app.js'), 'utf8')).toBe('let m = 1;\n');
  });
});

describe('V5-18 snapshot provenance through patch and review', () => {
  // V5-18 #224 #225
  it('the snapshot digest equals the patch before digest, and a later check reports drift against the patched file', async () => {
    const d = mk({ 'doc/spec.md': '# Spec\nlimit: 10\n' });
    const snap = path.join(d, 'SOURCE.md');
    const w = run('source-snapshot.mjs', [path.join(d, 'doc/spec.md'), snap], d);
    expect(w.code).toBe(0);
    const recorded = /^- SHA-256: ([0-9a-f]{64})$/m.exec(fs.readFileSync(snap, 'utf8'))[1];
    const patch = await applySafePatch({ projectRoot: d, filePath: 'doc/spec.md', anchor: 'limit:', oldString: '10', newString: '20' });
    expect(patch.sha256.before).toBe(recorded);
    const drift = run('source-snapshot.mjs', ['--check', snap, path.join(d, 'doc/spec.md')], d);
    expect(drift.code).toBe(1);
    expect(drift.err).toContain('DRIFT');
    fs.rmSync(snap);
    run('source-snapshot.mjs', [path.join(d, 'doc/spec.md'), snap], d);
    expect(/^- SHA-256: ([0-9a-f]{64})$/m.exec(fs.readFileSync(snap, 'utf8'))[1]).toBe(patch.sha256.after);
    expect(run('source-snapshot.mjs', ['--check', snap, path.join(d, 'doc/spec.md')], d).code).toBe(0);
  });

  // V5-18 #237
  it('a snapshot is self-describing: a separate process verifies it later from origin, digest and byte count alone', () => {
    const d = mk({ 'orig.txt': 'exact bytes é\n' });
    const snap = path.join(d, 'out', 'SOURCE.md');
    run('source-snapshot.mjs', [path.join(d, 'orig.txt'), snap], d);
    const text = fs.readFileSync(snap, 'utf8');
    expect(text).toContain(`- Origin: ${path.join(d, 'orig.txt')}`);
    expect(text).toContain(`- Bytes: ${Buffer.byteLength('exact bytes é\n')}`);
    const other = mk({});
    const c = run('source-snapshot.mjs', ['--check', snap], other);
    expect(c.code).toBe(0);
    expect(c.out).toContain(`recorded sha256 ${sha(fs.readFileSync(path.join(d, 'orig.txt')))}`);
  });
});

describe('V5-18 index snapshot identity and invalidation', () => {
  const art = (d, name) => JSON.parse(fs.readFileSync(path.join(d, '.cache/index', name), 'utf8'));

  // V5-18 #228 #239
  it('same-size same-mtime content change, an old schema copy and a lost fingerprint each invalidate the stored index', async () => {
    const d = mk({ 'src/a.js': 'export const a = 1;\n' });
    await core.buildCodeIndex({ rootDir: d });
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(false);
    const f = path.join(d, 'src/a.js');
    const st = fs.statSync(f);
    fs.writeFileSync(f, 'export const a = 2;\n');
    fs.utimesSync(f, st.atime, st.mtime);
    expect(fs.statSync(f).size).toBe(st.size);
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
    await core.buildCodeIndex({ rootDir: d });
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(false);
    const metaPath = path.join(d, '.cache/index/meta.json');
    const meta = art(d, 'meta.json');
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, schemaVersion: meta.schemaVersion - 1 }));
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
    const { sourceFingerprint, ...noFp } = meta;
    expect(sourceFingerprint).toBeTruthy();
    fs.writeFileSync(metaPath, JSON.stringify(noFp));
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
  });

  // V5-18 #229
  it('a discovery snapshot taken in another root is not used: the index lists only its own root files', async () => {
    const a = mk({ 'only-a.js': 'export const a = 1;\n' });
    const b = mk({ 'only-b.js': 'export const b = 1;\n' });
    const foreign = (await core.inspectIndexStaleness({ rootDir: a })).snapshot;
    expect(foreign.files.map((x) => path.basename(x.absolutePath))).toEqual(['only-a.js']);
    await core.buildCodeIndex({ rootDir: b, discoverySnapshot: foreign });
    expect(art(b, 'files.json').items.map((x) => x.filePath)).toEqual(['only-b.js']);
  });

  // V5-18 #229
  it('a snapshot whose entry points outside its root is untrusted and the root is rediscovered', async () => {
    const a = mk({ 'real.js': 'export const real = 1;\n' });
    const outside = path.join(base, `leak-${n++}.js`);
    fs.writeFileSync(outside, 'export const leaked = 1;\n');
    const snap = (await core.inspectIndexStaleness({ rootDir: a })).snapshot;
    const forged = { ...snap, files: [...snap.files, { absolutePath: outside, mtimeMs: 1, size: 1, sha256: null }] };
    await core.buildCodeIndex({ rootDir: a, discoverySnapshot: forged });
    expect(art(a, 'files.json').items.map((x) => x.filePath)).toEqual(['real.js']);
    expect(fs.readFileSync(path.join(a, '.cache/index/symbols.json'), 'utf8')).not.toContain('leaked');
  });
});
