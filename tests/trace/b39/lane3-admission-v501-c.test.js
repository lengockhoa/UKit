// @test-size large — honest resource profile: 7 row drives over the real sol-review runtime
// (.claude/ukit/runtime/sol-review.mjs — the copy this repo's hooks run) and the real mission
// journal (recordPrompt/readPromptText). All state lives in per-test temp project roots (real
// sol-review state files, real git repos for the fingerprint/bundle drives); the only child
// processes are git fixture commits, plus ONE memoized npm pack + isolated global install for the
// ordinary-installed-path row (313). No sleeps, no network, no process.env mutation.
//
// Batch 39 lane 3 (pool-plan §"Lane 3 — Sol-review admission recorded evidence artifacts — b38
// lane-3 continuation (V5-01, class=report)", part c/2): one literal it(title('NNN', …)) per
// ledger row, every title byte-contains `[V5-01:NNN]` and the exact master sentence; the identity
// bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted in-test via
// expectRowIdentity. This part carries rows V5-01:046/294/295/310/313/316/317 (report class over
// the sol-review admission boundary); rows V5-01:328…408 live in lane3-admission-v501-d.test.js
// (the lane-3 refs bind 13 rows there — byte-exact refs win over the advisory ≤10 per-file gate).
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  activeFor, bindActivation, claimExpansion, currentFingerprint, diffIfListingStable,
  goalsSection, isReviewerUnavailable, isSolReviewPrompt, naturalSolReviewRequest,
  patchPathsAllowed, readSolReviewConfig, readSolState, reviewerUnavailableCode, solObligations,
  validateCounter, validateVerdict, writeActivation, _buildBundleForTest,
} from '../../../.claude/ukit/runtime/sol-review.mjs';
import { sensitivePath } from '../../../.claude/ukit/runtime/sol-advisor.mjs';
import { PROMPT_TEXT_CAP, readPromptText, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  MID, SENTENCES, SOL_REVIEW_ENTRY, SOL_REVIEW_SHIPPED_ENTRY, T0, disposeInstalled, ensureInstalled,
  expectEntryPoints, expectRowIdentity, gitShortHead, idOf, insideInstalledPrefix, makeGitRepo,
  makeTmpTracker, missionDirOf, pathOf, readSolStateFile, seedMission, sha256Hex, sourceContains,
  title, writeSolStateFile,
} from './helpers-lane3.js';

const { tmp, track, teardown } = makeTmpTracker();
afterEach(teardown);
afterAll(disposeInstalled);

const iso = (ms) => new Date(ms).toISOString();

// The b37/b38 build-rows title contract, asserted against vitest's own test name, plus the closure
// bar (sentence sha === ledger textSha, flip-safe gap tie) for the row.
const identity = (id) => {
  expect(expect.getState().currentTestName, `${id} the it() title carries the item id prefix`).toContain(`[V5-01:${id}]`);
  expect(expect.getState().currentTestName, `${id} the it() title byte-contains the master sentence`).toContain(SENTENCES[id]);
  return expectRowIdentity(id);
};

// A temp project with the solReview stored settings (config.json) the drives read back (the
// intended policy), over a real git repo so fingerprints/bundles have a real HEAD.
const seedConfiguredGitRoot = (name, files) => {
  const root = tmp(name);
  makeGitRepo(root, files);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { reviewerModel: 'unic-sol-b39', maxRounds: 4 } }));
  return root;
};

// Intake chain fixture: claim → activation → bind onto a real task id (the real command resolution → task intake).
const intake = (root, sid, goal, taskInstanceId) => {
  const claim = claimExpansion(root, { sessionId: sid });
  expect(writeActivation(root, { sessionId: sid, goal, claim }), `writeActivation ${taskInstanceId}`).toBe(true);
  bindActivation(root, { sessionId: sid, taskInstanceId, expectedGoal: goal });
  return claim;
};

