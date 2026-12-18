// V5-17 wave-3 (N=6): trust level, task scope, history views and forget/purge
// semantics in the actual lookup results. Temp dirs and temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { search, expand, getContextInjection } from '../../src/core/memory/retrieval.js';
import { diagnoseRecall } from '../../src/core/memory/recallDiagnose.js';
import { eligible } from '../../src/core/memory/policy.js';
import { eligible as mirrorEligible } from '../../template_project/.claude/ukit/runtime/memory-policy.mjs';

let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w36t-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function project() {
  const name = `trust${n++}`;
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  return dir;
}
const idOf = async (root, mint = true) => (await resolveProjectIdentity(root, { homeDir: home, mint })).projectId;
async function add(root, text, extra = {}) {
  return addRecord(root, { type: 'derived_fact', scope: 'repo', text, createdBy: 'tester', projectId: await idOf(root), ...extra }, { homeDir: home });
}
async function recall(root, q, o = {}) {
  return search(q, 'all', 8, { projectRoot: root, projectId: await idOf(root, false), homeDir: home, now: 1, ...o });
}
async function inject(root, q, o = {}) {
  return getContextInjection(q, await idOf(root, false), { projectRoot: root, homeDir: home, ...o });
}

describe('V5-17 trust level and authority in lookup results', () => {
  // V5-17 #206 #245
  it('a legacy unverified record is returned with its real trust tier and an unendorsed label', async () => {
    const root = project();
    const rec = await add(root, 'kappa retries are capped at three attempts', { trustTier: 'legacy-unverified' });
    const hit = (await recall(root, 'kappa retries capped')).find((h) => h.id === rec.id);
    expect(hit.trustTier).toBe('legacy-unverified');
    expect(hit.authority).toBe('unendorsed');
    const text = await inject(root, 'kappa retries capped');
    expect(text).toContain('kappa retries are capped at three attempts (legacy-unverified)');
  });

  // V5-17 #207
  it('a reviewed verified record is a governing decision distinct from an unendorsed suggestion', async () => {
    const root = project();
    const gov = await add(root, 'lambda deploys go through the staging gate');
    const sug = await add(root, 'lambda deploys might skip the staging gate', { trustTier: 'legacy-unverified' });
    const hits = await recall(root, 'lambda deploys staging gate');
    const byId = Object.fromEntries(hits.map((h) => [h.id, h.authority]));
    expect(byId).toEqual({ [gov.id]: 'governing', [sug.id]: 'unendorsed' });
    const text = await inject(root, 'lambda deploys staging gate');
    expect(text).toMatch(/lambda deploys go through the staging gate(\n|$)/);
    expect(text).toMatch(/might skip the staging gate \(legacy-unverified\)/);
  });

  // V5-17 #206
  it('candidate tier text never surfaces as a current fact in lookup', async () => {
    const root = project();
    const cand = await add(root, 'mu cache warmup is model suggested', { trustTier: 'candidate' });
    const ids = (await recall(root, 'mu cache warmup')).map((h) => h.id);
    expect(ids).not.toContain(cand.id);
    const stored = (await loadRecords(root, { homeDir: home })).find((r) => r.id === cand.id);
    expect(stored.trust_tier).toBe('candidate');
  });
});

