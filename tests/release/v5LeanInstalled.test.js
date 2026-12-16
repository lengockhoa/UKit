// @test-size small
// Validates the committed S36 installed Lean Code record (docs/release/evidence/v5-13-lean-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-lean-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ADVISOR_SKIPPED, ITEM_MAP, KEPT_RETIRED_LINE, KIND, LEAN_PROMPTS, NEEDLES, ROUTE_CONTROLS, advisorSkipped, PRUNED_LINE, buildItems, contextText, injectedPlaybooks, openIdsOf, routeMismatches, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-lean-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-13-lean-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-13.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S36.${id}`].observed;

describe('S36 installed Lean Code record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
    expect(record.ledger.row).toBe('V5-13');
  });

  it('records the isolated candidate install and byte-identical Lean sources', () => {
    expect(o('candidate-resolved').installedVersion).toBe(record.version);
    expect(o('candidate-resolved').ukitResolvesInsideIsolatedPrefix).toBe(true);
    const rows = o('source-package-installed-same');
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const f of rows) { expect(f.repoEqualsPackage, f.file).toBe(true); expect(f.installedCopyEqualsPackage, f.file).not.toBe(false); }
    expect(rows.find((r) => r.file === 'template_user/playbooks/refactor.md').installedCopyEqualsPackage).toBe(true);
  });

  it('every check has an id, a mode, a reason and non-empty observed data, and passed', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(9);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S36\./);
      expect(['cli', 'replay', 'import', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
    expect(record.checks.filter((c) => c.ok !== true).map((c) => c.id)).toEqual([]);
  });

  it('pins the candidate to a clean git HEAD; a dirty record proves nothing', () => {
    expect(record.candidate.gitHead).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof record.candidate.dirty).toBe('boolean');
    if (record.candidate.dirty) expect(record.items.filter((i) => i.verdict === 'proved')).toEqual([]);
  });

  it('the ledger closes only S36 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5LeanInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    const shaOf = Object.fromEntries(ledger.requirements.map((r) => [r.id, r.textSha]));
    for (const id of openIdsOf(ledger)) expect(got, id).toContain(id);
    for (const i of record.items) {
      const id = i.item.split(':')[1];
      // A requirement closed after this record still has to carry the textSha the record was made against.
      expect(i.textSha, i.item).toBe(shaOf[id]);
    }
  });

  it('items carry a verdict and reason; totals match', () => {
    for (const i of record.items) { expect(['proved', 'not-proved']).toContain(i.verdict); expect(String(i.why).length, i.item).toBeGreaterThan(0); }
    expect(record.totals.checks).toBe(record.checks.length);
    expect(record.totals.passed).toBe(record.checks.filter((c) => c.ok === true).length);
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.proved + record.totals.notProved).toBe(record.items.length);
  });

  it('a proved item rests only on passing non-finding checks, and the declared item map agrees', () => {
    const proved = record.items.filter((x) => x.verdict === 'proved');
    expect(proved.map((i) => i.item.split(':')[1]).sort()).toEqual(Object.keys(ITEM_MAP.proved).sort());
    for (const i of proved) {
      expect(i.checks, i.item).toEqual(ITEM_MAP.proved[i.item.split(':')[1]].checks);
      for (const c of i.checks) { expect(byCheck[c]?.ok, `${i.item} -> ${c}`).toBe(true); expect(byCheck[c].mode).not.toBe('finding'); }
    }
  });
});

