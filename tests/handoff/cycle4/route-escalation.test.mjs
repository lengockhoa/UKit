#!/usr/bin/env node
/**
 * route-escalation.test.mjs
 * TDD tests for TASK-009: route-task.mjs consumes the existing repeatCount signal to emit
 * `escalatedTier` (+ `escalationReason`) alongside — never instead of — `modelTier`.
 *
 * Plain Node script (node:assert/strict), NOT a vitest spec. Prints "route-escalation OK" on
 * success. Spawns the CLI (`.claude/ukit/index/route-task.mjs`) with execFileSync and asserts on
 * stdout, mirroring tests/handoff/cycle3/route-tier.test.mjs and
 * tests/handoff/cycle4/route-vision.test.mjs.
 *
 * --- Fixture note (deviates from the task doc's literal wording) ---------------------------
 * The task's Test Cases table says "seed a route-audit.json at a known repeatCount". In the real
 * source, `.ukit/storage/cache/route-audit.json` is write-only (an append-only audit log via
 * appendRouteAuditEntry) — nothing in route-task.mjs ever reads it back. The actual signal that
 * feeds `repeatCount` is `previousRouteSummary.continuationState`, read from the *shared route
 * state* file `.claude/ukit/skill-router-state.json` (see route-task.mjs main(), `previousState`).
 * So these tests seed THAT file directly with a `continuationState` at a known `repeatCount`, and
 * a deliberately-mismatched `requestKey` so the CLI's direct-reuse shortcut (which would just
 * replay the old output verbatim, never recomputing) is skipped and a fresh route + advancement
 * happens. `.claude/ukit/route-cache.json` is cleared too so the "cachedRouteState" rescue branch
 * (a second, different recompute path) doesn't also fire. This exercises the exact same
 * `advanceContinuationState` / escalation code path a real stuck debug loop would hit.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const routeTaskPath = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'route-task.mjs');
const templateRouteTaskPath = path.join(worktreeRoot, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const liveConfigPath = path.join(worktreeRoot, '.ukit', 'storage', 'config.json');
const sharedStatePath = path.join(worktreeRoot, '.claude', 'ukit', 'skill-router-state.json');
const routeCachePath = path.join(worktreeRoot, '.claude', 'ukit', 'route-cache.json');

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data));
}

// sharedStatePath/routeCachePath are live route memory in whatever tree this runs in, and
// CLAUDE.md tells the agent to reuse them. Snapshot the originals once and restore on exit —
// including on an assertion failure, since an uncaught exception still fires 'exit'.
// output-history.json feeds `recent-output` into the route summary and grows on every CLI
// invocation, so leaving it in place makes contract classification drift between runs.
// Clear it alongside the route caches and restore it with them.
const outputHistoryPath = path.join(worktreeRoot, '.ukit', 'storage', 'cache', 'output-history.json');

const cacheSnapshots = [sharedStatePath, routeCachePath, outputHistoryPath].map((f) => ({
  file: f,
  bytes: (() => { try { return fs.readFileSync(f); } catch { return null; } })(),
}));

process.on('exit', () => {
  for (const { file, bytes } of cacheSnapshots) {
    try {
      if (bytes !== null) fs.writeFileSync(file, bytes);
      else fs.rmSync(file, { force: true });
    } catch { /* best effort */ }
  }
});

function clearCaches() {
  writeJson(sharedStatePath, {});
  writeJson(routeCachePath, {});
  try { fs.rmSync(outputHistoryPath, { force: true }); } catch { /* ignore */ }
}

/**
 * Seeds the shared route state with a continuationState at `repeatCount - 1` so that the next CLI
 * invocation (same prompt/reasons/nextMilestone -> sameMilestone === true) advances it to exactly
 * `repeatCount`. `reasons` + `nextMilestone` must match what buildContinuationState() will freshly
 * compute for the given prompt (discovered empirically per fixture below).
 */
function seedPreviousContinuationState({ reasons, nextMilestone, repeatCount, prompt }) {
  writeJson(sharedStatePath, {
    requestKey: 'STALE-BOGUS-KEY-route-escalation-test',
    // ae0f4f9b9 (repeat count per task): a previous route counts only for the same task or the same request asked
    // again, so the seed names the prompt it was routed for.
    routingContext: { lastExplicitUserPromptText: prompt },
    routeSummary: {
      continuationState: {
        required: true,
        reasons,
        doneLanguageBlocked: true,
        stopAllowedOnlyFor: ['real-blocker'],
        nextMilestone,
        repeatCount: Math.max(0, repeatCount - 1),
        stuckRisk: null,
        rescueMode: null,
        wideningBlocked: false,
        milestonePriority: 'normal',
      },
    },
  });
  writeJson(routeCachePath, {});
}

