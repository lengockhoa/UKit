// @test-size medium
// Wave 9 (N=2): failure semantics, freshness/precedence status, derived-index correctness and the
// sanitized recall diagnosis, all through the ordinary `ukit memory` command entry on a temp project.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/memory/records.js', async (orig) => {
  const m = await orig();
  return { ...m, normalizeRecord: vi.fn(m.normalizeRecord) };
});

import * as records from '../../src/core/memory/records.js';
import { makeSandbox, memIds } from './w92Harness.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';
import { getContextInjection } from '../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { updateRecord } from '../../src/core/memory/storeV2.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; vi.restoreAllMocks(); });

const recordsPath = (root) => path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
const readStore = (root) => {
  const doc = JSON.parse(fs.readFileSync(recordsPath(root), 'utf8'));
  return Object.fromEntries((Array.isArray(doc) ? doc : doc.records).map((r) => [r.id, r]));
};
const cliError = async (root, argv) => {
  try { await sb.cli(root, argv); } catch (e) { return e.message; }
  return null;
};
const sha1 = (p) => `sha1:${crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex')}`;
const fileEvidence = (root, rel) => [{
  kind: 'file', locator: rel, observed_at: 1, fingerprint: sha1(path.join(root, rel)), trust_tier: 'verified',
}];

