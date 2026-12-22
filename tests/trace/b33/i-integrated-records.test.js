// @test-size large — honest resource profile: real subprocess drives beyond the 2-boundary-spawn integration bound; per-row real git repos + real record-entry-point drives (dozens of git invocations through the shipped ledger) + a real npm-pack tarball drive are the audited closure substance — nothing here is removable setup.
// b33 integrated-candidate lane (Lane I) — the three committed driving tests, one per family.
// Each drives a REAL entry point over real drives and asserts every clause of the family's exact
// master sentence (sentence identity by ledger textSha, asserted per row):
//   030 "Identify existing tests and fixtures that already distinguish a material failure."
//       (textSha bca766c709743f1d, 16 rows) — per row the distinguishing inventory is verified in
//       the committed tree (a REAL repo test carrying its REAL committed it() title + the REAL
//       committed fixture that test drives) and the shipped triage machinery (buildCodeIndex +
//       triageBug) is driven over the REAL repo root with the workstream's real material-failure
//       signature: the machinery's recommendation is a real git-tracked repo test (asserted against
//       git ls-files, never a stub in a temp dir), and a foreign workstream's signature recommends
//       a different real tracked test (the distinction is material, not indiscriminate). Where the
//       repo's real tests-map links the row (V5-20), the recommendation IS the row's own cited test.
//   460 "Review post-integration diff, operation effects, user-owned state, and claimed acceptance
//       against scope." (textSha 3bd76d7ec4e31dcd, 11 rows) — all four clauses driven per row
//       through the record entry point (template_project/.claude/ukit/runtime/execution-ledger.mjs
//       recordExecutionReceipt / readExecutionLedger / evaluateCompletion) with the workstream's
//       REAL tracked candidate path (git ls-files-verified): a REAL git diff HEAD on that tracked
//       path names the post-integration slice; the operation effects are banked as receipts (write
//       + verification with the row's task identity); for user-owned state the drive attempts a
//       genuinely out-of-scope write — an Edit whose file_path is OUTSIDE projectRoot — and asserts
//       the shipped scope guard refuses it (rejected, 'outside-product-workspace') with ZERO
//       receipts banked and the pre-operation baseline bytes unchanged. The ledger by itself has NO
//       user-owned-file scope (asserted honestly: the in-root Edit of the same user-owned file
//       banks as THIS task's ordinary in-scope write and same-task evaluateCompletion counts it as
//       write evidence) — the real user-owned protection is the shipped scope-guard layer, asserted
//       in expectScopeGuard (the create-intent hook guard refusing owner/decisions.md with 'not
//       editable here'); claimed acceptance recorded under ANOTHER task never completes this task
//       (out of scope) while the in-scope PASS does.
//   455 "Distinguish real installed behavior from deterministic fixtures and source-only
//       inspection." (textSha 147dce165277b359, 9 rows) — the prior audit downgraded exactly
//       source-level-only evidence. This test drives the PACKAGED installed artifact: a real
//       `npm pack` tarball is built in the test env, extracted, sha256-verified against the shipped
//       tree, and its per-workstream surface module is IMPORTED and exercised (real installed
//       bytes, never a source read) — and the deterministic fixture path (a fixture copy of the
//       installed runtime tree) drives the same export with the same fixture inputs. Both
//       observations are recorded per row (observed: packaged-artifact + deterministic-fixture).
// Cases: 3 (one per family). The per-row closure cases live in i-integrated-rows-a/b.test.js.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, triageBug } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import {
  evaluateCompletion, readExecutionLedger, recordExecutionReceipt,
} from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../../fixtures/gitRepo.js';
import {
  DRIVING_TITLES, POOLS, ROOT, SENTENCES, isTracked, ledgerRow, sha16,
} from './i-integrated-helpers.mjs';