describe('S36 discriminating observations', () => {
  it('Lean orders inject the refactor playbook; controls keep their routes', () => {
    const r = o('lean-routing-refactor');
    expect(r.mismatches).toEqual([]);
    for (const p of LEAN_PROMPTS) expect(r.rows.find((x) => x.text === p)?.playbook, p).toBe('refactor');
    expect(r.rows.find((x) => x.text === 'Add a CSV export to src/report.js.').playbook).toBe('small-feature');
    expect(r.rows.find((x) => /dedupe duplicate files/.test(x.text)).playbook).not.toBe('refactor');
    expect(r.refactorPlaybookSteps).toEqual({ step3MigrateCallersFirst: true, step5DeleteOldSurface: true });
    // Every audited Lean-word control (create/defect/question/performance/read-only) was replayed and none routed refactor.
    for (const c of ROUTE_CONTROLS) expect(r.rows.find((x) => x.text === c.text), c.text).toBeTruthy();
    expect(r.rows.filter((x) => x.playbook === 'refactor')).toHaveLength(LEAN_PROMPTS.length + 1);
    expect(r.rows.find((x) => /^Fix the bug where dedupe/.test(x.text)).playbook).toBe('bug-fix');
    expect(r.rows.find((x) => /^Why is there duplicated code/.test(x.text)).playbook).toBe('investigation');
  });

  it('records the audit outcome: only 045 is proposed proved', () => {
    expect(Object.keys(ITEM_MAP.proved)).toEqual(['045']);
    for (const id of ['246', '281', '285', '290', '294', '313', '385']) expect(record.items.find((i) => i.item === `V5-13:${id}`)?.verdict, id).toBe('not-proved');
  });

  it('re-install prunes exactly the unmodified retired managed paths with backup and tombstone', () => {
    const p = o('managed-retirement-prune');
    expect(p.prunedLine).toBe(PRUNED_LINE(3));
    expect(p.removed.map((x) => x.path).sort()).toEqual(['.claude/hooks/protect-files.sh', '.claude/skills/frontend-design/SKILL.md', '.claude/skills/retired-alpha/SKILL.md']);
    for (const x of p.removed) expect(x, x.path).toEqual({ path: x.path, existsAfter: false, backupBytesEqualOriginal: true, tombstoneHashEqualsRecorded: true, stillTracked: false });
    expect(p.activeManaged).toMatchObject({ bytesUnchanged: true, matchesRecordedHash: true });
  });

  it('owner-modified, hash-less, user, out-of-scope and non-canonical paths are kept in the same run', () => {
    const k = o('user-and-out-of-scope-kept');
    expect(k.sameRunRemovedCount).toBe(3);
    expect(k.kept.map((x) => x.case)).toEqual(['retiredModified', 'obsoleteModified', 'noHash', 'userSkill', 'outOfScope', 'nonCanonical']);
    for (const x of k.kept) expect(x.bytesUnchanged, x.case).toBe(true);
    expect(Object.values(k.exactNotes).every((v) => v === true)).toBe(true);
    expect(KEPT_RETIRED_LINE('a', 'b', 'c')).toBe('[UKit] Note: kept: owner-modified retired skill a, replaced by b (c). Delete it manually if intended.');
  });

  it('twins resolve to the canonical function objects; a maintained copy is the negative control', () => {
    const t = o('twin-single-source');
    expect(t.twins.map((x) => x.twin)).toEqual(['src/decision/accept.js', 'src/decision/lease.js', 'src/index/tierSelection.js']);
    for (const x of t.twins) {
      expect([x.sameExportNames, x.everyFunctionIdentical, x.installedProjectCopyEqualsPackage], x.twin).toEqual([true, true, true]);
      expect(x.exportedFunctions, x.twin).toBeGreaterThan(0);
      expect(x.twinCodeLines, x.twin).toHaveLength(1);
    }
    expect(t.negativeControl.resolvePlaybookIdIdentical).toBe(false);
  });

  it('the installed advise CLI withholds scanner-blind secret paths by path, with a plain-word counterfactual', () => {
    const s = o('shared-sensitive-filter');
    expect(byCheck['S36.shared-sensitive-filter'].mode).toBe('cli');
    expect(s.filter).toMatchObject({ privateCopyInReview: false, importsAdvisorExport: true });
    for (const [p, v] of Object.entries(s.filter.withheld)) expect(v, p).toBe(true);
    for (const [p, v] of Object.entries(s.filter.ordinary)) expect(v, p).toBe(false);
    expect(Object.keys(s.filter.withheld)).toEqual(expect.arrayContaining(['.pypirc', '.ssh/config', 'x/.gnupg/pubring.kbx', 'upload.jks', 'android/app/upload.keystore', '.env.example']));
    expect(s.advisorCli).toMatchObject({ cliExit: 0, cliStatus: 'done', includesOrdinary: true, counterfactualPlainNotesIncluded: true });
    expect(s.advisorCli.codexCalls).toBeGreaterThan(0);
    expect(s.advisorCli.skipped).toEqual(ADVISOR_SKIPPED);
    expect(Object.values(s.advisorCli.leaks).every((v) => v === false)).toBe(true);
  });

  it('the review bundle builder skips the same paths and keeps the counterfactual', () => {
    const r = o('review-bundle-sensitive').reviewBundle;
    expect(byCheck['S36.review-bundle-sensitive'].mode).toBe('import');
    expect(r).toMatchObject({ includesOrdinary: true, counterfactualPlainNotesIncluded: true });
    expect([...r.skippedByName].sort()).toEqual([...ADVISOR_SKIPPED].sort());
    expect(Object.values(r.leaks).every((v) => v === false)).toBe(true);
  });

  it('repo-only Lean tools exist in the source tree and are absent from the package', () => {
    const rows = o('package-excludes-repo-only-lean-tools');
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const r of rows) expect([r.inRepo, r.inPackage], r.file).toEqual([true, false]);
  });
});

