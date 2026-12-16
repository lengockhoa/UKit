// Validates the committed S33 installed-memory record (docs/release/evidence/v5-17-memory-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-memory-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_MAP, KIND, NEEDLES, buildItems, indexDelta, openIdsOf, parsePeakRssBytes, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-memory-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-17-memory-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-17.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S33.${id}`].observed;

describe('S33 installed memory record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals', 'measurements']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
  });

  it('records the isolated candidate install and provenance checks pass', () => {
    expect(record.candidate.integrity).toMatch(/^sha512-/);
    expect(byCheck['S33.candidate-resolved'].ok).toBe(true);
    expect(byCheck['S33.source-package-installed-same'].ok).toBe(true);
    expect(o('candidate-resolved').installedVersion).toBe(record.version);
  });

  it('every check has an id, a mode, a reason and non-empty observed data', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(25);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S33\./);
      expect(['cli', 'replay', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
  });

  it('every non-finding check passed and every finding is a documented non-pass', () => {
    expect(record.checks.filter((c) => c.mode !== 'finding' && c.ok !== true).map((c) => c.id)).toEqual([]);
    expect(record.checks.filter((c) => c.mode === 'finding').map((c) => c.id).sort()).toEqual(['S33.home-path-redaction', 'S33.identity-rename-move', 'S33.raw-prompt-caches-keep-password']);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    for (const id of openIdsOf(ledger)) expect(got, id).toContain(id);
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('the ledger closes only S33 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5MemoryInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('items carry a verdict and reason; totals match', () => {
    for (const i of record.items) { expect(['proved', 'not-proved']).toContain(i.verdict); expect(String(i.why).length, i.item).toBeGreaterThan(0); }
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.proved + record.totals.notProved).toBe(record.items.length);
  });

  it('a proved item rests only on passing checks, and the declared item map agrees', () => {
    for (const i of record.items.filter((x) => x.verdict === 'proved')) {
      expect(i.checks.length, i.item).toBeGreaterThan(0);
      for (const c of i.checks) expect(byCheck[c]?.ok, `${i.item} -> ${c}`).toBe(true);
      expect(Object.keys(ITEM_MAP.proved), i.item).toContain(i.item.split(':')[1]);
    }
  });

  it('no proved item rests on a finding-mode check', () => {
    for (const i of record.items.filter((x) => x.verdict === 'proved')) for (const c of i.checks) expect(byCheck[c].mode, `${i.item} -> ${c}`).not.toBe('finding');
  });
});