describe('w92 retrieval and forget failure semantics', () => {
  // V5-17 #105
  it('one context injection reads the record store once and normalizes each record once', async () => {
    sb = makeSandbox('w92-fan-');
    const root = sb.project('a');
    for (let i = 0; i < 6; i += 1) await sb.add(root, `yak rollout rule ${i} step${i}`);
    const { projectId } = await resolveProjectIdentity(root, { homeDir: sb.home });
    records.normalizeRecord.mockClear();
    const reads = vi.spyOn(fsp, 'readFile');
    const out = await getContextInjection('yak rollout', projectId, { projectRoot: root, homeDir: sb.home });
    expect(out).toContain('yak rollout rule');
    expect(reads.mock.calls.filter((c) => String(c[0]).endsWith('records.json'))).toHaveLength(1);
    expect(records.normalizeRecord.mock.calls).toHaveLength(6);
  });

  // V5-17 #118
  it('a corrupt record store degrades every retrieval lane to empty and recovers once restored', async () => {
    sb = makeSandbox('w92-corrupt-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak cache uses redis cluster');
    const good = fs.readFileSync(recordsPath(root), 'utf8');
    fs.writeFileSync(recordsPath(root), '{corrupt');
    expect(await sb.cli(root, ['search', 'yak', 'cache'])).toContain('No memory matches found');
    expect(await sb.cli(root, ['recall', 'yak', 'cache'])).toContain('No relevant memory context found');
    const hook = sb.precompact(root, 'yak cache');
    expect(hook.status).toBe(0);
    expect(hook.previous).toBe('');
    expect(fs.readFileSync(recordsPath(root), 'utf8')).toBe('{corrupt');
    fs.writeFileSync(recordsPath(root), good);
    expect(memIds(await sb.cli(root, ['search', 'yak', 'cache']))).toEqual([r.id]);
  });

  // V5-17 #119
  it('missing query and unknown ids keep their exact usage and not-found errors', async () => {
    sb = makeSandbox('w92-input-');
    const root = sb.project('a');
    await sb.add(root, 'yak placeholder rule');
    expect(await cliError(root, ['search'])).toBe('Missing query. Usage: ukit memory search <query>');
    expect(await cliError(root, ['recall'])).toBe('Missing task/query. Usage: ukit memory recall <task>');
    expect(await cliError(root, ['forget'])).toBe('Missing memory id. Usage: ukit memory forget <id>');
    expect(await cliError(root, ['expand'])).toBe('Missing memory id. Usage: ukit memory expand <id>');
  });

  // V5-17 #311
  it('disabled recall and an unmatched query report their exact status', async () => {
    sb = makeSandbox('w92-status-');
    const root = sb.project('a');
    await sb.add(root, 'yak queue drains hourly');
    expect(await sb.cli(root, ['search', 'qqqnomatch'])).toBe('[UKit] No memory matches found.');
    const cfgPath = path.join(root, '.ukit', 'storage', 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.memory.enabled = false;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    expect(await cliError(root, ['recall', 'yak', 'queue'])).toBe('Memory recall is disabled in .ukit/storage/config.json.');
  });

  // V5-17 #334
  it('forget and purge of an unknown id fail with the id named and change nothing', async () => {
    sb = makeSandbox('w92-unknown-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak logs ship to loki');
    const before = fs.readFileSync(recordsPath(root), 'utf8');
    expect(await cliError(root, ['forget', 'mem_000000000000'])).toBe('Memory item not found: mem_000000000000');
    expect(await cliError(root, ['purge', 'mem_000000000000'])).toBe('Memory record not found: mem_000000000000');
    expect(fs.readFileSync(recordsPath(root), 'utf8')).toBe(before);
    expect(memIds(await sb.cli(root, ['search', 'yak', 'logs']))).toEqual([r.id]);
  });

  // V5-17 #330
  it('forget receipt names the requested id and the store changes only that record', async () => {
    sb = makeSandbox('w92-receipt-');
    const root = sb.project('a');
    const gone = await sb.add(root, 'yak deploy window is friday');
    const keep = await sb.add(root, 'yak deploy freeze in december');
    const out = await sb.cli(root, ['forget', gone.id]);
    expect(out).toBe(`[UKit] Forgot ${gone.id}.`);
    const store = readStore(root);
    expect(store[gone.id].status).toBe('archived');
    expect(store[keep.id].status).toBe('active');
    expect(store[keep.id].revision).toBe(keep.revision);
  });

  // V5-17 #339
  it('recall explain reports a forgotten record as a count, never as a hit or its text', async () => {
    sb = makeSandbox('w92-explainforget-');
    const root = sb.project('a');
    const gone = await sb.add(root, 'yak backup uses glacier archive');
    const keep = await sb.add(root, 'yak backup runs at midnight');
    await sb.cli(root, ['forget', gone.id]);
    const diag = JSON.parse(await sb.cli(root, ['recall', '--explain', '--json', 'yak', 'backup']));
    expect(diag.hits.map((h) => h.id)).toEqual([keep.id]);
    expect(diag.excluded.forgottenOrArchived).toBe(1);
    expect(JSON.stringify(diag)).not.toContain('glacier');
  });
});

describe('w92 freshness and precedence status', () => {
  // V5-17 #91
  it('a superseding write records both directions of the link and archives the old record', async () => {
    sb = makeSandbox('w92-link-');
    const root = sb.project('a');
    const old = await sb.add(root, 'yak api version is v1');
    const fresh = await sb.add(root, 'yak api version is v2', { supersedes: [old.id] });
    const store = readStore(root);
    expect(store[fresh.id].supersedes).toEqual([old.id]);
    expect(store[old.id].superseded_by).toBe(fresh.id);
    expect(store[old.id].status).toBe('archived');
    expect(store[fresh.id].status).toBe('active');
  });

  // V5-17 #93
  it('a task-bound decision is served only to its own task', async () => {
    sb = makeSandbox('w92-task-');
    const root = sb.project('a');
    const t = await sb.add(root, 'yak migration step order is schema first', { scope: 'task', meta: { taskId: 'TASK-7' } });
    expect(memIds(await sb.cli(root, ['search', '--task', 'TASK-7', 'yak', 'migration']))).toEqual([t.id]);
    expect(memIds(await sb.cli(root, ['search', '--task', 'TASK-8', 'yak', 'migration']))).toEqual([]);
    expect(await sb.cli(root, ['recall', '--task', 'TASK-8', 'yak', 'migration'])).not.toContain('schema first');
  });

  // V5-17 #288
  it('a decision whose source file changed is tagged stale in search', async () => {
    sb = makeSandbox('w92-stale-');
    const root = sb.project('a');
    fs.writeFileSync(path.join(root, 'conf.js'), 'export default 1;\n');
    const r = await sb.add(root, 'yak timeout is set in conf', { evidence: fileEvidence(root, 'conf.js') });
    expect(await sb.cli(root, ['search', 'yak', 'timeout'])).toBe(`${r.id} — yak timeout is set in conf (file:conf.js)`);
    fs.writeFileSync(path.join(root, 'conf.js'), 'export default 2;\n');
    expect(await sb.cli(root, ['search', 'yak', 'timeout'])).toBe(`${r.id} — yak timeout is set in conf [stale] (file:conf.js)`);
  });

  // V5-17 #292
  it('a decision without evidence is reported unknown, never fresh', async () => {
    sb = makeSandbox('w92-unknownfresh-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak retries are three');
    expect(await sb.cli(root, ['search', 'yak', 'retries'])).toBe(`${r.id} — yak retries are three [unknown]`);
    const hit = JSON.parse((await sb.cli(root, ['expand', r.id])).split('\nrelatedItems:')[0]);
    expect(hit.freshness).toEqual({ state: 'unknown', detail: 'no-evidence' });
  });

  // V5-17 #296
  it('evidence pointing at a missing file stays visible as stale with the file-missing detail', async () => {
    sb = makeSandbox('w92-missing-');
    const root = sb.project('a');
    fs.writeFileSync(path.join(root, 'gone.js'), 'x');
    const r = await sb.add(root, 'yak flag lives in gone module', { evidence: fileEvidence(root, 'gone.js') });
    fs.rmSync(path.join(root, 'gone.js'));
    const hit = JSON.parse((await sb.cli(root, ['expand', r.id])).split('\nrelatedItems:')[0]);
    expect(hit.freshness).toEqual({ state: 'stale', detail: 'file-missing' });
  });
});

describe('w92 derived index correctness', () => {
  // V5-17 #350
  // V5-17 #358
  it('an edited record rebuilds its index entry so the old term stops matching and the new one matches', async () => {
    sb = makeSandbox('w92-edit-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak storage engine is postgres');
    const other = await sb.add(root, 'yak storage quota is ten gigabytes');
    expect(memIds(await sb.cli(root, ['search', 'postgres']))).toEqual([r.id]);
    const idx1 = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries;
    await updateRecord(root, r.id, { text: 'yak storage engine is sqlite' }, { homeDir: sb.home });
    expect(memIds(await sb.cli(root, ['search', 'postgres']))).toEqual([]);
    expect(memIds(await sb.cli(root, ['search', 'sqlite']))).toEqual([r.id]);
    const idx2 = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries;
    expect(idx2[r.id].h).not.toBe(idx1[r.id].h);
    expect(idx2[other.id].h).toBe(idx1[other.id].h);
  });

  // V5-17 #149
  it('a corrupt index file is ignored and rewritten with identical ranking', async () => {
    sb = makeSandbox('w92-badidx-');
    const root = sb.project('a');
    await sb.add(root, 'yak dns uses route53');
    await sb.add(root, 'yak dns ttl is sixty');
    const cold = memIds(await sb.cli(root, ['search', 'yak', 'dns', 'ttl']));
    fs.writeFileSync(bm25IndexPath(root), 'not json');
    expect(memIds(await sb.cli(root, ['search', 'yak', 'dns', 'ttl']))).toEqual(cold);
    expect(Object.keys(JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries)).toHaveLength(2);
  });

  // V5-17 #357
  it('an unwritable index location leaves search correct and the store untouched', async () => {
    sb = makeSandbox('w92-noidx-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak cdn is cloudfront');
    fs.mkdirSync(bm25IndexPath(root), { recursive: true });
    const before = fs.readFileSync(recordsPath(root), 'utf8');
    expect(memIds(await sb.cli(root, ['search', 'yak', 'cdn']))).toEqual([r.id]);
    expect(fs.statSync(bm25IndexPath(root)).isDirectory()).toBe(true);
    expect(fs.readFileSync(recordsPath(root), 'utf8')).toBe(before);
  });
});

describe('w92 recall diagnosis', () => {
  // V5-17 #209
  it('diagnosis of a corrupt store reports the store state with zero hits instead of failing', async () => {
    sb = makeSandbox('w92-diagcorrupt-');
    const root = sb.project('a');
    await sb.add(root, 'yak sso provider is okta');
    fs.writeFileSync(recordsPath(root), '{corrupt');
    const diag = JSON.parse(await sb.cli(root, ['recall', '--explain', '--json', 'yak', 'sso']));
    expect(diag.store).toBe('corrupt');
    expect(diag.returned).toBe(0);
    expect(diag.hits).toEqual([]);
  });

  // V5-17 #213
  // V5-17 #409
  it('diagnosis records the redacted query, project and result count and writes nothing to the store', async () => {
    sb = makeSandbox('w92-diagtrace-');
    const root = sb.project('a');
    const r = await sb.add(root, 'yak token rotation uses vault');
    const { projectId } = await resolveProjectIdentity(root, { homeDir: sb.home });
    const before = fs.readFileSync(recordsPath(root), 'utf8');
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789AB';
    const diag = JSON.parse(await sb.cli(root, ['recall', '--explain', '--json', 'yak', 'token', secret, `${root}/notes.txt`]));
    expect(diag.query).toBe('yak token [REDACTED:GitHub token] ./notes.txt');
    expect(diag.projectId).toBe(projectId);
    expect(diag.returned).toBe(1);
    expect(diag.hits[0].id).toBe(r.id);
    expect(fs.readFileSync(recordsPath(root), 'utf8')).toBe(before);
  });

  // V5-17 #415
  it('running a diagnosis leaves the normal recall output unchanged', async () => {
    sb = makeSandbox('w92-diagpreserve-');
    const root = sb.project('a');
    await sb.add(root, 'yak builds run on arm runners');
    const before = await sb.cli(root, ['recall', 'yak', 'builds']);
    await sb.cli(root, ['recall', '--explain', 'yak', 'builds']);
    expect(await sb.cli(root, ['recall', 'yak', 'builds'])).toBe(before);
    expect(before).toContain('arm runners');
  });

  // V5-17 #316
  // V5-17 #308
  it('the id named by diagnosis and search opens the same record through expand', async () => {
    sb = makeSandbox('w92-diagexpand-');
    const root = sb.project('a');
    await sb.add(root, 'unrelated fonts note');
    const r = await sb.add(root, 'yak alerts route to pagerduty');
    const diag = JSON.parse(await sb.cli(root, ['recall', '--explain', '--json', 'yak', 'alerts']));
    expect(diag.hits[0].id).toBe(r.id);
    expect(diag.hits[0].source).toEqual({ kind: 'record', ref: r.id });
    expect(memIds(await sb.cli(root, ['search', 'yak', 'alerts']))[0]).toBe(r.id);
    const hit = JSON.parse((await sb.cli(root, ['expand', diag.hits[0].id])).split('\nrelatedItems:')[0]);
    expect(hit.id).toBe(r.id);
    expect(hit.snippet).toBe('yak alerts route to pagerduty');
  });

  // V5-17 #309
  it('diagnosis shows the project match of each hit and excludes another project record', async () => {
    sb = makeSandbox('w92-diagscope-');
    const root = sb.project('a');
    const other = sb.project('b', 'other');
    const mine = await sb.add(root, 'yak lint config lives in root');
    const theirs = await sb.add(other, 'yak lint config lives in packages');
    const diag = JSON.parse(await sb.cli(root, ['recall', '--explain', '--json', 'yak', 'lint', 'config']));
    expect(diag.hits.map((h) => [h.id, h.projectMatch, h.wrongScope])).toEqual([[mine.id, 'match', false]]);
    expect(JSON.stringify(diag)).not.toContain(theirs.id);
  });
});
