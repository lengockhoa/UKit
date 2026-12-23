// @test-size heavy
// One release chain through shipped scripts: verify-release.mjs -> native reviewer session -> publish-guard-core.mjs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { REPO, VERSION, NAME, change, cleanup, decisionPath, git, guard, readJson, repo, review, sha, staged, tmp, verify } from './l4-release-helpers.mjs';

const expected = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l4-release-expectations.json')).guard;
const BASE = path.join(REPO, 'docs/release/evidence/v5-b48-l4-guard-baseline.json');
const got = {}; const d = {};

function matrix(opts = {}) {
  const out = {};
  const at = (name, root, inputs, o = {}) => { fs.rmSync(decisionPath(root), { force: true }); const r = guard(root, inputs, { ...opts, ...o }); out[name] = { ...r, decision: fs.existsSync(decisionPath(root)) }; };
  const root = repo(); const v = verify(root); const result = v.file;
  at('noEvidence', root, {});
  at('noReview', root, { result, receipt: path.join(path.dirname(result), 'none.json') });
  at('changesRequested', root, { result, receipt: review(root, { verdict: 'CHANGES_REQUESTED' }) });
  at('reviewOfOtherCandidate', root, { result, receipt: review(root, { candidate: 'f'.repeat(64) }) });
  at('reviewOfOtherVersion', root, { result, receipt: review(root, { version: '9.2.0' }) });
  at('reviewFromOtherProject', root, { result, receipt: review(root, { cwd: repo() }) });
  at('selfReview', root, { result, receipt: review(root, { model: 'unic-sonnet-executor' }) });
  at('mainSessionReview', root, { result, receipt: review(root, { layout: 'session' }) });
  const red = verify(root, { fail: 7 });
  at('verifierFailed', root, { result: red.file, receipt: review(root) });
  const receipt = review(root);
  at('valid', root, { result, receipt });
  const decision = out.valid.decision ? readJson(decisionPath(root)) : null;
  const before = sha(fs.readFileSync(result)) + sha(fs.readFileSync(receipt));
  const fp = candidateFingerprint(root);
  change(root);
  const kept = fs.readFileSync(decisionPath(root), 'utf8');
  const again = guard(root, { result, receipt }, opts);
  out.candidateChanged = { ...again, decision: fs.readFileSync(decisionPath(root), 'utf8') !== kept };
  return { out, root, v, red, receipt, result, decision, before, fp, kept };
}
const line = (r) => (/^\[release:publish-guard\].*$/m.exec(r.out)?.[0] ?? '').replace(/[0-9a-f]{64}|\/\S+/g, '<x>').replace(/\(\d+ official/, '(15 official').slice(0, 90); // the number of phases may grow

beforeAll(() => {
  if (process.env.L4_BASE_CORE) { // records the predecessor's own decisions; never runs in a normal test run
    const m = matrix({ core: process.env.L4_BASE_CORE });
    fs.writeFileSync(BASE, `${JSON.stringify({ predecessor: process.env.L4_BASE_REF, recordedAt: new Date().toISOString(), command: 'L4_BASE_REF=<tag> L4_BASE_CORE=<that tag>/scripts/release/publish-guard-core.mjs vitest run tests/trace/b48/l4-release-guard.test.js', verifier: { failedPhaseExit: m.red.status, passedExit: m.v.status }, outcomes: Object.fromEntries(Object.entries(m.out).map(([k, r]) => [k, { status: r.status, decision: r.decision, first: line(r) }])), decisionFields: Object.keys(m.decision) }, null, 2)}\n`);
  }
  Object.assign(d, matrix()); Object.assign(got, d.out);
  // the corrected candidate earns new proof
  d.fixed = verify(d.root); d.fixedReceipt = review(d.root);
  d.fixedRun = guard(d.root, { result: d.fixed.file, receipt: d.fixedReceipt });
  d.fixedDecision = readJson(decisionPath(d.root));
}, 300_000);
afterAll(cleanup);

describe('release guard: verifier, review and candidate proof', () => {
  it('V5-11:141 the verifier native exit, the review and the package source together establish the effect: a decision only for that candidate', () => {
    expect(d.red.run.phases.find((p) => p.nativeExitCode === 7).terminationReason).toBe('native-exit');
    expect(d.v.run.phases.map((p) => p.nativeExitCode)).toEqual(releaseSteps.map(() => 0));
    expect(d.decision).toMatchObject({ package: NAME, version: VERSION, candidate: d.fp, verified: { result: 'passed', exitCode: 0, candidate: d.fp }, review: { verdict: 'APPROVED' } });
    expect(d.decision.source.gitHead).toBe(git(d.root, 'rev-parse', 'HEAD~1'));
    expect(got.verifierFailed.decision).toBe(false);
  });
  it('V5-11:160 the guard owns the decision; verifier and reviewer only contribute their own scoped evidence', () => {
    expect(got.noReview.decision).toBe(false); // the verifier alone cannot write it
    expect(got.noEvidence.decision).toBe(false);
    expect(d.decision.guard).toBe('scripts/release/publish-guard-core.mjs');
    expect(d.decision.verified.resultSha256).toBe(sha(fs.readFileSync(d.result)));
    expect(d.decision.review.receiptSha256).toBe(sha(fs.readFileSync(d.receipt)));
    expect(d.decision.review.nativeReviewMessage).toMatchObject({ layout: 'subagent', observedModel: 'unic-opus-review' });
    expect(sha(fs.readFileSync(d.result)) + sha(fs.readFileSync(d.receipt))).toBe(d.before); // contributions untouched
  });
  it('V5-11:233 a candidate that changes between the decision and its execution is refused and the old decision stays about the old bytes', () => {
    expect(got.candidateChanged.status).toBe(1);
    expect(got.candidateChanged.out).toMatch(/candidate drift/);
    expect(JSON.parse(d.kept).candidate).toBe(d.fp);
    expect(d.fixedDecision.candidate).not.toBe(d.fp);
  });
  it('V5-11:350 review and candidate variations each change the outcome for their own reason', () => {
    const says = ['changesRequested', 'reviewOfOtherCandidate', 'verifierFailed', 'candidateChanged'].map((k) => { expect(got[k].status, k).toBe(1); return line(got[k]); });
    expect(new Set(says).size).toBe(4);
    expect(got.valid.status).toBe(0);
  });
  it('V5-11:355 the run records which official phases it selected and a narrower selection is refused before the candidate counts as verified', () => {
    expect(d.v.run.phases.map((p) => [p.label, p.command, p.args.join(' ')])).toEqual(releaseSteps.map((s) => [s.label, s.command, s.args.join(' ')]));
    expect(d.v.run.phases.every((p) => p.candidateBefore === d.v.run.candidate && p.candidateAfter === d.v.run.candidate)).toBe(true);
    const root = repo(); const v = verify(root);
    const narrow = path.join(tmp('narrow'), 'result.json');
    fs.writeFileSync(narrow, JSON.stringify({ ...v.run, phases: v.run.phases.slice(0, -1), expectedPhases: v.run.phases.length - 1 }));
    const r = guard(root, { result: narrow, receipt: review(root) });
    expect(r.status).toBe(1);
    expect(r.out).toContain(`phase evidence incomplete: ${releaseSteps.length - 1} recorded, ${releaseSteps.length} official phases`);
    expect(guard(root, { result: v.file, receipt: review(root) }).status).toBe(0);
  });
  it('V5-11:357 a candidate that cannot pass keeps its actual error, what never ran, what it is waiting for and how it recovered', () => {
    expect(d.red.status).toBe(7);
    expect(d.red.run).toMatchObject({ result: 'failed', gate: { decision: 'refuse' } });
    expect(d.red.run.failedPhases).toEqual(['Dead-code check (no orphan src modules)']);
    expect(d.red.run.phases.length + d.red.run.skippedPhases.length + (d.red.run.discardedPhases?.length ?? 0)).toBe(releaseSteps.length);
    expect(d.red.out).toContain('orphan module src/a.js');
    expect(got.noReview.out).toMatch(/independent review evidence is mandatory/); // the waiting state names what is missing
    expect(d.fixedRun.status).toBe(0);
  });
  it('V5-11:358 accepted verifier and review proof is refused after a corrective change until both are redone', () => {
    expect(got.valid.status).toBe(0);
    expect(got.candidateChanged.status).toBe(1);
    const newRunOldReview = guard(d.root, { result: d.fixed.file, receipt: d.receipt });
    expect(newRunOldReview.status).toBe(1);
    expect(newRunOldReview.out).toMatch(/receipt fingerprint drift/);
    const oldRunNewReview = guard(d.root, { result: d.result, receipt: d.fixedReceipt });
    expect(oldRunNewReview.out).toMatch(/candidate drift/);
    expect(d.fixedRun.status).toBe(0);
    expect(d.fixedDecision.verified.resultSha256).toBe(sha(fs.readFileSync(d.fixed.file)));
  });
});

describe('release guard: publication authority', () => {
  it('V5-11:368 every guard outcome equals the expectation committed before the first drive', () => {
    expect(Object.keys(got).sort()).toEqual(Object.keys(expected).sort());
    for (const [k, e] of Object.entries(expected)) { expect({ k, status: got[k].status, decision: got[k].decision }).toEqual({ k, status: e.status, decision: e.decision }); expect(got[k].out, k).toContain(e.says); }
  });
  it('V5-11:158 a review that arrives later reuses the unchanged verification with its candidate; its provenance is kept, not remade', () => {
    const root = repo(); const v = verify(root); const digest = sha(fs.readFileSync(v.file, 'utf8')); const run = readJson(v.file); const seen = [];
    for (const verdict of ['CHANGES_REQUESTED', 'APPROVED']) seen.push(guard(root, { result: v.file, receipt: review(root, { verdict }) }).status);
    expect(seen).toEqual([1, 0]); const rec = readJson(decisionPath(root)); expect(rec.verified).toMatchObject({ resultSha256: digest, candidate: run.candidate, finishedAt: run.finishedAt }); expect(sha(fs.readFileSync(v.file, 'utf8'))).toBe(digest);
    change(root); expect(guard(root, { result: v.file, receipt: review(root) }).status).toBe(1); // changed evidence is not reused
  });
  it('V5-11:360 after a change the old result is refused and only a new verification of the integrated candidate is accepted', () => {
    const root = repo(); const a = verify(root); const ra = review(root); expect(guard(root, { result: a.file, receipt: ra }).status).toBe(0); const before = readJson(decisionPath(root)).candidate;
    change(root); fs.rmSync(decisionPath(root)); expect(guard(root, { result: a.file, receipt: ra }).status).toBe(1); const rb = review(root); expect(guard(root, { result: a.file, receipt: rb }).status).toBe(1); expect(fs.existsSync(decisionPath(root))).toBe(false);
    const b = verify(root); expect(guard(root, { result: b.file, receipt: ra }).status).toBe(1); expect(guard(root, { result: b.file, receipt: rb }).status).toBe(0); const now = readJson(decisionPath(root)); expect(now.candidate).not.toBe(before); expect(now.candidate).toBe(candidateFingerprint(root)); expect(now.verified.candidate).toBe(now.candidate);
  });
  it('V5-11:366 a verified candidate waiting for its review stays readable and its proof is reused once the review arrives', () => {
    const root = repo(); const v = verify(root); const bytes = fs.readFileSync(v.file, 'utf8'); const src = fs.readFileSync(path.join(root, 'src/a.js'), 'utf8');
    expect(guard(root, { result: v.file, receipt: path.join(root, '../none.json') }).status).toBe(1);
    expect(fs.readFileSync(v.file, 'utf8')).toBe(bytes);
    expect(fs.readFileSync(path.join(root, 'src/a.js'), 'utf8')).toBe(src);
    const pack = JSON.parse(spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--cache', tmp('cache')], { cwd: root, encoding: 'utf8' }).stdout)[0];
    expect(pack).toMatchObject({ name: NAME, version: VERSION });
    expect(guard(root, { result: v.file, receipt: review(root) }).status).toBe(0);
    expect(readJson(decisionPath(root)).verified.resultSha256).toBe(sha(bytes)); // same run, not a rerun
  });
  it('V5-11:369 preserved release behaviour: the evidence-variable form and a dry run of a valid candidate still pass, with the dry run named as one', () => {
    const inputs = { result: d.fixed.file, receipt: d.fixedReceipt };
    expect(guard(d.root, inputs, { viaEnv: true }).status).toBe(0);
    expect(readJson(decisionPath(d.root))).toMatchObject({ dryRun: false, effect: 'npm publish', channel: 'latest' });
    expect(guard(d.root, inputs, { args: ['--dry-run'] }).status).toBe(0);
    expect(readJson(decisionPath(d.root))).toMatchObject({ dryRun: true, effect: 'npm publish --dry-run', observation: 'dry-run' });
  });
  it('V5-11:370 authority is limited to this project, an independent reviewer and this version; the valid scope is accepted', () => {
    for (const k of ['reviewFromOtherProject', 'selfReview', 'mainSessionReview', 'reviewOfOtherVersion']) { expect(got[k].status, k).toBe(1); expect(got[k].decision, k).toBe(false); expect(got[k].out).toContain(expected[k].says); }
    expect(got.valid.status).toBe(0);
  });
  it('V5-11:373 the decision follows the candidate version, the authority and the evidence it is given', () => {
    const at = (channel) => { expect(guard(d.root, { result: d.fixed.file, receipt: d.fixedReceipt }, { env: { npm_config_tag: channel } }).status).toBe(0); return readJson(decisionPath(d.root)); };
    expect([at('next').channel, at('latest').channel]).toEqual(['next', 'latest']);
    expect([got.reviewOfOtherVersion, got.changesRequested, got.verifierFailed].map((r) => r.status)).toEqual([1, 1, 1]);
  });
  it('V5-11:374 an installed copy has no publication to authorize: it says so with the condition and records no decision', () => {
    const files = JSON.parse(spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--cache', tmp('cache')], { cwd: REPO, encoding: 'utf8', maxBuffer: 64e6 }).stdout)[0].files.map((f) => f.path);
    expect(files).toContain('scripts/release/publish-guard.mjs');
    expect(files).not.toContain('scripts/release/publish-guard-core.mjs'); // the condition that makes it inapplicable
    const copy = tmp('installed'); fs.copyFileSync(path.join(REPO, 'scripts/release/publish-guard.mjs'), path.join(copy, 'publish-guard.mjs'));
    const r = spawnSync(process.execPath, [path.join(copy, 'publish-guard.mjs')], { cwd: copy, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/maintainer-only and is not part of the installed/);
    expect(r.stderr).toMatch(/only supported from the UKit development repository/);
    expect(fs.existsSync(path.join(copy, '.ukit'))).toBe(false);
  }, 120_000);
  it('V5-11:378 allowed, refused, stale and out-of-scope cases were all really selected, and only the allowed one produced a decision', () => {
    const groups = { allowed: ['valid'], refused: ['changesRequested', 'verifierFailed'], stale: ['candidateChanged', 'reviewOfOtherCandidate'], outOfScope: ['reviewFromOtherProject', 'reviewOfOtherVersion'] };
    for (const [g, ks] of Object.entries(groups)) for (const k of ks) expect({ k, status: got[k].status, decision: got[k].decision }).toEqual({ k, status: g === 'allowed' ? 0 : 1, decision: g === 'allowed' });
  });
  it('V5-11:380 a candidate that cannot be authorized reports the refusal or the exact missing input, never a silent stop', () => {
    expect(got.noEvidence.status).toBe(2);
    expect(got.noEvidence.out).toMatch(/UKIT_RELEASE_VERIFY_RESULT=.*UKIT_RELEASE_REVIEW_RECEIPT=/);
    expect(got.changesRequested.out).toMatch(/found: 'CHANGES_REQUESTED'/);
    expect(got.candidateChanged.out).toMatch(/Re-run 'yarn release:verify'/); // the recovery step
    expect(d.fixedRun.out).toMatch(/PASS/);
  });
  it('V5-11:388 the guard names a public-registry publish live, a loopback one a replay and a dry run neither', () => {
    const obs = (registry, args = []) => { expect(guard(d.root, { result: d.fixed.file, receipt: d.fixedReceipt }, { env: { npm_config_registry: registry }, args }).status).toBe(0); const x = readJson(decisionPath(d.root)); expect(x.registry).toBe(registry || null); return x.observation; };
    expect(obs('https://registry.npmjs.org/')).toBe('live');
    expect(obs('http://127.0.0.1:4873/')).toBe('replay');
    expect(obs('https://registry.npmjs.org/', ['--dry-run'])).toBe('dry-run');
    expect(obs('https://registry.npmjs.org.example.invalid/')).toBe('other-registry');
    const s = staged(); expect(s.run().status).toBe(0); // the staged release marks its receipts the same way
    expect(Object.values(s.ledger().steps).map((x) => x.observation)).toEqual(['replay', 'replay', 'replay', 'replay']);
    expect(s.run().out).toMatch(/phát lại có kiểm soát trên registry cục bộ/);
  });
});

describe('release guard: compared with the predecessor release', () => {
  const base = () => readJson(BASE);
  it('V5-11:356 verifier exits, review binding and source provenance match the recorded v5.2.83 behaviour', () => {
    const b = base(); expect(b.predecessor).toBe('v5.2.83');
    expect({ failedPhaseExit: d.red.status, passedExit: d.v.status }).toEqual(b.verifier);
    for (const k of ['valid', 'changesRequested', 'verifierFailed', 'candidateChanged']) expect({ status: got[k].status, first: line(got[k]) }, k).toEqual({ status: b.outcomes[k].status, first: b.outcomes[k].first });
    for (const f of b.decisionFields) expect(d.decision).toHaveProperty(f); // nothing the predecessor recorded was lost
  });
  it('V5-11:379 every authority decision equals the predecessor on identical fixtures', () => {
    expect(Object.fromEntries(Object.entries(got).map(([k, r]) => [k, { status: r.status, decision: r.decision, first: line(r) }]))).toEqual(base().outcomes);
  });
});