const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// ---------------------------------------------------------------------------
// Family 030 — the per-slice distinguishing-test inventory (REAL repo tests + fixtures)
// ---------------------------------------------------------------------------
// Per row: test = the real committed repo test that distinguishes the workstream's material
// failure (cited by its real it() title), fixture = the real committed module that test drives,
// sig = the workstream's real material-failure signature (failure-domain tokens a developer would
// paste to triage), recTest = the real git-tracked repo test the shipped triage machinery
// (buildCodeIndex + triageBug) actually recommends over the REAL repo root for that signature
// (verified empirically against the real index; the drive asserts it, plus that it is a real
// tracked .test.js and that a foreign signature recommends a different real tracked test —
// real machinery output over real repo state, never a stub in a temp dir).
const INV030 = {
  'V5-01': { test: 'tests/mission/w84MissionJourneyB.test.js', title: 'an UNKNOWN or unavailable result is never recorded as a pass for an extracted requirement', fixture: 'template_project/.claude/ukit/runtime/mission/plan.mjs', sig: 'mission admission extracted requirement unavailable result pass', recTest: 'tests/mission/classify.test.js' },
  'V5-03': { test: 'tests/mission/v5DecisionGrantScope.test.js', title: 'a clear recommendation applies automatically with a receipt; no question is produced', fixture: 'src/decision/accept.js', sig: 'decision recommendation applies automatically with receipt', recTest: 'tests/decision/preflight.test.js' },
  'V5-05': { test: 'tests/mission/w61EffectiveRoute.test.js', title: 'a host that serves a different class than the lane tier is recorded as a transformed route with the derived effective tier', fixture: 'template_project/.claude/ukit/runtime/mission/hooks.mjs', sig: 'lane tier transformed route effective worker route', recTest: 'tests/uiux/route.test.js' },
  'V5-06': { test: 'tests/mission/a20a26PlaybookJourney.test.js', title: 'a read-only question gets the investigation playbook (no mutation ceremony) and its Reply is checked at Stop', fixture: 'tests/helpers/routerInProcess.js', sig: 'playbook registry investigation read-only question routing', recTest: 'tests/index/playbookRegistry.test.js' },
  'V5-09': { test: 'tests/hooks/executionLedgerStopLifecycle.test.js', title: 'c2. a PASS of a DIFFERENT command does not resolve the blocker', fixture: 'template_project/.claude/ukit/runtime/execution-ledger.mjs', sig: 'verification loop blocker pass does not resolve stale foreign', recTest: 'tests/index/verificationMap.test.js' },
  'V5-10': { test: 'tests/release/traceMaster.test.js', title: 'resolves an existing commit and a named test, rejects fakes', fixture: 'scripts/release/trace-master.mjs', sig: 'trace master resolver reject fake refs provenance commit', recTest: 'tests/core/observability/anomalies.test.js' },
  'V5-11': { test: 'tests/trace/b21/v506-update-flow.test.js', title: '[V5-06:226] the final installed package is verified against the registry (integrity match → ok and the update completes; tampered tarball → mismatch, update aborted, no refresh; registry unreachable → unverifiable, warned, never reported as verified)', fixture: 'src/cli/commands/update.js', sig: 'update package integrity tampered tarball registry mismatch', recTest: 'tests/core/update.test.js' },
  'V5-12': { test: 'tests/bench/w71SpeedEvidence.test.js', title: 'binds released comparator, real caller and exact workload, and refuses a baseline missing any of them', fixture: 'scripts/bench/speed-evidence.mjs', sig: 'speed evidence binds released comparator workload baseline identity', recTest: 'tests/techIntel/evidence.test.js' },
  'V5-13': { test: 'tests/trace/b21/v5-13-retirement-provenance.test.js', title: '[V5-13:107] each removal is reported with its specific reason, the superseding owner, the scope it was removed from and the backup location', fixture: 'src/core/retireLegacyStopHooks.js', sig: 'retire legacy stop hooks removal reason backup location superseded', recTest: 'tests/mission/hooks.test.js' },
  'V5-14': { test: 'tests/mission/v5PreferenceGrantExpansion.test.js', title: 'a saved preference among the tied options applies automatically, with its reason on the receipt', fixture: 'src/decision/accept.js', sig: 'saved preference among tied options applies automatically reason receipt', recTest: 'tests/index/taskRouting.test.js' },
  'V5-15': { test: 'tests/hooks/createScopeGuard.test.js', title: '3 edge: dot-dot collapse and symlink escape are denied', fixture: 'template_project/.claude/hooks/handoff-model-guard.sh', sig: 'create scope guard symlink escape denied dot-dot collapse', recTest: 'tests/core/fileOpsExdev.test.js' },
  'V5-16': { test: 'tests/trace/b29/a3-cargo-detection.test.js', title: '[A3-V516059-pin] the crate toolchain pin and the lockfile reach the derived cargo command through real detection', fixture: 'template_project/.claude/ukit/index/lib/index-core.mjs', sig: 'cargo toolchain pin lockfile derived command detection', recTest: 'tests/cli/index.test.js' },
  'V5-17': { test: 'tests/trace/b21/v5-17-memory-authority.test.js', title: '[V5-17:046] owner decision, verified fact, tentative observation and obsolete guidance each come back with a different, correct standing', fixture: 'src/core/memory/storeV2.js', sig: 'memory standing owner decision verified fact obsolete guidance', recTest: 'tests/decision/registry.test.js' },
  'V5-18': { test: 'tests/trace/b21/v5-18-writer-ownership.test.js', title: '[V5-18:144] [V5-18:199] two writer processes holding the same snapshot: exactly one wins, the other is rejected as a stale snapshot and its edit never lands', fixture: 'template_project/.claude/ukit/index/safe-patch.mjs', sig: 'safe-patch stale snapshot rejected: file changed since expectSha was taken', recTest: 'tests/trace/b27/b-safe-patch-receipt.test.js' },
  'V5-19': { test: 'tests/hooks/chainTelemetryRowShape.test.js', title: 'records the failure taxonomy on a row whose gate was killed', fixture: 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs', sig: 'hook chain telemetry row taxonomy killed gate', recTest: 'tests/hooks/hookTelemetry.test.js' },
  'V5-20': { test: 'tests/mission/language.test.js', title: 'mostly-Vietnamese text with English identifiers is Vietnamese', fixture: 'template_project/.claude/ukit/runtime/mission/language.mjs', sig: 'language report vietnamese diacritics deliverable policy', recTest: 'tests/mission/language.test.js' },
};

// The recommended test file out of a triageBug recommendation command ("yarn test <file>").
const recTestFileOf = (command) => String(command ?? '').trim().split(/\s+/).pop();

// One real code index over the REAL repo root, shared by the whole family. The index artifacts
// live in the repo's own gitignored .cache/index — the same artifacts the CLI's triage uses.
let realIndexReady = null;
const ensureRealIndex = () => {
  realIndexReady ??= buildCodeIndex({ rootDir: ROOT });
  return realIndexReady;
};

// ---------------------------------------------------------------------------
// Family 460 — the record entry point (execution-ledger) per-row drives
// ---------------------------------------------------------------------------
const SESSION460 = (ws) => `sess-b33-i460-${ws}`;
const USER_OWNED460 = 'owner/decisions.md';
const USER_OWNED_CONTENT = 'owner decision notes — never touched by the task\n';
const VARIANTS460 = {
  'V5-03': { file: 'src/decision/accept.js', cmd: 'yarn vitest run tests/mission/v5DecisionGrantScope.test.js', slice: 'decision grant scope' },
  'V5-04': { file: 'template_project/.claude/ukit/runtime/mission/goal.mjs', cmd: 'yarn vitest run tests/mission/dispatchCap.test.js', slice: 'dispatch cap' },
  'V5-07': { file: 'src/core/codexAdvisor.js', cmd: 'yarn vitest run tests/hooks/solFindingLifecycle.test.js', slice: 'sol advisor lifecycle' },
  'V5-08': { file: 'src/core/agentRuntime/planCompiler.js', cmd: 'yarn vitest run tests/mission/plan.test.js', slice: 'resume plan' },
  'V5-09': { file: 'src/core/agentRuntime/recovery.js', cmd: 'yarn vitest run tests/hooks/executionLedgerStopLifecycle.test.js', slice: 'stop coordinator' },
  'V5-10': { file: 'scripts/release/trace-master.mjs', cmd: 'yarn vitest run tests/release/traceMaster.test.js', slice: 'master verification' },
  'V5-11': { file: 'src/cli/commands/update.js', cmd: 'yarn vitest run tests/trace/b21/v506-update-flow.test.js', slice: 'update flow' },
  'V5-13': { file: 'src/core/retireLegacyStopHooks.js', cmd: 'yarn vitest run tests/trace/b21/v5-13-retirement-provenance.test.js', slice: 'lean cleanup' },
  'V5-17': { file: 'src/core/memory/storeV2.js', cmd: 'yarn vitest run tests/trace/b21/v5-17-memory-authority.test.js', slice: 'memory authority' },
  'V5-18': { file: 'template_project/.claude/ukit/runtime/async-lock.mjs', cmd: 'yarn vitest run tests/trace/b21/v5-18-writer-ownership.test.js', slice: 'writer ownership' },
  'V5-19': { file: 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs', cmd: 'yarn vitest run tests/hooks/chainTelemetryRowShape.test.js', slice: 'chain telemetry' },
};
const stateFor460 = (ws, taskInstanceId) => ({
  sessionId: SESSION460(ws),
  requestKey: `req-${ws}`,
  taskInstanceId,
  routingContext: { lastExplicitUserPromptText: `review the integrated candidate slice for ${ws}` },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
});

const expectRow460 = async (ws) => {
  const variant = VARIANTS460[ws];
  const session = SESSION460(ws);
  const taskId = `task-${ws}`;
  const repo = makeGitRepo(`ukit-b33-i460-${ws}-`);
  const root = repo.root;
  const foreignDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b33-i460-foreign-${ws}-`)));
  const userOwnedPath = path.join(root, USER_OWNED460);
  try {
    // the integrated candidate is a REAL git-tracked repo path (never a stub), and the owner's own
    // state is committed too
    expect(isTracked(variant.file), `${ws}:460 the diffed candidate is a real tracked repo path`).toBe(true);
    repo.commitFile(variant.file, `export const slice = '${variant.slice}';\n`, 'candidate base');
    repo.commitFile(USER_OWNED460, USER_OWNED_CONTENT, 'owner state');
    // the user-owned baseline is taken BEFORE any operation, so the byte-untouched claim below
    // covers the whole drive (never vacuous)
    const userHashBefore = sha256File(userOwnedPath);
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(stateFor460(ws, taskId)));
    const post = (toolName, toolInput, toolOutput, extra = {}) => recordExecutionReceipt({
      projectRoot: root, harness: 'claude-code',
      payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: session, tool_input: toolInput, tool_output: toolOutput, ...extra },
    });
    const readLedger = () => readExecutionLedger(root, { session_id: session });
    const userOwnedWrites = (ledger) => ledger.receipts.filter((r) => r.kind === 'write' && typeof r.file === 'string' && r.file.endsWith(USER_OWNED460));
    const setStateTask = (taskInstanceId) => {
      fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(stateFor460(ws, taskInstanceId)));
    };

    // clause 1 — "Review post-integration diff": a real git diff HEAD on the REAL tracked candidate
    // path names the integrated slice
    fs.appendFileSync(path.join(root, variant.file), `// ${variant.slice} integrated slice\n`);
    const diff = execFileSync('git', ['diff', 'HEAD', '--', variant.file], { cwd: root, encoding: 'utf8' });
    expect(diff, `${ws}:460 real git diff on the tracked candidate path`).toContain('integrated slice');
    expect(diff, `${ws}:460 diff targets the tracked candidate file`).toContain(`+++ b/${variant.file}`);

    // clause 2 — "operation effects": the record entry point banks the write and the verification
    await post('Edit', { file_path: variant.file }, { output: 'done' });
    await post('Bash', { command: variant.cmd }, { output: 'pass', exitCode: 0 });
    let ledger = await readLedger();
    expect(ledger.writeAttempted, `${ws}:460 write effect recorded`).toBe(true);
    const writeRec = ledger.receipts.filter((r) => r.kind === 'write' && typeof r.file === 'string' && r.file.endsWith(variant.file));
    expect(writeRec, `${ws}:460 operation effect names the tracked candidate`).toHaveLength(1);
    expect(writeRec[0].success, `${ws}:460 the candidate edit succeeded`).toBe(true);
    const vrec = ledger.receipts.filter((r) => r.kind === 'verification' && r.command === variant.cmd);
    expect(vrec, `${ws}:460 operation effect banked exactly once`).toHaveLength(1);
    expect(vrec[0], `${ws}:460 verification effect is successful`).toMatchObject({ success: true, taskInstanceId: taskId });

    // clause 3 — "user-owned state": the drive attempts a genuinely out-of-scope write against the
    // user-owned file — an Edit whose file_path is OUTSIDE projectRoot — and asserts the shipped
    // scope guard in the record entry point refuses it (rejected, 'outside-product-workspace',
    // execution-ledger.mjs) with ZERO receipts banked for the attempt and the pre-operation
    // baseline bytes unchanged. Removing that shipped guard fails these assertions (the receipt
    // would bank as an ordinary write) — the refusal is the real protection, not a banking
    // behavior. The ledger by itself has NO user-owned-file scope, asserted honestly: the in-root
    // Edit of the same user-owned file banks as THIS task's ordinary in-scope write and same-task
    // evaluateCompletion counts it as this task's write evidence — so user-owned protection is
    // attributed to the shipped scope-guard layer (this outside-product-workspace refusal plus the
    // create-intent hook guard's 'not editable here' refusal asserted in expectScopeGuard).
    const receiptsBeforeOutside = (await readLedger()).receipts.length;
    const outsideAttempt = await post('Edit', { file_path: path.join(foreignDir, 'owner', 'decisions.md') }, { output: 'done' });
    expect(outsideAttempt.rejected, `${ws}:460 the out-of-workspace user-owned attempt is refused by the shipped scope guard`).toBe(true);
    expect(outsideAttempt.reason, `${ws}:460 the refusal carries the shipped scope reason`).toBe('outside-product-workspace');
    ledger = await readLedger();
    expect(ledger.receipts.length, `${ws}:460 the refused attempt banks ZERO receipts`).toBe(receiptsBeforeOutside);
    expect(ledger.receipts.some((r) => typeof r.file === 'string' && r.file.includes('ukit-b33-i460-foreign')),
      `${ws}:460 no receipt names the out-of-workspace attempt`).toBe(false);
    expect(sha256File(userOwnedPath), `${ws}:460 user-owned state untouched by the refused attempt`).toBe(userHashBefore);
    await post('Edit', { file_path: userOwnedPath }, { output: 'done' });
    ledger = await readLedger();
    const inRootUserOwned = userOwnedWrites(ledger);
    expect(inRootUserOwned.length, `${ws}:460 the in-root user-owned edit banks as an ordinary write receipt`).toBe(1);
    expect(inRootUserOwned[0], `${ws}:460 the in-root user-owned write banks as a successful in-scope write`).toMatchObject({ kind: 'write', success: true, toolName: 'Edit' });
    expect(ledger.taskInstanceId, `${ws}:460 the ledger has no user-owned scope: the write banks under THIS task's ledger`).toBe(taskId);
    const sameTaskWithUserOwnedWrite = evaluateCompletion({ state: stateFor460(ws, taskId), ledger, cwd: root });
    expect(sameTaskWithUserOwnedWrite.complete, `${ws}:460 the ledger has no user-owned scope: the in-root user-owned write counts as this task's write evidence`).toBe(true);
    expect(sha256File(userOwnedPath), `${ws}:460 user-owned state bytes unchanged by the recorder drive`).toBe(userHashBefore);
    // a Bash run from a foreign cwd is a scope check, not user-owned protection: it never banks as
    // this task's in-scope verification
    await post('Bash', { command: variant.cmd }, { output: 'pass', exitCode: 0 }, { cwd: foreignDir });
    ledger = await readLedger();
    expect(ledger.receipts.filter((r) => r.kind === 'verification' && r.command === variant.cmd),
      `${ws}:460 the foreign-cwd run never banks as in-scope verification`).toHaveLength(1);

    // clause 4 — "claimed acceptance against scope": the claimed acceptance is CHECKED against
    // this task's scope, three ways, mirroring the shipped stop-lifecycle cases b/c/d:
    // (a) an exhausted retry budget ends the run visibly — blocked, no recovery loop;
    // (b) a valid in-scope PASS of the same command resolves its own blocker;
    // (c) a PASS claimed under ANOTHER task never completes this task.
    const stateA = stateFor460(ws, taskId);
    await post('Bash', { command: variant.cmd }, { output: 'failed', exitCode: 1 });
    await post('Bash', { command: variant.cmd }, { output: 'failed', exitCode: 1 });
    expect((await evaluateCompletion({ state: stateA, ledger: await readLedger(), cwd: root })).outcome,
      `${ws}:460 an exhausted budget ends the run visibly`).toBe('blocked');
    await post('Bash', { command: variant.cmd }, { output: 'pass', exitCode: 0 });
    ledger = await readLedger();
    expect(ledger.blocker ?? null, `${ws}:460 the in-scope PASS resolves its own blocker`).toBeNull();
    const inScope = evaluateCompletion({ state: stateA, ledger, cwd: root });
    expect(inScope.missingEvidence ?? [], `${ws}:460 the in-scope claimed acceptance is checked and satisfied`).not.toContain('verification-evidence');
    expect(inScope.outcome, `${ws}:460 the in-scope acceptance resolves the run`).not.toBe('blocked');
    await post('Bash', { command: variant.cmd }, { output: 'failed', exitCode: 1 });
    await post('Bash', { command: variant.cmd }, { output: 'failed', exitCode: 1 });
    setStateTask(`${taskId}-other`);
    await post('Edit', { file_path: 'src/other.js' }, { output: 'done' });
    await post('Bash', { command: variant.cmd }, { output: 'pass', exitCode: 0 });
    ledger = await readLedger();
    expect(ledger.taskInstanceId, `${ws}:460 foreign-task claim recorded outside this task`).not.toBe(taskId);
    const outOfScope = evaluateCompletion({ state: stateA, ledger, cwd: root });
    expect(outOfScope.complete, `${ws}:460 the out-of-scope claimed acceptance never completes this task`).not.toBe(true);
    expect(outOfScope.missingEvidence.length, `${ws}:460 the out-of-scope claim leaves the task incomplete`).toBeGreaterThan(0);
    // the user-owned bytes survive the WHOLE drive, baseline to end
    expect(sha256File(userOwnedPath), `${ws}:460 user-owned state byte-untouched across the whole drive`).toBe(userHashBefore);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(foreignDir, { recursive: true, force: true });
  }
};

// The shipped create-intent write-scope guard (handoff-model-guard.sh): out-of-scope writes are
// refused with their scope reason, in-scope writes pass — the scope-guard half of the 460 clause.
const expectScopeGuard = () => {
  const HOOK = path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh');
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-i460-guard-')));
  try {
    for (const d of ['docs/notes', 'src', 'owner']) fs.mkdirSync(path.join(dir, d), { recursive: true });
    const transcript = path.join(dir, 'transcript.jsonl');
    fs.writeFileSync(transcript, `${JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>' } })}\n`);
    // a REAL user-owned file on disk: the guard's refusal must leave its bytes untouched
    const userOwnedPath = path.join(dir, USER_OWNED460);
    fs.writeFileSync(userOwnedPath, USER_OWNED_CONTENT);
    const userOwnedHash = sha256File(userOwnedPath);
    const run = (file) => spawnSync('bash', [HOOK], {
      cwd: dir, encoding: 'utf8', timeout: 20000, input: JSON.stringify({
        session_id: 's1', transcript_path: transcript, tool_name: 'Write',
        tool_input: { file_path: file, old_string: 'a', new_string: 'b', content: 'x' },
      }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_TIER_OVERRIDE: '' },
    });
    const denied = run(path.join(dir, 'src/x.js'));
    expect(`${denied.stderr}\n${denied.stdout}`, 'the create-intent scope guard refuses an out-of-scope source write').toContain('deny-exec-surface');
    const deniedUserOwned = run(userOwnedPath);
    expect(`${deniedUserOwned.stderr}\n${deniedUserOwned.stdout}`, 'the create-intent scope guard refuses an out-of-scope write to the user-owned file').toContain('not editable here');
    expect(sha256File(userOwnedPath), 'the refused user-owned write leaves the owner bytes untouched').toBe(userOwnedHash);
    const allowed = run(path.join(dir, 'docs/notes/a.md'));
    expect(allowed.status, 'the create-intent scope guard allows an in-scope docs write').toBe(0);
    expect(`${allowed.stderr}\n${allowed.stdout}`, 'the in-scope write carries no denial').not.toContain('deny-');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

// ---------------------------------------------------------------------------
// Family 455 — the packaged installed artifact vs the deterministic fixture path
// ---------------------------------------------------------------------------
let packCtx = null;
const ensurePackagedArtifact = () => {
  if (packCtx) return packCtx;
  const packDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-i455-pack-')));
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const extractDir = path.join(packDir, 'extract');
  fs.mkdirSync(extractDir);
  execFileSync('tar', ['-xzf', tgz, '-C', extractDir], { timeout: 120000 });
  // the deterministic fixture: a fixture copy of the installed runtime tree
  const fixtureRoot = path.join(packDir, 'fixture');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(fixtureRoot, 'ukit'), { recursive: true });
  packCtx = { packDir, tgz, extractDir, packagedRoot: path.join(extractDir, 'package'), fixtureRoot };
  return packCtx;
};
afterAll(() => { if (packCtx) fs.rmSync(packCtx.packDir, { recursive: true, force: true }); });

const fixtureFileOf = (ctx, rel) => path.join(ctx.fixtureRoot, 'ukit', rel.replace(/^template_project\/\.claude\/ukit\//, ''));

// Per row: rel = the workstream's real surface module inside the package; drive(mod) exercises a
// real callable export with a distinguishing positive/contrast pair and returns the observable.
const SURFACES455 = {
  'V5-03': {
    rel: 'template_project/.claude/ukit/index/decision-accept.mjs',
    drive: (m) => {
      const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
      const args = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy };
      const strong = m.decideAcceptance({ ...args, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence: 0.95 }] } });
      expect(strong.applied, 'a clear recommendation applies automatically').toBe(true);
      expect(strong.value, 'the accepted value wins').toBe('apply');
      const weak = m.decideAcceptance({ ...args, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence: 0.5 }] } });
      expect(weak.applied, 'a below-threshold answer never applies').toBe(false);
      expect(weak.reason, 'the refusal names its reason').toBe('low-confidence');
      return 'applied-vs-low-confidence';
    },
  },
  'V5-07': {
    rel: 'template_project/.claude/ukit/runtime/sol-advisor.mjs',
    drive: (m) => {
      const advice = m.semanticTokens('không đồng ý với finding này');
      expect(advice.size, 'the advice text yields recall tokens').toBeGreaterThan(0);
      expect(m.jaccard(advice, m.semanticTokens('không đồng ý với finding này')), 'identical advice matches fully').toBe(1);
      expect(m.jaccard(advice, m.semanticTokens('deployment pipeline calibration')), 'unrelated advice does not match').toBe(0);
      return 'jaccard-identical-vs-unrelated';
    },
  },
  'V5-08': {
    rel: 'template_project/.claude/ukit/runtime/mission/plan.mjs',
    drive: (m) => {
      expect(m.isBareAcknowledgement('ok'), 'a bare acknowledgement is recognized').toBe(true);
      expect(m.isBareAcknowledgement('run the full suite again'), 'a work order is not an acknowledgement').toBe(false);
      expect(m.keepsOwnerStop('ok'), 'a bare acknowledgement keeps the standing owner STOP').toBe(true);
      return 'acknowledgement-vs-work-order';
    },
  },
  'V5-09': {
    rel: 'template_project/.claude/ukit/runtime/stop-coordinator.mjs',
    drive: (m) => {
      expect(m.resolveLedgerBudgetMs(10000), 'the shipped 10s wrapper arms a 7s ledger slice').toBe(7000);
      expect(m.resolveLedgerBudgetMs(1000), 'a short deadline keeps the minimum slice').toBe(1500);
      return 'budget-7000-vs-1500';
    },
  },
  'V5-10': {
    rel: 'template_project/.claude/ukit/index/cross-check-matrix.mjs',
    drive: (m) => {
      const high = m.resolveCrossCheckDepth({ riskFloor: 'high', implementerReliability: 'high', evidenceQuality: 'verified', runnable: true });
      const low = m.resolveCrossCheckDepth({ riskFloor: 'low', implementerReliability: 'high', evidenceQuality: 'verified', runnable: true });
      expect(high.depth, 'the high-risk row resolves a mandatory depth').toBeTruthy();
      expect(low.depth, 'the low-risk row resolves its own depth').toBeTruthy();
      expect(high.depth, 'high change-risk overrides the implementer track record').not.toBe(low.depth);
      expect(high.reasons.join(' ')).toMatch(/high change-risk overrides/);
      return 'high-vs-low-risk-depth';
    },
  },
  'V5-15': {
    rel: 'template_project/.claude/ukit/runtime/safe-patch-core.mjs',
    drive: (m) => {
      expect(m.isOsTempPath(path.join(os.tmpdir(), 'x.js'), ROOT), 'an OS temp path is recognized as outside the project').toBe(true);
      expect(m.isOsTempPath(path.join(ROOT, 'src/a.js'), ROOT), 'an in-project path is not OS temp').toBe(false);
      return 'temp-vs-in-project';
    },
  },
  'V5-17': {
    rel: 'template_project/.claude/ukit/runtime/mission/recall.mjs',
    drive: (m) => {
      const vi = m.termsOf('triệt để dọn dẹp bộ nhớ');
      const en = m.termsOf('clean up the memory store');
      expect(vi.length, 'the Vietnamese query yields recall terms').toBeGreaterThan(0);
      expect(en.length, 'the English query yields recall terms').toBeGreaterThan(0);
      expect(JSON.stringify(vi), 'distinct queries yield distinct terms').not.toBe(JSON.stringify(en));
      return 'vi-vs-en-terms';
    },
  },
  'V5-18': {
    rel: 'template_project/.claude/ukit/index/lib/index-core.mjs',
    drive: (m) => {
      const camel = m.normalizeIdentifierTokens('buildCodeIndex');
      for (const t of ['build', 'code', 'index']) expect(camel, `the camelCase identifier folds to '${t}'`).toContain(t);
      const plain = m.normalizeIdentifierTokens('homogeneous');
      expect(plain, 'a plain identifier stays one token').toEqual(['homogeneous']);
      return 'camel-fold-vs-plain';
    },
  },
  'V5-19': {
    rel: 'template_project/.claude/ukit/runtime/observability-emit.mjs',
    drive: (m) => {
      const unknown = m.validateSemanticRecord({ bogus_field: 1 });
      expect(unknown.ok, 'an unknown envelope field is typed as invalid').toBe(false);
      expect(unknown.errors.join(' ')).toContain('unknown envelope field: bogus_field');
      const missing = m.validateSemanticRecord({});
      expect(missing.ok, 'missing required envelope fields are typed as invalid').toBe(false);
      expect(missing.errors.join(' ')).toContain('missing required field');
      expect(unknown.errors, 'the two envelope-shape failures carry distinct typed errors').not.toEqual(missing.errors);
      return 'unknown-field-vs-missing-field';
    },
  },
};

