// @test-size medium
// b27 lane A (V5-18 incremental index): the real refresh-index / query-index CLIs run as separate processes against temp git
// repos; edits, renames, deletes and re-edits are observed through the CLI summary lines, the artifacts and later queries.
// Cases: 10
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BASE_FILES, cleanTmp, field, filesById, git, hits, idx, indexFingerprint, makeRepo, query, read, refresh, sha256,
  symbol, symbolNames, symbolRows, write,
} from './_indexFixture.js';

afterEach(cleanTmp);

const primed = () => {
  const root = makeRepo();
  const first = refresh(root);
  expect(first.status).toBe(0);
  expect(field(first.out, 'mode')).toBe('full');
  return root;
};

describe('b27 lane A: incremental refresh through the real CLIs', () => {
  it('[V5-18:294] edit, rename, delete and dependency change are all absorbed by one hinted refresh and visible to later queries', () => {
    const root = primed();
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 20;\n}\n'); // edit
    fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js')); // rename
    write(root, 'src/gamma.js', read(root, 'src/gamma.js').replace('./alpha.js', './alphaMoved.js')); // dependent follows the rename
    fs.rmSync(path.join(root, 'src/delta.js')); // delete
    const r = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/gamma.js,src/delta.js']);
    expect(r.status).toBe(0);
    expect(field(r.out, 'mode')).toBe('incremental');
    expect(field(r.out, 'files')).toBe('3');
    expect(field(r.out, 'removed')).toBe('2'); // alpha.js (renamed away) and delta.js (deleted)
    expect(symbolNames(root)).toEqual(['mergeSprocket', 'parseWidget', 'renderGizmo']); // renderGadget and dropLever are gone
    expect(idx(root, 'imports').items).toEqual([{ from: 'src/gamma.js', to: './alphaMoved.js', kind: 'import' }]); // dependency edge re-pointed
    expect(symbolRows(symbol(root, 'parseWidget').out).map((x) => x.file)).toEqual(['src/alphaMoved.js']);
    expect(hits(query(root, 'renderGizmo').out)[0]).toBe('src/beta.js');
    expect(hits(query(root, 'dropLever').out)).not.toContain('src/delta.js');
  });

  it('[V5-18:293] the normal workflow prints the exact mode, parsed, reused and removed lines of what the refresh did', () => {
    const root = primed();
    write(root, 'src/alpha.js', 'export function parseWidgetV2() {\n  return 11;\n}\n');
    fs.rmSync(path.join(root, 'src/delta.js'));
    const r = refresh(root, ['--changed', 'src/alpha.js,src/delta.js']);
    const lines = r.stdout.split('\n');
    expect(lines[0]).toBe('[ukit:index:refresh] completed');
    expect(lines).toContain('mode: incremental');
    expect(lines).toContain('changed-files-hint: src/alpha.js, src/delta.js');
    expect(lines).toContain(`root: ${root}`);
    expect(lines).toContain('files: 3');
    expect(lines).toContain('parsed: 1');
    expect(lines).toContain('reused: 2');
    expect(lines).toContain('removed: 1');
    expect(lines).toContain(`indexDir: ${path.join(root, '.cache', 'index')}`);
    // supported diagnostic when the hint cannot be honoured: the reason is a line of its own
    const unsafe = refresh(root, ['--changed', '../outside.js']);
    expect(unsafe.stdout.split('\n')).toContain('incrementalFallbackReason: unsafe-changed-file-hints');
  });

  it('[V5-18:257] one edit plus one delete yields parsed 1, removed 1, reused N-2 and leaves untouched records unrewritten', () => {
    const root = primed();
    const before = filesById(root);
    expect(Object.keys(before)).toHaveLength(4);
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 100;\n}\n');
    fs.rmSync(path.join(root, 'src/delta.js'));
    const r = refresh(root, ['--changed', 'src/alpha.js,src/delta.js']);
    expect([field(r.out, 'parsed'), field(r.out, 'removed'), field(r.out, 'reused')]).toEqual(['1', '1', '2']);
    const after = filesById(root);
    expect(Object.keys(after).sort()).toEqual(['src/alpha.js', 'src/beta.js', 'src/gamma.js']);
    expect(after['src/beta.js']).toEqual(before['src/beta.js']); // reused record is byte-identical, not re-read
    expect(after['src/gamma.js']).toEqual(before['src/gamma.js']);
    expect(after['src/alpha.js'].sha256).not.toBe(before['src/alpha.js'].sha256);
  });

  it('[V5-18:297] after editing only alpha the other files are counted reused and stay queryable', () => {
    const root = primed();
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 5;\n}\n// edited\n');
    const r = refresh(root, ['--changed', 'src/alpha.js']);
    expect(field(r.out, 'parsed')).toBe('1');
    expect(field(r.out, 'reused')).toBe('3'); // beta, gamma and delta
    expect(symbolNames(root)).toEqual(['dropLever', 'mergeSprocket', 'parseWidget', 'renderGadget']);
    expect(hits(query(root, 'renderGadget').out)[0]).toBe('src/beta.js');
    expect(symbolRows(symbol(root, 'dropLever').out)).toEqual([{ name: 'dropLever', file: 'src/delta.js', line: 1 }]);
  });

  it('[V5-18:291] a second change before integration refreshes only the affected file, with no stale hit and no global rebuild', () => {
    const root = primed();
    write(root, 'src/alpha.js', 'export function parseWidgetMid() {\n  return 2;\n}\n');
    expect(field(refresh(root, ['--changed', 'src/alpha.js']).out, 'mode')).toBe('incremental');
    write(root, 'src/alpha.js', 'export function parseWidgetFinal() {\n  return 3;\n}\n'); // input moves again before integration
    const r = refresh(root, ['--changed', 'src/alpha.js']);
    expect(field(r.out, 'mode')).toBe('incremental');
    expect(field(r.out, 'parsed')).toBe('1');
    expect(field(r.out, 'files')).toBe('4'); // not an unrelated global rebuild of every file
    expect(field(r.out, 'reused')).toBe('3');
    expect(symbolNames(root)).toContain('parseWidgetFinal');
    expect(symbolNames(root)).not.toContain('parseWidgetMid'); // the intermediate entry is not a stale hit
    expect(symbolRows(symbol(root, 'parseWidgetMid').out).map((x) => x.name)).not.toContain('parseWidgetMid');
    expect(idx(root, 'files').items.find((f) => f.filePath === 'src/alpha.js').sha256).toBe(sha256(read(root, 'src/alpha.js')));
  });

  it('[V5-18:274] a dirty edit changes only that file digest while every other digest and entry stays usable', () => {
    const root = primed();
    const before = filesById(root);
    const fpBefore = idx(root, 'meta').sourceFingerprint.digest;
    write(root, 'src/beta.js', 'export function renderGadget() {\n  return 99;\n}\n'); // same symbol, dirty bytes
    expect(refresh(root).status).toBe(0);
    const after = filesById(root);
    expect(after['src/beta.js'].sha256).not.toBe(before['src/beta.js'].sha256);
    expect(after['src/beta.js'].sha256).toBe(sha256(read(root, 'src/beta.js')));
    for (const unaffected of ['src/alpha.js', 'src/gamma.js', 'src/delta.js']) expect(after[unaffected].sha256).toBe(before[unaffected].sha256);
    expect(idx(root, 'meta').sourceFingerprint.digest).not.toBe(fpBefore);
    expect(hits(query(root, 'parseWidget').out)[0]).toBe('src/alpha.js');
  });

  it('[V5-18:256] discriminator: a delete is absorbed by every caller, not only by the incremental add/edit path', () => {
    const root = primed();
    expect(symbolRows(symbol(root, 'dropLever').out).map((x) => x.file)).toEqual(['src/delta.js']);
    fs.rmSync(path.join(root, 'src/delta.js'));
    const r = refresh(root, ['--changed', 'src/delta.js']);
    expect(field(r.out, 'removed')).toBe('1');
    expect(Object.keys(filesById(root))).not.toContain('src/delta.js');
    expect(symbolNames(root)).not.toContain('dropLever');
    expect(symbol(root, 'dropLever').out).not.toContain('src/delta.js');
    expect(query(root, 'dropLever').out).not.toContain('src/delta.js');
    expect(idx(root, 'calls').items.map((c) => c.filePath)).not.toContain('src/delta.js');
  });

  it('[V5-18:298] after the supported hinted-update path the index equals a clean forced rebuild', () => {
    const root = primed();
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 20;\n}\n');
    fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js'));
    write(root, 'src/gamma.js', read(root, 'src/gamma.js').replace('./alpha.js', './alphaMoved.js'));
    fs.rmSync(path.join(root, 'src/delta.js'));
    write(root, 'src/epsilon.js', 'export function addedLater() {\n  return 5;\n}\n');
    const inc = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/gamma.js,src/delta.js,src/epsilon.js']);
    expect(field(inc.out, 'mode')).toBe('incremental');
    const incremental = indexFingerprint(root);
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true }); // nothing to reuse: a genuinely clean build
    const forced = refresh(root, ['--force']);
    expect(field(forced.out, 'mode')).toBe('full');
    expect(field(forced.out, 'parsed')).toBe('4');
    expect(field(forced.out, 'reused')).toBe('0');
    const clean = indexFingerprint(root);
    expect(incremental.files).toEqual(clean.files);
    expect(incremental.symbols).toEqual(clean.symbols);
    expect(incremental.imports).toEqual(clean.imports);
    expect(incremental.calls).toEqual(clean.calls);
    expect(incremental.relations).toEqual(clean.relations);
    expect(incremental.fingerprintDigest).toBe(clean.fingerprintDigest);
  });

  it('[V5-18:076] results follow the live snapshot after an edit and after the candidate is switched back', () => {
    const root = primed();
    const headDigest = filesById(root)['src/beta.js'].sha256;
    write(root, 'src/beta.js', 'export function renderGadget() {\n  return 777;\n}\n');
    refresh(root);
    const dirty = filesById(root)['src/beta.js'].sha256;
    expect(dirty).toBe(sha256(read(root, 'src/beta.js')));
    expect(dirty).not.toBe(headDigest); // the old digest does not survive the edit
    expect(idx(root, 'files').items.some((f) => f.sha256 === headDigest)).toBe(false);
    git(root, 'checkout', '--', 'src/beta.js'); // candidate change: back to the committed content
    refresh(root);
    const restored = filesById(root)['src/beta.js'].sha256;
    expect(restored).toBe(headDigest);
    expect(restored).toBe(sha256(read(root, 'src/beta.js')));
    expect(restored).toBe(sha256(git(root, 'show', 'HEAD:src/beta.js') + '\n'));
  });

  it('[V5-18:267] the refresh states why reuse was safe (counts) or unsafe (the named rejection reason)', () => {
    const root = primed();
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 8;\n}\n');
    const safe = refresh(root, ['--changed', 'src/alpha.js']);
    expect(field(safe.out, 'reused')).toBe('3');
    expect(field(safe.out, 'incrementalFallbackReason')).toBeUndefined(); // nothing unsafe to explain
    expect(field(safe.out, 'reuseBasis')).toBe('outside-hint-set'); // the recorded WHY: the 3 unhinted files were carried
    // a hinted file whose bytes did not move is reused too (digest compared), and the basis names every basis used
    const same = refresh(root, ['--changed', 'src/alpha.js']);
    expect([field(same.out, 'parsed'), field(same.out, 'reused')]).toEqual(['0', '4']);
    expect(field(same.out, 'reuseBasis')).toBe('file-digest-unchanged+outside-hint-set');
    // torn publish: meta recorded 99 files while files.json holds 4 -> merge refused, reason (with counts) is printed and warned
    const metaFile = path.join(root, '.cache', 'index', 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    meta.artifactItemCounts['files.json'] = 99;
    fs.writeFileSync(metaFile, JSON.stringify(meta));
    const unsafe = refresh(root, ['--changed', 'src/alpha.js']);
    expect(field(unsafe.out, 'mode')).toBe('full');
    expect(field(unsafe.out, 'reuseBasis')).toBe('file-digest-unchanged'); // the full path states its own reuse basis
    expect(field(unsafe.out, 'incrementalFallbackReason')).toBe('artifact-item-counts-mismatch (files.json: recorded 99, actual 4)');
    expect(unsafe.stderr).toContain('incremental refresh rejected: meta.artifactItemCounts artifact-item-counts-mismatch (files.json: recorded 99, actual 4)');
  });

  it('[V5-18:267] a digest-less over-cap file is reused by size+mtime and the basis names mtime, not a digest', () => {
    const pad = `// ${'p'.repeat(4090)}\n`; // few long comment lines: over-cap bytes without a huge parse tree
    const big = `export function bigFn() {\n  return 1;\n}\n${pad.repeat(Math.ceil((8 * 1024 * 1024 + 1024) / pad.length))}`;
    const root = makeRepo({ ...BASE_FILES, 'src/big.js': big });
    expect(refresh(root).status).toBe(0);
    expect(filesById(root)['src/big.js'].sha256).toBeNull(); // over MAX_CONTENT_HASH_BYTES: no digest is recorded
    write(root, 'src/alpha.js', 'export function parseWidget() {\n  return 21;\n}\n'); // force a full rebuild
    const r = refresh(root);
    expect(field(r.out, 'mode')).toBe('full');
    expect(field(r.out, 'parsed')).toBe('1');
    expect(field(r.out, 'reused')).toBe('4');
    // the actual bases: 3 files re-checked by digest, the digest-less big file by size+mtime
    expect(field(r.out, 'reuseBasis')).toBe('file-digest-unchanged+file-mtime-unchanged-no-digest');
    expect(idx(root, 'files').items.find((f) => f.filePath === 'src/big.js').sha256).toBeNull();
    expect(symbolRows(symbol(root, 'bigFn').out).map((x) => x.file)).toEqual(['src/big.js']);
  }, 30000);
});