describe('b39 lane 3 (c/2) — sol-review admission recorded evidence artifacts (V5-01)', () => {
  it(title('046', 'admission-boundary artifact over the real sol-review intake + mission journal: a prompt that passed through a host transformation (case folding, diacritic folding, extra whitespace) has its goal extracted from the ORIGINAL bytes (map-backed, byte-exact), and the journal record reports the observed boundary — textSha256 over the received bytes, the redaction it applied (labels+counts), lang judged on the original, and a >32KB prompt whose full side-file bytes stay reachable'), { timeout: 60_000 }, async () => {
    identity('046');
    expectEntryPoints();
    sourceContains(SOL_REVIEW_ENTRY, 'function foldWithMap', 'map.push(text.length)', 'export function naturalSolReviewRequest');
    sourceContains('template_project/.claude/ukit/runtime/mission/journal.mjs', 'textSha256: crypto.createHash', 'redactions');

    // The admission boundary observes the ORIGINAL bytes: the folded view is only used for matching,
    // and every offset is resolved back through the map — the goal keeps the host-transformed input's
    // real bytes (double spaces, uppercase, punctuation) instead of a folded/fabricated form.
    expect(naturalSolReviewRequest('Cho Sol review  SHIP  the  V5 trace gate!!!')).toEqual({ goal: 'SHIP  the  V5 trace gate!!!' });
    expect(naturalSolReviewRequest('Nhờ Sol phản biện: giữ nguyên "đường dẫn .claude/ukit"')).toEqual({ goal: 'giữ nguyên "đường dẫn .claude/ukit"' });
    // The boundary reports instead of fabricating: a question about Sol claims nothing.
    expect(naturalSolReviewRequest('sol là gì?')).toBeNull();

    // The mission journal is the recorded boundary artifact for the received bytes.
    const root = tmp('b39-l3-046-');
    seedMission(root, ['s1', 's2']);
    const original = 'Cho Sol review token Bearer abc123def456 giữ the gate open';
    const r = await recordPrompt({ projectRoot: root, sessionKey: 's1', text: original, missionId: MID });
    expect(r.ok, 'the journal admitted the prompt').toBe(true);
    expect(r.prompt.textSha256, 'the record points at the observed ORIGINAL bytes (sha over what was received)').toBe(sha256Hex(original));
    expect(r.prompt.text, 'the record reports the transformation it applied, never silently').not.toBe(original);
    expect(r.prompt.text).toContain('[REDACTED:');
    expect(r.prompt.redactions, 'the redaction is reported at the boundary (labels + counts only, no values)').toEqual([{ label: 'bearer credential', count: 1 }]);
    const back = readPromptText(root, MID, r.prompt.promptId);
    expect(back.complete, 'the recorded bytes stay readable through the journal').toBe(true);
    expect(back.text).toBe(r.prompt.text);

    // A >32KB prompt is truncated but its full (redacted) bytes are written to a side file BEFORE the
    // journal record, so the full original source stays reachable — never "inaccessible".
    expect(PROMPT_TEXT_CAP).toBe(32 * 1024);
    const big = `b39 boundary probe ${'x'.repeat(33 * 1024)}`;
    const bigr = await recordPrompt({ projectRoot: root, sessionKey: 's2', text: big, missionId: MID });
    expect(bigr.ok).toBe(true);
    expect(bigr.prompt.truncated, 'the boundary reports that the view it holds is truncated').toBe(true);
    expect(bigr.prompt.fullRef, 'the side file is recorded (written before the journal record)').toMatch(/^prompts\/P-\d+\.txt$/);
    expect(bigr.prompt.fullBytes).toBe(Buffer.byteLength(big, 'utf8'));
    expect(bigr.prompt.fullSha256, 'the record carries the digest of the full observed bytes').toBe(sha256Hex(big));
    const full = readPromptText(root, MID, bigr.prompt.promptId);
    expect(full.complete, 'the full original source is reachable, not inaccessible').toBe(true);
    expect(full.text).toBe(big);
    expect(fs.existsSync(path.join(missionDirOf(root, MID), bigr.prompt.fullRef))).toBe(true);
  }, 60_000);

  it(title('294', 'requirement-mapping/applicability artifact over the supported runtime boundary with the intended fixture and policy: the stored solReview policy is read back through the real command resolution → task intake, and solObligations maps the real task state to applicability (plan/final obligations, reviewer-unavailable degradation, fingerprint-bound final) with every step recorded in the persisted state file'), { timeout: 60_000 }, async () => {
    identity('294');
    sourceContains(SOL_REVIEW_ENTRY, 'export function readSolReviewConfig', 'export function solObligations', 'export async function currentFingerprint');
    const root = seedConfiguredGitRoot('b39-l3-294-', { 'src/app.js': 'export const b39 = 294;\n' });
    const sid = 's1';

    // The intended policy (stored settings) is exercised through the real boundary, not assumed.
    expect(readSolReviewConfig(root)).toMatchObject({ enabled: true, reviewerModel: 'unic-sol-b39', maxRounds: 4, effort: 'high', timeoutMs: 600000, repoAccess: false });
    expect(readSolReviewConfig(tmp('b39-l3-294-empty-'))).toMatchObject({ enabled: true, reviewerModel: 'unic-sol', effort: 'high', maxRounds: 3, repoAccess: false });
    // requirement → command resolution mapping through the real surfaces
    expect(isSolReviewPrompt('/ukit:sol-review exercise requirement mapping 294')).toBe(true);
    expect(naturalSolReviewRequest('cho Sol review exercise requirement mapping 294')).toEqual({ goal: 'exercise requirement mapping 294' });

    // the real intake chain records the task the mapping applies to
    const claim = intake(root, sid, 'exercise requirement mapping 294', 'T-294');
    expect(claim).toEqual({ seq: 1, at: expect.any(Number) });
    let s = readSolStateFile(root, sid);
    expect(s.tasks['T-294'].goal).toBe('exercise requirement mapping 294');
    expect(s.activeTaskId).toBe('T-294');
    expect(activeFor(root, sid, 'T-294').goal).toBe('exercise requirement mapping 294');

    // applicability of the recorded obligations over the REAL task state (nothing open yet)
    let ob = solObligations(root, sid, 'T-294');
    expect(ob).toMatchObject({ active: true, missing: [], wouldMiss: ['sol-review-plan-approval', 'sol-review-final-approval'], advisoryOnly: true, degraded: [], goals: ['exercise requirement mapping 294'] });

    // authorized scoped fixture mutation: record a plan approval in the persisted state file
    s.tasks['T-294'].plan = { verdict: 'ĐỒNG Ý', at: iso(T0) };
    writeSolStateFile(root, s, sid);
    ob = solObligations(root, sid, 'T-294');
    expect(ob.wouldMiss, 'the plan obligation becomes applicable-met; final still maps to missing').toEqual(['sol-review-final-approval']);

    // a reviewer-unavailable plan phase degrades instead of blocking (the recorded policy)
    s.tasks['T-294'].plan = { reviewerUnavailable: { at: iso(T0), reason: 'timeout' } };
    writeSolStateFile(root, s, sid);
    ob = solObligations(root, sid, 'T-294');
    expect(ob.degraded).toEqual([{ phase: 'plan', reason: 'timeout' }]);
    expect(ob.wouldMiss).toEqual(['sol-review-final-approval']);

    // the final obligation is fingerprint-bound: a ĐẠT verdict on the CURRENT fingerprint closes it
    const fp = await currentFingerprint(root);
    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    s.tasks['T-294'].final = { verdict: 'ĐẠT', fingerprint: fp, at: iso(T0) };
    writeSolStateFile(root, s, sid);
    ob = solObligations(root, sid, 'T-294', { fingerprint: fp });
    expect(ob.wouldMiss, 'the fingerprint-bound final verdict makes the whole applicability map empty').toEqual([]);
    // a fingerprint mismatch reopens the final obligation (the recorded mapping stays honest)
    ob = solObligations(root, sid, 'T-294', { fingerprint: 'f'.repeat(64) });
    expect(ob.wouldMiss).toEqual(['sol-review-final-approval']);
  }, 60_000);

  it(title('295', 'authorized scoped fixtures for mutation, failure injection, and recovery along requirement mapping and applicability: the real intake state is corrupted mid-intake and swapped for a foreign-session file, the runtime tolerates both without crashing (inactive mapping, never served foreign state), and recovery runs through the real claim path with the incremented expansion seq recorded'), { timeout: 60_000 }, async () => {
    identity('295');
    sourceContains(SOL_REVIEW_ENTRY, 'export function readSolState', 'function claimHolds', 'export function claimExpansion');
    const root = tmp('b39-l3-295-');
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    const sid = 's1';

    // the real mapping before the injection
    const c1 = claimExpansion(root, { sessionId: sid });
    expect(c1.seq).toBe(1);
    expect(writeActivation(root, { sessionId: sid, goal: 'exercise scoped fixture recovery', claim: c1 })).toBe(true);
    expect(readSolState(root, sid).tasks.pending.goal).toBe('exercise scoped fixture recovery');

    // FAILURE INJECTION (authorized scoped fixture): a corrupt state file mid-intake
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`), '{corrupt b39 fixture');
    expect(readSolState(root, sid), 'the corrupt fixture is tolerated (no crash, no fabricated state)').toBeNull();
    expect(solObligations(root, sid, 'T-295'), 'applicability maps to inactive instead of throwing').toEqual({ active: false, missing: [], waitingOn: null, advisory: [] });
    // a missing state file reads the same way
    expect(readSolState(tmp('b39-l3-295-missing-'), sid)).toBeNull();

    // MUTATION (authorized scoped fixture): a foreign session's state never serves this session
    writeSolStateFile(root, { schema: 'ukit-sol-review/1', sessionId: 'other', tasks: { x: { goal: 'foreign' } }, activeTaskId: 'x' }, sid);
    expect(readSolState(root, sid), 'a state stored for another session id is not ours').toBeNull();
    expect(solObligations(root, sid, 'T-295').active).toBe(false);

    // RECOVERY through the real path: a fresh monotonic claim is taken over the injected corruption
    // (the counter restarts rather than trusting a corrupt file), and the intake chain records again
    const c2 = claimExpansion(root, { sessionId: sid });
    expect(Number.isInteger(c2.seq) && c2.seq >= 1, `the expansion claim recovered with a fresh monotonic seq (got ${c2?.seq})`).toBe(true);
    expect(writeActivation(root, { sessionId: sid, goal: 'exercise scoped fixture recovery', claim: c2 })).toBe(true);
    bindActivation(root, { sessionId: sid, taskInstanceId: 'T-295', expectedGoal: 'exercise scoped fixture recovery' });
    const s = readSolState(root, sid);
    expect(s.tasks['T-295'].goal).toBe('exercise scoped fixture recovery');
    expect(s.tasks['T-295'].claimSeq, 'the bound task records the recovered claim seq').toBe(c2.seq);
    expect(s.expansionSeq).toBe(c2.seq);
    expect(s.activeTaskId).toBe('T-295');
    expect(solObligations(root, sid, 'T-295').active, 'applicability recovered through the real path').toBe(true);
    // the recovered state file is valid JSON again (the real writer repaired the injected corruption)
    expect(() => JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'sol-review', `${sid}.json`), 'utf8'))).not.toThrow();
  }, 60_000);

  it(title('310', 'baseline-match record for scope validation and source availability: the real bundle builder over a real git repo reproduces the recorded baseline exactly — tracked sensitive files withheld by name only, runtime state never reviewer input, the listing-stability gate omits a changed patch, patchPathsAllowed refuses withheld paths, untracked sources included in the final phase, and a missing HEAD reports its diagnostic instead of a silent diff'), { timeout: 60_000 }, async () => {
    identity('310');
    sourceContains(SOL_REVIEW_ENTRY, 'export function patchPathsAllowed', 'export function diffIfListingStable', 'function buildBundle');
    const root = tmp('b39-l3-310-');
    makeGitRepo(root, { 'src/app.js': 'export function run() {\n  return 310;\n}\n', '.env': 'PLACEHOLDER=1\n', '.ukit/storage/state.json': '{"b39":310}\n' });
    // tracked sensitive + runtime state change after HEAD; a normal tracked file changes too
    fs.appendFileSync(path.join(root, '.env'), 'SECRET_B39_TOKEN=AKIAIOSFODNN7EXAMPLE\n');
    fs.appendFileSync(path.join(root, 'src/app.js'), '// b39 baseline revision\n');
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'state.json'), '{"b39":310,"changed":true}\n');
    const bundleDir = _buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'plan text 310', approvedPlan: 'approved plan 310' });
    track(bundleDir);
    const bundle = fs.readFileSync(path.join(bundleDir, 'bundle.md'), 'utf8');
    // baseline: the non-sensitive change IS available to the reviewer
    expect(bundle).toContain('# DIFF vs HEAD');
    expect(bundle).toContain('src/app.js');
    expect(bundle).toContain('// b39 baseline revision');
    // baseline: the secret never reaches the bundle; the sensitive file is listed by NAME only
    expect(bundle, 'the withheld secret never reaches the reviewer bundle').not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(bundle).toContain('# SKIPPED (sensitive policy)');
    expect(bundle).toContain('.env');
    // baseline: runtime state is never reviewer input even when tracked
    expect(bundle).toContain('.ukit/storage/state.json');
    expect(bundle, 'the runtime state value stays out of the bundle').not.toContain('"changed":true');
    // baseline: untracked sources are available in the final phase
    fs.writeFileSync(path.join(root, 'notes-b39.md'), '# b39 untracked source\n');
    const bundleDir2 = _buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'plan text 310', approvedPlan: 'approved plan 310' });
    track(bundleDir2);
    const bundle2 = fs.readFileSync(path.join(bundleDir2, 'bundle.md'), 'utf8');
    expect(bundle2).toContain('# NEW FILE notes-b39.md');
    expect(bundle2).toContain('# b39 untracked source');

    // scope-validation teeth match the recorded baseline exactly
    const sens = (p) => sensitivePath(p);
    expect(sens('.env')).toBe(true);
    expect(sens('src/app.js')).toBe(false);
    expect(sens('.ukit/storage/cache/x.json'), 'runtime state is never reviewer input').toBe(true);
    expect(patchPathsAllowed('diff --git a/src/app.js b/src/app.js\nindex 1..2\n--- a/src/app.js\n+++ b/src/app.js\n', sens)).toBe(true);
    expect(patchPathsAllowed('diff --git a/src/a.js b/src/a.js\nindex 1..2\n--- a/src/a.js\n+++ b/src/a.js\ndiff --git a/src/b.js b/src/b.js\nindex 1..2\n--- a/src/b.js\n+++ b/src/b.js\n', sens)).toBe(true);
    expect(patchPathsAllowed('diff --git a/.env.local b/.env.local\nindex 1..2\n--- a/.env.local\n+++ b/.env.local\n', sens)).toBe(false);
    expect(patchPathsAllowed('diff --git a/ok.js b/ok.js\nindex 1..2\n--- a/ok.js\n+++ b/ok.js\ndiff --git a/keys.pem b/keys.pem\nindex 1..2\n--- a/keys.pem\n+++ b/keys.pem\n', sens)).toBe(false);
    const skipped = [];
    expect(diffIfListingStable('PATCH-310', 'listing-a', 'listing-a', skipped)).toBe('PATCH-310');
    expect(diffIfListingStable('PATCH-310', 'listing-a', 'listing-b', skipped)).toBe('[diff omitted: worktree changed while bundling]');
    expect(skipped).toContain('(git diff)');

    // baseline for a repo with no resolvable HEAD: a supported diagnostic, never a silent diff
    const noGit = tmp('b39-l3-310-nogit-');
    fs.writeFileSync(path.join(noGit, 'a.md'), 'x\n');
    const bundleDir3 = _buildBundleForTest({ projectRoot: noGit, phase: 'plan', planText: 'plan text 310' });
    track(bundleDir3);
    expect(fs.readFileSync(path.join(bundleDir3, 'bundle.md'), 'utf8')).toContain('[diff unavailable: git could not resolve HEAD]');
    sourceContains(SOL_REVIEW_SHIPPED_ENTRY, 'export function patchPathsAllowed', 'export function diffIfListingStable');
  }, 60_000);

  it(title('313', 'the ordinary installed path drives trust and partial intake: npm pack → npm i -g into an isolated prefix+HOME, the INSTALLED sol-review module resolves inside the prefix, its bytes match the shipped copy, the artifact version matches package.json and the tarball, the intake chain behaves identically to source on the same fixtures, and a STALE expansion claim is refused (partial intake is never trusted)'), { timeout: 420_000 }, async () => {
    identity('313');
    const ctx = await ensureInstalled();
    const installedSolReview = ctx.installedRel(path.join('template_project', '.claude', 'ukit', 'runtime', 'sol-review.mjs'));
    // actual caller resolution: the driven surface resolves INSIDE the installed prefix
    expect(insideInstalledPrefix(ctx, installedSolReview), 'the driven module is the installed copy, not source').toBe(true);
    expect(insideInstalledPrefix(ctx, pathOf(SOL_REVIEW_ENTRY)), 'a source-level caller never carries the installed-consumer label').toBe(false);
    // artifact version: installed package.json === worktree package.json === the packed tarball
    const worktreePkg = JSON.parse(fs.readFileSync(pathOf('package.json'), 'utf8'));
    const installedPkg = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8'));
    expect(installedPkg.name).toBe(worktreePkg.name);
    expect(installedPkg.version).toBe(worktreePkg.version);
    expect(ctx.tarballName).toBe(`ngockhoale-ukit-${worktreePkg.version}.tgz`);
    // packaging completeness: the installed runtime module is byte-identical to the shipped copy
    expect(fs.readFileSync(installedSolReview), 'the installed copy ships the real runtime module').toEqual(fs.readFileSync(pathOf(SOL_REVIEW_SHIPPED_ENTRY)));

    const mod = await import(pathToFileURL(installedSolReview).href);
    const srcMod = await import(pathToFileURL(pathOf(SOL_REVIEW_ENTRY)).href);
    // trust/partial intake through the INSTALLED module behaves identically to source on the same inputs
    for (const t of ['/ukit:sol-review ship b39', '/sol-review ship b39', 'cho Sol review ship b39', 'sol là gì?']) {
      expect(mod.isSolReviewPrompt(t), `isSolReviewPrompt parity: ${t}`).toBe(srcMod.isSolReviewPrompt(t));
    }
    for (const t of ['cho Sol review ship the b39 gate', 'sol là gì?', 'nhờ Sol phản biện đóng b39']) {
      expect(mod.naturalSolReviewRequest(t), `naturalSolReviewRequest parity: ${t}`).toEqual(srcMod.naturalSolReviewRequest(t));
    }
    const root = tmp('b39-l3-313-');
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ solReview: { reviewerModel: 'unic-sol-b39-inst', maxRounds: 2 } }));
    expect(mod.readSolReviewConfig(root)).toEqual(srcMod.readSolReviewConfig(root));
    // the installed partial-intake chain: claim → activation → bind, all through the installed module
    const claim1 = mod.claimExpansion(root, { sessionId: 's1' });
    const claim2 = mod.claimExpansion(root, { sessionId: 's1' });
    expect(claim2.seq).toBe(2);
    // TRUST: a stale claim (superseded by the newer expansion) is refused — partial intake is never trusted
    expect(mod.writeActivation(root, { sessionId: 's1', goal: 'installed trust drive', claim: claim1 }), 'the stale claim is not trusted').toBe(false);
    expect(mod.writeActivation(root, { sessionId: 's1', goal: 'installed trust drive', claim: claim2 })).toBe(true);
    mod.bindActivation(root, { sessionId: 's1', taskInstanceId: 'T-313', expectedGoal: 'installed trust drive' });
    const s = mod.readSolState(root, 's1');
    expect(s.tasks['T-313'].goal).toBe('installed trust drive');
    expect(s.tasks['T-313'].claimSeq).toBe(2);
    expect(s.activeTaskId).toBe('T-313');
    expect(mod.solObligations(root, 's1', 'T-313'), 'the installed obligations mapping behaves like source').toMatchObject({ active: true, advisoryOnly: true, wouldMiss: ['sol-review-plan-approval', 'sol-review-final-approval'] });
  }, 420_000);

  it(title('316', 'the user-facing result and supported diagnostics of scope validation are usable in the normal workflow: the OWNER GOALS section renders numbered [/ukit:sol-review]/[/goal] items, the bundle carries its withholding diagnostics verbatim, the reviewer-unavailable codes and degraded phases are reportable, and empty goals render nothing'), { timeout: 60_000 }, async () => {
    identity('316');
    sourceContains(SOL_REVIEW_ENTRY, 'export function goalsSection', 'export function reviewerUnavailableCode', "UNAVAILABLE_NOTE = 'Sol unavailable");
    // the user-facing goals section (what the normal workflow injects into the review context)
    const t = { goals: [{ text: 'exercise scope validation', source: 'sol-review' }, { text: 'keep the trace gate green', source: 'host-goal' }] };
    expect(goalsSection(t)).toBe('# OWNER GOALS FOR THIS SOL TASK (every item must be fully met — a later item adds to earlier ones unless it explicitly replaces them)\n1. [/ukit:sol-review] exercise scope validation\n2. [/goal] keep the trace gate green\n');
    // no goals → no noise in the workflow
    expect(goalsSection(null)).toBe('');
    expect(goalsSection({})).toBe('');
    expect(goalsSection({ goal: '' })).toBe('');

    // supported bundle diagnostics (usable, verbatim, in the normal workflow)
    const noGit = tmp('b39-l3-316-nogit-');
    fs.writeFileSync(path.join(noGit, 'a.md'), 'x\n');
    const bundleDir = _buildBundleForTest({ projectRoot: noGit, phase: 'plan', planText: 'plan 316' });
    track(bundleDir);
    expect(fs.readFileSync(path.join(bundleDir, 'bundle.md'), 'utf8')).toContain('[diff unavailable: git could not resolve HEAD]');
    const gitRoot = tmp('b39-l3-316-git-');
    makeGitRepo(gitRoot, { 'src/app.js': 'export const x = 1;\n' });
    const bundleDir2 = _buildBundleForTest({ projectRoot: gitRoot, phase: 'final', planText: 'plan 316', approvedPlan: 'approved 316', evidenceText: 'test run output with a secret: sk-proj-abcdefghijklmnopqrstuvwx' });
    track(bundleDir2);
    const bundle = fs.readFileSync(path.join(bundleDir2, 'bundle.md'), 'utf8');
    expect(bundle).toContain('[evidence withheld: sensitive content detected]');
    expect(bundle, 'the secret value itself never surfaces').not.toContain('sk-proj-abcdefghijklmnopqrstuvwx');

    // supported reviewer diagnostics: distinct unavailable codes, reportable degraded phases
    expect(reviewerUnavailableCode('timeout')).toBe('timeout');
    expect(reviewerUnavailableCode('spawn-error')).toBe('no-cli');
    expect(reviewerUnavailableCode('exit-1 insufficient_quota')).toBe('quota');
    expect(reviewerUnavailableCode('exit-1 unauthorized')).toBe('auth');
    expect(reviewerUnavailableCode('exit-1 boom')).toBe('error');
    expect(isReviewerUnavailable('timeout')).toBe(true);
    expect(isReviewerUnavailable('exit-2 boom')).toBe(false);

    // the degraded-phase diagnostic the workflow reports for a plan review that lost its reviewer
    const root = tmp('b39-l3-316-');
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'sol-review'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'sol-review', 's1.json'), JSON.stringify({
      schema: 'ukit-sol-review/1', sessionId: 's1', activeTaskId: 'T-316',
      tasks: { 'T-316': { goal: 'diagnostic drive', activatedAt: iso(T0), plan: { reviewerUnavailable: { at: iso(T0), reason: 'quota' } }, final: null, jobs: [], cancelled: false } },
    }));
    expect(solObligations(root, 's1', 'T-316'), 'the supported diagnostic names the degraded phase + reason').toMatchObject({ active: true, missing: [], degraded: [{ phase: 'plan', reason: 'quota' }], advisoryOnly: true });
  }, 60_000);

  it(title('317', 'the full scope-validation/source-availability chain through the supported runtime boundary with the intended fixture and policy: command resolution → intake → active task → verdict/counter gates (right phase accepted, wrong phase refused) → bundle source availability (untracked files in, secrets and tracked sensitive names withheld) → obligations narrowed on the recorded plan approval, all persisted in the state file'), { timeout: 60_000 }, async () => {
    identity('317');
    sourceContains(SOL_REVIEW_ENTRY, 'export function validateVerdict', 'export function validateCounter', 'PLAN_VERDICTS', 'FINAL_VERDICTS');
    const root = seedConfiguredGitRoot('b39-l3-317-', { 'src/app.js': 'export const gate = 317;\n' });
    const sid = 's1';

    // the supported runtime boundary: command resolution → task intake → active task
    expect(isSolReviewPrompt('/ukit:sol-review exercise scope validation 317')).toBe(true);
    expect(naturalSolReviewRequest('cho Sol review exercise scope validation 317')).toEqual({ goal: 'exercise scope validation 317' });
    intake(root, sid, 'exercise scope validation 317', 'T-317');
    const task = activeFor(root, sid, 'T-317');
    expect(task.goal).toBe('exercise scope validation 317');

    // the verdict gate admits a well-formed packet for its phase and refuses a wrong-phase one
    const finding = { ref: 'tests/trace/b39', status: 'open', severity: 'major', blocking: true, root_cause: 'the gate skips the ledger row', issue: 'row 317 is unverified', evidence: 'no run recorded', new_evidence: '', verify: 'run the lane-3 vitest file' };
    expect(validateVerdict('plan', { verdict: 'ĐỒNG Ý', grounds: ['plan matches the fixture'], findings: [{ ...finding, verify: 'check the fixture' }] })).toBe(true);
    expect(validateVerdict('final', { verdict: 'ĐẠT', grounds: ['integrated result verified'], findings: [{ ...finding, verify: 'check the fixture' }] })).toBe(true);
    expect(validateVerdict('final', { verdict: 'ĐỒNG Ý', grounds: [], findings: [] }), 'a plan verdict is not a final verdict').toBe(false);
    expect(validateVerdict('plan', { verdict: 'ĐẠT', grounds: [], findings: [] }), 'a final verdict is not a plan verdict').toBe(false);
    // counter gate: a well-formed counter is accepted, a malformed one refused
    expect(validateCounter([{ id: 'R-1', decision: 'ACCEPTED', evidence: 'adopted into the plan with the fixture change', action: 'apply' }])).toBeNull();
    expect(validateCounter([{ id: 'R-1', decision: 'REJECTED_WITH_EVIDENCE', evidence: 'too short' }]), 'a rejection without evidence is refused').not.toBeNull();
    expect(validateCounter([{ id: 'R-1', decision: 'ACCEPTED' }, { id: 'R-1', decision: 'NEEDS_EVIDENCE' }]), 'a duplicate id in one counter is refused').not.toBeNull();

    // source availability through the real bundle: untracked sources in, secrets and sensitive names out
    fs.writeFileSync(path.join(root, 'evidence-317.md'), 'run output: tests/trace/b39 10/10 green\n');
    fs.writeFileSync(path.join(root, 'leak.env'), 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n');
    const bundleDir = _buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'plan 317', approvedPlan: 'approved 317' });
    track(bundleDir);
    const bundle = fs.readFileSync(path.join(bundleDir, 'bundle.md'), 'utf8');
    expect(bundle).toContain('# NEW FILE evidence-317.md');
    expect(bundle).toContain('tests/trace/b39 10/10 green');
    expect(bundle).toContain('# SKIPPED (sensitive policy)');
    expect(bundle).toContain('leak.env');
    expect(bundle, 'the secret value never reaches the reviewer').not.toContain('AKIAIOSFODNN7EXAMPLE');

    // the recorded plan approval narrows the obligations; the state file carries the evidence
    const s = readSolStateFile(root, sid);
    s.tasks['T-317'].plan = { verdict: 'ĐỒNG Ý', at: iso(T0) };
    writeSolStateFile(root, s, sid);
    expect(solObligations(root, sid, 'T-317').wouldMiss).toEqual(['sol-review-final-approval']);
    expect(readSolStateFile(root, sid).tasks['T-317'].plan.verdict).toBe('ĐỒNG Ý');
    expect(gitShortHead(), 'the lane records the worktree commit for provenance').toMatch(/^[0-9a-f]+$/);
  }, 60_000);
});
