// Validates the committed S26 installed-telemetry record (docs/release/evidence/v5-19-telemetry-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-telemetry-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_MAP, KIND, NEEDLES, buildItems, countBy, median, openIdsOf, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-telemetry-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-19-telemetry-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-19.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));

describe('S26 installed telemetry record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals', 'measurements']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
  });

  it('records the isolated candidate install and provenance checks pass', () => {
    expect(record.candidate.integrity).toMatch(/^sha512-/);
    expect(byCheck['S26.candidate-resolved'].ok).toBe(true);
    expect(byCheck['S26.source-package-installed-same'].ok).toBe(true);
    expect(byCheck['S26.candidate-resolved'].observed.installedVersion).toBe(record.version);
  });

  it('every check has an id, a mode, a reason and non-empty observed data', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(25);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S26\./);
      expect(['cli', 'replay', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
  });

  it('every non-finding check passed', () => {
    expect(record.checks.filter((c) => c.mode !== 'finding' && c.ok !== true).map((c) => c.id)).toEqual([]);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const open = openIdsOf(ledger);
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    // the record may list ids since closed, never drop an id still open
    for (const id of open) expect(got, id).toContain(id);
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('the ledger closes only S26 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5TelemetryInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('every item has a valid verdict and reason; totals match', () => {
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

  it('discriminating observations hold with concrete values', () => {
    const o = (id) => byCheck[`S26.${id}`].observed;
    expect(o('counts-equal-injected')).toMatchObject({ injectedDispatches: 5, dispatchEvents: 5, endEvents: 5, spanRows: 5, timelineWorkRows: 5 });
    expect(o('counts-equal-injected').outcomes).toEqual({ completed: 4, failed: 1 });
    expect(o('failure-count-exact').failures).toBe(1);
    expect(o('four-states-distinct').kinds).toEqual(['milestone', 'reconcile-job', 'blocked', 'stopped']);
    expect(o('stalled-job-diagnosed').nextStep.job.hostId).toBe('bash-77');
    expect(o('no-data-explicit').totals.every((t) => t === null)).toBe(true);
    expect(o('baseline-vs-candidate-link').baseline.spanRowToolUseId).toBeNull();
    expect(o('baseline-vs-candidate-link').candidate.spanRowToolUseId).toBe('tu-1');
    expect(o('partial-write-no-leak').partialTailBytes).toBe(o('partial-write-no-leak').tornBytes);
  });

  it('privacy positive controls show the plant reached the system and the bundle is not empty', () => {
    const c = byCheck['S26.redaction-all-outputs'].observed;
    expect(c.leakHits).toEqual([]);
    expect(c.controls.journalRedactedPassword).toBe(true);
    expect(c.controls.blockedGuardFired).toBe(true);
    expect(c.controls.recordsProjected).toBeGreaterThan(0);
    expect(c.controls.recordsProjected).toBe(c.controls.recordsLines);
    expect(c.rawIdHits).toEqual([]);
  });

  it('the record carries no planted value, user home, tmp path or secret', () => {
    for (const [name, n] of Object.entries(NEEDLES)) expect(raw.includes(n), name).toBe(false);
    expect(raw).not.toMatch(/\/Users\/[A-Za-z0-9._-]+/);
    expect(raw).not.toMatch(/\/var\/folders\//);
    expect(raw).not.toMatch(/\/tmp\/claude-\d+/);
    expect(raw).not.toMatch(/sk-[A-Za-z0-9_-]{12,}/);
    expect(raw).not.toMatch(/npm_[A-Za-z0-9]{20,}/);
  });

  it('limits are stated, including replay-only and the support allowlist gap', () => {
    expect(record.limits.some((l) => /replay/.test(l) && /live host turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /rejected_records/.test(l))).toBe(true);
  });
});

describe('helpers', () => {
  it('median handles odd, even and empty', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('countBy groups rows', () => {
    expect(countBy([{ o: 'a' }, { o: 'b' }, { o: 'a' }], (r) => r.o)).toEqual({ a: 2, b: 1 });
  });

  it('scanForLeaks finds a planted value and stays empty when clean', () => {
    expect(scanForLeaks({ f: 'x secret123 y' }, { s: 'secret123' })).toEqual([{ file: 'f', needle: 's' }]);
    expect(scanForLeaks({ f: 'x y' }, { s: 'secret123' })).toEqual([]);
    expect(scanForLeaks({ f: 'x' }, { s: '' })).toEqual([]);
  });

  it('openIdsOf returns only non-done ids', () => {
    expect(openIdsOf({ requirements: [{ id: '001', status: 'done' }, { id: '002', status: 'partial' }] })).toEqual(['002']);
    expect(openIdsOf(null)).toEqual([]);
  });

  it('verdictFor proves only when every mapped check passed with observed data', () => {
    const ok = { id: 'a', ok: true, observed: { n: 1 } };
    expect(verdictFor({ checks: ['a'], basis: 'b' }, { a: ok }).verdict).toBe('proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: false } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: null } }).why).toMatch(/not run/);
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, observed: '' } }).why).toMatch(/no observed data/);
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, observed: {} } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a', 'b'] }, { a: ok }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: [] }, {}).verdict).toBe('not-proved');
    expect(verdictFor(undefined, {}).verdict).toBe('not-proved');
  });

  it('buildItems maps explicit entries, reasons and the default', () => {
    const map = { proved: { '001': { checks: ['a'], basis: 'x' } }, reasons: [{ ids: ['002'], reason: 'why2' }], defaultReason: 'dflt' };
    const items = buildItems(['001', '002', '003'], map, { a: { id: 'a', ok: true, observed: 1 } });
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-19:001', 'proved', 'x'], ['V5-19:002', 'not-proved', 'why2'], ['V5-19:003', 'not-proved', 'dflt']]);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});
