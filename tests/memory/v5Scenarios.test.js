// V5-17 owner acceptance: project move, nearby copy, updated decision, forgetting,
// compaction/resume and before/after lookup measurements. Temp dirs + temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { search } from '../../src/core/memory/retrieval.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';

const REPO = path.resolve(import.meta.dirname, '../..');
let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v517-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function project(parent, name = 'app') {
  const dir = path.join(base, parent, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  return dir;
}
async function seed(root, text, extra = {}) {
  const { projectId } = await resolveProjectIdentity(root, { homeDir: home });
  return addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
}
async function recall(root, q) {
  const { projectId } = await resolveProjectIdentity(root, { homeDir: home, mint: false });
  return search(q, 'all', 5, { projectRoot: root, projectId, homeDir: home, now: 1 });
}

describe('V5-17 memory scenarios', () => {
  it('(a) a moved project keeps its identity and still recalls its own records', async () => {
    const orig = project(`a${n++}`);
    const rec = await seed(orig, 'deploys always use the zebra rollout protocol');
    const idBefore = (await resolveProjectIdentity(orig, { homeDir: home })).projectId;
    const moved = path.join(base, `moved${n++}`, 'app');
    fs.mkdirSync(path.dirname(moved), { recursive: true });
    fs.renameSync(orig, moved);
    const idAfter = await resolveProjectIdentity(moved, { homeDir: home });
    expect(idAfter.projectId).toBe(idBefore);
    expect(idAfter.ambiguous).toBe(false);
    expect((await recall(moved, 'zebra rollout protocol deploys')).map((h) => h.id)).toContain(rec.id);
  });

  it('(b) a nearby copy with the same name does not read or inherit the original records', async () => {
    const orig = project(`b${n++}`, 'billing');
    const rec = await seed(orig, 'billing exports use the quokka batch schedule');
    const copy = path.join(base, `b${n++}`, 'billing');
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.cpSync(orig, copy, { recursive: true }); // original stays on disk
    const id = await resolveProjectIdentity(copy, { homeDir: home, mint: false });
    expect(id.projectId).toBeNull();
    expect(id.ambiguous).toBe(true);
    expect(await recall(copy, 'quokka batch schedule billing exports')).toEqual([]);
    expect((await recall(orig, 'quokka batch schedule billing exports')).map((h) => h.id)).toContain(rec.id);
  });

  it('(c) an updated decision supersedes the old one in recall', async () => {
    const root = project(`c${n++}`, 'hooks');
    const old = await seed(root, 'the retry budget for webhook delivery is two attempts');
    const next = await seed(root, 'the retry budget for webhook delivery is five attempts', { supersedes: [old.id] });
    const ids = (await recall(root, 'retry budget webhook delivery attempts')).map((h) => h.id);
    expect(ids[0]).toBe(next.id);
    expect(ids).not.toContain(old.id);
    const stored = (await loadRecords(root, { homeDir: home })).find((r) => r.id === old.id);
    expect(stored.superseded_by).toBe(next.id);
    expect(stored.status).toBe('archived');
  });

  it('(d) a forgotten record is never recalled, including from the persisted BM25 index', async () => {
    const root = project(`d${n++}`, 'cache');
    const keep = await seed(root, 'cache invalidation follows the narwhal ladder');
    const gone = await seed(root, 'cache invalidation also needs the walrus tombstone sweep');
    expect((await recall(root, 'walrus tombstone sweep')).map((h) => h.id)).toContain(gone.id);
    expect(fs.existsSync(bm25IndexPath(root))).toBe(true);
    const forgot = await forgetMemoryItem(root, gone.id, { homeDir: home });
    expect(forgot.removed).toBe(true);
    // the archived ids are returned so the CLI scrubs their cited topic notes (legacy spellings included)
    expect(forgot.ids).toEqual([gone.id]);
    expect((await recall(root, 'walrus tombstone sweep')).map((h) => h.id)).not.toContain(gone.id);
    expect((await recall(root, 'cache invalidation narwhal ladder')).map((h) => h.id)).toContain(keep.id);
    // forget = archive: the term-frequency entry may linger in the index (the record is still stored),
    // but eligibility is applied before ranking, so a cached entry can never surface it.
    process.env.UKIT_MEMORY_BM25_CACHE = '0';
    try { expect((await recall(root, 'walrus tombstone sweep')).map((h) => h.id)).not.toContain(gone.id); } finally { delete process.env.UKIT_MEMORY_BM25_CACHE; }
  });

  it('(e) a fresh process after compaction/resume returns the same top result; cold vs warm latency', async () => {
    const root = project(`e${n++}`, 'gate');
    for (let i = 0; i < 40; i += 1) await seed(root, `filler note ${i} about unrelated gadget${i} calibration`);
    const target = await seed(root, 'release gate requires the pelican checksum verification');
    const q = 'pelican checksum release gate';
    const timed = async () => { const t = performance.now(); const h = await recall(root, q); return [performance.now() - t, h]; };
    fs.rmSync(bm25IndexPath(root), { force: true });
    const [coldMs, cold] = await timed();
    const [warmMs, warm] = await timed();
    expect(cold[0].id).toBe(target.id);
    expect(warm.map((h) => h.id)).toEqual(cold.map((h) => h.id));
    const script = `import {search} from ${JSON.stringify(path.join(REPO, 'src/core/memory/retrieval.js'))};
      import {resolveProjectIdentity as r} from ${JSON.stringify(path.join(REPO, 'src/core/memory/projectIdentity.js'))};
      const t=performance.now(); const {projectId}=await r(${JSON.stringify(root)},{homeDir:${JSON.stringify(home)},mint:false});
      const h=await search(${JSON.stringify(q)},'all',5,{projectRoot:${JSON.stringify(root)},projectId,homeDir:${JSON.stringify(home)},now:1});
      console.log(JSON.stringify({ids:h.map(x=>x.id),ms:performance.now()-t}));`;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    expect(out.status, out.stderr).toBe(0);
    const fresh = JSON.parse(out.stdout.trim().split('\n').pop());
    expect(fresh.ids).toEqual(warm.map((h) => h.id));
    console.log(`[V5-17] recall latency cold(no index)=${coldMs.toFixed(1)}ms warm=${warmMs.toFixed(1)}ms fresh-process=${fresh.ms.toFixed(1)}ms`);
    expect(coldMs).toBeLessThan(5000);
    expect(warmMs).toBeLessThan(2000);
  });
});
