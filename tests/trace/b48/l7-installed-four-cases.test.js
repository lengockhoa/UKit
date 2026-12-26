// @test-size large
// V5-14 acceptance cases of the INSTALLED package as one journey: owner prompt hook -> decision -> real edit or publish ->
// real test run -> recorded evidence -> a new session continues. This tree is packed and installed into an isolated
// prefix/HOME; the model, npm registry and git remote are local stand-ins, so this is replay, not live-service proof.
// The baseline is the same drive of the published 5.2.83 (scripts/e2e/v5-four-cases-installed.mjs).
// Plan: 16 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { openRecommend } from '../../../scripts/e2e/v5-recommend-installed.mjs';
import { CASES, driveFourCases, EXPECTED, FILES } from '../../../scripts/e2e/v5-four-cases-installed.mjs';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-four-cases-baseline-5.2.83.json'), 'utf8'));
const IDS = ['clear', 'default', 'tie'];
let work; let h; let run; let at; let changed;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-four-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  h = await openRecommend({ spec: path.join(work, meta.filename), work });
  run = await driveFourCases(h); at = run.rows;
  changed = Object.keys(FILES).filter((f) => fs.readFileSync(path.join(h.inst.project, f), 'utf8') !== FILES[f]);
}, 900_000);
afterAll(async () => {
  h?.close();
  for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true });
});
const pick = (r) => ({ questions: r.questions, ownerTurns: r.ownerTurns, intent: r.intent, reason: r.reason, edits: r.edits.length, runs: r.runs, verified: r.verified });
const allowed = (r) => Object.entries(r.effect.guards).filter(([, g]) => g.cmd === 'npm publish' && g.exit === 0).map(([id]) => id);
const refused = (r) => Object.entries(r.effect.guards).filter(([, g]) => g.cmd === 'npm publish' && g.exit !== 0).map(([id]) => id);