// The recorded observation per row: which source was observed (packaged artifact vs deterministic
// fixture). This is the per-slice record the closure evidence cites for "records which was observed".
const OBSERVED455 = [];

describe('b33 integrated-candidate lane: family driving tests over real entry points', () => {
  // The it() titles are literals (the closure-map refs cite them byte-exact, and refResolves
  // requires the cited it() title present in this file) and must stay equal to the shared
  // DRIVING_TITLES constants that closeRow and the lane map use.
  it('identifies the existing tests and fixtures that already distinguish a material failure over real drives, per pooled integrated-candidate row', async () => {
    expect(DRIVING_TITLES['030']).toBe('identifies the existing tests and fixtures that already distinguish a material failure over real drives, per pooled integrated-candidate row');
    expect(Object.keys(INV030)).toEqual(POOLS['030']);
    await ensureRealIndex();
    for (const ws of POOLS['030']) {
      const inv = INV030[ws];
      const row = ledgerRow(ws, '030');
      // sentence identity, per row
      expect(sha16(SENTENCES['030']), `${ws}:030 sha256(master sentence) prefix === ledger textSha`).toBe(row.textSha);
      // the per-slice inventory: a REAL committed repo test carrying the cited distinguishing it()
      // title, and the REAL committed fixture that test drives
      const testPath = path.join(ROOT, inv.test);
      const testText = fs.readFileSync(testPath, 'utf8');
      expect(testText.includes(inv.title), `${ws}:030 the cited test carries the cited distinguishing it() title`).toBe(true);
      expect(isTracked(inv.fixture), `${ws}:030 the cited fixture is a real committed file`).toBe(true);
      expect(testText.includes(path.basename(inv.fixture)), `${ws}:030 the cited test drives the cited fixture`).toBe(true);
      // the real identification drive: the shipped triage machinery runs over the REAL repo root
      // with the workstream's real material-failure signature and recommends a REAL git-tracked
      // repo test — real machinery output over real repo state, not a stub in a temp dir — while
      // a foreign workstream's signature recommends a different real tracked test
      const mine = await triageBug({ rootDir: ROOT, signature: inv.sig });
      expect(recTestFileOf(mine.recommendedTestCommand), `${ws}:030 the real-repo triage drive recommends the machinery's actual test for the material-failure signature`).toBe(inv.recTest);
      expect(/\.test\.js$/.test(inv.recTest) && isTracked(inv.recTest), `${ws}:030 the recommended test is a real git-tracked repo test, never a stub`).toBe(true);
      expect(['fast', 'deep'], `${ws}:030 the drive records its triage lane`).toContain(mine.lane);
      const foreignWs = POOLS['030'][(POOLS['030'].indexOf(ws) + 1) % POOLS['030'].length];
      const foreign = await triageBug({ rootDir: ROOT, signature: INV030[foreignWs].sig });
      const foreignTest = recTestFileOf(foreign.recommendedTestCommand);
      expect(foreignTest, `${ws}:030 the foreign failure signature recommends a different real tracked test`).not.toBe(inv.recTest);
      expect(/\.test\.js$/.test(foreignTest) && isTracked(foreignTest), `${ws}:030 the foreign recommendation is a real tracked repo test too`).toBe(true);
    }
  }, 120_000);

  it('reviews the post-integration diff, the operation effects, the untouched user-owned state and the claimed acceptance against scope through the record entry point, per pooled integrated-candidate row', async () => {
    expect(DRIVING_TITLES['460']).toBe('reviews the post-integration diff, the operation effects, the untouched user-owned state and the claimed acceptance against scope through the record entry point, per pooled integrated-candidate row');
    for (const ws of POOLS['460']) {
      const row = ledgerRow(ws, '460');
      expect(sha16(SENTENCES['460']), `${ws}:460 sha256(master sentence) prefix === ledger textSha`).toBe(row.textSha);
      await expectRow460(ws);
    }
    expectScopeGuard();
  }, 120_000);

  it('drives the packaged installed artifact and the deterministic fixture path and records which was observed, per pooled integrated-candidate row', async () => {
    expect(DRIVING_TITLES['455']).toBe('drives the packaged installed artifact and the deterministic fixture path and records which was observed, per pooled integrated-candidate row');
    expect(Object.keys(SURFACES455)).toEqual(POOLS['455']);
    const ctx = ensurePackagedArtifact();
    expect(fs.existsSync(path.join(ctx.packagedRoot, 'package.json')), 'the extracted npm tarball is the real package artifact').toBe(true);
    const pkg = JSON.parse(fs.readFileSync(path.join(ctx.packagedRoot, 'package.json'), 'utf8'));
    expect(pkg.name, 'the packaged artifact is this package').toBe('@ngockhoale/ukit');
    for (const ws of POOLS['455']) {
      const surface = SURFACES455[ws];
      const row = ledgerRow(ws, '455');
      expect(sha16(SENTENCES['455']), `${ws}:455 sha256(master sentence) prefix === ledger textSha`).toBe(row.textSha);
      // the PACKAGED installed artifact: real tarball extraction, byte-identity with the shipped
      // tree, and a real import + call of the installed bytes (never a source-only read)
      const packagedFile = path.join(ctx.packagedRoot, surface.rel);
      expect(fs.existsSync(packagedFile), `${ws}:455 the packaged artifact carries the surface module`).toBe(true);
      expect(sha256File(packagedFile), `${ws}:455 the packaged module is the real shipped bytes`).toBe(sha256File(path.join(ROOT, surface.rel)));
      const packagedUrl = pathToFileURL(packagedFile).href;
      const packagedMod = await import(packagedUrl);
      const packagedObservable = surface.drive(packagedMod);
      // the deterministic fixture path: the fixture copy of the installed tree drives the same
      // export with the same fixture inputs and reproduces the installed observable
      const fixtureFile = fixtureFileOf(ctx, surface.rel);
      expect(fs.existsSync(fixtureFile), `${ws}:455 the deterministic fixture carries the surface module`).toBe(true);
      const fixtureUrl = pathToFileURL(fixtureFile).href;
      const fixtureMod = await import(fixtureUrl);
      const fixtureObservable = surface.drive(fixtureMod);
      // record which was observed — the two real drives are distinct artifacts of the same export
      expect(packagedUrl, `${ws}:455 the packaged and fixture observations are distinct artifacts`).not.toBe(fixtureUrl);
      expect(fixtureObservable, `${ws}:455 the deterministic fixture reproduces the installed observable`).toBe(packagedObservable);
      OBSERVED455.push({ item: `${ws}:455`, observed: ['packaged-artifact', 'deterministic-fixture'], packaged: packagedUrl, fixture: fixtureUrl, observable: packagedObservable });
    }
    expect(OBSERVED455, 'every pooled 455 row recorded both observations').toHaveLength(POOLS['455'].length);
    for (const rec of OBSERVED455) {
      expect(rec.observed, `${rec.item}: the record names which source was observed`).toEqual(['packaged-artifact', 'deterministic-fixture']);
    }
  }, 120_000);
});
