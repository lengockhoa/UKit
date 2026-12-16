// Validates the committed S35 installed Rust record (docs/release/evidence/v5-16-rust-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-rust-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPECT, FIX_COMMITS, ITEM_MAP, KIND, NEEDLES, buildItems, compiledCrates, libtestRan, lineValue, openIdsOf, sameList, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-rust-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-16-rust-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-16.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S35.${id}`].observed;

describe('S35 installed Rust record', () => {
  it('has the declared kind, version, toolchain and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals', 'timings']) expect(record[k], k).toBeTruthy();
    expect(record.toolchain.cargo).toMatch(/^cargo \d+\.\d+\.\d+/);
    expect(record.layout.realHome).toMatch(/not read or written/);
    expect(record.layout).not.toHaveProperty('realHomeUkitUntouched');
    expect(record.layout.projects).toEqual(['p-bin', 'p-crate', 'p-inputs', 'p-js', 'p-mixed', 'p-workspace']);
  });

  it('pins a clean candidate packed from one pinned commit that contains every S35 fix', () => {
    expect(record.candidate.gitHead).toMatch(/^[0-9a-f]{40}$/);
    // dirty = the packed tree differs from <pinned commit>^{tree} (hashed with git write-tree), not a worktree flag
    expect(record.candidate.dirty).toBe(false);
    expect(record.candidate.packedTreeEqualsHead).toBe(true);
    expect(record.candidate.packedTree).toMatch(/^[0-9a-f]{40}$/);
    expect(record.candidate.packedTree).toBe(record.candidate.headTree);
    expect(record.candidate.packed).toMatch(/git archive <pinned commit>/);
    expect(record.candidate.packedTreeScope).toMatch(/untracked files and uncommitted worktree changes are excluded/);
    expect(record.candidate.integrity).toMatch(/^sha512-/);
    expect(o('candidate-resolved').installedVersion).toBe(record.version);
    expect(o('candidate-resolved').ukitResolvesInsideIsolatedPrefix).toBe(true);
    for (const f of o('source-package-installed-same')) { expect(f.headEqualsPackage, f.file).toBe(true); expect(f.installedProjectCopyEqualsPackage, f.file).not.toBe(false); }
    expect(o('fixes-in-candidate').map((x) => x.commit)).toEqual(FIX_COMMITS);
    for (const x of o('fixes-in-candidate')) expect(x.ancestorOfCandidate, x.commit).toBe(true);
  });

  it('every check has an id, a mode, a reason and observed data; all non-finding checks pass', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(21);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S35\./);
      expect(['cli', 'replay', 'import', 'cargo', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
    expect(record.checks.filter((c) => c.ok !== true && c.mode !== 'finding').map((c) => c.id)).toEqual([]);
    // The one open finding is recorded honestly: Rust `mod` declarations are not indexed as symbols.
    expect(record.checks.filter((c) => c.mode === 'finding').map((c) => [c.id, c.ok])).toEqual([['S35.index-mod-symbols', false]]);
  });

  it('observations discriminate: exact plans, real cargo test names and the non-Rust controls', () => {
    expect(o('plan-crate')['src/parser.rs'].commands).toEqual(EXPECT.crateParser);
    expect(o('plan-workspace')['crates/core/src/parser.rs'].commands).toEqual(EXPECT.wsCoreParser);
    expect(o('plan-workspace')['crates/util/src/lib.rs'].commands).toEqual(EXPECT.wsUtil);
    expect(o('plan-mixed')['native/src/hash.rs'].commands).toEqual(EXPECT.mixedNative);
    expect(o('js-control')['src/report.js'].commands).toEqual([]);
    expect(o('cargo-crate-targeted').plain.testsRan).toEqual(['parser::tests::parses_plain']);
    expect(o('cargo-crate-targeted').feature.testsRan).toEqual(['parser::tests::parses_fast', 'parser::tests::parses_plain']);
    for (const r of o('cargo-workspace-scope').corePlanRuns) expect(r.compiled, r.command).not.toContain('util');
    expect(o('cargo-workspace-scope').utilCounterfactual.compiled).toContain('util');
    expect(o('counterfactual-broken-test').brokenTargeted.exit).toBe(101);
    expect(o('counterfactual-broken-test').testBatchesWhileBroken.verdict).toBe('FAIL');
    expect(o('counterfactual-broken-test').testBatchesRestored.verdict).toBe('PASS');
    expect(o('triage-real-cargo-error').crate.cargoCheck.code).toBe('E0308');
    expect(o('triage-real-cargo-error').crate.cliTest).toBe(EXPECT.triageCrate);
    expect(o('triage-real-cargo-error').jsControl.cliTest).toMatch(/^npm test -- /);
    expect(o('rust-skill-route').claudeHook[0]).toBe('rust');
    expect(o('rust-skill-route').controlHook).not.toContain('rust');
    expect(o('inputs-reevaluated').distinctPlans).toBe(5);
    expect(o('rust-skill-route').controlRsHostCli.skills).not.toContain('rust');
    expect(o('rust-skill-route').controlRsUrlHook).not.toContain('rust');
    expect(o('rust-skill-route').controlDocsRsCodex.skills).not.toContain('rust');
    expect(o('cargo-bin-target').planned.testsRan).toEqual(EXPECT.ranBinTool);
    expect(o('cargo-bin-target').preFixFilterCounterfactual.testsRan).toEqual([]);
    // 291: every re-evaluated command list runs on real cargo against a real lockfile
    expect(o('inputs-actionable').lockfileGeneratedBy).toMatch(/cargo generate-lockfile/);
    for (const r of o('inputs-actionable').runs) {
      expect(r.runs.map((x) => x.command), r.label).toEqual(EXPECT.inputs[r.label]);
      for (const x of r.runs) { expect(x.exit, x.command).toBe(0); expect(x.testsRan, x.command).toEqual(x.expectedRan); }
    }
    for (const r of o('inputs-actionable').perInput) expect(r, r.label).toEqual({ label: r.label, allRunsPass: true, triageFollows: true, routeFollows: true, runnerCargo: true });
  });

  it('the ledger closes only S35 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5RustInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    for (const id of openIdsOf(ledger)) expect(got, id).toContain(id);
    for (const i of record.items) { expect(i.item).toMatch(/^V5-16:\d{3}$/); expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/); }
  });

  it('items carry a verdict and reason; totals match', () => {
    for (const i of record.items) { expect(['proved', 'not-proved']).toContain(i.verdict); expect(String(i.why).length, i.item).toBeGreaterThan(0); }
    expect(record.totals.checks).toBe(record.checks.length);
    expect(record.totals.passed).toBe(record.checks.filter((c) => c.ok === true).length);
    expect(record.totals.findings).toBe(record.checks.filter((c) => c.mode === 'finding').length);
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.proved + record.totals.notProved).toBe(record.items.length);
  });

  it('a proved item rests only on passing non-finding checks, and the declared item map agrees', () => {
    const proved = record.items.filter((x) => x.verdict === 'proved');
    expect(proved.map((i) => i.item.split(':')[1]).sort()).toEqual(Object.keys(ITEM_MAP.proved).sort());
    for (const i of proved) {
      expect(i.checks, i.item).toEqual(ITEM_MAP.proved[i.item.split(':')[1]].checks);
      for (const c of i.checks) { expect(byCheck[c]?.ok, `${i.item} -> ${c}`).toBe(true); expect(byCheck[c].mode, `${i.item} -> ${c}`).not.toBe('finding'); }
    }
    // Undefined acceptance case A26, target-specific ownership and unmeasured "quick" feedback stay open.
    // 241/255/289 were rejected by the independent audit and are not re-proposed; 291 is re-proposed on real cargo runs.
    expect(Object.keys(ITEM_MAP.proved)).toEqual(['291']);
    for (const id of ['267', '044', '261', '241', '255', '289']) expect(record.items.find((i) => i.item === `V5-16:${id}`)?.verdict, id).toBe('not-proved');
  });

  it('records its limits and leaks no private path or planted secret', () => {
    expect(record.limits.join(' ')).toMatch(/no live Claude Code, Codex or omp model turn/);
    expect(record.limits.join(' ')).toMatch(/macOS only/);
    expect(scanForLeaks({ record: raw }, NEEDLES)).toEqual([]);
    expect(raw).not.toMatch(/\/Users\/|\/home\/[a-z]|\/var\/folders\/|sk-ant-|npm_[A-Za-z0-9]{20}/);
  });
});

