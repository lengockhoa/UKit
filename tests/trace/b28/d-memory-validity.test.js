// @test-size small
// b28 lane D2 — memory validity settings and derived caches: the UKIT_MEMORY_VALIDITY=0
// kill switch keeps custom settings effective (no anchors, no marker, no rank change) and
// anchor keys stay stable across line shifts (an edited bullet is a new unanchored item),
// the derived recent-cache lane matches its baseline (dedupe by requestKey, maxEntries cap,
// corrupt file degrades to empty), and earlier stored data is re-checked against current
// behavior: a changed file marks its record stale, a deleted file marks it missing, and a
// locator escaping the project is unverifiable rather than trusted.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withValidity, captureAnchors, anchorKey, loadAnchors } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { readRecentCache, writeRecentCacheEntry, readRecentCacheEntry, DEFAULT_RECENT_CACHE_MAX_ENTRIES } from '../../../template_project/.claude/ukit/index/cache-utils.mjs';
import { resolveRecordFreshness } from '../../../src/core/memory/memoryFreshness.js';

let base; let root;

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28d-validity-')));
  root = path.join(base, 'proj');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'notes.md'), '# notes\nomega validity baseline\n');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'proj-validity' }));
});

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const docFor = (text, id = 'mem-validity-baseline') => ({
  id, type: 'record', text: `${text} per docs/notes.md`, provenance: 'docs/notes.md',
});

