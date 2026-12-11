// @test-size medium
// V5-17 (wave 12, N=3): forget reaches every normal retrieval path and the derived index, corrective
// changes rebuild only what changed, task scope restores only under the same task, and the recall
// diagnosis stays actionable without raw sensitive text. Real store/CLI/hook in temp dirs.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { makeSandbox, memIds } from './w92Harness.js';
import { bm25IndexPath, loadBm25Cache } from '../../src/core/memory/bm25Cache.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; });
const indexDocIds = (root) => {
  const idx = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  return Object.keys(idx.entries ?? {});
};

describe('w123 forget and derived index', () => {
  // V5-17 #321
  it('a forgotten record leaves search, recall, explain diagnosis, the hook and the derived index', async () => {
    sb = makeSandbox('w123-forget-');
    const root = sb.project('a');
    const gone = await sb.add(root, 'zebra vault rotation runs every quarter');
    const keep = await sb.add(root, 'zebra vault audit runs every month');
    // before: visible on all paths and indexed
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'vault']))).toContain(gone.id);
    expect(indexDocIds(root)).toContain(gone.id);
    expect(sb.precompact(root, 'zebra vault rotation').previous).toContain('every quarter');
    await sb.cli(root, ['forget', gone.id]);
    expect(memIds(await sb.cli(root, ['search', 'zebra', 'vault']))).toEqual([keep.id]);
    expect(await sb.cli(root, ['recall', 'zebra', 'vault'])).not.toContain('every quarter');
    const explain = JSON.parse(await sb.cli(root, ['recall', 'zebra', 'vault', '--explain', '--json']));
    expect(explain.hits.map((h) => h.id)).toEqual([keep.id]);
    expect(JSON.stringify(explain)).not.toContain('every quarter');
    expect(explain.excluded.forgottenOrArchived).toBe(1);
    const hook = sb.precompact(root, 'zebra vault rotation');
    expect(hook.stdout).not.toContain('every quarter');
    expect(hook.previous).toContain('every month');
    // the derived index no longer holds the forgotten id after the next query
    expect(indexDocIds(root)).toEqual([keep.id]);
    // expand by exact id (the remaining normal retrieval path) no longer serves the forgotten body
    const expanded = await sb.cli(root, ['expand', gone.id]);
    expect(expanded).not.toContain('every quarter');
    expect(expanded).not.toContain(gone.id);
    expect(await sb.cli(root, ['expand', keep.id])).toContain('every month'); // sibling still opens
  });

  // V5-17 #321
  it('forgetting an already superseded record also closes expand, while unforgotten superseded history still opens', async () => {
    sb = makeSandbox('w123-forget-sup-');
    const root = sb.project('a');
    const old = await sb.add(root, 'ibis backup window is sunday night');
    await sb.add(root, 'ibis backup window is saturday night', { supersedes: [old.id] });
    const hist = await sb.add(root, 'ibis restore drill is quarterly');
    await sb.add(root, 'ibis restore drill is monthly', { supersedes: [hist.id] });
    expect(await sb.cli(root, ['expand', old.id])).toContain('sunday night'); // superseded history is viewable
    await sb.cli(root, ['forget', old.id]);
    expect(await sb.cli(root, ['expand', old.id])).not.toContain('sunday night');
    expect(await sb.cli(root, ['expand', hist.id])).toContain('quarterly');
  });

  // V5-17 #335
  // V5-17 #358
  it('a corrective change rebuilds only the changed index entry and queries reflect it, not the earlier cached result', async () => {
    sb = makeSandbox('w123-incr-');
    const root = sb.project('a');
    const a = await sb.add(root, 'zebra release train leaves on tuesday');
    const b = await sb.add(root, 'zebra release notes are written by hand');
    const c = await sb.add(root, 'zebra release tags are signed');
    expect(memIds(await sb.cli(root, ['search', 'tuesday']))).toEqual([a.id]);
    // an unchanged store reuses every cached entry
    let cache = await loadBm25Cache(root);
    for (const r of [a, b, c]) cache.statsOf({ id: r.id, type: 'project_rule', text: r.text });
    expect(cache.stats()).toEqual({ reused: 3, built: 0 });
    // corrective change: a supersedes a (new text, new id) -> only the new doc is built
    const fixed = await sb.add(root, 'zebra release train leaves on thursday', { supersedes: [a.id] });
    expect(memIds(await sb.cli(root, ['search', 'tuesday']))).toEqual([]); // stale result not reused
    expect(memIds(await sb.cli(root, ['search', 'thursday']))).toEqual([fixed.id]);
    cache = await loadBm25Cache(root);
    const live = [b, c, fixed];
    for (const r of live) cache.statsOf({ id: r.id, type: 'project_rule', text: r.text });
    expect(cache.stats()).toEqual({ reused: 3, built: 0 }); // the query already rebuilt just the new entry
    expect(indexDocIds(root).sort()).toEqual([b.id, c.id, fixed.id].sort());
    // a changed text for the same id is rebuilt, the others are reused
    cache = await loadBm25Cache(root);
    cache.statsOf({ id: b.id, type: 'project_rule', text: 'zebra release notes are generated' });
    cache.statsOf({ id: c.id, type: 'project_rule', text: c.text });
    expect(cache.stats()).toEqual({ reused: 1, built: 1 });
  });
});

