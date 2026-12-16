// @test-size medium
// b27 lane A (V5-18 update path): a disposable consumer is installed at a predecessor version, the predecessor's installed index
// CLI builds two fixture indexes (one then downgraded to an older artifact schema), then the supported update pipeline runs once;
// afterwards the installed CLIs are exercised as real processes. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanTmp, field, filesById, hits, idx, indexDir, makeRepo, query, read, refresh, symbol, symbolNames, symbolRows, write,
} from './_indexFixture.js';
import { openInstalledProject } from './_installedProject.js';

let ctx; let opts; let current; let predecessorSchema; let currentBytes; let currentMtimes;
const readBytes = (root) => Object.fromEntries(fs.readdirSync(indexDir(root)).filter((n) => n.endsWith('.json')).map((n) => [n, fs.readFileSync(path.join(indexDir(root), n), 'utf8')]));

beforeAll(async () => {
  ctx = openInstalledProject('ukit-b27a-upd-');
  opts = { indexDir: ctx.installedIndexDir, cwd: ctx.proj };
  await ctx.install('9.8.0-b27a-predecessor');
  current = makeRepo();
  predecessorSchema = makeRepo();
  expect(refresh(current, [], opts).status).toBe(0);
  expect(refresh(predecessorSchema, [], opts).status).toBe(0);
  for (const name of fs.readdirSync(indexDir(predecessorSchema)).filter((n) => n.endsWith('.json'))) { // older release's artifact schema
    const f = path.join(indexDir(predecessorSchema), name);
    const o = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (typeof o.schemaVersion === 'number') o.schemaVersion -= 1;
    fs.writeFileSync(f, JSON.stringify(o));
  }
  currentBytes = readBytes(current);
  currentMtimes = Object.fromEntries(Object.keys(currentBytes).map((n) => [n, fs.statSync(path.join(indexDir(current), n)).mtimeMs]));
  await ctx.install('9.9.0-b27a-updated'); // the supported update path over the predecessor install
}, 90000);
afterAll(() => { cleanTmp(); ctx?.close(); });

describe('b27 lane A: index behaviour after the supported update from a predecessor install', () => {
  it('[V5-18:405] after updating from the predecessor, an index left in the older artifact schema is detected and rebuilt to the current schema', () => {
    const meta = JSON.parse(fs.readFileSync(path.join(ctx.proj, '.claude/ukit/.ukit/install.json'), 'utf8'));
    expect(meta.version).toBe('9.9.0-b27a-updated'); // the update really ran over the predecessor install
    expect(idx(predecessorSchema, 'meta').schemaVersion).toBe(idx(current, 'meta').schemaVersion - 1);
    const q = query(predecessorSchema, 'parseWidget', [], opts);
    expect(q.status).toBe(0);
    expect(q.out).toContain('stale index refreshed');
    expect(hits(q.out)[0]).toBe('src/alpha.js');
    expect(idx(predecessorSchema, 'meta').schemaVersion).toBe(idx(current, 'meta').schemaVersion);
    expect(Object.keys(filesById(predecessorSchema)).sort()).toEqual(Object.keys(filesById(current)).sort());
    const hinted = refresh(predecessorSchema, ['--changed', 'src/alpha.js'], opts);
    expect(field(hinted.out, 'mode')).toBe('incremental'); // the rebuilt artifacts are mergeable by the updated CLI
  });

  it('[V5-18:415] the preserved current-schema index is still served untouched after the update and the incremental edit, rename, delete behaviour is preserved', () => {
    const q = query(current, 'mergeSprocket', [], opts);
    expect(q.out).not.toContain('stale index refreshed'); // not needlessly rebuilt by the update
    expect(hits(q.out)[0]).toBe('src/gamma.js');
    expect(readBytes(current)).toEqual(currentBytes); // user-side artifacts byte-identical to before the update
    for (const [n, m] of Object.entries(currentMtimes)) expect(fs.statSync(path.join(indexDir(current), n)).mtimeMs).toBe(m);
    write(current, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    fs.renameSync(path.join(current, 'src/alpha.js'), path.join(current, 'src/alphaMoved.js'));
    write(current, 'src/gamma.js', read(current, 'src/gamma.js').replace('./alpha.js', './alphaMoved.js'));
    fs.rmSync(path.join(current, 'src/delta.js'));
    const r = refresh(current, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/gamma.js,src/delta.js'], opts);
    expect([field(r.out, 'mode'), field(r.out, 'files'), field(r.out, 'removed')]).toEqual(['incremental', '3', '2']);
    expect(symbolNames(current)).toEqual(['mergeSprocket', 'parseWidget', 'renderGizmo']);
    expect(symbolRows(symbol(current, 'parseWidget', opts).out).map((x) => x.file)).toEqual(['src/alphaMoved.js']);
    expect(hits(query(current, 'renderGizmo', [], opts).out)[0]).toBe('src/beta.js');
  });
});
