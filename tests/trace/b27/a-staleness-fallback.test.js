// @test-size medium
// b27 lane A (V5-18 staleness, fallback, recovery): real refresh-index / query-index CLI processes on temp git repos; injected
// corruption, unsafe hints, an unwritable index dir, a deleted index and same-size edits are observed through exit codes,
// printed status lines and the artifacts on disk. Cases: 11
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanTmp, field, filesById, git, hits, idx, indexDir, makeRepo, mkTmp, query, read, refresh, sha256, symbol, symbolRows, write,
} from './_indexFixture.js';

afterEach(cleanTmp);

const primed = () => {
  const root = makeRepo();
  expect(refresh(root).status).toBe(0);
  return root;
};
const ARTIFACTS = ['files', 'symbols', 'imports', 'calls', 'relations', 'meta'];

describe('b27 lane A: failure injection, recovery and staleness through the real CLIs', () => {
  it('[V5-18:295] a corrupted files.json injected into the scoped fixture is rebuilt in full with the reason, and incremental refresh works again', () => {
    const root = primed();
    fs.writeFileSync(path.join(indexDir(root), 'files.json'), '{"schemaVersion": 14, "items": [');
    const r = refresh(root, ['--changed', 'src/alpha.js']);
    expect(r.status).toBe(0);
    expect(field(r.out, 'mode')).toBe('full'); // the merge refused the torn artifact instead of publishing a partial one
    expect(field(r.out, 'incrementalFallbackReason')).toBe('previous-artifacts-unusable');
    expect(Object.keys(filesById(root)).sort()).toEqual(['src/alpha.js', 'src/beta.js', 'src/delta.js', 'src/gamma.js']);
    write(root, 'src/beta.js', 'export function renderGadget() {\n  return 9;\n}\n');
    const again = refresh(root, ['--changed', 'src/beta.js']);
    expect(field(again.out, 'mode')).toBe('incremental'); // recovered: the rebuilt artifacts are mergeable
    expect(field(again.out, 'incrementalFallbackReason')).toBeUndefined();
  });

  it('[V5-18:288] unsafe hints fall back to a complete full rebuild and an unwritable index dir fails loudly without a partial write', () => {
    const root = primed();
    for (const hint of ['../escape.js', path.join(os.tmpdir(), 'abs-escape.js')]) {
      const r = refresh(root, ['--changed', hint]);
      expect(r.status).toBe(0);
      expect(field(r.out, 'mode')).toBe('full');
      expect(field(r.out, 'incrementalFallbackReason')).toBe('unsafe-changed-file-hints');
      expect(field(r.out, 'files')).toBe('4');
    }
    const counts = idx(root, 'meta').artifactItemCounts;
    expect(counts['files.json']).toBe(idx(root, 'files').items.length);
    expect(counts['symbols.json']).toBe(idx(root, 'symbols').items.length);
    expect(fs.readdirSync(indexDir(root)).filter((n) => n.includes('.tmp'))).toEqual([]); // no half-written artifact left behind
    expect(fs.existsSync(path.join(root, '..', 'escape.js'))).toBe(false);
    // cannot reach a passing outcome at all: .cache is a plain file in this fixture
    const blocked = makeRepo();
    fs.writeFileSync(path.join(blocked, '.cache'), 'occupied');
    const b = refresh(blocked, ['--changed', 'src/alpha.js']);
    expect(b.status).toBe(1);
    expect(b.stderr).toContain('ENOTDIR');
    expect(b.stdout).not.toContain('completed');
    expect(fs.readFileSync(path.join(blocked, '.cache'), 'utf8')).toBe('occupied'); // nothing was written over it
  });

  it('[V5-18:289] a query result accepted before a rename is not reused afterwards: the old path is dropped and the new one found', () => {
    const root = primed();
    const first = query(root, 'renderGadget');
    expect(hits(first.out)[0]).toBe('src/beta.js');
    expect(fs.existsSync(path.join(root, '.claude', 'ukit', 'query-index-cache.json'))).toBe(true); // the first result was cached
    fs.renameSync(path.join(root, 'src/beta.js'), path.join(root, 'src/betaRenamed.js'));
    const second = query(root, 'renderGadget');
    expect(second.out).toContain('stale index refreshed');
    expect(hits(second.out)[0]).toBe('src/betaRenamed.js');
    expect(hits(second.out)).not.toContain('src/beta.js');
    expect(Object.keys(filesById(root))).not.toContain('src/beta.js');
  });

  it('[V5-18:268] a material change before the second query is re-evaluated against the live file, not the cached answer', () => {
    const root = primed();
    expect(hits(query(root, 'mergeSprocket').out)[0]).toBe('src/gamma.js');
    write(root, 'src/gamma.js', `\n\n${read(root, 'src/gamma.js')}`); // symbol moves down two lines
    const second = query(root, 'mergeSprocket');
    const liveLine = read(root, 'src/gamma.js').split('\n').findIndex((l) => l.includes('function mergeSprocket')) + 1;
    expect(liveLine).toBe(5);
    expect(second.out).toContain('stale index refreshed');
    expect(second.out).toContain(`${liveLine}: export function mergeSprocket()`); // outline line = live line, not the cached 3
    expect(second.out).not.toContain('3: export function mergeSprocket()');
    expect(symbolRows(symbol(root, 'mergeSprocket').out)).toEqual([{ name: 'mergeSprocket', file: 'src/gamma.js', line: liveLine }]);
  });

  it('[V5-18:271] --root from an unrelated cwd writes the index under that root and nowhere near the cwd', () => {
    const root = makeRepo();
    const elsewhere = mkTmp('ukit-b27a-cwd-');
    const r = refresh(root, [], { cwd: elsewhere });
    expect(r.status).toBe(0);
    expect(field(r.out, 'root')).toBe(root);
    expect(field(r.out, 'indexDir')).toBe(indexDir(root));
    for (const name of ARTIFACTS) expect(fs.existsSync(path.join(indexDir(root), `${name}.json`))).toBe(true);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
    const q = query(root, 'parseWidget', [], { cwd: elsewhere });
    expect(hits(q.out)[0]).toBe('src/alpha.js');
    expect(fs.readdirSync(elsewhere)).toEqual([]);
    // revision + file digest: clean files carry the HEAD blob digest of the fixture checkout
    const clean = filesById(root);
    for (const rel of Object.keys(clean)) expect(clean[rel].sha256).toBe(sha256(`${git(root, 'show', `HEAD:${rel}`)}\n`));
    const fpClean = idx(root, 'meta').sourceFingerprint.digest;
    // dirty input (uncommitted edit) refreshed from the unrelated cwd: only that file digest moves, and it is the dirty bytes, not HEAD
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 4242; // dirty\n}\n');
    const dirty = refresh(root, [], { cwd: elsewhere });
    expect(field(dirty.out, 'mode')).toBe('full');
    expect(field(dirty.out, 'root')).toBe(root);
    const after = filesById(root);
    expect(after['src/alpha.js'].sha256).toBe(sha256(read(root, 'src/alpha.js')));
    expect(after['src/alpha.js'].sha256).not.toBe(clean['src/alpha.js'].sha256);
    expect(after['src/alpha.js'].sha256).not.toBe(sha256(`${git(root, 'show', 'HEAD:src/alpha.js')}\n`));
    for (const rel of ['src/beta.js', 'src/gamma.js', 'src/delta.js']) expect(after[rel].sha256).toBe(clean[rel].sha256);
    expect(idx(root, 'meta').sourceFingerprint.digest).not.toBe(fpClean);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it('[V5-18:270] a fresh index prints "skipped (cache fresh)" with root, and a changed input prints "completed"', () => {
    const root = primed();
    const fresh = refresh(root);
    expect(fresh.stdout.split('\n')[0]).toBe('[ukit:index:refresh] skipped (cache fresh)');
    expect(fresh.stdout.split('\n')).toContain(`root: ${root}`);
    expect(field(fresh.out, 'lastRefresh')).toBe(idx(root, 'meta').generatedAt);
    expect(fresh.stdout).not.toContain('mode:');
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 42;\n}\n');
    const changed = refresh(root);
    expect(changed.stdout.split('\n')[0]).toBe('[ukit:index:refresh] completed');
    expect(field(changed.out, 'parsed')).toBe('1');
    expect(field(changed.out, 'reused')).toBe('3');
    expect(field(changed.out, 'lastRefreshBefore')).toBe(field(fresh.out, 'lastRefresh'));
  });

  it('[V5-18:272] a same-size edit that keeps the old mtime is still detected as stale and re-digested', () => {
    const root = primed();
    const file = path.join(root, 'src/beta.js');
    const before = fs.statSync(file);
    const prior = filesById(root)['src/beta.js'];
    const edited = read(root, 'src/beta.js').replace('return 2;', 'return 7;');
    expect(Buffer.byteLength(edited)).toBe(before.size);
    fs.writeFileSync(file, edited);
    fs.utimesSync(file, before.atime, before.mtime); // size and mtime identical to the indexed record
    expect(fs.statSync(file).size).toBe(prior.size);
    const r = refresh(root);
    expect(r.stdout.split('\n')[0]).toBe('[ukit:index:refresh] completed'); // not "skipped (cache fresh)"
    expect(filesById(root)['src/beta.js'].sha256).toBe(sha256(edited));
    expect(filesById(root)['src/beta.js'].sha256).not.toBe(prior.sha256);
  });

  it('[V5-18:296] an index that cannot be observed is reported as fallback-search with the match count, and a hint without a prior index names that', () => {
    const root = makeRepo();
    fs.writeFileSync(path.join(root, '.cache'), 'occupied'); // index cannot be built or read
    const q = query(root, 'parseWidget');
    expect(q.status).toBe(0);
    expect(q.stdout.split('\n')[0]).toBe('[ukit:index:query] index unavailable — source: fallback-search (2 matches for: parseWidget)');
    expect(q.stdout).toContain('1. src/alpha.js:1 (reason=fallback-search)');
    expect(q.stdout).not.toContain('(score=');
    fs.rmSync(path.join(root, '.cache'));
    const noPrior = refresh(root, ['--changed', 'src/alpha.js']); // incremental requested, nothing to merge into
    expect(field(noPrior.out, 'mode')).toBe('full');
    expect(field(noPrior.out, 'incrementalFallbackReason')).toBe('previous-artifacts-unusable');
  });

  it('[V5-18:250] a discovery caller without an index states its source: label instead of presenting an index answer', () => {
    const root = makeRepo();
    fs.writeFileSync(path.join(root, '.cache'), 'occupied');
    const sym = symbol(root, 'mergeSprocket');
    expect(sym.status).toBe(0);
    expect(sym.out).toContain('source: fallback-search');
    expect(sym.out).toContain('src/gamma.js:3');
    expect(sym.out).not.toContain('source: index');
    fs.rmSync(path.join(root, '.cache'));
    expect(refresh(root).status).toBe(0);
    const ok = symbol(root, 'mergeSprocket');
    expect(ok.out).toContain('source: index'); // the label flips once the index is observable
    expect(ok.out).not.toContain('fallback-search');
  });

  it('[V5-18:273] deleting the index between two queries makes the second say it rebuilt with no previous snapshot, and serve the new generation', () => {
    const root = primed();
    const gen1 = idx(root, 'meta').generatedAt;
    expect(hits(query(root, 'parseWidget').out)[0]).toBe('src/alpha.js');
    fs.rmSync(path.join(root, '.cache'), { recursive: true });
    const second = query(root, 'parseWidget');
    expect(second.out).toContain('stale index refreshed (no previous cache timestamp)');
    expect(hits(second.out)[0]).toBe('src/alpha.js');
    const gen2 = idx(root, 'meta').generatedAt;
    expect(gen2).not.toBe(gen1);
    expect(Object.keys(filesById(root))).toHaveLength(4);
  });

  it('[V5-18:252] discovery callers answer identically after an interrupted-then-rebuilt index (stale lock and an older artifact schema)', () => {
    const root = primed();
    const before = { q: hits(query(root, 'parseWidget').out), s: symbolRows(symbol(root, 'mergeSprocket').out) };
    const dir = indexDir(root);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    meta.schemaVersion -= 1; // predecessor artifact set
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    fs.writeFileSync(path.join(dir, 'files.json.tmp-1-dead'), '{"half'); // interrupted publish leftover
    const deadPid = Number(spawnSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).stdout); // a builder that already exited
    fs.mkdirSync(path.join(dir, 'index-build.lock'));
    fs.writeFileSync(path.join(dir, 'index-build.lock', 'owner'), `${JSON.stringify({ pid: deadPid, token: 'dead-builder', ts: Date.now() - 600000 })}\n`);
    const longAgo = new Date(Date.now() - 600000);
    fs.utimesSync(path.join(dir, 'index-build.lock'), longAgo, longAgo); // the lock dir has sat there since the builder died
    const r = refresh(root, ['--changed', 'src/alpha.js']);
    expect(r.status).toBe(0);
    expect(field(r.out, 'mode')).toBe('full');
    expect(idx(root, 'meta').schemaVersion).toBe(meta.schemaVersion + 1);
    expect(fs.existsSync(path.join(dir, 'index-build.lock'))).toBe(false); // the dead builder's lock was reclaimed and released
    const after = { q: hits(query(root, 'parseWidget').out), s: symbolRows(symbol(root, 'mergeSprocket').out) };
    expect(after).toEqual(before);
  });
});
