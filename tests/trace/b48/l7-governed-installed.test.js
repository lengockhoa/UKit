// @test-size large
// V5-10 what a check ran under and what a change takes away, on the installed package: this tree is packed, installed into an isolated
// prefix/HOME and driven through its own hooks, router, Playbooks and CLI; the checks are real programs. The published 5.2.83 side and
// the two update paths come from the record of the same drive (scripts/e2e/v5-governed-installed.mjs); the script plays the agent.
// Plan: 6 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { sibling } from '../../../scripts/e2e/v5-stop-journey-installed.mjs';
import { CHECKS, CORPUS, driveDrift, drivePlaybook, driveRoutes } from '../../../scripts/e2e/v5-governed-installed.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-governed-installed.json'), 'utf8')); const base = rec.versions.base;
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let work; let inst; let routes; let playbook; let drift;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-gi-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work }); inst = installSpec({ spec: path.join(work, meta.filename), work });
  routes = driveRoutes(inst); playbook = drivePlaybook(sibling(inst, 'playbook-task')); drift = driveDrift(sibling(inst, 'drift-task'));
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const routeOf = (rows) => Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, r.route]));

describe('installed governed run', () => {
  it('V5-10:359 the installed copy of this candidate, not the repository, records the task type, Playbook and policy with each check', () => {
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    for (const rel of ['.claude/ukit/runtime/mission/closure.mjs', '.claude/ukit/runtime/mission/test-selection.mjs']) expect(sha(path.join(inst.project, rel))).toBe(sha(path.join(PACKAGE_ROOT, 'template_project', rel)));
    for (const { id } of CORPUS) for (const name of Object.keys(CHECKS)) { const { route, checks } = routes[id]; const { playbook: pb, ...rest } = route; expect(checks[name].governing).toEqual(pb ? route : rest); expect(checks[name].observed).toBe(checks[name].real); }
    expect(new Set(CORPUS.map(({ id }) => routes[id].route.policy)).size).toBe(CORPUS.length);
  });

  it('V5-10:356 task type, Playbook and policy are chosen as on 5.2.83; the only changed verdict is a run in which no test executed', () => {
    expect(rec).toMatchObject({ mode: 'replay', corpus: CORPUS, checks: CHECKS }); expect(base.version).toBe('5.2.83'); expect(routeOf(routes)).toEqual(routeOf(base.routes));
    for (const { id } of CORPUS) for (const name of ['pass', 'fail', 'plain']) { const { governing, ...now } = routes[id].checks[name]; expect(governing).toBeTruthy(); expect(now).toEqual(base.routes[id].checks[name]); }
    for (const { id } of CORPUS) { expect(base.routes[id].checks.none).toEqual({ real: 0, exit: 0, status: 'passed', observed: 0 }); expect(routes[id].checks.none).toMatchObject({ real: 0, exit: 1, status: 'failed', reason: 'no-test-executed' }); }
  });

  it('V5-10:345 the reproduction the bug-fix Playbook asks for is really run: it fails before the edit, passes after it, and the hooks count exactly those runs', () => {
    expect(playbook.playbook).toBe('bug-fix'); expect(playbook.steps[0]).toMatch(/^1\. Reproduce it yourself/); expect(playbook.steps[3]).toMatch(/^4\. Verify on the same surface: the original repro now passes/);
    expect([playbook.before, playbook.after]).toEqual([1, 0]); expect(playbook.ledgerBefore.map((r) => r.success)).toEqual([false]); expect(playbook.ledgerAfter.map((r) => r.success)).toEqual([false, true]);
    expect(playbook.stopUnchecked).toContain('missing verification-evidence.'); expect(playbook.stopUnchecked).not.toMatch(/repro-before|repro-after|root-cause/); expect(playbook.stopChecked).not.toMatch(/missing|repro-after|root-cause/);
  });

  it('V5-10:310 a changed source file, setting or dependency lock reopens its own requirement and nothing else, exactly as on 5.2.83', () => {
    expect(drift).toEqual(base.drift); const open = (k) => drift[k].open;
    expect(open('proven')).toEqual([]); expect(open('source')).toEqual([['R-1', 'stale evidence (src/totals.js)']]); expect(open('settings')).toEqual([['R-2', 'stale evidence (config/app.json)']]); expect(open('dependency')).toEqual([['R-3', 'stale evidence (package-lock.json)']]);
    for (const k of ['source', 'settings', 'dependency', 'other']) { expect(drift[k].exit).toBe(1); expect(drift[`${k}-again`]).toEqual(drift.proven); }
    expect(drift.commit).toEqual(drift.proven); expect(drift.dirty).toEqual(drift.proven);
  });

  it('V5-10:056 a master, its steering and a proof stored by 5.2.83 are read and judged the same after the update', () => {
    const d = rec.earlierData; expect([d.from, d.to]).toEqual(['5.2.83', rec.versions.cand.version]);
    expect(d.after).toEqual(d.before); expect(d.before.requirements.map((r) => [r[0], r[1]])).toEqual([['R-1', 'P-1'], ['R-2', 'P-1'], ['R-3', 'P-1'], ['R-4', 'P-1'], ['R-5', 'P-2']]);
    expect(d.before.first).toEqual({ master: true, steer: false }); expect(d.before.second).toEqual({ master: false, steer: true });
    expect(d.after.close.open.map((o) => o[0])).toEqual(['R-1', 'R-3', 'R-4', 'R-5']); expect(d.drifted.open).toContainEqual(['R-2', 'stale evidence (config/app.json)']); expect(d.closed).toEqual({ exit: 0, verdict: 'closable', open: [] });
  });

  it('V5-07:298 a review made on 5.2.83 is still this task\'s review after the update: its finding and round stay, nothing is reviewed twice, a small task asks for none', () => {
    const r = rec.earlierReview; expect([r.from, r.to]).toEqual(['5.2.83', rec.versions.cand.version]); const [id] = r.first.ids;
    expect(r.first).toMatchObject({ status: 'done', verdict: 'CẦN SỬA', reviewerCalls: 1 }); expect(r.before).toMatchObject({ state: 'findings-open' }); expect(r.before.rounds).toHaveLength(1); expect(r.after).toEqual(r.before);
    expect(r.asked).toMatchObject({ status: 'counter-review-required', ids: [id], reviewerCalls: 0 }); expect(r.follow).toMatchObject({ status: 'done', verdict: 'ĐẠT', ids: [id], reviewerCalls: 1 });
    expect(r.repeat).toMatchObject({ status: 'no-material-change', reviewerCalls: 0 }); expect(r.end.state).toBe('done'); expect(r.end.rounds).toHaveLength(2); expect(r.end.rounds[0]).toEqual(r.before.rounds[0]); expect(r.end.rounds.every(([, ms]) => ms > 0)).toBe(true);
    expect(r.small).toEqual({ reviewerCalls: 0, activated: false });
  });
});