function runRouteTask(prompt, { args = [], env = {}, stripDefaultEnv = true } = {}) {
  const baseEnv = { ...process.env };
  if (stripDefaultEnv) {
    delete baseEnv.ANTHROPIC_BASE_URL;
    delete baseEnv.OPENAI_BASE_URL;
    delete baseEnv.UKIT_TEST_HOME;
    delete baseEnv.UKIT_TEST_ROOT;
  }
  // Deterministic non-smart main session: the ambient harness/model must not decide whether
  // the router emits a tier hand-off. Callers may still override.
  const fullEnv = { ...baseEnv, ANTHROPIC_MODEL: 'claude-sonnet-4-5', UKIT_HARNESS: 'claude-code', ...env };
  // Pin the router's root to the test's own worktree: the seeded shared state
  // (sharedStatePath) lives under worktreeRoot, so the router must read it from there.
  const rootArgs = args.some((a) => a === '--root' || String(a).startsWith('--root='))
    ? []
    : ['--root', worktreeRoot];
  return execFileSync('node', [routeTaskPath, prompt, ...rootArgs, ...args], {
    cwd: worktreeRoot,
    encoding: 'utf8',
    env: fullEnv,
    timeout: 30000,
  });
}

/**
 * Discovers the reasons/nextMilestone the router actually computes for a prompt *in this
 * environment*, instead of hardcoding them. `buildContinuationState()` folds in live cache
 * state (output-history, prior route summaries), so a fixture tuned inside a pristine
 * worktree does not reproduce in the main tree — seeding a mismatched milestone makes
 * `sameMilestone` false, repeatCount resets, and escalation never fires. Discovering the
 * pair at runtime keeps `sameMilestone === true` wherever the suite runs.
 */
function discoverContinuation(fixture) {
  if (fixture.discovered) return fixture.discovered;
  clearCaches();
  runRouteTask(fixture.prompt, { args: fixture.args ?? [] });
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(sharedStatePath, 'utf8'));
  } catch { /* fall through to the assert below */ }
  const cs = state?.routeSummary?.continuationState;
  assert.ok(
    cs && cs.required && Array.isArray(cs.reasons) && cs.nextMilestone,
    `fixture "${fixture.prompt}" did not produce a continuationState to escalate from.\nGot: ${JSON.stringify(cs)}`,
  );
  fixture.discovered = { reasons: cs.reasons, nextMilestone: cs.nextMilestone };
  return fixture.discovered;
}

/** Runs the CLI at a specific repeatCount for a given fixture prompt/reasons/nextMilestone. */
function runAtRepeatCount(fixture, repeatCount, extraArgs = []) {
  const { reasons, nextMilestone } = discoverContinuation(fixture);
  seedPreviousContinuationState({ reasons, nextMilestone, repeatCount, prompt: fixture.prompt });
  return runRouteTask(fixture.prompt, { args: [...(fixture.args ?? []), ...extraArgs] });
}

// --- Fixtures (one per contract tier we need); continuation pair discovered at runtime ------
const FIND_CAUSE_CODE = {
  // "bug" routes to debugging-toolkit, which a default install ships. Without a matched skill the
  // router falls through to `next: inspect-structure` (systematic-debugging is not installed by
  // default), which is outside the rescue/safety next actions this suite asserts.
  prompt: 'root cause the flaky timeout bug across the runtime adapters',
  args: [],
  expectedModelTier: 'code',
};
const TINY_FIX_LITE = {
  prompt: 'rename the button label to Submit in src/app.js',
  args: ['--target', 'src/app.js', '--type', 'trivial'],
  expectedModelTier: 'lite',
};
const REVIEW_RELEASE_SMART = {
  prompt: 'review this release for production readiness',
  args: [],
  expectedModelTier: 'smart',
};