describe('S36 privacy and limits', () => {
  it('states the replay-only, platform, update-path and measurement limits', () => {
    expect(record.limits.some((l) => /no live Claude Code, Codex or omp turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /macOS only/.test(l) && /`ukit update`/.test(l))).toBe(true);
    expect(record.limits.some((l) => /No baseline candidate/.test(l))).toBe(true);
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

  it('injectedPlaybooks and contextText read the additionalContext blocks and ignore noise', () => {
    const out = JSON.stringify({ hookSpecificOutput: { additionalContext: 'x\n<ukit-playbook id="refactor">\n1. step\n</ukit-playbook>' } });
    const res = [{ stdout: `noise\n${out}` }, { stdout: '{bad json' }, { stdout: JSON.stringify({ other: 1 }) }];
    expect(injectedPlaybooks(res)).toEqual(['refactor']);
    expect(contextText(res)).toContain('1. step');
    expect(injectedPlaybooks([])).toEqual([]);
    expect(injectedPlaybooks(undefined)).toEqual([]);
  });

  it('advisorSkipped reads the packet skip line', () => {
    expect(advisorSkipped('x\n(skipped: .pypirc, .env — outside the repo, sensitive or unreadable)\n')).toEqual(['.pypirc', '.env']);
    expect(advisorSkipped('nothing')).toBeNull();
  });

  it('routeMismatches flags a wrong route and a forbidden route', () => {
    expect(routeMismatches([{ text: 'n', expect: null, playbook: null }])).toEqual([]);
    expect(routeMismatches([{ text: 'm', expect: null, playbook: 'refactor' }]).map((m) => m.text)).toEqual(['m']);
    expect(routeMismatches([{ text: 'a', expect: 'refactor', playbook: 'refactor' }, { text: 'b', expect: { not: 'refactor' }, playbook: null }])).toEqual([]);
    expect(routeMismatches([{ text: 'c', expect: 'refactor', playbook: null }]).map((m) => m.text)).toEqual(['c']);
    expect(routeMismatches([{ text: 'd', expect: { not: 'refactor' }, playbook: 'refactor' }]).map((m) => m.text)).toEqual(['d']);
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
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-13:001', 'proved', 'x'], ['V5-13:002', 'not-proved', 'why2'], ['V5-13:003', 'not-proved', 'dflt']]);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});
