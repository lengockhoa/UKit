// Validates the committed S28 installed index / safe-patch record (docs/release/evidence/v5-18-index-installed-*.json)
// and unit-tests the pure helpers of scripts/e2e/v5-index-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_MAP, KIND, NEEDLES, buildItems, median, openIdsOf, parseMaxRss, pickSample, scanForLeaks, uniqueFunctions, uniqueLiterals, verdictFor } from '../../scripts/e2e/v5-index-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-18-index-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-18.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S28.${id}`].observed;

describe('S28 installed index record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals', 'measurements']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
    expect(record.layout.realHomeUkitUntouched).toBe(true);
  });

  it('records the isolated candidate install and provenance checks pass', () => {
    expect(record.candidate.integrity).toMatch(/^sha512-/);
    expect(byCheck['S28.candidate-resolved'].ok).toBe(true);
    expect(byCheck['S28.helpers-same'].ok).toBe(true);
    expect(o('candidate-resolved').installedVersion).toBe(record.version);
    expect(o('helpers-same').every((r) => r.repoEqualsPackage && r.installedEqualsPackage)).toBe(true);
  });

  it('every check has an id, a mode, a reason and non-empty observed data', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(25);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S28\./);
      expect(['cli', 'module', 'compare', 'measure', 'finding']).toContain(c.mode);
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
    for (const id of open) expect(got, id).toContain(id);
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('the ledger closes only S28 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5IndexInstalled/.test(ledger.refs[e]));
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

  it('names the not-proved gaps instead of inflating them', () => {
    const why = (id) => record.items.find((i) => i.item === `V5-18:${id}`);
    expect(why('089')?.verdict).toBe('not-proved');
    expect(why('089').why).toMatch(/dependency invalidation/);
    expect(why('267').why).toMatch(/rebuilt conservatively/);
    expect(why('142').why).toMatch(/ownership/);
    expect(record.totals.notProved).toBeGreaterThan(record.totals.proved);
  });

  it('index checks hold with concrete values', () => {
    expect(o('index-built-symbols').cases.every((c) => c.observed.length === 1 && c.observed[0] === c.expected)).toBe(true);
    expect(o('duplicate-symbols').methodRun).toEqual(['Bar@src/cls.js:5', 'Foo@src/cls.js:2']);
    expect(o('duplicate-symbols').dupName.needsConfirmationMarks).toBe(2);
    expect(o('stale-edit-refresh').refresh.parsed).toBe(1);
    expect(o('stale-edit-refresh').newLine).toBe(4);
    expect(o('same-size-edit-digest').sizeAndMtimeUnchanged).toBe(true);
    expect(o('rename-delete-no-ghost').ghostEntriesInArtifacts).toEqual([]);
    expect(o('incremental-scope').hintedRefresh.parsed).toBe(1);
    expect(o('incremental-scope').unaffectedSymbolRecordsByteIdentical).toBe(true);
    expect(o('worktree-same-symbol').main).not.toEqual(o('worktree-same-symbol').worktreeB);
    expect(o('foreign-index-rebuilt').answeredLine).toBe(4);
    expect(o('shared-index-reuse-decision').differentContent.rebuilt).toBe(true);
  });

  it('safe-patch checks hold with concrete values', () => {
    expect(o('safepatch-crlf-bom-exact').crlf.bareLfAfter).toBe(0);
    expect(o('safepatch-crlf-bom-exact').crlf.multiLineReplacementEqualsExpected).toBe(true);
    expect(o('safepatch-crlf-bom-exact').bom.bomStillFirst3).toBe('efbbbf');
    expect(o('safepatch-scope-preserved').modeAfter).toBe('755');
    const refusals = o('safepatch-refusals').cases;
    expect(refusals).toHaveLength(9);
    for (const r of refusals) expect([r.case, r.exit !== 0, r.messageMatched, r.fileUnchanged]).toEqual([r.case, true, true, true]);
    expect(o('safepatch-refusals').outsideFileUnchanged).toBe(true);
    expect(o('digest-mismatch').reusingPreviousDigestAfterPatch.fileUnchanged).toBe(true);
    expect(o('concurrent-writer-refused').error).toMatch(/Stale snapshot/);
    const c = o('concurrent-patches-serialized');
    expect([c.processes, c.reportedPatched, c.editsPresentInFile, c.lostUpdates]).toEqual([8, 8, 8, 0]);
    expect(o('concurrent-index-builds').exits.every((e) => e === 0)).toBe(true);
  });

  it('fallback and corpus measurements are bounded and honest', () => {
    expect(o('parser-insufficient-fallback').luaSymbolInIndex).toBe(false);
    expect(o('parser-insufficient-fallback').indexUnwritableQuery).toMatch(/fallback-search/);
    const p = o('labeled-symbol-precision');
    expect(p.labeledCases).toBe(60);
    expect(p.precisionAt1).toBeGreaterThanOrEqual(0.9);
    expect(p.precisionAt1).toBe(Number((p.correctAtTop1 / p.labeledCases).toFixed(4)));
    expect(o('path-and-literal-vs-live').exactPath.correctAtTop1).toBe(12);
    const ci = o('cold-vs-incremental');
    expect(ci.corpusCodeFiles).toBeGreaterThanOrEqual(300);
    expect(ci.parsedFilesPerIncrementalRun).toEqual([1, 1, 1]);
    expect(ci.incrementalNoHintMsMedian).toBeLessThan(ci.coldBuildMsMedian);
    expect(ci.peakRssMb.cold).toBeGreaterThan(0);
  });

  it('native checks record parity, cost and selection', () => {
    const n = o('native-js-parity-and-cost');
    expect(n.parity.length).toBe(5);
    expect(n.parity.every((x) => x.equal)).toBe(true);
    expect(n.nativeFaster).toBe(n.coldNativeMsMedian < n.coldJsMsMedian);
    expect(o('native-selection-and-ownership').nativeCallsDuringBuild).toBeGreaterThan(0);
    expect(o('native-selection-and-ownership').nativeCallsWithUKIT_NATIVE0).toBe(0);
    expect(o('time-to-correct-context').correctEveryRun).toEqual([true, true, true]);
  });

  it('the record carries no planted value, user home, tmp path or secret', () => {
    for (const [name, n] of Object.entries(NEEDLES)) expect(raw.includes(n), name).toBe(false);
    expect(raw).not.toMatch(/\/Users\/[A-Za-z0-9._-]+/);
    expect(raw).not.toMatch(/\/var\/folders\//);
    expect(raw).not.toMatch(/\/tmp\/claude-\d+/);
    expect(raw).not.toMatch(/sk-[A-Za-z0-9_-]{12,}/);
    expect(raw).not.toMatch(/npm_[A-Za-z0-9]{20,}/);
  });

  it('limits are stated', () => {
    expect(record.limits.some((l) => /live host turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /Dependency invalidation/.test(l))).toBe(true);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});

describe('helpers', () => {
  it('median handles odd, even and empty', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('parseMaxRss reads macOS bytes and Linux kbytes, else null', () => {
    expect(parseMaxRss('  123456  maximum resident set size\n')).toBe(123456);
    expect(parseMaxRss('Maximum resident set size (kbytes): 100')).toBe(102400);
    expect(parseMaxRss('nothing')).toBeNull();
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

  it('pickSample is deterministic and bounded', () => {
    const rows = ['a', 'b', 'c', 'd'];
    expect(pickSample(rows, (x) => x, 2)).toEqual(pickSample([...rows].reverse(), (x) => x, 2));
    expect(pickSample(rows, (x) => x, 2)).toHaveLength(2);
  });

  it('uniqueFunctions keeps only names defined once everywhere', () => {
    const files = { 'a.js': 'export function uniqueOne() {}\nexport function sharedName() {}\n', 'b.js': 'function sharedName() {}\n' };
    expect(uniqueFunctions(files)).toEqual([{ name: 'uniqueOne', file: 'a.js', line: 1 }]);
  });

  it('uniqueLiterals keeps single-occurrence multi-word error messages', () => {
    const files = { 'a.js': "throw new Error('this message is only here once');\nthrow new Error('repeated message appears twice ok');\n", 'b.js': "throw new Error('repeated message appears twice ok');\n" };
    expect(uniqueLiterals(files)).toEqual([{ literal: 'this message is only here once', file: 'a.js' }]);
  });

  it('verdictFor proves only when every mapped check passed with observed data', () => {
    const ok = { id: 'a', ok: true, observed: { n: 1 } };
    expect(verdictFor({ checks: ['a'], basis: 'b' }, { a: ok }).verdict).toBe('proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: false } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: null } }).why).toMatch(/not run/);
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, observed: '' } }).why).toMatch(/no observed data/);
    expect(verdictFor({ checks: ['a', 'b'] }, { a: ok }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: [] }, {}).verdict).toBe('not-proved');
    expect(verdictFor(undefined, {}).verdict).toBe('not-proved');
  });

  it('buildItems maps explicit entries, reasons and the default', () => {
    const map = { proved: { '001': { checks: ['a'], basis: 'x' } }, reasons: [{ ids: ['002'], reason: 'why2' }], defaultReason: 'dflt' };
    const items = buildItems(['001', '002', '003'], map, { a: { id: 'a', ok: true, observed: 1 } });
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-18:001', 'proved', 'x'], ['V5-18:002', 'not-proved', 'why2'], ['V5-18:003', 'not-proved', 'dflt']]);
  });
});
