// @test-size medium
// V5-18 rows about worktrees and snapshots: host differences in root, revision and bytes, queries that run at the same
// time in real `git worktree` directories, the snapshot named by every answer, a rename and a delete racing with queries,
// and what is left when the fidelity and speed report itself fails. Real index CLIs on temp git repos. Plan: 7 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  REPO, SOURCE_INDEX_DIR, cleanTmp, field, filesById, git, hits, idx, indexDir, makeRepo, mkTmp, query, raceProcesses,
  read, refresh, sha256, symbol, symbolRows, write,
} from '../b27/_indexFixture.js';
import { releaseHolder, spawnLockHolder, waitHolderReady } from '../b28/_a28-helpers.js';
import { runGold } from '../../../scripts/bench/index-gold.mjs';

afterEach(cleanTmp);

const CHILD = path.join(REPO, 'tests', 'trace', 'b50', '_c69-race-child.mjs');
const node = (script, args, root) => ({ cmd: process.execPath, args: [path.join(SOURCE_INDEX_DIR, script), ...args, '--root', root], cwd: os.tmpdir() });
const find = (name, root) => node('query-index.mjs', ['--symbol', name], root);
const race = async (jobs) => (await raceProcesses(CHILD, jobs.map((steps) => [JSON.stringify(steps)]))).map((r) => { expect(r.code, r.err).toBe(0); return JSON.parse(r.out); });
const addTree = (main, name) => { const dir = path.join(mkTmp('ukit-c69-wt-'), name); git(main, 'worktree', 'add', '-q', '-b', name, dir, 'HEAD'); return dir; };
const cited = (out) => out.split('\n').filter((l) => l.startsWith('snapshot:'));
const current = (root) => { const m = idx(root, 'meta'); return `snapshot: ${m.sourceFingerprint.digest.slice(0, 12)} (index built ${m.generatedAt})`; };
const IGNORE = '.cache/\n.claude/\n';

describe('one identity per checkout', () => {
  it('V5-18:072 a root behind a link or with spaces is the same project, and one revision checked out with other line endings keeps its own bytes and digest', () => {
    const body = 'export function parseWidget() {\n  return 1;\n}\n';
    const main = makeRepo({ '.gitignore': IGNORE, 'src/alpha.js': body, 'src/bom.js': '﻿export function bomFn() {\n  return 2;\n}\n' });
    const holder = mkTmp('ukit-c69-host-');
    // the same directory through a link: same project, same index, nothing built twice
    const link = path.join(holder, 'link to project'); fs.symlinkSync(main, link, 'dir');
    expect(refresh(main).status).toBe(0);
    const viaLink = refresh(link);
    expect(viaLink.stdout.split('\n')[0]).toBe('[ukit:index:refresh] skipped (cache fresh)');
    expect(cited(symbol(link, 'parseWidget').out)).toEqual([current(main)]);
    // the checkout a Windows host makes of the same revision
    const win = path.join(holder, 'Dự án B'); git(holder, '-c', 'core.autocrlf=true', 'clone', '-q', '-c', 'core.autocrlf=true', main, win);
    expect(git(win, 'rev-parse', 'HEAD')).toBe(git(main, 'rev-parse', 'HEAD'));
    expect(git(win, 'status', '--porcelain')).toBe(''); // git calls both clean
    expect(read(win, 'src/alpha.js')).toBe(body.replaceAll('\n', '\r\n'));
    expect(refresh(win).status).toBe(0);
    const [a, b] = [filesById(main), filesById(win)];
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort()); // relative, forward-slash names on both
    for (const rel of ['src/alpha.js', 'src/bom.js']) {
      expect(a[rel].sha256).toBe(sha256(fs.readFileSync(path.join(main, rel))));
      expect(b[rel].sha256).toBe(sha256(fs.readFileSync(path.join(win, rel))));
      expect(b[rel].sha256).not.toBe(a[rel].sha256);
    }
    expect(symbolRows(symbol(win, 'parseWidget').out)).toEqual(symbolRows(symbol(main, 'parseWidget').out));
    // an edit bound to the digest of one checkout is refused in the other, and the accepted edit keeps its line endings
    const patch = (root, sha) => spawnSync(process.execPath, [path.join(SOURCE_INDEX_DIR, 'safe-patch.mjs'), '--file', 'src/alpha.js', '--anchor', 'function parseWidget', '--old', 'return 1;', '--new', 'return 9;', '--expect-sha', sha], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
    const before = fs.readFileSync(path.join(win, 'src/alpha.js'));
    const stale = patch(win, a['src/alpha.js'].sha256);
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('Stale snapshot');
    expect(fs.readFileSync(path.join(win, 'src/alpha.js')).equals(before)).toBe(true);
    const ok = patch(win, b['src/alpha.js'].sha256);
    expect(ok.status, ok.stderr).toBe(0);
    expect(read(win, 'src/alpha.js')).toBe(body.replace('return 1;', 'return 9;').replaceAll('\n', '\r\n'));
    // that dirty input belongs to one checkout only
    expect(refresh(win).status).toBe(0);
    expect(filesById(win)['src/alpha.js'].sha256).toBe(sha256(fs.readFileSync(path.join(win, 'src/alpha.js'))));
    expect(refresh(main).stdout.split('\n')[0]).toBe('[ukit:index:refresh] skipped (cache fresh)');
  }, 60000);
});