describe('memory validity settings, derived caches and freshness re-checks', () => {
  it('[V5-17:211] UKIT_MEMORY_VALIDITY=0 keeps the validity lane fully off (no anchors, docs untouched), and anchor keys are stable across line shifts while an edited bullet is a new item', async () => {
    const doc = docFor('omega kill-switch note');
    const prior = await loadAnchors(root);
    expect(prior.anchors).toEqual({});
    // kill switch: capture is a no-op (0 anchored) and docs come back untouched.
    process.env.UKIT_MEMORY_VALIDITY = '0';
    try {
      expect(await captureAnchors(root, [doc])).toBe(0);
      const untouched = await withValidity(root, [doc], { capture: true });
      expect(untouched[0]).toBe(doc); // same object, no validity marker, no rank change
      expect(await loadAnchors(root)).toEqual(prior); // no store written
    } finally {
      delete process.env.UKIT_MEMORY_VALIDITY;
    }
    // kill switch off: the capture baseline anchors the doc's file evidence.
    expect(await captureAnchors(root, [doc])).toBe(1);
    const store = await loadAnchors(root);
    const entry = store.anchors[anchorKey(doc)];
    expect(entry?.files?.['docs/notes.md']?.sha1).toBeTruthy();
    // stable identity: a markdown line shift keeps the anchor key; an edited bullet does not.
    const bullet = 'omega shared bullet text for anchor keys';
    const keyAtLine3 = anchorKey({ type: 'markdown', provenance: 'docs/MEMORY.md:3', text: bullet });
    const keyAtLine9 = anchorKey({ type: 'markdown', provenance: 'docs/MEMORY.md:9', text: bullet });
    expect(keyAtLine3).toBe(keyAtLine9);
    expect(keyAtLine3.startsWith('md:docs/MEMORY.md:')).toBe(true);
    expect(anchorKey({ type: 'markdown', provenance: 'docs/MEMORY.md:3', text: `${bullet} edited` })).not.toBe(keyAtLine3);
    // record ids anchor without their legacy prefix.
    expect(anchorKey({ id: 'record:mem_abc' })).toBe('rec:mem_abc');
  });

  it('[V5-17:333] the derived recent cache matches its baseline: writes dedupe by requestKey, the entries cap holds, reads touch without losing data, and a corrupt cache file degrades to empty instead of failing', async () => {
    const cachePath = path.join(root, '.ukit', 'storage', 'cache', 'recent-probe.json');
    await writeRecentCacheEntry(cachePath, { requestKey: 'rk-a', payload: 'first omega entry', updatedAt: 1000 });
    const one = await readRecentCache(cachePath);
    expect(one.entries).toHaveLength(1);
    expect(one.entries[0]).toMatchObject({ requestKey: 'rk-a', payload: 'first omega entry' });
    // same requestKey again: deduped to one entry with the newer payload.
    await writeRecentCacheEntry(cachePath, { requestKey: 'rk-a', payload: 'updated omega entry', updatedAt: 2000 });
    expect((await readRecentCache(cachePath)).entries.map((e) => e.payload)).toEqual(['updated omega entry']);
    // fill past the cap: oldest entries fall off, cap === DEFAULT_RECENT_CACHE_MAX_ENTRIES.
    for (let i = 0; i < DEFAULT_RECENT_CACHE_MAX_ENTRIES + 2; i += 1) {
      await writeRecentCacheEntry(cachePath, { requestKey: `rk-fill-${i}`, updatedAt: 3000 + i });
    }
    const capped = await readRecentCache(cachePath);
    expect(capped.entries).toHaveLength(DEFAULT_RECENT_CACHE_MAX_ENTRIES);
    expect(capped.entries.map((e) => e.requestKey)).not.toContain('rk-a'); // evicted oldest
    expect(capped.entries[0].requestKey).toBe(`rk-fill-${DEFAULT_RECENT_CACHE_MAX_ENTRIES + 1}`); // newest first
    // touch read: bumps the entry to the head without dropping others.
    const touched = await readRecentCacheEntry(cachePath, 'rk-fill-2', { touch: true });
    expect(touched.requestKey).toBe('rk-fill-2');
    const afterTouch = await readRecentCache(cachePath);
    expect(afterTouch.entries[0].requestKey).toBe('rk-fill-2');
    expect(afterTouch.entries).toHaveLength(DEFAULT_RECENT_CACHE_MAX_ENTRIES);
    // a corrupt cache file degrades to an empty document, never a throw.
    await fsp.writeFile(cachePath, '{not valid json', 'utf8');
    expect(await readRecentCache(cachePath)).toEqual({ entries: [] });
    expect(await readRecentCacheEntry(cachePath, 'rk-fill-0')).toBe(null);
  });

  it('[V5-17:208] stored records are re-checked against current behavior: a changed file is stale (file-changed), a deleted file is stale (file-missing), and a locator escaping the project is unverifiable', async () => {
    const target = path.join(root, 'docs', 'recheck.md');
    fs.writeFileSync(target, 'omega recheck original\n');
    const st = await fsp.stat(target);
    const recordFor = (fingerprint) => ({
      id: 'mem-recheck', type: 'project_rule', scope: 'repo', text: 'omega recheck rule',
      evidence: [{ kind: 'file', locator: 'docs/recheck.md', observed_at: Date.now(), fingerprint, trust_tier: 'verified' }],
    });
    // baseline: the stored fingerprint matches the file → fresh.
    expect(await resolveRecordFreshness(recordFor(`fs:${st.mtimeMs}:${st.size}`), { projectRoot: root }))
      .toEqual({ state: 'fresh', detail: 'file-match' });
    // an unrecognized stored fingerprint cannot be verified while the file exists.
    expect(await resolveRecordFreshness(recordFor(null), { projectRoot: root }))
      .toEqual({ state: 'unknown', detail: 'file-unverified' });
    // earlier data depends on file state: content change (different size) → stale file-changed.
    fs.writeFileSync(target, 'omega recheck original, now longer\n');
    expect(await resolveRecordFreshness(recordFor(`fs:${st.mtimeMs}:${st.size}`), { projectRoot: root }))
      .toEqual({ state: 'stale', detail: 'file-changed' });
    // deleted file → stale file-missing.
    fs.unlinkSync(target);
    expect(await resolveRecordFreshness(recordFor(`fs:${st.mtimeMs}:${st.size}`), { projectRoot: root }))
      .toEqual({ state: 'stale', detail: 'file-missing' });
    // ownership protection: a locator that escapes the project is unverifiable, not trusted.
    const escape = {
      id: 'mem-recheck-escape', type: 'project_rule', scope: 'repo', text: 'omega recheck escape rule',
      evidence: [{ kind: 'file', locator: '../outside.md', observed_at: Date.now(), fingerprint: 'fs:1:1', trust_tier: 'verified' }],
    };
    expect(await resolveRecordFreshness(escape, { projectRoot: root }))
      .toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
  });
});