// Swap the live config, restore byte-for-byte after. Mirrors route-vision.test.mjs's
// withLiveConfig — never deletes .ukit/storage/ without restoring what was there before.
function withLiveConfig(fixture, fn) {
  const original = fs.existsSync(liveConfigPath) ? fs.readFileSync(liveConfigPath) : null;
  const createdDirs = [];
  for (const dir of [path.join(worktreeRoot, '.ukit'), path.join(worktreeRoot, '.ukit', 'storage')]) {
    if (!fs.existsSync(dir)) createdDirs.push(dir);
  }
  try {
    if (fixture === undefined) {
      // "absent" -> remove the file entirely (still restored in finally).
      try { fs.rmSync(liveConfigPath); } catch { /* already absent */ }
    } else {
      writeJson(liveConfigPath, fixture);
    }
    return fn();
  } finally {
    if (original !== null) {
      fs.writeFileSync(liveConfigPath, original);
    } else {
      try { fs.rmSync(liveConfigPath); } catch { /* ignore */ }
      for (const dir of createdDirs.reverse()) {
        try { fs.rmdirSync(dir); } catch { /* non-empty or shared: leave it */ }
      }
    }
  }
}

let passCount = 0;
function check(name, fn) {
  clearCaches();
  fn();
  passCount += 1;
  process.stderr.write(`PASS: ${name}\n`);
}

// --- Test 1: repeatCount 1 -> no escalation ---------------------------------------------------
check('repeatCount 1 -> no escalation', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 1);
  assert.doesNotMatch(stdout, /escalatedTier/, `expected no escalatedTier line.\nGot:\n${stdout}`);
  assert.match(stdout, /modelTier:\s*code/, `expected modelTier: code unchanged.\nGot:\n${stdout}`);
});

// --- Test 2: repeatCount 2 -> exactly one rung (code -> smart) --------------------------------
check('repeatCount 2 -> exactly one rung', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 2);
  assert.match(stdout, /modelTier:\s*code/, `expected modelTier: code.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*smart/, `expected escalatedTier: smart.\nGot:\n${stdout}`);
});

// --- Test 3: escalationReason is emitted --------------------------------------------------------
check('escalationReason contains repeat-count and threshold', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 2);
  assert.match(stdout, /escalationReason:.*repeat-count=2/, `expected repeat-count=2 in reason.\nGot:\n${stdout}`);
  assert.match(stdout, /escalationReason:.*threshold=2/, `expected threshold=2 in reason.\nGot:\n${stdout}`);
});

// --- Test 4: modelTier preserved alongside escalatedTier ---------------------------------------
check('modelTier preserved alongside escalatedTier', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 2);
  assert.match(stdout, /modelTier:\s*code/, `expected modelTier: code.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*smart/, `expected escalatedTier: smart.\nGot:\n${stdout}`);
});

// --- Test 5 (CRITICAL): repeatCount 5 -> still capped at smart, no crash -----------------------
check('repeatCount 5 -> still capped at smart', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 5);
  assert.match(stdout, /escalatedTier:\s*smart/, `expected escalatedTier: smart.\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /escalatedTier:\s*(?!smart)\S+/, `no value beyond smart allowed.\nGot:\n${stdout}`);
});

// --- Test 6 (CRITICAL): tiny-fix at 2 -> lite -> code, NOT smart --------------------------------
check('tiny-fix at repeatCount 2 -> lite to code, not smart', () => {
  const stdout = runAtRepeatCount(TINY_FIX_LITE, 2);
  assert.match(stdout, /modelTier:\s*lite/, `expected modelTier: lite.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*code/, `expected escalatedTier: code (one rung, not smart).\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /escalatedTier:\s*smart/, `must NOT jump straight to smart.\nGot:\n${stdout}`);
});

// --- Test 7: review-release at 3 -> stays smart (already at cap) -------------------------------
check('review-release at repeatCount 3 -> stays smart (already at cap)', () => {
  const stdout = runAtRepeatCount(REVIEW_RELEASE_SMART, 3);
  assert.match(stdout, /modelTier:\s*smart/, `expected modelTier: smart.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*smart/, `expected escalatedTier: smart (still, at cap).\nGot:\n${stdout}`);
});

// --- Test 8: custom debugLoopThreshold honoured -------------------------------------------------
check('custom debugLoopThreshold honoured', () => {
  withLiveConfig({
    orchestration: {
      escalation: { enabled: true, debugLoopThreshold: 4, tierOrder: ['lite', 'code', 'smart'], cap: 'smart' },
    },
  }, () => {
    clearCaches();
    const under = runAtRepeatCount(FIND_CAUSE_CODE, 3);
    assert.doesNotMatch(under, /escalatedTier/, `repeatCount 3 < threshold 4 must not escalate.\nGot:\n${under}`);
    clearCaches();
    const at = runAtRepeatCount(FIND_CAUSE_CODE, 4);
    assert.match(at, /escalatedTier:\s*smart/, `repeatCount 4 === threshold 4 must escalate.\nGot:\n${at}`);
  });
});