describe('S33 discriminating observations', () => {
  it('learn previews write nothing, apply writes one evidenced candidate, repeat is idempotent', () => {
    expect(o('learn-preview-writes-nothing').recordsAfter).toBe(o('learn-preview-writes-nothing').recordsBefore);
    expect(o('learn-apply')).toMatchObject({ newRecords: 1, type: 'derived_fact', scope: 'task', trustTier: 'candidate', evidenceShaIsOneOfTheFixCommits: true });
    expect(o('learn-idempotent').recordsAfterSecondApply).toBe(o('learn-idempotent').expected);
  });

  it('a pending candidate is excluded with the exact reason, promote makes it a recallable repo rule', () => {
    expect(o('pending-not-recalled').output).toContain('non-authority-trust-tier');
    expect(o('promote-scope').after).toMatchObject({ type: 'project_rule', scope: 'repo', revision: 2, validUntil: null, trustTier: 'verified', legacyStatus: 'approved' });
    expect(o('promote-scope').before).toMatchObject({ type: 'derived_fact', scope: 'task', trustTier: 'candidate' });
    expect(o('promote-scope').secondPromote).toContain('already a project_rule');
  });

  it('recall hits the matching task only and does not leak between rules', () => {
    const r = o('recall-match');
    expect(r.matchedQuery).toContain('## Previous Context');
    expect(r.unrelatedQuery).toContain('No relevant memory context found');
    expect(r.controlRuleRecallContainsLearned).toBe(false);
    expect(r.learnedRecallContainsControl).toBe(false);
  });

  it('the hook path injects exactly the learned record for the matching prompt and nothing otherwise', () => {
    const h = o('hook-injection');
    expect(h.matchedSessionSelectedIds).toEqual([h.expectedId]);
    expect(h.unrelatedSessionSelectedIds).toEqual([]);
    expect(byCheck['S33.hook-injection'].mode).toBe('replay');
  });

  it('episodes: one per session, duplicates add none, identity fields set', () => {
    const e = o('episode-identity');
    expect([e.episodesBefore, e.afterFirstSession, e.afterDuplicateSessionEnd, e.afterSecondSession]).toEqual([0, 1, 1, 2]);
    expect(e.e1).toMatchObject({ scope: 'session', createdBy: 'episode-hook', sessionId: 'ep-1', taskInstanceIdEqualsRouteState: true });
    expect(e.e1.evidenceLocators).toContain('src/billing.js');
    expect(o('episode-unknown-session').episodesAfter).toBe(2);
  });

  it('export counts equal the store and move by exactly one per added item', () => {
    const e = o('export-roundtrip');
    expect(e.exportCounts.conventions + e.exportCounts.activeRules).toBe(e.storeRules);
    expect(e.exportCounts.sessions).toBe(e.storeEpisodes);
    expect(e.afterAddingOneRule.conventions + e.afterAddingOneRule.activeRules).toBe(e.storeRules + 1);
    expect(e.afterAddingOneEpisode.sessions).toBe(e.exportCounts.sessions + 1);
    expect(e.statusSessionsAfter).toBe(e.afterAddingOneEpisode.sessions);
  });

  it('forget removes exactly one record from every retrieval path, purge leaves a tombstone', () => {
    const f = o('forget-exact-scope');
    expect(f.beforeForget).toEqual({ recall: true, search: true, export: true, hookInjected: true });
    expect(f.afterForget).toMatchObject({ searchHasId: false, exportHasText: false, hookInjected: false });
    expect(f).toMatchObject({ forgottenStatus: 'archived', controlStatus: 'active', controlStillRecalled: true, controlHookInjected: true, recordCountUnchanged: true });
    expect(f.unknownIdExit).not.toBe(0);
    expect(o('purge-removes-and-tombstones')).toMatchObject({ recordGone: true });
    expect(o('purge-removes-and-tombstones').doctorTombstones).toBeGreaterThanOrEqual(1);
  });

  it('a disabled lane reports disabled and injects nothing; re-enabling restores it', () => {
    const d = o('disabled-lane');
    expect(d.disabledRecall.exit).not.toBe(0);
    expect(d.disabledHookSelectedIds).toEqual([]);
    expect(d.reenabledHookSelectedIds.length).toBe(1);
    expect(o('disabled-v2-lane').episodesUnchanged).toBe(true);
  });

  it('status reports an unobservable quantity as unknown and an observable one as numbers', () => {
    const s = o('status-unknown-not-zero');
    expect(s.providerCache).toMatch(/^unknown/);
    expect(s.localPCache).toMatch(/^\d+ entries \/ \d+ hits/);
  });

  it('identity: copy and clone are denied, move recovers, rename-move is an honest finding', () => {
    expect(o('identity-copy-separate')).toMatchObject({ originalRecalls: true, copySharesStamp: true, copyStillListsRecordsInStore: true });
    expect(o('identity-copy-separate').copyRecall).toContain('No relevant memory context found');
    expect(o('identity-clone-separate')).toMatchObject({ installExit: 0, cloneHasOwnStamp: true });
    expect(o('identity-move-recovers')).toMatchObject({ stampUnchangedAfterMove: true, oldPathExists: false });
    expect(o('identity-move-recovers').movedRecall).toContain('staging database snapshots');
    expect(byCheck['S33.identity-rename-move'].ok).toBe(false);
  });

  it('supersession hides the old decision only because of the tag (counterfactual)', () => {
    const s = o('supersession-latest-wins');
    expect(s.withSupersedes).toContain('Redis');
    expect(s.withSupersedes).not.toContain('Postgres');
    expect(s.withoutSupersedesTag).toContain('Postgres');
  });

  it('the index refresh touches exactly one entry per record change and nothing for a proposal', () => {
    const r = o('index-refresh-scope');
    expect(r.unrelatedCommandTouchedIndex).toBe(false);
    expect(r.afterApprove).toMatchObject({ addedIds: 1, removed: 0, changed: 0 });
    expect(r.afterApprove.unchangedEntries).toBe(r.afterApprove.entriesBefore);
    expect(r.afterForget).toMatchObject({ addedIds: 0, removedIsTheSameRecord: true, changed: 0 });
    expect(r.afterForget.unchangedEntries).toBe(r.afterForget.entriesAfter);
    expect(o('index-owners').everyNonMarkdownIndexEntryIsAStoredRecord).toBe(true);
  });

  it('warm and cold lookup return identical output and carry timings', () => {
    const w = o('warm-cold-lookup');
    expect(w).toMatchObject({ coldIndexRebuilt: true, sameOutputWarmAndCold: true });
    expect(w.contextLines).toBeGreaterThan(0);
    expect(record.measurements.warmRecall.ms).toBeGreaterThan(0);
  });
});

