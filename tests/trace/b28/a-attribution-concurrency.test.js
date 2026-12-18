// @test-size medium
// b28 lane A (attribution, concurrency scope controls, decision binding): real separate OS
// processes. An in-flight index-build critical section is attributed to its owning process
// through the real async-lock owner stamp, a contender's dropped operation is journaled with
// its own pid (V5-17:090 / V5-17:151), racing query processes resolve through the build-lock
// scope control without corrupting the selection on the Node-API topology (V5-16:136), and
// freshness/precedence decisions are bound to the current inputs (V5-17:093). Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveNativeBackend } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import {
  BASE_FILES, cleanTmp, filesById, hits, idx, indexDir, indexFingerprint, makeRepo,
  newBarrier, query, refresh, sha256, spawnLockHolder, spawnRacer, waitBarrier, waitHolderReady,
  releaseHolder, runProc, read, write, SOURCE_INDEX_DIR,
} from './_a28-helpers.js';

afterEach(cleanTmp);

const RACE_FILES = () => {
  const files = { '.gitignore': '.cache/\n.claude/\n' };
  for (let i = 0; i < 60; i += 1) files[`src/mod${i}.js`] = `import { helper${i === 0 ? 1 : 0} } from './mod${i === 0 ? 1 : 0}.js';\nexport function racer${i}() {\n  return ${i};\n}\nexport function helper${i}() {\n  return racer${i}();\n}\n`;
  return files;
};

const primed = () => {
  const root = makeRepo(BASE_FILES);
  expect(refresh(root).status).toBe(0);
  return root;
};