describe('worktrees at the same time', () => {
  it('V5-18:342 queries started together in three worktrees overlap, and each answers from its own tree and its own index', async () => {
    const main = makeRepo({ '.gitignore': IGNORE, 'src/shared.js': 'export function sharedName() {\n  return 0;\n}\n' });
    const roots = [main, addTree(main, 'two'), addTree(main, 'three')];
    roots.forEach((root, i) => write(root, 'src/shared.js', `${'// moved\n'.repeat(i * 2)}export function sharedName() {\n  return ${i};\n}\nexport function only${i}() {}\n`));
    // no tree has an index yet, so every query has to build its own first
    const runs = (await race(roots.flatMap((root, i) => [[find('sharedName', root)], [find(`only${i}`, root)]]))).map((r) => r[0]);
    expect(runs.map((r) => r.status)).toEqual(Array(6).fill(0));
    expect(Math.max(...runs.map((r) => r.start))).toBeLessThan(Math.min(...runs.map((r) => r.end))); // all six were running at once
    roots.forEach((root, i) => {
      expect(symbolRows(runs[i * 2].stdout)).toEqual([{ name: 'sharedName', file: 'src/shared.js', line: i * 2 + 1 }]);
      expect(symbolRows(runs[i * 2 + 1].stdout).map((r) => r.name)).toEqual([`only${i}`]);
      expect(runs.slice(i * 2, i * 2 + 2).map((r) => cited(r.stdout))).toEqual([[current(root)], [current(root)]]);
      expect(filesById(root)['src/shared.js'].sha256).toBe(sha256(read(root, 'src/shared.js')));
      expect(symbolRows(symbol(root, `only${(i + 1) % 3}`).out)).toEqual([]); // nothing came over from a neighbour
    });
    expect(new Set(roots.map(current)).size).toBe(3);
  }, 60000);

  it('V5-18:422 A29 a rename in one worktree and a deletion in the other race with queries: no answer mixes trees or names both places, and each tree settles on its own state', async () => {
    const files = { '.gitignore': IGNORE, 'src/keep.js': "import { movedFn } from './old.js';\nexport function keeper() {\n  return movedFn();\n}\n", 'src/old.js': 'export function movedFn() {\n  return 1;\n}\n' };
    for (let i = 0; i < 40; i += 1) files[`src/fill${i}.js`] = `export function filler${i}() {\n  return ${i};\n}\n`;
    const main = makeRepo(files); const A = addTree(main, 'renames'); const B = addTree(main, 'deletes');
    for (const root of [main, A, B]) expect(refresh(root).status).toBe(0);
    const g = (root, ...args) => ({ cmd: 'git', args, cwd: root });
    const asks = (root) => [find('movedFn', root), find('movedFn', root), find('movedFn', root)];
    const [renamed, deleted, inA, inB, inMain] = await race([
      [g(A, 'mv', 'src/old.js', 'src/new.js'), node('refresh-index.mjs', ['--changed', 'src/old.js,src/new.js'], A)],
      [g(B, 'rm', '-q', 'src/old.js'), node('refresh-index.mjs', ['--changed', 'src/old.js'], B)],
      asks(A), asks(B), asks(main),
    ]);
    for (const step of [renamed, deleted, inA, inB, inMain].flat()) expect(step.status, step.stderr).toBe(0);
    const places = (r) => symbolRows(r.stdout).map((x) => x.file);
    for (const r of inA) expect([['src/old.js'], ['src/new.js']]).toContainEqual(places(r)); // one place, never both, never gone
    for (const r of inB) expect([['src/old.js'], []]).toContainEqual(places(r)); // the new name of the other tree never shows here
    for (const r of inMain) expect(places(r)).toEqual(['src/old.js']);
    for (const r of [...inA, ...inB, ...inMain]) expect(cited(r.stdout)).toHaveLength(1);
    // settled
    expect(places({ stdout: symbol(A, 'movedFn').stdout })).toEqual(['src/new.js']);
    expect(places({ stdout: symbol(B, 'movedFn').stdout })).toEqual([]);
    expect(places({ stdout: symbol(main, 'movedFn').stdout })).toEqual(['src/old.js']);
    const has = (root) => ['src/old.js', 'src/new.js'].filter((f) => filesById(root)[f]);
    expect([main, A, B].map(has)).toEqual([['src/old.js'], ['src/new.js'], []]);
    for (const root of [main, A, B]) for (const [rel, rec] of Object.entries(filesById(root))) expect(rec.sha256).toBe(sha256(read(root, rel)));
    expect(git(main, 'status', '--porcelain')).toBe('');
  }, 60000);
});