// --- Test 9: escalation.enabled false -> never escalates -----------------------------------------
check('escalation.enabled false -> never escalates', () => {
  withLiveConfig({
    orchestration: {
      escalation: { enabled: false, debugLoopThreshold: 2, tierOrder: ['lite', 'code', 'smart'], cap: 'smart' },
    },
  }, () => {
    for (const rc of [1, 2, 5]) {
      clearCaches();
      const stdout = runAtRepeatCount(FIND_CAUSE_CODE, rc);
      assert.doesNotMatch(stdout, /escalatedTier/, `enabled:false must never escalate (repeatCount ${rc}).\nGot:\n${stdout}`);
    }
  });
});

// --- Test 10 (CRITICAL): config absent -> today's literals (2/3), byte-behaviour identical -----
check('config absent -> behaves like today\'s hardcoded 2/3', () => {
  withLiveConfig(undefined, () => {
    clearCaches();
    const rc1 = runAtRepeatCount(FIND_CAUSE_CODE, 1);
    assert.doesNotMatch(rc1, /escalatedTier/, `repeatCount 1 must not escalate with no config.\nGot:\n${rc1}`);
    assert.doesNotMatch(rc1, /stuckRisk/i, `no visible stuckRisk regression expected in stdout at repeatCount 1.\nGot:\n${rc1}`);
    clearCaches();
    const rc2 = runAtRepeatCount(FIND_CAUSE_CODE, 2);
    assert.match(rc2, /escalatedTier:\s*smart/, `repeatCount 2 must escalate with default threshold 2 (no config present).\nGot:\n${rc2}`);
  });
});

// --- Test 11: missing route state -> no escalation, no crash ------------------------------------
check('missing shared route state -> no escalation, no crash, exit 0', () => {
  try { fs.rmSync(sharedStatePath); } catch { /* ignore */ }
  try { fs.rmSync(routeCachePath); } catch { /* ignore */ }
  let stdout;
  let threw = false;
  try {
    stdout = runRouteTask(FIND_CAUSE_CODE.prompt, { args: FIND_CAUSE_CODE.args });
  } catch (err) {
    threw = true;
    stdout = `${err.stdout ?? ''}${err.stderr ?? ''}`;
  }
  assert.equal(threw, false, `must exit 0 with no prior state.\nOutput:\n${stdout}`);
  assert.doesNotMatch(stdout, /escalatedTier/, `first-ever run must not escalate.\nGot:\n${stdout}`);
});

// --- Test 12: corrupt shared route state -> degrade, no crash, no escalation --------------------
check('corrupt shared route state -> degrades silently, no crash', () => {
  fs.mkdirSync(path.dirname(sharedStatePath), { recursive: true });
  fs.writeFileSync(sharedStatePath, '{{{not json');
  writeJson(routeCachePath, {});
  let stdout;
  let threw = false;
  try {
    stdout = runRouteTask(FIND_CAUSE_CODE.prompt, { args: FIND_CAUSE_CODE.args });
  } catch (err) {
    threw = true;
    stdout = `${err.stdout ?? ''}${err.stderr ?? ''}`;
  }
  assert.equal(threw, false, `must exit 0 on corrupt state.\nOutput:\n${stdout}`);
  assert.doesNotMatch(stdout, /escalatedTier/, `corrupt state must not escalate.\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /at Object|at Module|\.mjs:\d+/, `must not leak a stack trace to stdout.\nGot:\n${stdout}`);
});

// --- Test 13: escalatedTier is never "vision" across all fixtures --------------------------------
check('escalatedTier is never "vision"', () => {
  for (const [fixture, rc] of [[FIND_CAUSE_CODE, 2], [FIND_CAUSE_CODE, 5], [TINY_FIX_LITE, 2], [REVIEW_RELEASE_SMART, 3]]) {
    clearCaches();
    const stdout = runAtRepeatCount(fixture, rc);
    const match = stdout.match(/escalatedTier:\s*(\S+)/);
    if (match) {
      assert.ok(['lite', 'code', 'smart'].includes(match[1]), `escalatedTier must be lite/code/smart, got ${match[1]}`);
    }
  }
});

// --- Test 14: escalation + visionLane coexist -----------------------------------------------------
check('escalation and visionLane coexist', () => {
  const visionFixture = {
    prompt: 'root cause the flaky rendering of ./docs/shot.png timeout across adapters',
    args: [],
  };
  // Discover the fresh (repeatCount 1) reasons/nextMilestone for this vision-bearing prompt first.
  clearCaches();
  const firstRun = runRouteTask(visionFixture.prompt, { args: visionFixture.args });
  assert.match(firstRun, /visionLane:\s*true/, `expected visionLane: true on first run.\nGot:\n${firstRun}`);
  const seeded = JSON.parse(fs.readFileSync(sharedStatePath, 'utf8'));
  const cs = seeded.routeSummary?.continuationState;
  assert.ok(cs?.required, `expected a required continuationState to seed from.\nGot:\n${JSON.stringify(seeded)}`);
  seedPreviousContinuationState({ reasons: cs.reasons, nextMilestone: cs.nextMilestone, repeatCount: 2, prompt: visionFixture.prompt });
  const stdout = runRouteTask(visionFixture.prompt, { args: visionFixture.args });
  assert.match(stdout, /modelTier:\s*(lite|code|smart)/, `expected modelTier line.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*(lite|code|smart)/, `expected escalatedTier line.\nGot:\n${stdout}`);
  assert.match(stdout, /visionLane:\s*true/, `expected visionLane: true alongside escalation.\nGot:\n${stdout}`);
});