describe('b28 lane A: in-flight attribution, concurrency scope controls and decision binding', () => {
  it('[V5-17:090] an in-flight build-lock section is attributed to its owning process, and a contender whose refresh is dropped is journaled under its own pid', async () => {
    const root = primed();
    const generation = idx(root, 'meta').generatedAt;
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n'); // a refresh is now owed
    // a real separate process holds the index-build lock through the real async-lock module
    const holder = spawnLockHolder(root);
    const owner = await waitHolderReady(holder.readyDir);
    expect(owner.pid).toBe(holder.child.pid); // the in-flight section names its controller
    expect(typeof owner.token).toBe('string');
    expect(owner.token.startsWith(`${owner.pid}-`)).toBe(true);
    expect(Number.isFinite(owner.ts) && owner.ts > 0).toBe(true);
    expect(Number(owner.pstart)).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(true);
    // a real query contender (its own process, pid captured) cannot refresh while the
    // section is in flight: it serves the prior generation and its dropped operation is
    // journaled under its own pid
    const contenderProc = await runProc([path.join(SOURCE_INDEX_DIR, 'query-index.mjs'), 'renderGadget', '--root', root]);
    expect(contenderProc.code).toBe(0);
    expect(contenderProc.err).toContain('[ukit:index:query] WARNING: index refresh still pending (build lock held) — serving stale prior generation');
    expect(idx(root, 'meta').generatedAt).toBe(generation); // no interleaved publish
    const journalPath = path.join(indexDir(root), 'index-build.lock-drops.jsonl');
    const drop = JSON.parse(fs.readFileSync(journalPath, 'utf8').trim().split('\n').at(-1));
    expect(drop.reason).toBe('lock-wait-expired');
    expect(drop.pid).toBe(contenderProc.pid); // the dropped operation is attributed to its operation owner
    expect(drop.file).toBe('index-build');
    // the holder releases; the accepted (published) work is then the one real refresh's generation
    releaseHolder(holder.readyDir);
    await new Promise((resolve) => holder.child.on('close', resolve));
    const done = refresh(root);
    expect(done.status).toBe(0);
    expect(done.stdout.split('\n')[0]).toBe('[ukit:index:refresh] completed');
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(false);
    expect(idx(root, 'files').generatedAt).toBe(idx(root, 'meta').generatedAt); // one generation
    // the accepted generation equals a clean rebuild baseline
    const accepted = indexFingerprint(root);
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(accepted).toEqual(indexFingerprint(root));
  }, 45000);

  it('[V5-17:151] racing index workers resolve to one attributed generation whose artifacts match a clean rebuild, with no interleaved corruption', async () => {
    const root = makeRepo(RACE_FILES()); // no index yet: every racer sees the index as owed
    const barrier = newBarrier();
    const racers = await Promise.all([0, 1, 2].map(() => spawnRacer(barrier, 'query racer7', root)));
    await waitBarrier(barrier, racers);
    const results = await Promise.all(racers);
    expect(results.map((r) => r.code)).toEqual([0, 0, 0]);
    const builders = results.filter((r) => r.out.includes('stale index refreshed'));
    expect(builders).toHaveLength(1); // exactly one controller's build won the scope control
    for (const r of results) expect(hits(r.out)[0]).toBe('src/mod7.js'); // identical selection everywhere
    // one generation: no artifact interleaving of the losing controllers
    const meta = idx(root, 'meta');
    expect(idx(root, 'files').generatedAt).toBe(meta.generatedAt);
    expect(idx(root, 'symbols').generatedAt).toBe(meta.generatedAt);
    expect(meta.artifactItemCounts['files.json']).toBe(idx(root, 'files').items.length);
    for (const [rel, rec] of Object.entries(filesById(root))) expect(rec.sha256).toBe(sha256(fs.readFileSync(path.join(root, rel), 'utf8')));
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(false);
    // the accepted generation equals a clean rebuild baseline
    const raced = indexFingerprint(root);
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(raced).toEqual(indexFingerprint(root));
  }, 45000);

  it('[V5-16:136] concurrent access on the applicable Node-API topology resolves through the build-lock scope control without corrupting the selection', async () => {
    // the applicable topology in this tree: the native backend is not installed, so every
    // op runs through the Node fallback — asserted on the real loader
    expect(resolveNativeBackend()).toMatchObject({ ok: false, reason: 'not-installed' });
    const root = makeRepo(RACE_FILES());
    const barrier = newBarrier();
    const racers = await Promise.all([0, 1, 2].map(() => spawnRacer(barrier, 'query helper3', root, { extraEnv: { UKIT_NATIVE: '0' } })));
    await waitBarrier(barrier, racers);
    const results = await Promise.all(racers);
    expect(results.map((r) => r.code)).toEqual([0, 0, 0]);
    const selections = results.map((r) => hits(r.out));
    for (const sel of selections) expect(sel[0]).toBe('src/mod3.js'); // the same selection from every racer
    expect(selections[0]).toEqual(selections[1]);
    expect(selections[1]).toEqual(selections[2]);
    // the concurrent access produced a consistent, non-corrupted index
    const meta = idx(root, 'meta');
    expect(idx(root, 'files').generatedAt).toBe(meta.generatedAt);
    expect(Object.keys(filesById(root))).toHaveLength(60);
    for (const [rel, rec] of Object.entries(filesById(root))) expect(rec.sha256).toBe(sha256(fs.readFileSync(path.join(root, rel), 'utf8')));
    expect(fs.existsSync(path.join(indexDir(root), 'index-build.lock'))).toBe(false);
    // and the raced selection equals the clean-rebuild baseline selection
    const racedHits = selections[0];
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(hits(query(root, 'helper3').out)).toEqual(racedHits);
  }, 45000);

  it('[V5-17:093] freshness and precedence decisions are bound to the current inputs: touched bytes invalidate "fresh", and cached answers follow the new generation', () => {
    const root = primed();
    // the freshness decision is only valid for the current inputs: an mtime-only touch
    // (size and content identical) invalidates "skipped (cache fresh)"
    const touched = refresh(root);
    expect(touched.stdout.split('\n')[0]).toBe('[ukit:index:refresh] skipped (cache fresh)');
    const file = path.join(root, 'src/beta.js');
    const before = fs.statSync(file);
    fs.utimesSync(file, before.atime, new Date(before.mtimeMs + 5000));
    const afterTouch = refresh(root);
    expect(afterTouch.stdout.split('\n')[0]).toBe('[ukit:index:refresh] completed'); // rebound, not reused
    // precedence: a cached query answer from the old generation is superseded by the new one
    const first = query(root, 'mergeSprocket');
    expect(first.out).toContain('3: export function mergeSprocket()');
    write(root, 'src/gamma.js', `\n\n${read(root, 'src/gamma.js')}`); // the candidate input moves down two lines
    const second = query(root, 'mergeSprocket');
    expect(second.out).toContain('stale index refreshed');
    expect(second.out).toContain('5: export function mergeSprocket()');
    expect(second.out).not.toContain('3: export function mergeSprocket()');
    // a different candidate query is its own decision, not the first one's
    const other = query(root, 'renderGadget');
    expect(hits(other.out)[0]).toBe('src/beta.js');
    const cacheDoc = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'query-index-cache.json'), 'utf8'));
    const keys = new Set(cacheDoc.entries.map((e) => e.requestKey));
    expect(keys.size).toBe(cacheDoc.entries.length); // every candidate holds its own bound entry
  }, 30000);
});
