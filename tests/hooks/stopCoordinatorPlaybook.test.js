import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';
import {
  evaluateCompletion,
  recordExecutionReceipt,
  readExecutionLedger,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { evaluateStopReviewPolicy, coordinateStopDecisions } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

// TASK-009 (BL-011): bug-fix playbook completion floor. A green verdict on a
// `playbookId: bug-fix` route requires repro-before (fail) + repro-after (pass)
// receipts on the same surface plus a named root cause in the exec-ledger; an
// unreproducible defect ends INCONCLUSIVE with attempts + the runtime-forensics
// follow-on named — never a fabricated pass. The predicate is scoped to
// bug-fix: every other route keeps today's generic completion behavior
// (false-block = 0 on the P2 gate).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(root, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
const RUNTIME_DIR = path.join(root, 'template_project/.claude/ukit/runtime');

const BUGFIX_STATE = {
  requestKey: 'req-bugfix',
  routingContext: { lastExplicitUserPromptText: 'fix the Save button no-op' },
  routeSummary: {
    executionMode: 'find-cause',
    playbookId: 'bug-fix',
    executionContract: {
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
  },
};

const SYMPTOM_PATCH_LEDGER = {
  // Edit receipts + a green test, but no repro-before/repro-after/root-cause.
  writeAttempted: true,
  writeSucceeded: true,
  verificationAttempted: true,
  verificationSucceeded: true,
  targetedVerificationSucceeded: true,
  receipts: [
    { ts: 1, kind: 'write', success: true, file: 'src/save.ts' },
    {
      ts: 2,
      kind: 'verification',
      success: true,
      command: 'yarn test tests/save.test.ts',
      exitCode: 0,
      scope: 'targeted',
    },
  ],
};

// E-05/F-04-style fully-evidenced fix: failing repro on the same surface,
// fix, passing repro, and a named root-cause mechanism.
const FULL_FLOOR_LEDGER = {
  writeAttempted: true,
  writeSucceeded: true,
  verificationAttempted: true,
  verificationSucceeded: true,
  verificationFailed: true,
  receipts: [
    {
      ts: 1,
      kind: 'verification',
      success: false,
      command: 'node scripts/repro-save.mjs',
      exitCode: 1,
      evidence: { class: 'repro-before', surface: 'bash:node scripts/repro-save.mjs' },
    },
    { ts: 2, kind: 'write', success: true, file: 'src/save.ts' },
    {
      ts: 3,
      kind: 'verification',
      success: true,
      command: 'node scripts/repro-save.mjs',
      exitCode: 0,
      evidence: { class: 'repro-after', surface: 'bash:node scripts/repro-save.mjs' },
    },
    {
      ts: 4,
      kind: 'verification',
      success: true,
      command: 'node scripts/repro-save.mjs --trace',
      exitCode: 0,
      evidence: {
        class: 'behavioral-check',
        claim: 'root cause: stale click listener bound before mount',
      },
    },
  ],
};

describe('bug-fix completion floor (TASK-009, BL-011)', () => {
  it('regression: a green verdict is impossible without repro receipts and a named root cause', () => {
    // RED before: this ledger (edits + green verification, zero repro
    // evidence) released as complete. The floor must name the missing
    // evidence instead.
    const result = evaluateCompletion({ state: BUGFIX_STATE, ledger: SYMPTOM_PATCH_LEDGER });

    expect(result.complete).not.toBe(true);
    expect(result.outcome).not.toBe('verified');
    expect(result.missingEvidence).toEqual(['repro-before', 'repro-after', 'root-cause']);
    expect(result.reason).toContain('repro-before');
  });

  it('happy: repro-before (fail) + repro-after (pass) same surface + named root cause → VERIFIED', () => {
    const result = evaluateCompletion({ state: BUGFIX_STATE, ledger: FULL_FLOOR_LEDGER });

    expect(result.complete).toBe(true);
    expect(result.outcome).toBe('verified');
    expect(result.continue).toBe(false);
    expect(result.missingEvidence).toEqual([]);
  });

  it('edge: repro after a pass on a different surface is not the fix-proof', () => {
    const ledger = {
      ...FULL_FLOOR_LEDGER,
      receipts: FULL_FLOOR_LEDGER.receipts.map((receipt) =>
        receipt.evidence?.class === 'repro-after'
          ? { ...receipt, evidence: { ...receipt.evidence, surface: 'bash:other-command' } }
          : receipt,
      ),
    };
    const result = evaluateCompletion({ state: BUGFIX_STATE, ledger });

    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).toContain('repro-after');
  });

  it('edge (unreproducible): recorded attempts with no reproduction → INCONCLUSIVE, never a fabricated pass', () => {
    const ledger = {
      receipts: [
        {
          ts: 1,
          kind: 'verification',
          success: true,
          command: 'node scripts/repro-save.mjs',
          exitCode: 0,
          evidence: {
            class: 'repro-before',
            surface: 'bash:node scripts/repro-save.mjs',
            result: 'inconclusive',
          },
        },
        {
          ts: 2,
          kind: 'verification',
          success: true,
          command: 'node scripts/repro-save.mjs --again',
          exitCode: 0,
          evidence: {
            class: 'repro-before',
            surface: 'bash:node scripts/repro-save.mjs',
            result: 'inconclusive',
          },
        },
      ],
    };
    const result = evaluateCompletion({ state: BUGFIX_STATE, ledger });

    expect(result.complete).not.toBe(true);
    expect(result.continue).toBe(false);
    expect(result.inconclusive).toBe(true);
    expect(result.outcome).toBe('inconclusive');
    expect(result.reason).toContain('INCONCLUSIVE');
    expect(result.reason).toContain('2');
    expect(result.reason).toContain('runtime-forensics');
  });

  it('edge (non-bug route): playbookId small-feature / null keeps generic completion behavior', () => {
    const smallFeature = evaluateCompletion({
      state: {
        ...BUGFIX_STATE,
        routeSummary: { ...BUGFIX_STATE.routeSummary, playbookId: 'small-feature' },
      },
      ledger: SYMPTOM_PATCH_LEDGER,
    });
    expect(smallFeature.complete).toBe(true);

    const noPlaybook = evaluateCompletion({
      state: {
        ...BUGFIX_STATE,
        routeSummary: { ...BUGFIX_STATE.routeSummary, playbookId: null },
      },
      ledger: SYMPTOM_PATCH_LEDGER,
    });
    expect(noPlaybook.complete).toBe(true);
  });
});

// ─── Live receipt path: the floor bank is minted by recordExecutionReceipt ──

describe('bug-fix floor banking on the real ledger', () => {
  let projectRoot;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-bugfix-'));
    fs.mkdirSync(path.join(projectRoot, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(BUGFIX_STATE),
    );
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  const record = (payload) =>
    recordExecutionReceipt({ projectRoot, payload, harness: 'claude-code' });

  it('a fail→pass verification pair on one command auto-mints the repro pair; attestation names the root cause', async () => {
    await record({
      tool_name: 'Bash',
      tool_input: { command: 'yarn test tests/save.test.ts' },
      tool_output: { exitCode: 1 },
    });
    await record({
      tool_name: 'Edit',
      tool_input: { file_path: 'src/save.ts' },
    });
    await record({
      tool_name: 'Bash',
      tool_input: { command: 'yarn test tests/save.test.ts' },
      tool_output: { exitCode: 0 },
    });
    await record({
      tool_name: 'Bash',
      tool_input: {
        command: 'UKIT_EVIDENCE=class=root-cause;claim=stale-click-listener-bound-before-mount true',
      },
      tool_output: { exitCode: 0 },
    });

    const ledger = await readExecutionLedger(projectRoot, {});

    const floor = ledger.bugFixFloor;
    expect(floor.reproAttempts).toBe(1);
    expect(Object.values(floor.reproBefore)).toHaveLength(1);
    expect(Object.values(floor.reproAfter)).toHaveLength(1);
    const [beforeSurface] = Object.keys(floor.reproBefore);
    const [afterSurface] = Object.keys(floor.reproAfter);
    expect(beforeSurface).toBe(afterSurface);
    expect(floor.rootCause).toBe('stale-click-listener-bound-before-mount');

    // The receipts keep their evidence verbatim.
    const classes = ledger.receipts.map((receipt) => receipt.evidence?.class);
    expect(classes).toEqual(
      expect.arrayContaining(['repro-before', 'repro-after', 'root-cause']),
    );

    // …and the gate agrees the floor is fully evidenced.
    const result = evaluateCompletion({ state: BUGFIX_STATE, ledger });
    expect(result.complete).toBe(true);
    expect(result.outcome).toBe('verified');
  });

  it('attested repro receipts survive a journaled receipt replay (evidence is journaled)', async () => {
    await record({
      tool_name: 'Bash',
      tool_input: { command: 'yarn test tests/save.test.ts' },
      tool_output: { exitCode: 1 },
      evidence: {
        class: 'repro-before',
        surface: 'bash:yarn test tests/save.test.ts',
      },
    });
    const ledger = await readExecutionLedger(projectRoot, {});
    const receipt = ledger.receipts.find((entry) => entry.evidence);
    expect(receipt.evidence).toEqual({
      class: 'repro-before',
      surface: 'bash:yarn test tests/save.test.ts',
    });
  });
});

// ─── --evaluate-stop CLI: the INCONCLUSIVE path end to end ──────────────────

describe('--evaluate-stop emits the bug-fix INCONCLUSIVE outcome', () => {
  let projectRoot;

  const runLedger = (flag, payload) =>
    execFileSync(process.execPath, [path.join(projectRoot, 'runtime/execution-ledger.mjs'), flag], {
      input: JSON.stringify(payload),
      cwd: projectRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, UKIT_HARNESS: 'claude-code' },
      encoding: 'utf8',
    });

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-bugfix-cli-'));
    fs.mkdirSync(path.join(projectRoot, 'runtime'), { recursive: true });
    for (const name of [
      'execution-ledger.mjs',
      'async-lock.mjs',
      'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs',
      'observability-emit.mjs',
      'sensitive-value-scanner.mjs',
    ]) {
      copyModuleClosureSync(path.join(RUNTIME_DIR, name), path.join(projectRoot, 'runtime', name));
    }
    fs.mkdirSync(path.join(projectRoot, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(BUGFIX_STATE),
    );
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('unreproducible repro attempts → loud INCONCLUSIVE release + outcome.observed INCONCLUSIVE', () => {
    for (const command of ['node scripts/repro-save.mjs', 'node scripts/repro-save.mjs --again']) {
      runLedger('--record', {
        tool_name: 'Bash',
        tool_input: { command },
        tool_output: { exitCode: 0 },
        evidence: {
          class: 'repro-before',
          surface: 'bash:node scripts/repro-save.mjs',
          result: 'inconclusive',
        },
      });
    }

    const stdout = runLedger('--evaluate-stop', {});
    const line = JSON.parse(stdout.trim().split('\n').pop());

    expect(line.systemMessage).toBeDefined();
    expect(line.systemMessage).toContain('INCONCLUSIVE');
    expect(line.systemMessage).toContain('runtime-forensics');
    const activePath = path.join(projectRoot, '.ukit/storage/observability/segments/active.jsonl');

    const outcomes = fs
      .readFileSync(activePath, 'utf8')
      .trim()
      .split('\n')
      .map((entry) => JSON.parse(entry))
      .filter((entry) => entry.semantic_name === 'outcome.observed');
    const stopOutcome = outcomes.find((entry) => entry.payload?.source === 'stop-evaluate');
    expect(stopOutcome.payload.verdict).toBe('INCONCLUSIVE');
  });
});

// ─── Playbook merge pass (case 5, contract) ─────────────────────────────────

describe('bug-fix playbook merge pass', () => {
  const playbook = fs.readFileSync(
    path.join(root, 'template_user/playbooks/bug-fix.md'),
    'utf8',
  );

  it('step 5 carries the fix-loop escalation sentence (DRAFTS §bug-fix verbatim)', () => {
    expect(playbook).toContain(
      '5. Keep the rejected hypotheses — one line each, why ruled out. When rejections on\n' +
        '   this same defect cross the fix-loop threshold, stop retrying this lane —\n' +
        '   escalate to runtime-forensics (live symptom) or a deeper debug/verify lane.',
    );
  });

  it('frontmatter and the Reply contract are unchanged', () => {
    expect(playbook).toContain('id: bug-fix');
    expect(playbook).toContain('lanes: [find-cause]');
    expect(playbook).toContain('Reply: what was broken, root cause, fix, how verified');
  });
});

// ─── C85 TASK-014 (BL-014): recipe evidenceRequired consult ────────────────
// The stop gate stays the single authority; the resolved verification recipe
// is an advisory INPUT stamped onto routeSummary by evaluateCompletionPolicy
// (guard-side coverage lives in verificationGuardPlaybook.test.js). Here the
// evaluator contract itself is pinned: recipe evidence classes join
// requiredEvidence, a docs recipe demands nothing (case 3 — no block for
// missing tests), and an attested receipt satisfies the ui recipe.

const RECIPE_UI_STATE = {
  requestKey: 'req-recipe-ui',
  routingContext: { lastExplicitUserPromptText: 'create the settings panel' },
  routeSummary: {
    executionMode: 'local-build',
    playbookId: 'small-feature',
    executionContract: {
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
    verificationRecipe: {
      artifactClass: 'ui',
      check: 'render via test:ui',
      fallback: 'receipt class `render-observation`',
      evidenceRequired: ['render-observation|io-case'],
    },
  },
};

const WRITE_ONLY_LEDGER = {
  writeAttempted: true,
  writeSucceeded: true,
  receipts: [{ ts: 1, kind: 'write', success: true, file: 'src/components/Panel.jsx' }],
};

describe('verification-map recipe evidence at the completion gate (TASK-C85-014)', () => {
  it('ui recipe: missing render/IO receipt keeps the gate blocking and names the class', () => {
    const result = evaluateCompletion({ state: RECIPE_UI_STATE, ledger: WRITE_ONLY_LEDGER });

    expect(result.complete).not.toBe(true);
    expect(result.missingEvidence).toEqual(
      expect.arrayContaining(['render-observation|io-case']),
    );
    expect(result.reason).toContain('render-observation|io-case');
  });

  it('ui recipe satisfied by an attested render receipt (either alternative counts)', () => {
    const ledger = {
      ...WRITE_ONLY_LEDGER,
      verificationAttempted: true,
      verificationSucceeded: true,
      targetedVerificationSucceeded: true,
      receipts: [
        ...WRITE_ONLY_LEDGER.receipts,
        {
          ts: 2, kind: 'verification', success: true,
          command: 'node scripts/render-panel.mjs',
          evidence: { class: 'io-case', surface: 'node scripts/render-panel.mjs' },
        },
      ],
    };
    const result = evaluateCompletion({ state: RECIPE_UI_STATE, ledger });

    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('case 3: docs recipe demands no verification evidence — satisfied contract completes', () => {
    const docsState = {
      ...RECIPE_UI_STATE,
      routeSummary: {
        ...RECIPE_UI_STATE.routeSummary,
        // A docs-scope route carries the write-only completion contract — the
        // point of the recipe is that it does NOT add a test-run demand.
        executionContract: { completionEvidence: ['write-evidence'] },
        verificationRecipe: {
          artifactClass: 'docs',
          check: 'skim rendered prose',
          fallback: 'receipt class `doc-render`',
          evidenceRequired: [],
        },
      },
    };
    const result = evaluateCompletion({ state: docsState, ledger: WRITE_ONLY_LEDGER });

    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
  });

  it('a playbook-finding satisfied receipt also satisfies the recipe class', () => {
    const ledger = {
      ...WRITE_ONLY_LEDGER,
      receipts: [
        ...WRITE_ONLY_LEDGER.receipts,
        { ts: 2, kind: 'playbook-finding', success: true, class: 'render-observation|io-case', status: 'satisfied' },
      ],
    };
    const result = evaluateCompletion({ state: RECIPE_UI_STATE, ledger });

    expect(result.missingEvidence).not.toContain('render-observation|io-case');
  });
});

// ─── C85 TASK-015 (BL-015): advisory review-policy consumption ─────────────
// The pre-Stop gate runs evaluateReviewPolicy when a route record exists,
// records the action + namedCheck on the coordinator output as an ADVISORY
// verdict, and appends a `kind:'review-policy'` decision receipt via
// appendDecisionReceipt. The gate's own block logic is unchanged — the policy
// never owns the stop.

const POLICY_STATE = {
  requestKey: 'req-policy',
  routingContext: { lastExplicitUserPromptText: 'create a search-list component' },
  routeSummary: {
    executionMode: 'local-build',
    playbookId: 'small-feature',
    executionContract: {
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
    verificationRecipe: {
      artifactClass: 'ui',
      check: 'render via test:ui',
      evidenceRequired: ['render-observation|io-case'],
    },
    suspicionSignals: { 'unwired-component': true },
    historySignals: { fixLoopCount: 0, sameSymptomReask: false, priorAttemptCount: 0, correctionEvents: 0 },
  },
};

function seedRouteState(projectRoot, state) {
  const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
}

describe('review-policy advisory consumption at the stop gate (TASK-C85-015)', () => {
  let projectRoot;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-policy-'));
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('a seeded suspicion records a non-finish advisory verdict + review-policy receipt', async () => {
    seedRouteState(projectRoot, POLICY_STATE);

    const verdict = await evaluateStopReviewPolicy({ projectRoot, completionKind: 'complete' });

    expect(verdict).not.toBeNull();
    expect(verdict.action).toBe('run-targeted-check');
    expect(verdict.namedCheck).toBeTruthy();
    expect(verdict.signalsHit).toContain('unwired-component');

    // The decision receipt lands in decisions.tsv via appendDecisionReceipt.
    const tsv = fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
    expect(tsv).toContain('review-policy');
    expect(tsv).toContain('run-targeted-check');

    // The verdict is stamped back onto the route state for the next stop's
    // round accounting.
    const stamped = JSON.parse(
      fs.readFileSync(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(stamped.routeSummary.reviewRounds).toBe(verdict.reviewRounds);
    expect(stamped.routeSummary.lastReviewPolicy?.action).toBe('run-targeted-check');
  });

  it('a clean route records a finish verdict', async () => {
    seedRouteState(projectRoot, {
      ...POLICY_STATE,
      routeSummary: {
        ...POLICY_STATE.routeSummary,
        suspicionSignals: {},
        historySignals: { fixLoopCount: 0, sameSymptomReask: false, priorAttemptCount: 0, correctionEvents: 0 },
      },
    });

    const verdict = await evaluateStopReviewPolicy({ projectRoot, completionKind: 'complete' });

    expect(verdict).not.toBeNull();
    expect(verdict.action).toBe('finish');
  });

  it('no route record → no policy evaluation (advisory lane stays silent)', async () => {
    const verdict = await evaluateStopReviewPolicy({ projectRoot, completionKind: 'complete' });
    expect(verdict).toBeNull();
    expect(fs.existsSync(path.join(projectRoot, '.ukit', 'storage', 'decisions.tsv'))).toBe(false);
  });

  it('existing gate block behavior is unchanged on old inputs', () => {
    // The merge function predates the policy lane: a completion block still
    // owns the stop and the output carries no review-policy interference.
    const merged = coordinateStopDecisions({
      completion: { kind: 'block', reason: 'missing verification-evidence' },
      watchdog: null,
      handoff: null,
      failures: {},
    });
    expect(merged.decision).toBe('block');
    expect(merged.reason).toBe('missing verification-evidence');
    expect(merged.policyOwner).toBe('completion-gate');

    const silent = coordinateStopDecisions({ completion: { kind: 'complete' } });
    expect(silent.decision).toBeNull();
    expect(silent.policyOwner).toBe('none');
  });
});