// --- Test 15: stuckRisk / rescueMode / wideningBlocked semantics unchanged (regression) ----------
check('stuckRisk/rescueMode/wideningBlocked unchanged at repeatCount 1,2,3', () => {
  // repeatCount 1: no rescue/no stuck risk (route-task.mjs doesn't print these directly, so we
  // assert indirectly via absence/presence of escalatedTier + the documented pre-change formula:
  // rescueMode/stuckRisk trigger at >=2/>=3 by default, exactly like before this change).
  clearCaches();
  const rc1 = runAtRepeatCount(FIND_CAUSE_CODE, 1);
  assert.doesNotMatch(rc1, /escalatedTier/, `repeatCount 1 must show no escalation (rescueMode/stuckRisk both null pre-change).\nGot:\n${rc1}`);

  // Repeat-count escalation must still fire at 2 and 3. The next action is either the rescue
  // action (execute-current-milestone) or, when the current execution policy requires a human
  // confirmation for broad/risky verification, ask-user-confirmation. The safety confirmation is
  // never overridden by the rescue count, so both are accepted; escalation evidence is required.
  // At repeat 2 the escalation reason is the repeat count; at repeat 3 the stuck-risk source
  // (level=high) takes the reason slot, so the expected reason depends on the level.
  const expectedReason = (n) => (n >= 3 ? /escalationReason:\s*stuck-risk: level=high\b/ : new RegExp(`escalationReason:\\s*repeat-count=${n}\\b`));
  const assertRepeatEscalation = (out, n) => {
    assert.match(out, /escalatedTier:\s*smart/, `repeatCount ${n} must escalate to smart.\nGot:\n${out}`);
    assert.match(out, expectedReason(n), `repeatCount ${n} must record its escalation reason.\nGot:\n${out}`);
    // Contract (route-task.mjs applyRescueBiasToRouteSummary): the rescue action is forced ONLY when
    // the continuation reasons include missing-write-evidence. For other reasons (e.g.
    // pending-bounded-context, whose rescue is the bounded targeted-verification/context step) the
    // next action depends on installed skills + index state, so only require that a next action is
    // emitted and, for write-evidence, the rescue/safety action.
    if (discoverContinuation(FIND_CAUSE_CODE).reasons.includes('missing-write-evidence')) {
      assert.match(out, /next:\s*(execute-current-milestone|ask-user-confirmation)\b/, `repeatCount ${n} must emit a rescue or safety-confirmation next action.\nGot:\n${out}`);
    } else {
      assert.match(out, /^next:\s*\S+/m, `repeatCount ${n} must emit a next action.\nGot:\n${out}`);
    }
  };

  clearCaches();
  const rc2 = runAtRepeatCount(FIND_CAUSE_CODE, 2);
  assertRepeatEscalation(rc2, 2);

  clearCaches();
  const rc3 = runAtRepeatCount(FIND_CAUSE_CODE, 3);
  assertRepeatEscalation(rc3, 3);
});

// --- Test 17: TASK-007 vision tests still pass --------------------------------------------------
check('route-vision tests still pass', () => {
  const visionPath = path.join(worktreeRoot, 'tests', 'handoff', 'cycle4', 'route-vision.test.mjs');
  const result = execFileSync('node', [visionPath], { cwd: worktreeRoot, encoding: 'utf8' });
  assert.match(result, /route-vision OK/, `route-vision test must pass.\nGot:\n${result}`);
});

