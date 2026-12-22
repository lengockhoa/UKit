// @test-size medium
// Wave 9 (N=2): one fixture drives the canonical memory store, the derived BM25 index, the
// ordinary `ukit memory` CLI lane and the shipped PreCompact hook (a real child process)
// through project move, separate copy, supersession, authorized forget/purge and compaction.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { makeSandbox, memIds } from './w92Harness.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; });

const RULE = 'deploy zebra pipeline uses blue green rollout';

describe('w92 memory compaction journey', () => {
  // V5-17 #261
  it('unattested moved project does not recover by name alone', async () => {
    sb = makeSandbox('w92-move-');
    const root = sb.project('a');
    await sb.add(root, RULE);
    const moved = sb.relocate(root, 'b');
    expect(fs.existsSync(root)).toBe(false);
    const stamp = path.join(moved, '.ukit', 'storage', 'project-identity.json');
    const attested = fs.readFileSync(stamp, 'utf8');
    // name alone (no identity stamp, or the stamp of another project): nothing is disclosed
    fs.rmSync(stamp);
    const hook = sb.precompact(moved, 'zebra pipeline rollout');
    expect(hook.status).toBe(0);
    expect(hook.previous).toBe('');
    fs.writeFileSync(stamp, JSON.stringify({ ...JSON.parse(attested), projectId: 'p_foreign' }));
    expect(sb.precompact(moved, 'zebra pipeline rollout').previous).toBe('');
    // the project's own stamp attests the move: the hook reads what the CLI already reads
    fs.writeFileSync(stamp, attested);
    expect(sb.precompact(moved, 'zebra pipeline rollout').previous).toContain('blue green');
  });

  // V5-17 #261
  it('distinct copy made while the original exists stays separate in hook and CLI lanes', async () => {
    sb = makeSandbox('w92-copy-');
    const root = sb.project('a');
    await sb.add(root, RULE);
    const copy = sb.copy(root, 'c');
    const hook = sb.precompact(copy, 'zebra pipeline rollout');
    expect(hook.status).toBe(0);
    expect(hook.previous).toBe('');
    const out = await sb.cli(copy, ['search', 'zebra', 'pipeline']);
    expect(memIds(out)).toEqual([]);
    // the original keeps its rule
    expect(sb.precompact(root, 'zebra pipeline rollout').previous).toContain('blue green rollout');
  });

  // V5-17 #281
  it('latest valid active decision controls targeted lookup in hook and CLI recall', async () => {
    sb = makeSandbox('w92-super-');
    const root = sb.project('a');
    const old = await sb.add(root, 'zebra pipeline deploy uses rolling restart');
    const fresh = await sb.add(root, 'zebra pipeline deploy uses canary rollout', { supersedes: [old.id] });
    const hook = sb.precompact(root, 'zebra pipeline deploy');
    expect(hook.previous).toContain('canary rollout');
    expect(hook.previous).not.toContain('rolling restart');
    const recall = await sb.cli(root, ['recall', 'zebra', 'pipeline', 'deploy']);
    expect(recall).toContain('canary rollout');
    expect(recall).not.toContain('rolling restart');
    const search = memIds(await sb.cli(root, ['search', 'zebra', 'pipeline', 'deploy']));
    expect(search).toContain(fresh.id);
    expect(search).not.toContain(old.id);
  });

  // V5-17 #491
  it('forgotten record leaves search, recall and the PreCompact hook', async () => {
    sb = makeSandbox('w92-forget-');
    const root = sb.project('a');
    const gone = await sb.add(root, 'zebra secret staging token rotation weekly');
    expect(sb.precompact(root, 'zebra staging token rotation').previous).toContain('rotation weekly');
    await sb.cli(root, ['forget', gone.id]);
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'staging', 'token']))).not.toContain(gone.id);
    expect(await sb.cli(root, ['recall', 'zebra', 'staging', 'token'])).not.toContain('rotation weekly');
    const hook = sb.precompact(root, 'zebra staging token rotation');
    expect(hook.status).toBe(0);
    expect(hook.stdout).not.toContain('rotation weekly');
  });

  // V5-17 #251
  // V5-17 #320
  it('unaffected sibling stays usable in recall and compact context after a forget changes the store', async () => {
    sb = makeSandbox('w92-sibling-');
    const root = sb.project('a');
    const gone = await sb.add(root, 'zebra cache eviction uses lru policy');
    const keep = await sb.add(root, 'zebra cache warmup runs nightly job');
    await sb.cli(root, ['forget', gone.id]);
    const ids = memIds(await sb.cli(root, ['search', 'zebra', 'cache']));
    expect(ids).toContain(keep.id);
    expect(ids).not.toContain(gone.id);
    const hook = sb.precompact(root, 'zebra cache');
    expect(hook.previous).toContain('nightly job');
    expect(hook.previous).not.toContain('lru policy');
  });

  // V5-17 #346
  it('equivalent queries return the same ids before and after a real PreCompact run', async () => {
    sb = makeSandbox('w92-eq-');
    const root = sb.project('a');
    const a = await sb.add(root, 'zebra billing retries use exponential backoff');
    await sb.add(root, 'unrelated note about fonts');
    const before = memIds(await sb.cli(root, ['search', 'zebra', 'billing', 'backoff']));
    const hook = sb.precompact(root, 'zebra billing backoff');
    expect(hook.status).toBe(0);
    expect(hook.previous).toContain('exponential backoff');
    const after = memIds(await sb.cli(root, ['search', 'backoff', 'billing', 'zebra']));
    expect(before[0]).toBe(a.id);
    expect(after).toEqual(before);
  });

  // V5-17 #21
  // V5-17 #500
  it('single fixture traces canonical store and derived index through move, copy, supersession, forget and compaction', async () => {
    sb = makeSandbox('w92-trace-');
    let root = sb.project('a');
    const old = await sb.add(root, 'zebra lint runs eslint strict');
    const forgotten = await sb.add(root, 'zebra lint ignores vendor folder');
    // move
    root = sb.relocate(root, 'b');
    expect(sb.precompact(root, 'zebra lint').previous).toContain('eslint strict');
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'lint']))).toContain(old.id);
    // supersession (a write at the new root registers it), then a separate copy stays separate
    const fresh = await sb.add(root, 'zebra lint runs biome strict', { supersedes: [old.id] });
    const copy = sb.copy(root, 'c');
    expect(sb.precompact(copy, 'zebra lint').previous).toBe('');
    // authorized forget
    await sb.cli(root, ['forget', forgotten.id]);
    const ids = memIds(await sb.cli(root, ['search', 'zebra', 'lint']));
    expect(ids).toEqual([fresh.id]);
    const records = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
    const list = Array.isArray(records) ? records : records.records;
    const byId = Object.fromEntries(list.map((r) => [r.id, r]));
    expect(byId[old.id].status).toBe('archived');
    expect(byId[forgotten.id].status).toBe('archived');
    expect(byId[fresh.id].status).toBe('active');
    // derived index holds only the live record after the CLI query
    const idx = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
    const docIds = Object.keys(idx.docs ?? idx.entries ?? {});
    expect(docIds).toContain(fresh.id);
    expect(docIds).not.toContain(forgotten.id);
    // compaction
    const hook = sb.precompact(root, 'zebra lint');
    expect(hook.previous).toContain('biome strict');
    expect(hook.stdout).not.toContain('eslint strict');
    expect(hook.stdout).not.toContain('vendor folder');
  });
});