describe('S35 harness helpers', () => {
  it('libtestRan keeps only executed tests, sorted', () => {
    const out = 'running 3 tests\ntest b::x ... ok\ntest a::y ... FAILED\ntest c::z ... ignored\n\ntest result: FAILED';
    expect(libtestRan(out)).toEqual(['a::y', 'b::x']);
    expect(libtestRan('')).toEqual([]);
  });

  it('compiledCrates lists unique compiled crate names', () => {
    expect(compiledCrates('   Compiling core-lib v0.1.0 (/x)\n   Compiling app v0.1.0 (/y)\n   Compiling app v0.1.0 (/y)\n    Finished')).toEqual(['app', 'core-lib']);
    expect(compiledCrates('    Finished `test` profile')).toEqual([]);
  });

  it('lineValue reads the value of an exact key line', () => {
    expect(lineValue('[ukit]\nskills: rust, debugging-toolkit\nnext: x', 'skills')).toBe('rust, debugging-toolkit');
    expect(lineValue('subskills: no', 'skills')).toBeNull();
  });

  it('sameList is order- and length-sensitive', () => {
    expect(sameList(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameList(['b', 'a'], ['a', 'b'])).toBe(false);
    expect(sameList(['a'], ['a', 'b'])).toBe(false);
    expect(sameList(null, [])).toBe(false);
  });

  it('verdictFor proves only when every mapped check passed with data', () => {
    const ok = { 'S35.a': { ok: true, observed: { x: 1 } }, 'S35.b': { ok: true, observed: {} }, 'S35.c': { ok: false, observed: 'x' } };
    expect(verdictFor({ checks: ['S35.a'], basis: 'b' }, ok).verdict).toBe('proved');
    expect(verdictFor({ checks: ['S35.a', 'S35.b'] }, ok).why).toMatch(/no observed data/);
    expect(verdictFor({ checks: ['S35.a', 'S35.c'] }, ok).why).toMatch(/failed/);
    expect(verdictFor({ checks: ['S35.zz'] }, ok).why).toMatch(/not run/);
    expect(verdictFor({ checks: [] }, ok).verdict).toBe('not-proved');
  });

  it('buildItems uses the V5-16 prefix, explicit reasons and the default reason', () => {
    const map = { proved: { '002': { checks: ['S35.a'], basis: 'b' } }, defaultReason: 'dflt', reasons: [{ ids: ['003'], reason: 'r3' }] };
    const items = buildItems(['002', '003', '004'], map, { 'S35.a': { ok: true, observed: 'x' } });
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-16:002', 'proved', 'b'], ['V5-16:003', 'not-proved', 'r3'], ['V5-16:004', 'not-proved', 'dflt']]);
  });

  it('openIdsOf skips done requirements; scanForLeaks finds planted needles', () => {
    expect(openIdsOf({ requirements: [{ id: '001', status: 'done' }, { id: '002', status: 'partial' }] })).toEqual(['002']);
    expect(scanForLeaks({ f: `x ${NEEDLES.vendorKey}` }, NEEDLES)).toEqual([{ file: 'f', needle: 'vendorKey' }]);
  });

  it('ITEM_MAP never maps one id to both proved and a not-proved reason', () => {
    const reasonIds = ITEM_MAP.reasons.flatMap((r) => r.ids);
    for (const id of Object.keys(ITEM_MAP.proved)) expect(reasonIds, id).not.toContain(id);
    expect(new Set(reasonIds).size).toBe(reasonIds.length);
  });
});