describe('V5-17 task scope restriction', () => {
  // V5-17 #202
  it('policy and its shipped mirror deny a task record bound to another task', () => {
    const rec = { id: 'mem_aaaaaaaaaaaa', status: 'active', scope: 'task', project_id: 'p1', meta: { taskId: 'T-1' } };
    const ctx = { projectId: 'p1', includeUser: false, now: 1 };
    expect(eligible(rec, { ...ctx, taskId: 'T-2' })).toEqual({ ok: false, reason: 'task-mismatch' });
    expect(mirrorEligible(rec, { ...ctx, taskId: 'T-2' })).toEqual({ ok: false, reason: 'task-mismatch' });
    expect(eligible(rec, { ...ctx, taskId: 'T-1' }).ok).toBe(true);
    expect(eligible(rec, ctx).ok).toBe(true);
    expect(eligible({ ...rec, scope: 'repo' }, { ...ctx, taskId: 'T-2' }).ok).toBe(true);
  });

  // V5-17 #202
  it('search with a task id returns that task record and excludes another task record', async () => {
    const root = project();
    const mine = await add(root, 'nu migration batch size is fifty', { scope: 'task', meta: { taskId: 'T-1' } });
    const other = await add(root, 'nu migration batch size is five hundred', { scope: 'task', meta: { taskId: 'T-9' } });
    const repo = await add(root, 'nu migration batches must be idempotent');
    const ids = (await recall(root, 'nu migration batch size', { taskId: 'T-1' })).map((h) => h.id).sort();
    expect(ids).toEqual([mine.id, repo.id].sort());
    expect(ids).not.toContain(other.id);
    const hit = (await recall(root, 'nu migration batch size', { taskId: 'T-1' })).find((h) => h.id === mine.id);
    expect(hit.taskId).toBe('T-1');
  });

  // V5-17 #202 #246
  it('injection for one task omits another task data and labels task data so it is not project policy', async () => {
    const root = project();
    await add(root, 'xi logging uses verbose mode for this task', { scope: 'task', meta: { taskId: 'T-1' } });
    await add(root, 'xi logging uses quiet mode for the other task', { scope: 'task', meta: { taskId: 'T-7' } });
    await add(root, 'xi logging always writes json lines');
    const text = await inject(root, 'xi logging mode json lines', { taskId: 'T-1' });
    expect(text).toContain('xi logging uses verbose mode for this task (task T-1)');
    expect(text).not.toContain('quiet mode');
    expect(text).toMatch(/xi logging always writes json lines(\n|$)/);
    expect(text).not.toContain('json lines (task');
  });

  // V5-17 #366
  it('an independent verified repo record stays accepted when the task scope filter applies', async () => {
    const root = project();
    const indep = await add(root, 'omicron api keys rotate every ninety days');
    await add(root, 'omicron api keys for task scratch', { scope: 'task', meta: { taskId: 'T-3' } });
    const ids = (await recall(root, 'omicron api keys', { taskId: 'T-4' })).map((h) => h.id);
    expect(ids).toEqual([indep.id]);
    const hit = (await recall(root, 'omicron api keys', { taskId: 'T-4' }))[0];
    expect(hit).toMatchObject({ status: 'active', trustTier: 'verified', authority: 'governing' });
  });

  // V5-17 #243
  it('a hit carries its exact origin plus applicable scope and project', async () => {
    const root = project();
    const rec = await add(root, 'pi build cache lives under dist cache', {
      scope: 'task', meta: { taskId: 'T-5' },
      evidence: [{ kind: 'file', locator: 'build.config.js', observed_at: 1, trust_tier: 'verified' }],
    });
    const hit = (await recall(root, 'pi build cache')).find((h) => h.id === rec.id);
    expect(hit).toMatchObject({ scope: 'task', taskId: 'T-5', projectId: await idOf(root, false) });
    expect(hit.citation).toEqual({ kind: 'file', locator: 'build.config.js', observedAt: 1 });
  });
});

