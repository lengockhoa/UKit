// V5-17: stale cases for the recall gold set. Records are superseded, forgotten or edited AFTER the
// persisted BM25 index exists; recall must return the current record and the incremental index must
// rank identically to a full rebuild. Real memory APIs only; temp dirs + temp HOME.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, updateRecord } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { search } from '../../src/core/memory/retrieval.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';

let base; let home; let root; let projectId;
const prevCache = process.env.UKIT_MEMORY_BM25_CACHE;
beforeAll(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stale-'));
  home = path.join(base, 'home'); fs.mkdirSync(home);
  root = path.join(base, 'app'); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app' }));
  ({ projectId } = await resolveProjectIdentity(root, { homeDir: home }));
});
afterAll(() => {
  if (prevCache === undefined) delete process.env.UKIT_MEMORY_BM25_CACHE; else process.env.UKIT_MEMORY_BM25_CACHE = prevCache;
  fs.rmSync(base, { recursive: true, force: true });
});

const seed = (text, extra = {}) => addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
const recall = async (q, cache = true) => {
  if (cache) delete process.env.UKIT_MEMORY_BM25_CACHE; else process.env.UKIT_MEMORY_BM25_CACHE = '0';
  try { return await search(q, 'all', 8, { projectRoot: root, projectId, homeDir: home, now: 1 }); } finally { delete process.env.UKIT_MEMORY_BM25_CACHE; }
};
const ids = async (q) => (await recall(q)).map((h) => h.id);
const warm = async (q) => { await recall(q); expect(fs.existsSync(bm25IndexPath(root))).toBe(true); };

const GOLD = []; // [query] of every stale case, replayed by the parity test
const stale = { };

describe('stale gold cases (current record wins, index == rebuild)', () => {
  it.each([
    ['limit', 'upload size limit is ten megabytes for avatars', 'upload size limit is fifty megabytes for avatars', 'avatar upload size limit megabytes'],
    ['region', 'primary database region is frankfurt for the ledger', 'primary database region is singapore for the ledger', 'ledger primary database region'],
    ['cadence', 'nightly report cadence runs weekly on sundays', 'nightly report cadence runs daily at midnight', 'nightly report cadence'],
  ])('supersede %s: current ranks first, superseded absent', async (key, oldText, newText, q) => {
    const old = await seed(oldText);
    await warm(q);
    const next = await seed(newText, { supersedes: [old.id] });
    const got = await ids(q);
    expect(got[0]).toBe(next.id);
    expect(got).not.toContain(old.id);
    GOLD.push(q); stale[key] = { old: old.id, next: next.id };
  });

  it('supersede chain A -> B -> C returns only C', async () => {
    const a = await seed('session token lifetime is one hour for kiosks');
    await warm('kiosk session token lifetime');
    const b = await seed('session token lifetime is four hours for kiosks', { supersedes: [a.id] });
    const c = await seed('session token lifetime is eight hours for kiosks', { supersedes: [b.id] });
    const got = await ids('kiosk session token lifetime');
    expect(got[0]).toBe(c.id);
    expect(got).not.toContain(a.id);
    expect(got).not.toContain(b.id);
    GOLD.push('kiosk session token lifetime');
  });

  it('forgotten record is absent while its sibling stays recallable', async () => {
    const keep = await seed('webhook signing uses the heron secret rotation');
    const gone = await seed('webhook signing also logs the otter payload digest');
    await warm('otter payload digest');
    expect((await forgetMemoryItem(root, gone.id, { homeDir: home })).removed).toBe(true);
    expect(await ids('otter payload digest webhook signing')).not.toContain(gone.id);
    expect(await ids('heron secret rotation webhook signing')).toContain(keep.id);
    GOLD.push('otter payload digest', 'heron secret rotation webhook signing');
  });

  it('re-learning a forgotten fact yields the new record, not the archived one', async () => {
    const first = await seed('feature flag cleanup happens in the lynx sprint');
    await warm('lynx sprint feature flag cleanup');
    await forgetMemoryItem(root, first.id, { homeDir: home });
    const again = await seed('feature flag cleanup happens in the lynx sprint, owned by platform');
    const got = await ids('lynx sprint feature flag cleanup');
    expect(got).toContain(again.id);
    expect(got).not.toContain(first.id);
    GOLD.push('lynx sprint feature flag cleanup');
  });

  it('content edited after the index was persisted: new terms hit, old terms miss', async () => {
    const rec = await seed('build cache lives in the badger directory');
    await warm('badger directory build cache');
    const upd = await updateRecord(root, rec.id, { text: 'build cache lives in the ocelot directory' }, { homeDir: home });
    expect(upd?.text).toContain('ocelot');
    expect(await ids('ocelot directory build cache')).toContain(rec.id);
    expect(await ids('badger')).not.toContain(rec.id);
    GOLD.push('ocelot directory build cache', 'badger');
  });

  it('persisted incremental index ranks every stale query identically to a full rebuild', async () => {
    expect(GOLD.length).toBeGreaterThanOrEqual(8);
    for (const q of GOLD) {
      const key = (hits) => hits.map((h) => [h.id, Number(h.relevanceScore.toFixed(6))]);
      expect(key(await recall(q, true)), q).toEqual(key(await recall(q, false)));
    }
  });
});
