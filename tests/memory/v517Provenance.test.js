// V5-17 closure: provenance, freshness and sibling preservation along write -> lookup -> restore.
// Temp dirs and temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { search } from '../../src/core/memory/retrieval.js';
import { fileFingerprint } from '../../src/core/memory/memoryFreshness.js';

const REPO = path.resolve(import.meta.dirname, '../..');
let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v517b-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function project(files = {}) {
  const name = `app${n++}`;
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), c);
  return dir;
}
const idOf = async (root, mint = true) => (await resolveProjectIdentity(root, { homeDir: home, mint })).projectId;
const evidenceFor = async (root, f) => [{ kind: 'file', locator: f, observed_at: 1, fingerprint: await fileFingerprint(path.join(root, f)), trust_tier: 'verified' }];
async function add(root, text, extra = {}) {
  return addRecord(root, { type: 'derived_fact', scope: 'repo', text, createdBy: 'tester', projectId: await idOf(root), ...extra }, { homeDir: home });
}
async function recall(root, q, o = {}) {
  return search(q, 'all', 8, { projectRoot: root, projectId: await idOf(root, false), homeDir: home, now: 1, ...o });
}

describe('V5-17 provenance and freshness', () => {
  // V5-17 #43 #44 #42: write -> stored record -> lookup, with origin, project, source revision bound on the record
  it('a written record is stored with origin, project and source fingerprint and the lookup cites the same identity', async () => {
    const root = project({ 'schema.txt': 'v1 schema' });
    const rec = await add(root, 'omega schema is defined in schema.txt', { evidence: await evidenceFor(root, 'schema.txt') });
    const stored = (await loadRecords(root, { homeDir: home })).find((r) => r.id === rec.id);
    expect(stored.created_by).toBe('tester');
    expect(stored.project_id).toBe(await idOf(root, false));
    expect(stored.evidence[0]).toMatchObject({ kind: 'file', locator: 'schema.txt', trust_tier: 'verified' });
    expect(stored.evidence[0].fingerprint).toMatch(/^fs:\d/);
    expect(stored.revision).toBe(1);
    const hit = (await recall(root, 'omega schema defined')).find((h) => h.id === rec.id);
    expect(hit.projectId).toBe(stored.project_id);
    expect(hit.freshness).toEqual({ state: 'fresh', detail: 'file-match' });
    expect(hit.revision).toBe(1);
  });

  // V5-17 #86 #87 #85: one changed source invalidates only its own record; siblings and unverifiable records stay valid in one result
  it('changing one source marks only its record stale while siblings stay fresh and unverifiable stays unknown', async () => {
    const root = project({ 'a.txt': 'alpha', 'b.txt': 'beta' });
    const a = await add(root, 'sigma schema lives in a.txt', { evidence: await evidenceFor(root, 'a.txt') });
    const b = await add(root, 'sigma schema also lives in b.txt', { evidence: await evidenceFor(root, 'b.txt') });
    const c = await add(root, 'sigma schema has no recorded evidence');
    const state = async () => Object.fromEntries((await recall(root, 'sigma schema')).map((h) => [h.id, h.freshness.state]));
    expect(await state()).toEqual({ [a.id]: 'fresh', [b.id]: 'fresh', [c.id]: 'unknown' });
    fs.writeFileSync(path.join(root, 'a.txt'), 'alpha changed on disk');
    expect(await state()).toEqual({ [a.id]: 'stale', [b.id]: 'fresh', [c.id]: 'unknown' });
    expect(Object.keys(await state())).toHaveLength(3); // the stale record is flagged, not dropped
  });

  // V5-17 #85 #50 #76: a source deleted after the record was written is revalidated at lookup time
  it('a deleted source file is revalidated at lookup and reported stale with a reason', async () => {
    const root = project({ 'gone.txt': 'x' });
    const rec = await add(root, 'tau parameter is recorded in gone.txt', { evidence: await evidenceFor(root, 'gone.txt') });
    expect((await recall(root, 'tau parameter recorded'))[0].freshness.state).toBe('fresh');
    fs.rmSync(path.join(root, 'gone.txt'));
    const hit = (await recall(root, 'tau parameter recorded')).find((h) => h.id === rec.id);
    expect(hit.freshness).toEqual({ state: 'stale', detail: 'file-missing' });
  });

  // V5-17 #82 supersession keeps the revision link both ways and the old record only as archived history
  it('supersession records the replacing id on the old record and keeps unrelated records active', async () => {
    const root = project();
    const other = await add(root, 'upsilon unrelated convention about naming');
    const old = await add(root, 'phi timeout is thirty seconds');
    const next = await add(root, 'phi timeout is sixty seconds', { supersedes: [old.id] });
    const all = await loadRecords(root, { homeDir: home });
    expect(all.find((r) => r.id === old.id)).toMatchObject({ status: 'archived', superseded_by: next.id, reason: 'superseded' });
    expect(all.find((r) => r.id === next.id).supersedes).toEqual([old.id]);
    expect(all.find((r) => r.id === other.id).status).toBe('active');
  });

  // V5-17 #88 preferences with differing scope coexist and are both recalled for the project
  it('repo-scope and task-scope records on the same topic coexist in recall', async () => {
    const root = project();
    const repo = await add(root, 'chi formatting preference for the repo uses tabs', { scope: 'repo' });
    const task = await add(root, 'chi formatting preference for this task uses spaces', { scope: 'task' });
    const ids = (await recall(root, 'chi formatting preference')).map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining([repo.id, task.id]));
  });

  // V5-17 #21 forget then fresh-process resume: the forgotten record stays gone, the sibling survives, ids stay stable
  it('after forget a fresh process resumes with the sibling only and unchanged record ids', async () => {
    const root = project();
    const keep = await add(root, 'psi cache layer keeps the lantern ledger');
    const gone = await add(root, 'psi cache layer also keeps the compass ledger');
    expect((await forgetMemoryItem(root, gone.id, { homeDir: home })).removed).toBe(true);
    const script = `import {search} from ${JSON.stringify(path.join(REPO, 'src/core/memory/retrieval.js'))};
      import {resolveProjectIdentity as r} from ${JSON.stringify(path.join(REPO, 'src/core/memory/projectIdentity.js'))};
      const {projectId}=await r(${JSON.stringify(root)},{homeDir:${JSON.stringify(home)},mint:false});
      const h=await search('psi cache layer ledger','all',8,{projectRoot:${JSON.stringify(root)},projectId,homeDir:${JSON.stringify(home)},now:1});
      console.log(JSON.stringify(h.map(x=>x.id)));`;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, HOME: home } });
    expect(out.status, out.stderr).toBe(0);
    expect(JSON.parse(out.stdout.trim().split('\n').pop())).toEqual([keep.id]);
  });

  // V5-17 #65 relocation keeps authorized/user state: records written before the move keep creator and project id
  it('a moved project keeps the creator and project id on records written before the move', async () => {
    const root = project();
    const rec = await add(root, 'rho release notes are authored by the docs owner');
    const idBefore = await idOf(root);
    const moved = path.join(base, `moved${n++}`);
    fs.renameSync(root, moved);
    expect(await idOf(moved, false)).toBe(idBefore);
    const stored = (await loadRecords(moved, { homeDir: home })).find((r) => r.id === rec.id);
    expect(stored).toMatchObject({ created_by: 'tester', project_id: idBefore, status: 'active' });
  });
});