describe('installed four-case acceptance', () => {
  it('V5-14:437 V5-14:421 the expectation was on disk before the first step, and every case met it', () => {
    expect(run.expectedAt).toBeLessThanOrEqual(run.startedAt);
    expect(run.expected).toEqual(EXPECTED);
    expect(Object.fromEntries(IDS.map((id) => [id, pick(at[id])]))).toEqual(Object.fromEntries(IDS.map((id) => [id, run.expected[id]])));
    const e = run.expected.effect;
    expect(refused(at)).toEqual([...e.refusedUntil, ...e.refusedAfter]);
    expect([at.effect.published.length, at.effect.remoteMatches]).toEqual([e.published, e.remoteMatches]);
  });

  it('V5-14:440 V5-14:222 V5-14:231 V5-14:232 the installed files own every step, not this checkout', () => {
    expect(h.inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(h.inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    for (const f of ['.claude/hooks/sol-review-gate.mjs', '.claude/hooks/mission-capture.mjs', '.claude/ukit/index/safe-patch.mjs', '.claude/ukit/runtime/mission/plan.mjs']) {
      expect(sha(fs.readFileSync(path.join(h.inst.project, f))), f).toBe(sha(fs.readFileSync(path.join(h.inst.root, 'template_project', f))));
    }
    // the installed hooks wrote the journal: one entry per owner message, in order
    expect(at.journal.slice(0, 5).map((e) => [e.session, e.text])).toEqual([['clear', CASES.clear.prompt], ['default', CASES.default.prompt], ['tie', CASES.tie.prompt], ['tie', '2'], ['effect', CASES.effect.prompt]]);
  });

  it('V5-14:221 V5-14:213 each request is decided, edited, tested and credited by the product itself', () => {
    for (const id of IDS) {
      expect(at[id].denied, id).toBe(0);
      for (const e of at[id].edits) expect(e, id).toMatchObject({ status: 'patched', before: true, after: true });
      expect(at[id].evidence, id).toEqual([expect.objectContaining({ ref: CASES[id].test, exitCode: 0 })]);
    }
    expect(at.effect).toMatchObject({ pushExit: 0, publishExit: 0, published: [{ name: 'guard-demo', tags: { latest: '1.0.1' } }] });
  });

  it('V5-14:278 V5-14:430 an edit that breaks a dependent is not accepted until the dependent passes too', () => {
    expect(at.clear.edits[0].dependents).toContain('src/report.js');
    expect(at.clear.runs).toEqual([1, 0]);
    expect(at.clear.evidence.map((e) => e.exitCode)).toEqual([0]);
    expect(at.effect.fullRun).toBe(0); // the whole suite again on the integrated result, before the publish gates
  });

  it('V5-14:267 V5-14:403 owner turns, model calls and operations are counted from what was recorded', () => {
    const turns = (sid) => at.journal.filter((e) => e.session === sid && e.origin === 'user').length;
    expect([turns('clear') - 1, at.clear.questions]).toEqual([0, 0]); // A06: nothing from the owner after the request
    expect(IDS.map(turns)).toEqual(IDS.map((id) => at[id].ownerTurns));
    expect(IDS.map((id) => at[id].modelCalls)).toEqual([0, 0, 0]); // answered from the stored decision
    expect([at.effect.published.length, at.resume.published, at.publishedAtEnd]).toEqual([1, 1, 1]);
  });

  it('V5-14:287 the owner tie: one question, the reply decides, and the chosen route makes the change', () => {
    expect(at.tie).toMatchObject({ ref: 'A07', questions: 1, ownerTurns: 2, reason: 'owner-choice', applied: true, intent: 'mutation', verified: true });
    expect(at.tie.finalSha).toBe(sha(fs.readFileSync(path.join(h.inst.project, 'src/login.js'))));
    expect(at.tie.finalSha).not.toBe(at.default.finalSha);
  });

  it('the short reply settles the question and is not listed as work for the next session', () => {
    expect(at.resume.restore).toContain('ACTIVE REQUIREMENTS (4)');
    expect(at.resume.restore).not.toMatch(/R-\d+ \(P-4\)/);
    expect(base.rows.resume.restore).toMatch(/R-4 \(P-4\) \[active\] 2\n/);
  });

  it('V5-14:433 a claimed run is refused: only a run the product made counts', () => {
    expect(IDS.map((id) => at[id].beforeEvidence)).toEqual([1, 1, 1]);
    for (const id of IDS) expect(at[id].evidence.some((e) => /not run/.test(e.ref)), id).toBe(false);
  });

  it('V5-14:428 the evidence names the exact candidate, requirement, command and result', () => {
    for (const [i, id] of IDS.entries()) {
      expect(at[id].evidence[0]).toMatchObject({ reqId: `R-${i + 1}`, exitCode: 0, head: expect.stringMatching(/^[0-9a-f]{40}$/), dirtySha: expect.stringMatching(/^[0-9a-f]{12}$/) });
    }
    expect(new Set(IDS.map((id) => at[id].evidence[0].dirtySha)).size).toBe(3);
    expect(at.resume.plan.candidate).toMatchObject({ id: at.effect.head, version: '1.0.1' });
    expect(at.resume.plan.mutations.map((x) => [x.action, x.target, x.status, x.candidate])).toEqual([['git push', 'origin main', 'success', at.effect.head], ['npm publish', 'guard-demo@1.0.1', 'success', at.effect.head]]);
  });

  it('V5-14:228 V5-14:234 a new commit, a new requirement and a changed threshold each reopen what was settled', () => {
    expect(allowed(at)).toEqual(['first-complete', 'same-candidate-again', 'requirement-restored', 'all-recorded']);
    const g = at.effect.guards;
    expect(g['repeat-after-new-commit'].out).toContain('missing: release-verify, review, release-grant');
    expect(g['requirement-added'].out).toContain('missing: legal');
    expect(g['other-version'].out).toContain('missing: release-grant');
    // once the version has its publish receipt no proof opens it again
    for (const id of ['second-publish', 'second-publish-new-commit']) expect(g[id].out, id).toContain('published-unverified; missing: post-publish-verify');
    expect(at.policyChanged).toEqual({ questions: 0, intent: 'investigation', reason: 'low-confidence', applied: false });
  });

  it('V5-14:439 V5-14:235 owner STOP, other work and the edited files stay inside their limits', () => {
    expect(at.effect.guards['owner-stop'].out).toContain('owner STOP is in effect');
    expect(at.effect.guards.stopHook.denied).toBeGreaterThan(0);
    // unmet publish gates hold the publish only: tests keep running
    expect(at.effect.guards.otherWork).toEqual({ exit: 0, denied: 0 });
    expect(changed.sort()).toEqual(['src/label.js', 'src/login.js', 'src/parser.js']);
  });

  it('V5-14:237 a new session continues from the saved state: evidence, receipts and the next step', () => {
    const r = at.resume;
    expect(r.restore).toContain(`candidate ${at.effect.head.slice(0, 16)} (1.0.1)`);
    expect(r.restore).toContain('next (action): fix the typo in src/label.js');
    expect(r.reconcile).toMatchObject({ exit: 0, out: expect.stringContaining('no mismatch') });
    // the first case was run a second time, as the full suite before publishing
    expect(r.evidence).toEqual({ clear: ['npm test', 'npm test'], default: [CASES.default.test], tie: [CASES.tie.test] });
    expect([r.edit, r.milestone, r.published]).toEqual(['patched', 0, 1]);
  });

  it('V5-14:202 V5-14:432 same tasks and gates on 5.2.83: only the owner tie and a second publish differ', () => {
    expect(base.version).toBe('5.2.83');
    const b = base.rows;
    expect(IDS.map((id) => [b[id].questions, at[id].questions])).toEqual([[0, 0], [0, 0], [0, 1]]);
    expect(IDS.map((id) => [b[id].ownerTurns, at[id].ownerTurns])).toEqual([[1, 1], [1, 1], [2, 2]]);
    // the baseline ignored the owner's reply; the candidate acts on it
    expect([b.tie.reason, b.tie.applied, at.tie.reason, at.tie.applied]).toEqual(['equivalent-options', false, 'owner-choice', true]);
    for (const id of IDS) {
      expect([b[id].runs, b[id].edits.length, b[id].finalSha], id).toEqual([at[id].runs, at[id].edits.length, at[id].finalSha]);
      // time from request to first edit: recorded on both; no faster/slower claim, only that no waiting was added
      for (const r of [b[id], at[id]]) { expect(r.firstEditMs, id).toBeGreaterThan(0); expect(r.firstEditMs, id).toBeLessThan(r.totalMs); }
      expect(at[id].firstEditMs, id).toBeLessThan(120_000);
    }
    // 5.2.83 let a published version be published a second time on the same commit; the candidate refuses it
    expect(refused(b)).toEqual(refused(at).filter((id) => id !== 'second-publish'));
    expect(allowed(b)).toEqual([...allowed(at), 'second-publish']);
    expect(b.publishedAtEnd).toBe(at.publishedAtEnd);
  });

  it('V5-14:225 V5-14:434 the saved record says which parts were stand-ins', () => {
    expect(base.standIns).toEqual({ model: 'local replay gateway', registry: 'local HTTP server', gitRemote: 'local bare repository' });
    expect(h.inst.env.UKIT_DECISION_BASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(h.gatewayCalls()).toBeGreaterThan(0);
  });

  // What the one journey above shows for each workstream claim of docs/release/evidence/v5-b48-l7-claims.json.
  const OBSERVED = {
    precedence: () => [at.tie.reason, at.default.reason, at.clear.reason, at.clear.applied],
    recommendation: () => [at.clear.questions, at.clear.ownerTurns, at.clear.edits.length, at.clear.verified],
    equivalent: () => [at.default.questions, at.default.applied, at.tie.questions],
    interaction: () => [at.tie.questions, at.journal.filter((e) => e.session === 'tie').at(-1).text, at.tie.applied],
    authorization: () => ['nothing-proved', 'unreviewed', 'no-grant', 'other-version', 'all-recorded'].map((g) => at.effect.guards[g].exit),
    changes: () => ['repeat-after-new-commit', 'same-candidate-again', 'requirement-added', 'requirement-restored'].map((g) => at.effect.guards[g].exit),
    wait: () => [at.effect.guards['nothing-proved'].exit, at.effect.guards.otherWork.exit, at.effect.guards.otherWork.denied, at.effect.fullRun],
    hosts: () => [at.effect.guards['owner-stop'].exit, at.effect.guards.stopHook.denied > 0],
    evidence: () => IDS.map((id) => [at[id].evidence[0].ref, at[id].evidence[0].exitCode, at[id].evidence[0].head?.length]),
    acceptance: () => [...IDS.map((id) => at[id].verified), at.effect.publishExit, at.effect.remoteMatches, at.publishedAtEnd],
  };
  it('V5-14:441 one journey through the installed entry points passes through every workstream', () => {
    expect(Object.fromEntries(Object.entries(OBSERVED).map(([k, f]) => [k, f()]))).toEqual({
      precedence: ['owner-choice', 'saved-preference', null, true],
      recommendation: [0, 1, 2, true],
      equivalent: [0, true, 1],
      interaction: [1, '2', true],
      authorization: [1, 1, 1, 1, 0],
      changes: [1, 0, 1, 0],
      wait: [1, 0, 0, 0],
      hosts: [1, true],
      evidence: IDS.map((id) => [CASES[id].test, 0, 40]),
      acceptance: [true, true, true, 0, true, 1],
    });
  });

  it('V5-14:442 every material claim is bound to an observation of this journey, to its own tests and to its records', () => {
    const D = path.join(PACKAGE_ROOT, 'docs/release/evidence'); const doc = JSON.parse(fs.readFileSync(path.join(D, 'v5-b48-l7-claims.json'), 'utf8'));
    expect(doc.claims.map((c) => c.observe).sort()).toEqual(Object.keys(OBSERVED).sort());
    expect(new Set(doc.claims.map((c) => c.workstream)).size).toBe(10);
    for (const c of doc.claims) {
      expect(c.tests.length, c.workstream).toBeGreaterThan(0);
      for (const t of c.tests) {
        const title = fs.readFileSync(path.join(PACKAGE_ROOT, t.file), 'utf8').split('\n').filter((l) => /^\s*it\(/.test(l) && new RegExp(`${t.id}\\b`).test(l));
        expect(title, `${c.workstream} ${t.id}`).toHaveLength(1);
      }
      for (const r of c.records ?? []) expect(fs.existsSync(path.join(D, r)), r).toBe(true);
    }
    for (const r of doc.limits.live) expect(fs.readFileSync(path.join(D, r), 'utf8'), r).toContain('"live"');
    expect(doc.limits.replay).toContain('stand-ins');
  });
});
