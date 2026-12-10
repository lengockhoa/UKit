// V5-18 wave-3: worktree and snapshot identity, incremental rename/delete invalidation, provenance.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const core = await import(path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w37b-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const hits = async (d, q) => (await core.querySymbolCandidates({ rootDir: d, query: q })).filter((c) => c.name === q);
const art = (d, name) => JSON.parse(fs.readFileSync(path.join(d, '.cache/index', name), 'utf8'));

describe('V5-18 worktree and snapshot identity', () => {
  // V5-18 #62 #342 the same symbol name in two worktrees resolves to each worktree own definition only
  it('two worktrees with the same symbol keep separate results keyed to their own root', async () => {
    const a = mk({ 'src/s.js': 'export function shared() { return "a"; }\n' });
    const b = mk({ 'lib/other.js': '// pad\n// pad\nexport function shared() { return "b"; }\n' });
    await Promise.all([core.buildCodeIndex({ rootDir: a }), core.buildCodeIndex({ rootDir: b })]);
    const [ra, rb] = await Promise.all([hits(a, 'shared'), hits(b, 'shared')]);
    expect(ra.map((h) => [h.filePath, h.line])).toEqual([['src/s.js', 1]]);
    expect(rb.map((h) => [h.filePath, h.line])).toEqual([['lib/other.js', 3]]);
  });

  // V5-18 #344 #69 each snapshot cites its own root and fingerprint, so evidence from two worktrees stays distinct
  it('staleness snapshots name their own root and carry different fingerprints for different content', async () => {
    const a = mk({ 'x.js': 'export function x() {}\n' });
    const b = mk({ 'x.js': 'export function y() {}\n' });
    await core.buildCodeIndex({ rootDir: a }); await core.buildCodeIndex({ rootDir: b });
    const [sa, sb] = await Promise.all([core.inspectIndexStaleness({ rootDir: a }), core.inspectIndexStaleness({ rootDir: b })]);
    expect(sa.snapshot.rootDir).toBe(path.resolve(a));
    expect(sb.snapshot.rootDir).toBe(path.resolve(b));
    expect(sa.snapshot.fingerprint.digest).not.toBe(sb.snapshot.fingerprint.digest);
    expect(art(a, 'meta.json').sourceFingerprint).toEqual(sa.snapshot.fingerprint);
  });

  // V5-18 #64 every file record carries the content digest of the exact bytes and symbol rows carry their exact line
  it('file records hold the sha256 of the current bytes and a symbol row points at its defining line', async () => {
    const d = mk({ 'src/m.js': '// header\n\nexport function located() { return 1; }\n' });
    await core.buildCodeIndex({ rootDir: d });
    const rec = art(d, 'files.json').items.find((f) => f.filePath === 'src/m.js');
    expect(rec.sha256).toBe(sha(path.join(d, 'src/m.js')));
    const [h] = await hits(d, 'located');
    expect(h.line).toBe(3);
    expect(fs.readFileSync(path.join(d, h.filePath), 'utf8').split('\n')[h.line - 1]).toContain('function located');
  });

  // V5-18 #244 #305 a symbol query traces to its canonical source file and line with exact confidence
  it('an exact symbol hit is marked exact and reads back to the declaration text', async () => {
    const d = mk({ 'a.js': 'export const unrelated = 1;\nexport class Engine {\n  start() {}\n}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const [h] = await hits(d, 'Engine');
    expect(h).toMatchObject({ filePath: 'a.js', line: 2, confidence: 'exact', reason: 'exact', needsConfirmation: false });
  });

  // V5-18 #66 shared facts are not reused across scopes: an index built in one root never answers for another
  it('a root without its own index answers nothing even when a sibling root has the symbol', async () => {
    const a = mk({ 'a.js': 'export function onlyInA() {}\n' });
    const b = mk({ 'b.js': 'export function onlyInB() {}\n' });
    await core.buildCodeIndex({ rootDir: a }); await core.buildCodeIndex({ rootDir: b });
    expect(await hits(b, 'onlyInA')).toEqual([]);
    expect((await hits(a, 'onlyInA')).map((h) => h.filePath)).toEqual(['a.js']);
  });

  // V5-18 #178 generated artifacts from another schema version are not trusted: stale even when the sources are unchanged
  it('an artifact set from another schema version is reported stale and a rebuild restores the current schema', async () => {
    const d = mk({ 'a.js': 'export function a() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(false);
    const meta = art(d, 'meta.json'); meta.schemaVersion = core.INDEX_SCHEMA_VERSION - 1;
    fs.writeFileSync(path.join(d, '.cache/index/meta.json'), JSON.stringify(meta));
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
    await core.buildCodeIndex({ rootDir: d });
    expect(art(d, 'meta.json').schemaVersion).toBe(core.INDEX_SCHEMA_VERSION);
  });
});

describe('V5-18 incremental rename and delete', () => {
  // V5-18 #147 #91 a rename re-parses the new path, drops the old path and the symbol answers from the new location
  it('a rename hint parses the new file, removes the old one and reuses the untouched file', async () => {
    const d = mk({ 'src/a.js': 'export function moved() {}\n', 'src/c.js': 'export function still() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    fs.renameSync(path.join(d, 'src/a.js'), path.join(d, 'src/b.js'));
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['src/a.js', 'src/b.js'] });
    expect(s).toMatchObject({ mode: 'incremental', parsedFiles: ['src/b.js'], removedFiles: ['src/a.js'], reusedCodeFileCount: 1 });
    expect((await hits(d, 'moved')).map((h) => h.filePath)).toEqual(['src/b.js']);
    expect(art(d, 'files.json').items.map((f) => f.filePath).sort()).toEqual(['src/b.js', 'src/c.js']);
  });

  // V5-18 #422 concurrent deletion in one worktree does not disturb a second worktree with the same file
  it('deleting a file in one worktree removes it there while the twin worktree keeps it', async () => {
    const files = { 'k.js': 'export function twin() {}\n', 'z.js': 'export function z() {}\n' };
    const a = mk(files); const b = mk(files);
    await Promise.all([core.buildCodeIndex({ rootDir: a }), core.buildCodeIndex({ rootDir: b })]);
    fs.rmSync(path.join(a, 'k.js'));
    const [sa] = await Promise.all([core.buildCodeIndex({ rootDir: a, changedFiles: ['k.js'] }), core.buildCodeIndex({ rootDir: b, changedFiles: ['z.js'] })]);
    expect(sa.removedFiles).toEqual(['k.js']);
    expect(await hits(a, 'twin')).toEqual([]);
    expect((await hits(b, 'twin')).map((h) => h.filePath)).toEqual(['k.js']);
  });

  // V5-18 #96 #88 an unsafe change hint is validated before use and falls back to a full rebuild with a named reason
  it('a change hint escaping the root forces a full rebuild with reason unsafe-changed-file-hints', async () => {
    const d = mk({ 'a.js': 'export function keepMe() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['../outside.js'] });
    expect(s.mode).toBe('full');
    expect(s.incrementalFallbackReason).toBe('unsafe-changed-file-hints');
    expect((await hits(d, 'keepMe')).map((h) => h.filePath)).toEqual(['a.js']);
  });

  // V5-18 #406 a schema reindex keeps the project scope: no file outside the root enters the rebuilt index
  it('a rebuild after a schema change indexes exactly the project files', async () => {
    const d = mk({ 'a.js': 'export function a1() {}\n', 'nested/b.js': 'export function b1() {}\n' });
    fs.writeFileSync(path.join(base, `sibling${n}.js`), 'export function leak() {}\n');
    await core.buildCodeIndex({ rootDir: d });
    const meta = art(d, 'meta.json'); meta.schemaVersion = 1;
    fs.writeFileSync(path.join(d, '.cache/index/meta.json'), JSON.stringify(meta));
    await core.buildCodeIndex({ rootDir: d });
    expect(art(d, 'files.json').items.map((f) => f.filePath).sort()).toEqual(['a.js', 'nested/b.js']);
    expect(await hits(d, 'leak')).toEqual([]);
  });
});