describe('S33 privacy', () => {
  it('secret rejection and log scan have positive controls', () => {
    const w = o('secret-rejected-on-write');
    expect(w).toMatchObject({ recordCountDelta: 1, keyInStore: false });
    expect(w.proposeOutput).toContain('secret-detected');
    expect(w.promptGuardExitCodes).toContain(2);
    const l = o('no-secret-in-logs');
    expect(l.secretLeakHitsOutsideRawPromptCaches).toEqual([]);
    expect(l.vendorKeyAnywhere).toBe(0);
    expect(l.ownerMarkerInLogs).toEqual([]);
    expect(l.ownerMarkerPresentInOwnerDoc).toBe(true);
    expect(l.plantReachedSystemRedactedForm).toBe(true);
    expect(l.logFiles).toBeGreaterThanOrEqual(2);
  });

  it('the home-path and raw-prompt-cache findings are stated as limits', () => {
    expect(record.limits.some((l) => /home path/.test(l) && /verbatim/.test(l))).toBe(true);
    expect(record.limits.some((l) => /live host turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /v2 promote/.test(l))).toBe(true);
  });

  it('the record carries no planted value, user home, tmp path or secret', () => {
    for (const [name, n] of Object.entries(NEEDLES)) expect(raw.includes(n), name).toBe(false);
    expect(raw).not.toMatch(/\/Users\/[A-Za-z0-9._-]+/);
    expect(raw).not.toMatch(/\/var\/folders\//);
    expect(raw).not.toMatch(/\/tmp\/claude-\d+/);
    expect(raw).not.toMatch(/sk-[A-Za-z0-9_-]{12,}/);
    expect(raw).not.toMatch(/npm_[A-Za-z0-9]{20,}/);
  });
});

describe('helpers', () => {
  it('scanForLeaks finds a planted value and stays empty when clean', () => {
    expect(scanForLeaks({ f: 'x secret123 y' }, { s: 'secret123' })).toEqual([{ file: 'f', needle: 's' }]);
    expect(scanForLeaks({ f: 'x y' }, { s: 'secret123' })).toEqual([]);
    expect(scanForLeaks({ f: 'x' }, { s: '' })).toEqual([]);
  });

  it('openIdsOf returns only non-done ids', () => {
    expect(openIdsOf({ requirements: [{ id: '001', status: 'done' }, { id: '002', status: 'partial' }] })).toEqual(['002']);
    expect(openIdsOf(null)).toEqual([]);
  });

  it('parsePeakRssBytes reads the macOS time -l line and returns null otherwise', () => {
    expect(parsePeakRssBytes('        0.13 real\n  89997312  maximum resident set size\n')).toBe(89997312);
    expect(parsePeakRssBytes('nothing here')).toBeNull();
    expect(parsePeakRssBytes(undefined)).toBeNull();
  });

  it('indexDelta separates added, removed, changed and unchanged entries', () => {
    const before = { a: { h: '1' }, b: { h: '2' }, c: { h: '3' } };
    const after = { a: { h: '1' }, b: { h: '9' }, d: { h: '4' } };
    expect(indexDelta(before, after)).toEqual({ changed: ['b'], added: ['d'], removed: ['c'], unchanged: 1 });
    expect(indexDelta(undefined, undefined)).toEqual({ changed: [], added: [], removed: [], unchanged: 0 });
  });

  it('verdictFor proves only when every mapped check passed with observed data', () => {
    const ok = { id: 'a', ok: true, observed: { n: 1 } };
    expect(verdictFor({ checks: ['a'], basis: 'b' }, { a: ok }).verdict).toBe('proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: false } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: null } }).why).toMatch(/not run/);
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, observed: {} } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a', 'b'] }, { a: ok }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: [] }, {}).verdict).toBe('not-proved');
  });

  it('buildItems maps explicit entries, reasons and the default', () => {
    const map = { proved: { '001': { checks: ['a'], basis: 'x' } }, reasons: [{ ids: ['002'], reason: 'why2' }], defaultReason: 'dflt' };
    const items = buildItems(['001', '002', '003'], map, { a: { id: 'a', ok: true, observed: 1 } });
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-17:001', 'proved', 'x'], ['V5-17:002', 'not-proved', 'why2'], ['V5-17:003', 'not-proved', 'dflt']]);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});