describe('w123 task scope across compaction', () => {
  const addTask = (root, text, taskId) => sb.add(root, text, { scope: 'task', type: 'project_rule', meta: { taskId } });

  // V5-17 #361
  it('durable task scope survives compaction and restores only under the same task', async () => {
    sb = makeSandbox('w123-task-');
    const root = sb.project('a');
    const mine = await addTask(root, 'zebra migration step two needs the backfill flag', 'T-1');
    const other = await addTask(root, 'zebra migration step nine needs the cleanup flag', 'T-2');
    const repo = await sb.add(root, 'zebra migration docs live in the wiki');
    const hook = sb.precompact(root, 'zebra migration');
    expect(hook.status).toBe(0);
    // after compaction the same authorized task still gets its scope
    const t1 = memIds(await sb.cli(root, ['search', 'zebra', 'migration', '--task', 'T-1']));
    expect(t1).toContain(mine.id);
    expect(t1).toContain(repo.id);
    expect(t1).not.toContain(other.id);
    const t2 = memIds(await sb.cli(root, ['search', 'zebra', 'migration', '--task', 'T-2']));
    expect(t2).toContain(other.id);
    expect(t2).not.toContain(mine.id);
    expect(await sb.cli(root, ['recall', 'zebra', 'migration', '--task', 'T-1'])).toContain('backfill flag');
    expect(await sb.cli(root, ['recall', 'zebra', 'migration', '--task', 'T-1'])).not.toContain('cleanup flag');
    const diag = JSON.parse(await sb.cli(root, ['recall', 'zebra', 'migration', '--task', 'T-1', '--explain', '--json']));
    expect(diag.excluded.byReason['task-mismatch']).toBe(1);
  });
});

describe('w123 privacy of diagnosis', () => {
  // V5-17 #401
  it('explain stays actionable while absolute paths and forgotten text are withheld', async () => {
    sb = makeSandbox('w123-priv-');
    const root = sb.project('a');
    const leaky = await sb.add(root, `zebra deploy config is stored at ${root}/secrets/prod.env`);
    const gone = await sb.add(root, 'zebra deploy forgotten passphrase is orchid');
    await sb.cli(root, ['forget', gone.id]);
    const json = await sb.cli(root, ['recall', 'zebra', 'deploy', '--explain', '--json']);
    const text = await sb.cli(root, ['recall', 'zebra', 'deploy', '--explain']);
    for (const out of [json, text]) {
      expect(out).not.toContain(root);
      expect(out).not.toContain('orchid');
      expect(out).not.toContain(gone.id);
    }
    // still actionable: which record, why it matched, its identity match and what was excluded
    const d = JSON.parse(json);
    expect(d.hits).toHaveLength(1);
    expect(d.hits[0]).toMatchObject({ id: leaky.id, projectMatch: 'match', wrongScope: false, status: 'active' });
    expect(d.hits[0].score.total).toBeGreaterThan(0);
    expect(d.hits[0].reasons.length).toBeGreaterThan(0);
    expect(d.excluded.forgottenOrArchived).toBe(1);
    expect(text).toContain('forgotten/archived=1');
  });
});