describe('V5-17 current and historical views', () => {
  // V5-17 #283
  it('the current view returns only the replacement while the historical view expands the superseded record', async () => {
    const root = project();
    const old = await add(root, 'rho pool size is eight connections');
    const next = await add(root, 'rho pool size is sixteen connections', { supersedes: [old.id] });
    const current = (await recall(root, 'rho pool size connections')).map((h) => h.id);
    expect(current).toEqual([next.id]);
    const hist = await expand(old.id, { projectRoot: root, projectId: await idOf(root, false), homeDir: home });
    expect(hist.fullContent).toContain('eight connections');
    expect(hist.hit).toMatchObject({ id: old.id, status: 'archived', supersededBy: next.id, statusReason: 'superseded' });
  });

  // V5-17 #287
  it('the recall diagnosis reports the replacement id, the reason and the source identity', async () => {
    const root = project();
    const old = await add(root, 'sigma lint rule bans default exports');
    const next = await addRecord(root, {
      type: 'derived_fact', scope: 'repo', text: 'sigma lint rule allows default exports in pages',
      createdBy: 'reviewer-bot', projectId: await idOf(root), supersedes: [old.id],
    }, { homeDir: home });
    const diag = await diagnoseRecall('sigma lint rule default exports', { projectRoot: root, projectId: await idOf(root, false), homeDir: home, now: 1 });
    expect(diag.excluded.superseded).toContainEqual({ id: old.id, supersededBy: next.id, reason: 'superseded', replacedByCreator: 'reviewer-bot' });
    expect(diag.hits.map((h) => h.id)).toEqual([next.id]);
    expect(diag.hits[0]).toMatchObject({ trustTier: 'verified', authority: 'governing' });
  });

  // V5-17 #104
  it('an equivalent fact written twice stays one record that keeps both evidence entries', async () => {
    const root = project();
    const a = await add(root, 'tau port is 8080', { evidence: [{ kind: 'file', locator: 'a.env', observed_at: 1, trust_tier: 'verified' }] });
    const b = await add(root, 'tau port is 8080', { evidence: [{ kind: 'file', locator: 'b.env', observed_at: 2, trust_tier: 'verified' }] });
    expect(b.id).toBe(a.id);
    const same = (await loadRecords(root, { homeDir: home })).filter((r) => r.text === 'tau port is 8080');
    expect(same).toHaveLength(1);
    expect(same[0].evidence.map((e) => e.locator).sort()).toEqual(['a.env', 'b.env']);
  });
});

describe('V5-17 forget versus purge retention', () => {
  // V5-17 #126 #327
  it('forget keeps an archived copy out of recall while purge removes the stored copy entirely', async () => {
    const root = project();
    const forgotten = await add(root, 'upsilon secret rotation uses vault one');
    const purged = await add(root, 'upsilon secret rotation uses vault two');
    await forgetMemoryItem(root, forgotten.id, { homeDir: home });
    await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'purge', payload: { id: purged.id } });
    const stored = await loadRecords(root, { homeDir: home });
    expect(stored.find((r) => r.id === forgotten.id)?.status).toBe('archived');
    expect(stored.find((r) => r.id === purged.id)).toBeUndefined();
    expect((await recall(root, 'upsilon secret rotation vault')).map((h) => h.id)).toEqual([]);
  });

  // V5-17 #126
  it('a purged fact is tombstoned so re-adding it is refused while a forgotten fact can be written again', async () => {
    const root = project();
    const purged = await add(root, 'phi token salt is stored in plain text');
    await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'purge', payload: { id: purged.id } });
    await expect(add(root, 'phi token salt is stored in plain text')).rejects.toThrow(/tombstoned/);
    const forgotten = await add(root, 'phi session ttl is one hour');
    await forgetMemoryItem(root, forgotten.id, { homeDir: home });
    const again = await add(root, 'phi session ttl is one hour');
    expect(again.status).toBe('active');
  });

  // V5-17 #125
  it('purging one record preserves unrelated records and the superseded history', async () => {
    const root = project();
    const keep = await add(root, 'chi queue name is jobs');
    const old = await add(root, 'chi worker count is two');
    const next = await add(root, 'chi worker count is four', { supersedes: [old.id] });
    const victim = await add(root, 'chi debug flag was left on');
    await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'purge', payload: { id: victim.id } });
    const byId = Object.fromEntries((await loadRecords(root, { homeDir: home })).map((r) => [r.id, r.status]));
    expect(byId).toEqual({ [keep.id]: 'active', [old.id]: 'archived', [next.id]: 'active' });
  });

  // V5-17 #423
  it('a supersede and forget sequence returns exactly the expected record identities', async () => {
    const root = project();
    const a = await add(root, 'psi theme color is blue');
    const b = await add(root, 'psi theme font is inter');
    const c = await add(root, 'psi theme color is green', { supersedes: [a.id] });
    const d = await add(root, 'psi theme spacing is eight');
    await forgetMemoryItem(root, d.id, { homeDir: home });
    const ids = (await recall(root, 'psi theme color font spacing')).map((h) => h.id).sort();
    expect(ids).toEqual([b.id, c.id].sort());
  });
});
