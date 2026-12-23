// @test-size large
// b48 lane 5: UKit's own regression, integration, migration, security and release suites, selected and run by the installed
// batch runner in a copy of this tree, with the installed `ukit mission` as the record of what the run proved.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { batches, mkBase, packPrefix, readJson, repoCopy, ukit, write } from './l5-installed.js';

const SUITES = { regression: 'tests/runtime/w45SafePatchBoundary.test.js', integration: 'tests/integration/ownerPreservation.test.js', migration: 'tests/integration/mixedV3V4Update.test.js', security: 'tests/security/integrity.test.js', release: 'tests/release/publishGuard.test.js' };
const FILES = Object.values(SUITES).sort();
const SCOPE = ['template_project/.claude/ukit/index/safe-patch.mjs', 'src/core/runInstallPipeline.js'];
const COMMAND = `node .claude/ukit/index/test-batches.mjs run -- ${FILES.join(' ')}`;
let base; let prefix; let root;
const mission = (r, args) => { const x = ukit(prefix, r, ['mission', ...args]); return { code: x.status, out: `${x.stdout}${x.stderr}` }; };
const close = () => closeCheck({ mission }, root);
const prove = () => mission(root, ['verify', 'all', 'test', COMMAND, '--run', '--files', SCOPE.join(',')]);
const runs = () => { const d = path.join(root, '.ukit/storage/test-batches/runs'); return fs.existsSync(d) ? fs.readdirSync(d).sort() : []; };
const summaryOf = (id) => readJson(path.join(root, '.ukit/storage/test-batches/runs', id, 'summary.json'));
beforeAll(() => {
  base = mkBase('portfolio'); prefix = packPrefix(base); root = repoCopy(base, 'ukit', prefix);
  write(root, 'docs/portfolio.md', '# Audit\n\n- AC-1: the regression, integration, migration, security and release suites pass on this tree.\n');
  expect(mission(root, ['capture', '--master', 'docs/portfolio.md']).code).toBe(0);
}, 400_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

describe.skipIf(process.platform === 'win32')('b48 l5: the existing suites through the installed runner', () => {
  let green;
  it('V5-13:338 V5-13:339 a defect in the tree is named by file and case, and the claim stays open until a run is seen to pass', () => {
    expect(close()).toMatchObject({ verdict: 'not-closable', requirements: { total: 1, satisfied: 0 } }); // nothing observed yet
    const good = fs.readFileSync(path.join(root, SCOPE[0]), 'utf8');
    edit(root, SCOPE[0], ["if (expectSha && ", "if (false && "]);
    const plain = batches(root, ['run', '--', ...FILES], prefix.env); // what a developer sees
    expect(plain.code).toBe(1);
    const shown = `${plain.out}${plain.err}`;
    expect(shown).toMatch(/FAIL/); expect(shown).toMatch(/w45SafePatchBoundary\.test\.js/);
    const failed = summaryOf(runs().at(-1)).failedIds;
    expect(failed.length).toBeGreaterThan(0); expect(failed.every((id) => String(id.id ?? id).startsWith(SUITES.regression))).toBe(true);
    expect(prove().code).not.toBe(0);
    expect(close()).toMatchObject({ verdict: 'not-closable', requirements: { satisfied: 0 } });
    fs.writeFileSync(path.join(root, SCOPE[0]), good);
    expect(close().requirements.satisfied).toBe(0); // repaired, still not observed
  }, 400_000);

  it('V5-13:340 V5-13:329 V5-13:330 V5-13:332 the five suites pass as selected; receipt, result and requested scope agree', () => {
    const before = runs();
    const p = prove(); expect(p, p.out.slice(-1500)).toMatchObject({ code: 0 });
    const [id, ...more] = runs().filter((r) => !before.includes(r)); expect(more).toEqual([]);
    green = summaryOf(id);
    // selection: exactly the requested files, each with its own cases, all accounted for
    expect(Object.keys(green.fileResults).sort()).toEqual(FILES);
    for (const [f, r] of Object.entries(green.fileResults)) { const n = (fs.readFileSync(path.join(root, f), 'utf8').match(/^\s*it(?:\.\w+)*\(/gm) ?? []).length; expect(r.count, f).toBeGreaterThanOrEqual(n); expect([r.passed, r.failed], f).toEqual([r.count, 0]); expect(n).toBeGreaterThan(0); }
    expect(green).toMatchObject({ verdict: 'PASS', exitCode: 0, counts: { failed: 0, error: 0, skipped: 0 }, unaccounted: [], unaccountedFiles: [] });
    expect(green.reported).toBe(green.inventory.tests);
    // the task record: command, owner and exact status of both runs
    const [bad, ok] = events(root, 'verify.run').map((e) => e.data);
    expect([bad.command, ok.command]).toEqual([COMMAND, COMMAND]);
    expect([bad.status, bad.observed.exitCode, ok.status, ok.observed.exitCode]).toEqual(['failed', 1, 'passed', 0]);
    for (const e of [bad, ok]) { expect(e.evidenceOwner).toBeTruthy(); expect(e.producer).toBeTruthy(); expect(e.expected[0].text).toMatch(/release suites pass/); }
    expect(close()).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } });
  }, 400_000);

  it('V5-13:335 a corrective change makes the accepted result stale; only running the suites again restores it', () => {
    const before = runs();
    fs.appendFileSync(path.join(root, SCOPE[1]), '\n// corrective change\n');
    const stale = close(); expect(stale.verdict).toBe('not-closable'); expect(JSON.stringify(stale.stale)).toContain(SCOPE[1]);
    expect(runs()).toEqual(before);
    expect(prove().code).toBe(0);
    const again = summaryOf(runs().at(-1)); expect(runs().length).toBe(before.length + 1);
    expect(again.counts).toEqual(green.counts); expect(again.batches.completed).toBe(again.batches.planned);
    expect(close().verdict).toBe('closable');
  }, 400_000);
});