describe('the snapshot an answer names', () => {
  it('V5-18:344 every index answer names the snapshot it was read from, also a repeated one; another tree or a later edit has another', () => {
    const main = makeRepo(); const second = addTree(main, 'second');
    const words = query(main, 'parseWidget'); const again = query(main, 'parseWidget');
    expect(hits(words.out)).toContain('src/alpha.js');
    for (const r of [words, again, symbol(main, 'parseWidget'), symbol(main, 'noSuchThing'), query(main, 'zzqxv')]) expect(cited(r.stdout)).toEqual([current(main)]);
    const first = current(main);
    expect(cited(symbol(second, 'parseWidget').stdout)).toEqual([current(second)]);
    expect(current(second)).not.toBe(first);
    write(main, 'src/alpha.js', '// one line more\nexport function parseWidget() {\n  return 1;\n}\n');
    const after = symbol(main, 'parseWidget');
    expect(symbolRows(after.out)[0].line).toBe(2);
    expect(cited(after.stdout)).toEqual([current(main)]);
    expect(current(main)).not.toBe(first); // the answer kept from before the edit can be told apart
  }, 60000);

  it('V5-18:344 an answer read while a build replaces the index names no snapshot, and an answer without an index claims none', async () => {
    const root = makeRepo();
    expect(cited(query(root, 'parseWidget').stdout)).toEqual([current(root)]);
    const builder = spawnLockHolder(root); await waitHolderReady(builder.readyDir); // another process is building
    // the state between the first and the last write of a build: a newer artifact beside the older meta.json
    const f = path.join(indexDir(root), 'files.json'); const kept = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(kept), generatedAt: new Date(Date.now() + 1000).toISOString() }, null, 2));
    for (const r of [query(root, 'renderGadget'), symbol(root, 'renderGadget')]) {
      expect(r.status).toBe(0);
      expect(cited(r.stdout)).toEqual(['snapshot: unknown (the index was rebuilt while this answer was read; ask again)']);
    }
    fs.writeFileSync(f, kept);
    const ended = new Promise((resolve) => { builder.child.on('close', resolve); });
    releaseHolder(builder.readyDir); await ended;
    expect(cited(symbol(root, 'renderGadget').stdout)).toEqual([current(root)]);
    fs.rmSync(path.join(root, '.cache'), { recursive: true }); fs.writeFileSync(path.join(root, '.cache'), 'in the way');
    const fallback = symbol(root, 'renderGadget');
    expect(fallback.stdout).toContain('source: fallback-search');
    expect(cited(fallback.stdout)).toEqual([]);
  }, 60000);
});