// --- Test 18: mirror parity -----------------------------------------------------------------------
check('mirror parity: the two copies are byte-identical', () => {
  const a = fs.readFileSync(routeTaskPath);
  const b = fs.readFileSync(templateRouteTaskPath);
  assert.ok(a.equals(b), 'template_project/.claude/ukit/index/route-task.mjs must be byte-identical to .claude/ukit/index/route-task.mjs');
});

// --- WS-E tier-role wiring: tierLane hand-off instruction -------------------------------------
// `code` is the DEFAULT implementation lane -> no instruction (silence keeps hooks smooth).
// lite/smart contracts get an explicit hand-off instruction; an ESCALATED tier overrides the
// contract tier in the lane (code escalated from lite is still the default lane -> silent).

check('WS-E: lite tiny-fix contract (disallow) stays inline — no hand-off tierLane', () => {
  const stdout = runRouteTask(TINY_FIX_LITE.prompt, { args: TINY_FIX_LITE.args });
  assert.match(stdout, /modelTier:\s*lite/, `expected modelTier: lite.\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /tierLane:/, `tiny-fix must not spawn a worker.\nGot:\n${stdout}`);
});

check('WS-E: code contract (default lane) emits no tierLane line', () => {
  const stdout = runRouteTask(FIND_CAUSE_CODE.prompt, { args: FIND_CAUSE_CODE.args });
  assert.match(stdout, /modelTier:\s*code/, `expected modelTier: code.\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /tierLane:/, `default code lane must stay silent.\nGot:\n${stdout}`);
});

check('WS-E: smart contract emits a smart hand-off tierLane', () => {
  const stdout = runRouteTask(REVIEW_RELEASE_SMART.prompt, { args: REVIEW_RELEASE_SMART.args });
  assert.match(stdout, /modelTier:\s*smart/, `expected modelTier: smart.\nGot:\n${stdout}`);
  assert.match(stdout, /tierLane: This task needs Tier 3 judgment: give the read-only smart-tier agent \(code-reviewer\)/, `expected a smart direction tierLane instruction.\nGot:\n${stdout}`);
});

check('WS-E: escalated tier overrides the contract tier in tierLane', () => {
  const stdout = runAtRepeatCount(FIND_CAUSE_CODE, 2);
  assert.match(stdout, /modelTier:\s*code/, `expected modelTier: code.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*smart/, `expected escalatedTier: smart.\nGot:\n${stdout}`);
  assert.match(stdout, /tierLane: Repeated failure evidence escalated this task: give the read-only smart-tier agent \(ukit-deep-reasoner\)/, `tierLane must follow the escalated tier, not the contract tier.\nGot:\n${stdout}`);
});

check('WS-E: escalation into code (from lite) stays a silent default lane', () => {
  const stdout = runAtRepeatCount(TINY_FIX_LITE, 2);
  assert.match(stdout, /modelTier:\s*lite/, `expected modelTier: lite.\nGot:\n${stdout}`);
  assert.match(stdout, /escalatedTier:\s*code/, `expected escalatedTier: code.\nGot:\n${stdout}`);
  assert.doesNotMatch(stdout, /tierLane:/, `escalated code is still the default lane; must stay silent.\nGot:\n${stdout}`);
});

check('WS-E/WS-C: persisted route state carries tierLane and expectedSourceFiles', () => {
  runRouteTask('implement export feature in payments module', { args: ['--target', 'src/payments.js'] });
  const state = JSON.parse(fs.readFileSync(sharedStatePath, 'utf8'));
  const rs = state?.routeSummary ?? {};
  assert.equal(rs.executionMode, 'local-build', `expected local-build.\nGot: ${rs.executionMode}`);
  assert.equal(rs.tierLane?.tier, 'code', `expected persisted tierLane.tier code.\nGot: ${JSON.stringify(rs.tierLane)}`);
  assert.equal(rs.tierLane?.defaultLane, true, 'code lane must be marked defaultLane');
  assert.deepEqual(
    rs.expectedSourceFiles,
    ['src/payments.js'],
    `expectedSourceFiles must survive compactRouteSummary so the completion ledger can gate on it.\nGot: ${JSON.stringify(rs.expectedSourceFiles)}`,
  );
});

// --- cleanup ---------------------------------------------------------------------------------------
clearCaches();

assert.equal(passCount, 23, `expected 23 passing checks, got ${passCount}`);
console.log('route-escalation OK');
