// @test-size medium
// b27 lane A (V5-18 worktree and snapshot identity): real index CLIs on temp git repos and real `git worktree`s; the index
// digests and paths are compared with the fixture's own git HEAD / working tree, concurrent query processes race on a stale
// index behind a barrier, and a held build lock is observed from a query. Cases: 7
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  REPO, SOURCE_INDEX_DIR, cleanTmp, field, filesById, git, hits, idx, indexDir, indexFingerprint, makeRepo, mkTmp, query,
  raceProcesses, read, refresh, sha256, symbol, symbolRows, write,
} from './_indexFixture.js';

afterEach(cleanTmp);

const CHILD = path.join(REPO, 'tests', 'trace', 'b27', '_race-index-child.mjs');
const QUERY_CLI = path.join(SOURCE_INDEX_DIR, 'query-index.mjs');
const headDigest = (root, rel) => sha256(`${git(root, 'show', `HEAD:${rel}`)}\n`);
const headJsFiles = (root) => git(root, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter((f) => f.endsWith('.js')).sort();

describe('b27 lane A: snapshot identity, concurrency and revision agreement', () => {
  it('[V5-18:280] three processes racing on a stale index cause exactly one build and all serve the same generation', async () => {
    const files = { '.gitignore': '.cache/\n.claude/\n' };
    for (let i = 0; i < 60; i += 1) files[`src/mod${i}.js`] = `import { helper${i === 0 ? 1 : 0} } from './mod${i === 0 ? 1 : 0}.js';\nexport function racer${i}() {\n  return ${i};\n}\nexport function helper${i}() {\n  return racer${i}();\n}\n`;
    const root = makeRepo(files); // no index yet: every racer sees "stale"
    const results = await raceProcesses(CHILD, [0, 1, 2].map(() => [QUERY_CLI, root, 'racer7']));
    expect(results.map((r) => r.code)).toEqual([0, 0, 0]);
    const builders = results.filter((r) => r.out.includes('stale index refreshed'));
    expect(builders).toHaveLength(1); // the contenders re-checked under the lock and became no-ops
    for (const r of results) expect(hits(r.out)[0]).toBe('src/mod7.js');
    const meta = idx(root, 'meta');
    expect(meta.artifactItemCounts['files.json']).toBe(60);
    expect(idx(root, 'files').generatedAt).toBe(meta.generatedAt); // artifacts of one generation, not an interleaving of builds
    expect(idx(root, 'symbols').generatedAt).toBe(meta.generatedAt);
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(false);
  }, 30000);

  it('[V5-18:275] a rebuild after an interrupted build (dead builder lock, torn artifact, older schema) equals a clean build of the same tree', () => {
    const root = makeRepo();
    refresh(root);
    const dir = indexDir(root);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    meta.schemaVersion -= 1;
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    fs.writeFileSync(path.join(dir, 'symbols.json'), '{"schemaVersion": 13, "items": [{"name": "half');
    fs.mkdirSync(path.join(dir, 'index-build.lock'));
    fs.writeFileSync(path.join(dir, 'index-build.lock', 'owner'), `${JSON.stringify({ pid: 2147480000, token: 'dead-builder', ts: 1 })}\n`);
    const longAgo = new Date(Date.now() - 600000);
    fs.utimesSync(path.join(dir, 'index-build.lock'), longAgo, longAgo);
    const resumed = refresh(root);
    expect(resumed.status).toBe(0);
    expect(resumed.stdout.split('\n')[0]).toBe('[ukit:index:refresh] completed');
    const afterResume = indexFingerprint(root);
    fs.rmSync(path.join(root, '.cache'), { recursive: true });
    expect(refresh(root).status).toBe(0);
    const clean = indexFingerprint(root);
    expect(afterResume).toEqual(clean);
    expect(clean.files).toHaveLength(4);
  });

  it('[V5-18:279] discriminator: two worktrees at one commit with different dirty bodies each answer with their own file, line and digest', () => {
    const files = { '.gitignore': '.cache/\n.claude/\n', 'src/shared.js': 'export function sharedName() {\n  return "committed";\n}\n' };
    const main = makeRepo(files);
    const holder = mkTmp('ukit-b27a-wtparent-');
    const second = path.join(holder, 'second');
    git(main, 'worktree', 'add', '--detach', second, 'HEAD');
    expect(git(second, 'rev-parse', 'HEAD')).toBe(git(main, 'rev-parse', 'HEAD')); // one commit, two checkouts
    write(main, 'src/shared.js', 'export function sharedName() {\n  return "dirty in main";\n}\n');
    write(second, 'src/shared.js', '// two leading lines\n// that move the symbol\nexport function sharedName() {\n  return "dirty in second";\n}\n');
    expect(refresh(main).status).toBe(0);
    expect(refresh(second).status).toBe(0);
    const inMain = symbolRows(symbol(main, 'sharedName').out);
    const inSecond = symbolRows(symbol(second, 'sharedName').out);
    expect(inMain).toEqual([{ name: 'sharedName', file: 'src/shared.js', line: 1 }]);
    expect(inSecond).toEqual([{ name: 'sharedName', file: 'src/shared.js', line: 3 }]);
    const dMain = filesById(main)['src/shared.js'].sha256;
    const dSecond = filesById(second)['src/shared.js'].sha256;
    expect(dMain).toBe(sha256(read(main, 'src/shared.js')));
    expect(dSecond).toBe(sha256(read(second, 'src/shared.js')));
    expect(dMain).not.toBe(dSecond);
    expect(indexDir(main)).not.toBe(indexDir(second));
    expect(idx(main, 'meta').sourceFingerprint.digest).not.toBe(idx(second, 'meta').sourceFingerprint.digest);
  });

  it('[V5-18:254] on a clean checkout every indexed digest and path equals the fixture HEAD content and file set', () => {
    const root = makeRepo();
    expect(git(root, 'status', '--porcelain')).toBe('');
    expect(refresh(root).status).toBe(0);
    const records = filesById(root);
    expect(Object.keys(records).sort()).toEqual(headJsFiles(root));
    for (const [rel, rec] of Object.entries(records)) expect(rec.sha256).toBe(headDigest(root, rel));
    expect(idx(root, 'meta').sourceFingerprint.fileCount).toBe(headJsFiles(root).length);
  });

  it('[V5-18:277] with dirty inputs the indexed digests differ from HEAD exactly for the dirty and untracked files, and equal the working tree', () => {
    const root = makeRepo();
    write(root, 'src/beta.js', 'export function renderGadget() {\n  return 55;\n}\n'); // modified
    write(root, 'src/fresh.js', 'export function untrackedFn() {\n  return 6;\n}\n'); // untracked
    fs.rmSync(path.join(root, 'src/delta.js')); // deleted in the working tree
    expect(refresh(root).status).toBe(0);
    const records = filesById(root);
    const dirty = git(root, 'status', '--porcelain').split('\n').map((l) => l.trim().split(/\s+/).pop()).sort();
    expect(dirty).toEqual(['src/beta.js', 'src/delta.js', 'src/fresh.js']);
    const differsFromHead = Object.keys(records).filter((rel) => {
      try { return records[rel].sha256 !== headDigest(root, rel); } catch { return true; } // not in HEAD at all
    });
    expect(differsFromHead.sort()).toEqual(['src/beta.js', 'src/fresh.js']);
    for (const [rel, rec] of Object.entries(records)) expect(rec.sha256).toBe(sha256(read(root, rel)));
    expect(Object.keys(records)).not.toContain('src/delta.js');
    expect(refresh(root).stdout.split('\n')[0]).toBe('[ukit:index:refresh] skipped (cache fresh)'); // the snapshot just indexed is the current one
  });

  it('[V5-18:300] after a rename is committed the index shows the new HEAD revision paths and digests and not the old ones', () => {
    const root = makeRepo();
    refresh(root);
    const oldHead = git(root, 'rev-parse', 'HEAD');
    git(root, 'mv', 'src/alpha.js', 'src/alphaMoved.js');
    write(root, 'src/gamma.js', read(root, 'src/gamma.js').replace('./alpha.js', './alphaMoved.js'));
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'rename alpha');
    expect(git(root, 'rev-parse', 'HEAD')).not.toBe(oldHead);
    const r = refresh(root, ['--changed', 'src/alpha.js,src/alphaMoved.js,src/gamma.js']);
    expect(field(r.out, 'mode')).toBe('incremental');
    expect(field(r.out, 'removed')).toBe('1');
    // dependency invalidation: the gamma->alpha import edge now points at the moved file and no relation keeps the old target
    expect(idx(root, 'imports').items).toEqual([{ from: 'src/gamma.js', to: './alphaMoved.js', kind: 'import' }]);
    expect(JSON.stringify(idx(root, 'relations'))).not.toMatch(/alpha\.js/);
    expect(JSON.stringify(idx(root, 'relations'))).toContain('alphaMoved.js');
    const records = filesById(root);
    expect(Object.keys(records).sort()).toEqual(headJsFiles(root));
    expect(Object.keys(records)).not.toContain('src/alpha.js');
    for (const [rel, rec] of Object.entries(records)) expect(rec.sha256).toBe(headDigest(root, rel));
    expect(symbolRows(symbol(root, 'parseWidget').out).map((x) => x.file)).toEqual(['src/alphaMoved.js']);
  });

  it('[V5-18:300] after a delete is committed the index matches the accepted HEAD revision with no stale entry or edge', () => {
    const root = makeRepo();
    refresh(root);
    const oldHead = git(root, 'rev-parse', 'HEAD');
    git(root, 'rm', '-q', 'src/delta.js');
    git(root, 'commit', '-q', '-m', 'delete delta');
    expect(git(root, 'rev-parse', 'HEAD')).not.toBe(oldHead); // the accepted revision moved
    const r = refresh(root, ['--changed', 'src/delta.js']);
    expect(field(r.out, 'mode')).toBe('incremental');
    expect(field(r.out, 'removed')).toBe('1');
    const records = filesById(root);
    expect(Object.keys(records).sort()).toEqual(headJsFiles(root)); // exactly the accepted revision's file set
    for (const [rel, rec] of Object.entries(records)) expect(rec.sha256).toBe(headDigest(root, rel));
    expect(symbolRows(symbol(root, 'dropLever').out)).toEqual([]); // the deleted file's symbols are not served
    expect(idx(root, 'calls').items.map((c) => c.filePath)).not.toContain('src/delta.js');
    expect(JSON.stringify(idx(root, 'relations'))).not.toContain('delta.js'); // no stale relation edge survives
    expect(idx(root, 'imports').items).toEqual([{ from: 'src/gamma.js', to: './alpha.js', kind: 'import' }]); // live edges intact
  });

  it('[V5-18:292] while the build lock is held by a live builder a query does not claim a refresh and reports the prior generation', async () => {
    const root = makeRepo();
    refresh(root);
    const generation = idx(root, 'meta').generatedAt;
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n'); // index is now stale
    const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' }); // a live "builder"
    try {
      const lock = path.join(indexDir(root), 'index-build.lock');
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), `${JSON.stringify({ pid: holder.pid, token: 'live-builder', ts: Date.now() })}\n`);
      const q = query(root, 'renderGadget');
      expect(q.status).toBe(0);
      expect(q.out).not.toContain('stale index refreshed'); // no claimed refresh while the build is open
      expect(q.stderr).toContain('[ukit:index:query] WARNING: index refresh still pending (build lock held) — serving stale prior generation');
      expect(q.stderr).toContain(`last=${generation}`);
      expect(idx(root, 'meta').generatedAt).toBe(generation); // authoritative state is still the prior generation
      expect(symbolRowsOrNames(root)).toContain('renderGadget');
      expect(symbolRowsOrNames(root)).not.toContain('renderGizmo');
      const journal = fs.readFileSync(path.join(indexDir(root), 'index-build.lock-drops.jsonl'), 'utf8');
      expect(JSON.parse(journal.trim().split('\n').at(-1)).reason).toBe('lock-wait-expired'); // the unfinished effect is recorded
      expect(fs.existsSync(lock)).toBe(true); // the live holder's lock was not stolen
    } finally {
      holder.kill();
    }
  }, 30000);
});

function symbolRowsOrNames(root) { return idx(root, 'symbols').items.map((s) => s.name); }