describe('when the fidelity and speed report fails', () => {
  const GOLD = { pinnedCommit: 'none', categories: ['symbol'], queries: [
    { id: 'q-alpha', category: 'symbol', query: 'parseWidget', expect: ['src/alpha.js'], anchor: 'function parseWidget', range: [1, 3] },
    { id: 'q-beta', category: 'symbol', query: 'renderGadget', expect: ['src/beta.js'], anchor: 'function renderGadget', range: [1, 3] },
  ] };
  const goldFile = () => { const f = path.join(mkTmp('ukit-c69-gold-'), 'gold.json'); fs.writeFileSync(f, JSON.stringify(GOLD)); return f; };

  it('V5-18:240 a label that no longer matches the source leaves the measurement with the exact file and text to repair, and the repair restores the full report', async () => {
    const root = makeRepo(); const goldPath = goldFile();
    const good = await runGold({ root, goldPath });
    expect(good).toMatchObject({ defects: [], overall: { queries: 2, top1: 1, lineHit: 1 } });
    const beta = read(root, 'src/beta.js');
    write(root, 'src/beta.js', beta.replace('renderGadget', 'drawGadget'));
    const broken = await runGold({ root, goldPath });
    expect(broken.defects).toEqual([{ id: 'q-beta', defect: 'anchor-not-found', file: 'src/beta.js', anchor: 'function renderGadget' }]);
    expect(broken.overall.queries).toBe(1); // it counts neither as a hit nor as a miss
    expect(broken.queries.map((q) => q.id)).toEqual(['q-alpha']);
    write(root, 'src/beta.js', beta);
    const { timing: t1, ...restored } = await runGold({ root, goldPath }); const { timing: t2, ...first } = good;
    expect(restored).toEqual(first);
    expect([t1, t2].every((t) => t.latencyMsMedian > 0)).toBe(true);
    // the command says so by its exit code and still writes what it measured
    const out = path.join(mkTmp('ukit-c69-out-'), 'report.json');
    const run = spawnSync(process.execPath, [path.join(REPO, 'scripts/bench/index-gold.mjs'), '--root', root, '--json', out], { encoding: 'utf8', timeout: 60000 });
    expect(run.status).toBe(3);
    expect(run.stdout).toContain('CORPUS DEFECTS:');
    const written = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(written.defects.length).toBeGreaterThan(0);
    for (const d of written.defects) expect(d).toMatchObject({ id: expect.any(String), defect: 'missing-file', file: expect.any(String) });
  }, 90000);

  it('V5-18:240 without a usable index no figure is reported, lookups go on from source under their own label, and removing the obstacle brings the report back', () => {
    const root = makeRepo(); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, '.cache'), 'in the way');
    const out = path.join(mkTmp('ukit-c69-out-'), 'report.json');
    const bench = () => spawnSync(process.execPath, [path.join(REPO, 'scripts/bench/index-gold.mjs'), '--root', root, '--json', out], { encoding: 'utf8', timeout: 60000 });
    const failed = bench();
    expect(failed.status).toBe(2);
    expect(failed.stderr).toMatch(/\.cache/); // the cause names the path in the way
    expect(fs.existsSync(out)).toBe(false);
    const q = query(root, 'parseWidget');
    expect(q.status).toBe(0);
    expect(q.stdout).toContain('index unavailable — source: fallback-search');
    expect(q.stdout).toContain('src/alpha.js');
    fs.rmSync(path.join(root, '.cache'));
    expect(field(refresh(root).out, 'files')).toBe('4');
    expect(query(root, 'parseWidget').stdout).toContain('[ukit:index:query] top ');
    bench();
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).coverage).toMatchObject({ declared: 4, covered: 4 });
  }, 90000);
});
