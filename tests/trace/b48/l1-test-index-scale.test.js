// @test-size large
// Incremental discovery at size, through the shipped CLI and the real vitest. UKIT_L1_MEASURE=<file> also records the timings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';

let p;
afterEach(() => { p?.cleanup(); p = null; });
const file = (n) => `tests/f${String(n).padStart(3, '0')}.test.js`;
const body = (titles) => `import { it } from 'vitest';\n${titles.map((t) => `it('${t}', () => {});\n`).join('')}`;
const titles = (n, per) => Array.from({ length: per }, (_, i) => `f${n} case ${i}`);

describe('incremental discovery at size', () => {
  it.each([['UVE:180', 100, 100], ['UVE:180 UVE:464', 100, 500]])('%s %i files of %i tests: a small change lists the changed files only and loses no identity', async (_id, files, per) => {
    p = await project(Object.fromEntries(Array.from({ length: files }, (_, n) => [file(n), body(titles(n, per))])));
    const index = () => JSON.parse(fs.readFileSync(path.join(p.storage, 'test-index-vitest.json'), 'utf8'));
    const sids = () => new Map(Object.values(index().files).flatMap((e) => e.tests.map((t) => [t.id, t.sid])));
    const plan = async () => { const t = Date.now(); const r = await p.json(['plan']); expect(r.body.verdict, r.stdout.slice(-2000)).not.toBe('INCOMPLETE'); return { ms: Date.now() - t, tests: r.body.tests, collection: r.body.collection }; };

    const cold = await plan(); const before = sids();
    expect([cold.tests, cold.collection.listed, before.size, new Set(before.values()).size]).toEqual([files * per, files, files * per, files * per]);
    const same = await plan(); expect([same.tests, same.collection.listed]).toEqual([files * per, 0]);

    const renamed = titles(1, per); renamed[7] = 'renamed'; p.write(file(1), body(renamed));
    p.write(file(2), body([...titles(2, per), 'added']));
    p.write(file(3), body(titles(3, per).slice(1)));
    fs.renameSync(path.join(p.root, file(4)), path.join(p.root, 'tests/moved.test.js'));
    fs.rmSync(path.join(p.root, file(5)));
    p.write('tests/new.test.js', body(['new']));
    const small = await plan(); const after = sids();
    expect(Object.keys(small.collection.why).sort()).toEqual([file(1), file(2), file(3), 'tests/moved.test.js', 'tests/new.test.js']);
    expect([small.tests, small.collection.listed, small.collection.scoped]).toEqual([files * per + 1 - 1 - per + 1, 5, true]);

    // Every surviving case has the id it had, and every case that is gone, renamed or moved can still be named.
    const expected = new Map(before); const old = (n, i) => `${file(n)} > ${titles(n, per)[i]}`;
    expected.set(`${file(1)} > renamed`, before.get(old(1, 7))); expected.delete(old(1, 7)); expected.delete(old(3, 0));
    for (let i = 0; i < per; i += 1) { expected.set(`tests/moved.test.js > ${titles(4, per)[i]}`, before.get(old(4, i))); expected.delete(old(4, i)); expected.delete(old(5, i)); }
    const lost = [...expected].filter(([id, sid]) => after.get(id) !== sid); expect(lost).toEqual([]);
    const fresh = [...after].filter(([id]) => !expected.has(id)); expect(fresh.map(([id]) => id).sort()).toEqual([`${file(2)} > added`, 'tests/new.test.js > new']);
    expect(fresh.filter(([, sid]) => [...before.values()].includes(sid))).toEqual([]);
    const { retired } = index(); expect([before.get(old(3, 0)), ...titles(5, per).map((_, i) => before.get(old(5, i)))].filter((sid) => !retired[sid])).toEqual([]);

    // A complete listing from nothing names exactly the same cases.
    fs.rmSync(path.join(p.storage, 'test-index-vitest.json')); const full = await plan();
    expect(full.collection.listed).toBe(files + 1 - 1); expect([...sids().keys()].sort()).toEqual([...after.keys()].sort());

    if (process.env.UKIT_L1_MEASURE) {
      const at = process.env.UKIT_L1_MEASURE; const doc = fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : { schema: 1, kind: 'uve-incremental-discovery', requirements: ['UVE:180', 'UVE:464'], command: 'test-batches.mjs plan (vitest)', host: { platform: process.platform, arch: process.arch, node: process.versions.node, cpus: os.cpus().length }, projects: [] };
      const at1 = (r) => ({ wallMs: r.ms, tests: r.tests, filesListed: r.collection.listed, filesReused: r.collection.reused });
      doc.projects.push({ measuredAt: new Date().toISOString(), loadAverage: os.loadavg().map(Math.round), files, testsPerFile: per, tests: files * per, change: '1 case renamed, 1 added, 1 removed, 1 file moved, 1 deleted, 1 new', firstListing: at1(cold), unchanged: at1(same), smallChange: at1(small), fullListingAfterChange: at1(full), identitiesLost: lost.length, sameCasesAsFullListing: true });
      fs.writeFileSync(at, `${JSON.stringify(doc, null, 2)}\n`);
    }
  }, 600_000);
});
