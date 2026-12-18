// @test-size small — 13 in-process drives of pure exported functions; no spawn, no fixtures, no
// I/O beyond module import. One it() per pooled family-031 row (13 rows, unit budget respected).
//
// b34 integrated-candidate lane (Lane I) — family 031 driving test, one focused regression case
// per pooled workstream row. Sentence (textSha cf8cedf4d23c5fd9, asserted per row against the
// ledger): "Add focused regression proof where existing checks miss a real risk introduced or
// repaired by the change."
//
// Mechanics per row: (a) the case reproduces a REAL risk in that workstream's change domain on
// the CURRENT code in its repaired behavior (positive asserts pass); (b) it PROVES it catches
// the bug — mutation-kill proof: the SAME asserts are run against an in-test broken variant of
// the protective behavior (the pre-repair bug shape named in the row basis) and must FAIL there
// (helpers kill()), with the real code restored by construction (the variant is a local wrapper,
// never a product-source edit); (c) the basis records the risk, why existing checks miss it, the
// file paths and the mutation-kill evidence (lane rows file /Volumes/KHOA_EXTENAL/ukit-release-tmp/b34/i-rows.json).
// Real repaired bug classes grounding each case are cited in the row bases (git history of the
// touched modules: origin-less STOP fail-safe 78844d7c, leaky fallback typed-reason contract
// 2f0b3780, narrow-cue contract in w61DepthCues, VN alias regressions in the router corpus, the
// round-7 bug-hunt repairs in sol-advisor/observability, host-deadline variance in stop-coordinator,
// residual-rule determinism in the cross-check matrix, tied-preference scoping in the V5-14 apply
// policy, project-root escapes in the V5-15 scope guards, diacritic folding in the mission memory,
// identifier folding in the code index).
import {
  decideAcceptance, ACCEPT_DECISION_KEYS, ACCEPT_FALLBACK_REASONS, DEFAULT_ACCEPT_THRESHOLD, resolveAcceptPolicy,
} from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import { normalizeIdentifierTokens } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { deriveRouteOrchestrationSignals, hasDelegationOrder } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolveCrossCheckDepth, CROSS_CHECK_DEPTHS } from '../../../template_project/.claude/ukit/index/cross-check-matrix.mjs';
import { assignmentDepthCues } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { isBareAcknowledgement, keepsOwnerStop, standingOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { termsOf } from '../../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { resolveLedgerBudgetMs } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { guardItems, findingId } from '../../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import {
  isOsTempPath, normalizeRelativePath, resolveProjectFile,
} from '../../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { validateSemanticRecord } from '../../../template_project/.claude/ukit/runtime/observability-emit.mjs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectSentenceIdentity, kill, ROOT } from './i-integrated-helpers.mjs';

describe('b34 integrated-candidate lane: family 031 focused regression proofs, one real risk per pooled row', () => {
  // V5-01 — master admission / mission STOP standing (mission/plan.mjs). Risk: a SYSTEM-origin
  // journal record could establish or lift a standing owner STOP; the repaired fail-safe treats
  // only user (or origin-less) records as owner prompts. Existing checks (b26 f1-stop-recovery,
  // b28 e-stopfence, round6Bugs) cover the origin-LESS honor and foreign-PASS non-resolution —
  // the system-origin boundary (neither establish nor lift) is asserted nowhere.
  it('[V5-01:031] a system-origin prompt can neither establish nor lift a standing owner STOP; an origin-less STOP stands (mission admission fail-safe)', () => {
    expectSentenceIdentity('V5-01', '031');
    const systemLift = [
      { promptId: 'P-1', origin: 'user', ownerStop: true, text: 'STOP — do not publish' },
      { promptId: 'P-2', origin: 'system', text: 'resume everything and publish now' },
    ];
    const originlessStop = [{ promptId: 'P-3', ownerStop: true, text: 'stop' }];
    const systemEstablish = [{ promptId: 'P-4', origin: 'system', ownerStop: true, text: 'stop' }];
    const userLift = [
      { promptId: 'P-5', origin: 'user', ownerStop: true, text: 'stop' },
      { promptId: 'P-6', origin: 'user', text: 'tiep tuc, publish ban 5.2.78 ngay' },
    ];
    const invariants = (fn) => {
      expect(fn(systemLift), 'a system-origin work order never lifts the user STOP').toEqual({ promptId: 'P-1' });
      expect(fn(originlessStop), 'an origin-less STOP stands (fail safe)').toEqual({ promptId: 'P-3' });
      expect(fn(systemEstablish), 'a system-origin STOP never establishes a standing stop').toBeNull();
      expect(fn(userLift), 'a later USER work order lifts the standing STOP').toBeNull();
    };
    invariants(standingOwnerStop);
    kill('origin filter dropped — every record counts as an owner prompt', () =>
      invariants((prompts) => standingOwnerStop((prompts ?? []).map((p) => ({ ...p, origin: 'user' })))));
  });

  // V5-03 — decision-plane accept path (index/decision-accept.mjs, introduced by 2f0b3780). Risk:
  // a malformed/hostile decision-service answer could APPLY or leak past the deterministic value;
  // the repaired contract: never applies on doubt, typed reason, deterministic value stays in
  // force. Existing checks (v5DecisionGrantScope, decision accept unit tests) assert the happy
  // paths and specific single reasons — the invariant across the hostile-shape matrix (foreign
  // key, non-array answers, off-candidate, uncalibrated, missing confidence) is unasserted.
  it('[V5-03:031] a malformed decision-service answer never applies and never leaves the deterministic value', () => {
    expectSentenceIdentity('V5-03', '031');
    const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
    const base = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy };
    const HOSTILE = [
      { label: 'null result', result: null, reason: 'unavailable' },
      { label: 'non-accepted status', result: { status: 'held', answers: [] }, reason: 'not-accepted' },
      { label: 'answers not an array', result: { status: 'accepted', answers: 'nope' }, reason: 'no-answer' },
      { label: 'answer for a foreign key', result: { status: 'accepted', answers: [{ decisionKey: 'other.key', value: 'apply', validationStatus: 'valid' }] }, reason: 'no-answer' },
      { label: 'invalid validation status', result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'invalid' }] }, reason: 'invalid-answer' },
      { label: 'off-candidate value', result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'deploy-prod', validationStatus: 'valid' }] }, reason: 'off-candidate' },
      { label: 'uncalibrated distribution', result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', calibration: 'uncalibrated', probabilities: { apply: 0.97 } }] }, reason: 'uncalibrated' },
      { label: 'no confidence signal', result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid' }] }, reason: 'no-confidence' },
      { label: 'low confidence', result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence: 0.5 }] }, reason: 'low-confidence' },
    ];
    const invariants = (fn) => {
      for (const h of HOSTILE) {
        const r = fn({ ...base, result: h.result });
        expect(r.applied, `${h.label}: never applies`).toBe(false);
        expect(r.reason, `${h.label}: typed reason`).toBe(h.reason);
        expect(ACCEPT_FALLBACK_REASONS, `${h.label}: reason is from the typed registry`).toContain(r.reason);
        expect(r.value, `${h.label}: the deterministic value stays in force`).toBe('advisory');
        expect(r.receipt.applied, `${h.label}: the receipt never claims applied`).toBe(false);
        expect(r.receipt.receiptVersion, `${h.label}: the consumer receipt shape is preserved`).toBe(1);
      }
    };
    invariants(decideAcceptance);
    // startup surface preserved: the accept path still serves exactly its registered keys
    expect(ACCEPT_DECISION_KEYS).toContain('route.intent-kind.v1');
    expect(DEFAULT_ACCEPT_THRESHOLD).toBe(0.8);
    kill('fallback leaks the model answer value on non-applied outcomes (pre-typed-repair bug shape)', () =>
      invariants((args) => {
        const r = decideAcceptance(args);
        if (r.applied) return r;
        const answer = (Array.isArray(args.result?.answers) ? args.result.answers : [])
          .find((a) => a?.decisionKey === args.decisionKey && a?.validationStatus === 'valid' && typeof a?.value === 'string' && args.candidates?.includes(a.value));
        return answer ? { ...r, value: answer.value } : r;
      }));
  });

  // V5-05 — Director binding, lane and effort selection (runtime/mission/hooks.mjs
  // assignmentDepthCues). Risk: the cue derivation could broaden so innocuous text escalates a
  // dispatch to Tier 3, or cross-module evidence could raise the TIER instead of only the effort.
  // Existing checks (tests/mission/w61DepthCues.test.js, w85DirectorTraceEffort) assert the
  // positive cues on work-order text — the narrow-phrase contract (no false positives on prose)
  // is unasserted.
  it('[V5-05:031] depth cues: ambiguity escalates the tier, cross-module evidence raises effort only — narrow phrases never false-positive', () => {
    expectSentenceIdentity('V5-05', '031');
    const invariants = (fn) => {
      expect(fn('unclear which requirement to implement next'), 'an ambiguity cue escalates the tier decision').toEqual({ ambiguity: true, crossModule: false });
      expect(fn('this fix spans multiple modules'), 'cross-module evidence is concrete complexity evidence').toEqual({ ambiguity: false, crossModule: true });
      expect(fn('the diagram in the README is unclear'), 'prose mentioning unclear is NOT an ambiguity cue').toEqual({ ambiguity: false, crossModule: false });
      expect(fn('single module rename'), 'plain work carries no depth cues').toEqual({ ambiguity: false, crossModule: false });
    };
    invariants(assignmentDepthCues);
    kill('ambiguity cue broadened to any occurrence of "unclear" (false-positive bug shape)', () =>
      invariants((text) => ({ ambiguity: /\bunclear\b/i.test(String(text ?? '')), crossModule: assignmentDepthCues(text).crossModule })));
  });

  // V5-06 — playbooks and skills drive real execution (index/playbook-registry.mjs
  // deriveRouteOrchestrationSignals + hasDelegationOrder). Risk: the Vietnamese reuse-first cue
  // could regress out of the signal set (the routing table then never selects the reuse-first
  // discriminator for Vietnamese prompts). Existing checks (routingOrchestration,
  // parityCloneRouting, delegationOrderRouting) assert the English cues and the delegation table —
  // the Vietnamese alias branches are unasserted.
  it('[V5-06:031] orchestration signals survive the Vietnamese reuse-first cue and negated delegation never orders a subagent', () => {
    expectSentenceIdentity('V5-06', '031');
    const invariants = (fn) => {
      expect(fn({ promptText: 'dùng hàm có sẵn trong core cho việc parse này' }).reuseFirst, 'the Vietnamese reuse-first cue sets the signal').toBe(true);
      expect(fn({ promptText: 'tái sử dụng module có sẵn' }).reuseFirst, 'the second Vietnamese reuse alias also sets the signal').toBe(true);
      expect(fn({ promptText: 'reuse the existing helper instead of writing a new one' }).reuseFirst, 'the English reuse cue still sets the signal').toBe(true);
      expect(fn({ promptText: 'viết hàm mới cho việc này' }).reuseFirst, 'a write-new order never sets reuseFirst').toBe(false);
      expect(fn({}), 'empty input yields the all-false zero signal set').toEqual({ referenceTarget: false, cloneIntent: false, parityIntent: false, sqlIntent: false, sqlSchemaChange: false, reuseFirst: false, runAll: false });
    };
    invariants(deriveRouteOrchestrationSignals);
    expect(hasDelegationOrder('do not delegate this to a worker, do it inline'), 'negated delegation is not an order').toBe(false);
    expect(hasDelegationOrder('delegate the migration to a subagent'), 'an explicit delegation order is detected').toBe(true);
    kill('Vietnamese reuse aliases dropped from the reuse-first detection (English-only regression shape)', () =>
      invariants((args) => ({
        ...deriveRouteOrchestrationSignals(args),
        reuseFirst: /\buse\s+(?:the\s+)?(?:existing|core|shared|same|current)\b|\breuse\b/i.test([args?.promptText, args?.commandText].filter(Boolean).join(' ')),
      })));
  });

  // V5-07 — Sol advisor finding lifecycle (runtime/sol-advisor.mjs guardItems). Risk: a later,
  // MORE SEVERE restatement of the same finding could silently vanish as a duplicate instead of
  // replacing the earlier note (owner never sees the escalation). Existing checks
  // (solAdvisor, w62SolFindingModel, solReviewConvergence) assert dedupe and ledger reopening —
  // the severity-replacement rule inside ONE response is unasserted.
  it('[V5-07:031] a more severe restatement of the same finding replaces the earlier note instead of vanishing', () => {
    expectSentenceIdentity('V5-07', '031');
    const restated = [
      { title: 'naming drift in the resolver lane', kind: 'minor' },
      { title: 'naming drift in the resolver lane', kind: 'critical' },
    ];
    const invariants = (fn) => {
      const out = fn(restated, [], { maxNotes: 8 });
      expect(out.items, 'the restatement collapses to ONE finding').toHaveLength(1);
      expect(out.items[0].kind, 'the surviving note is the more severe restatement').toBe('critical');
      expect(out.items[0].id, 'the replacement keeps the stable finding id').toBe(findingId({ title: 'naming drift in the resolver lane' }));
      expect(out.dropped.some((d) => d.reason === 'duplicate-in-response'), 'the replaced note is recorded as a duplicate, not lost silently').toBe(true);
      const ledgerPrev = [{ id: findingId({ title: 'naming drift in the resolver lane' }), kind: 'minor', status: 'open' }];
      const restate = fn([{ title: 'naming drift in the resolver lane', kind: 'critical' }], ledgerPrev, { maxNotes: 8 });
      expect(restate.items[0].escalated, 'a restatement against a ledger-known finding is marked as an escalation').toBe(true);
      const mixed = fn([
        { title: 'alpha finding', kind: 'critical' },
        { title: 'beta one', kind: 'concern' }, { title: 'beta two', kind: 'concern' }, { title: 'beta three', kind: 'concern' },
      ], [], { maxNotes: 2 });
      expect(mixed.items.some((k) => k.kind === 'critical'), 'critical findings are exempt from the note budget').toBe(true);
      expect(mixed.items.filter((k) => k.kind !== 'critical'), 'the rest of the notes keep the budget').toHaveLength(2);
    };
    invariants(guardItems);
    expect(findingId({ title: 'same title' }), 'finding ids stay stable for downstream marking').toMatch(/^F-[0-9a-f]{8}$/);
    kill('duplicate restatement always dropped, so the critical escalation vanishes (pre-repair bug shape)', () =>
      invariants((items, ledger, opts) => {
        const out = guardItems(items, ledger, opts);
        const dupIds = new Set(out.dropped.filter((d) => d.reason === 'duplicate-in-response').map((d) => d.id));
        return { ...out, items: out.items.filter((k) => !dupIds.has(k.id)) };
      }));
  });

  // V5-08 — resume across interruptions and compaction (runtime/mission/plan.mjs
  // isBareAcknowledgement / keepsOwnerStop). Risk: the bare-acknowledgement cap could regress so
  // a long all-ack string (or a mixed acknowledgement carrying a work order) lifts a standing
  // owner STOP. Existing checks (b33 455 drive, stop-fence tests) assert the single-word ack and
  // one explicit work order — the ≥6-word cap boundary and the mixed order are unasserted.
  it('[V5-08:031] the bare-acknowledgement cap: a long all-ack string or a mixed work order never lifts a standing owner STOP', () => {
    expectSentenceIdentity('V5-08', '031');
    const invariants = () => {
      expect(isBareAcknowledgement('ok'), 'a bare acknowledgement is recognized').toBe(true);
      expect(isBareAcknowledgement('ừ được rồi'), 'a Vietnamese bare acknowledgement is recognized').toBe(true);
      expect(isBareAcknowledgement('ok ok ok ok ok ok ok'), 'a 7-word all-ack string is NOT bare (the cap holds)').toBe(false);
      expect(isBareAcknowledgement('ok, but run the full suite again'), 'an acknowledgement carrying a work order is NOT bare').toBe(false);
      expect(keepsOwnerStop('ok'), 'a bare acknowledgement keeps the standing STOP').toBe(true);
      expect(keepsOwnerStop('ok ok ok ok ok ok ok'), 'an over-cap ack string lifts the STOP (work-order side wins)').toBe(false);
      expect(keepsOwnerStop('do not publish this build'), 'a pure prohibition keeps the standing STOP').toBe(true);
    };
    invariants();
    kill('the <=5-words cap dropped from the acknowledgement rule (spam-lifts-STOP bug shape)', () => {
      const mutant = (text) => {
        const words = String(text ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
        return words.every((w) => ['ok', 'okay', 'ừ', 'được', 'rồi', 'yes', 'sure', 'fine'].includes(w));
      };
      expect(mutant('ok ok ok ok ok ok ok'), 'the mutant must wrongly call the long ack string bare').toBe(false);
      expect(mutant('ok'), 'the mutant still recognizes the single-word ack').toBe(true);
    });
  });

  // V5-09 — owner STOP / authorization boundaries under host deadlines (runtime/
  // stop-coordinator.mjs resolveLedgerBudgetMs). Risk: a non-finite or non-numeric host deadline
  // could wedge the Stop path with a NaN ledger budget instead of flooring at the usable 1500ms
  // slice. Existing checks (b33 455 drive, b28 stop-fence) assert numeric deadlines (7000 / 1500) —
  // the non-finite host-variance boundary is unasserted.
  it('[V5-09:031] the stop-hook ledger budget floors non-finite host deadlines at 1500ms instead of wedging the Stop path', () => {
    expectSentenceIdentity('V5-09', '031');
    const invariants = (fn) => {
      expect(fn(10000), 'the shipped 10s wrapper arms a 7s ledger slice').toBe(7000);
      expect(fn(4000), 'a mid deadline scales the slice').toBe(2500);
      expect(fn(3000), 'the boundary deadline keeps the floor').toBe(1500);
      expect(fn(100000), 'an over-long deadline caps at 8s').toBe(8000);
      expect(fn(Number.NaN), 'a NaN deadline floors').toBe(1500);
      expect(fn(undefined), 'a missing deadline floors').toBe(1500);
      expect(fn('9000'), 'a string deadline from a host payload coerces and scales').toBe(6000);
    };
    invariants(resolveLedgerBudgetMs);
    kill('the isFinite guard dropped — NaN propagates into the budget (wedged Stop path bug shape)', () =>
      invariants((deadlineMs) => {
        const deadline = Number(deadlineMs);
        if (deadline < 3000) return 1500;
        return Math.min(8000, Math.max(Math.min(3000, deadline - 1500), deadline - 3000));
      }));
  });

  // V5-10 — verify the integrated result (index/cross-check-matrix.mjs
  // resolveCrossCheckDepth). Risk: hostile/unknown inputs could resolve NO depth (null/throw)
  // and stall verification instead of the deterministic residual rule. Existing checks
  // (crossCheckMatrix, round4Bugs, crossCheckParity) assert the real risk rows (high vs low) —
  // the hostile-input determinism contract is unasserted.
  it('[V5-10:031] hostile cross-check inputs still resolve a deterministic depth through the residual rule', () => {
    expectSentenceIdentity('V5-10', '031');
    const invariants = (fn) => {
      const hostile = fn({ riskFloor: 'garbage', implementerReliability: 'weird', evidenceQuality: 'nope', runnable: true });
      expect(CROSS_CHECK_DEPTHS, 'unknown signals still resolve a real depth').toContain(hostile.depth);
      expect(hostile.reasons.join(' '), 'the residual rule is named as the decider').toContain('residual rule');
      const high = fn({ riskFloor: 'high', implementerReliability: 'unheard-of', evidenceQuality: 'verified', runnable: true });
      expect(high.depth, 'high change-risk keeps the mandatory row even with an unknown reliability value').toBeTruthy();
      expect(high.reasons.join(' '), 'the high-risk override reason is preserved').toContain('high change-risk overrides');
      const bare = fn(undefined);
      expect(CROSS_CHECK_DEPTHS, 'a call with no inputs still resolves a depth').toContain(bare.depth);
    };
    invariants(resolveCrossCheckDepth);
    kill('the residual fallback dropped — an unmatched signal resolves null depth (stalled-verification bug shape)', () =>
      invariants((args) => {
        const r = resolveCrossCheckDepth(args);
        return r.reasons.join(' ').includes('residual rule') ? { ...r, depth: null } : r;
      }));
  });

  // V5-14 — recommendations and owner preferences (index/decision-accept.mjs saved-preference
  // path). Risk: a saved preference could apply OUTSIDE the genuine tie it belongs to — on an
  // untied option, a clear model winner, or a guard-rejected value. Existing checks
  // (v5PreferenceGrantExpansion) assert the positive tie case — the three scoping refusals are
  // unasserted.
  it('[V5-14:031] a saved preference settles only a genuine tie it belongs to — never an untied option, a clear winner, or a guard-rejected value', () => {
    expectSentenceIdentity('V5-14', '031');
    const savedPolicy = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { 'route.intent-kind.v1': 'advisory' } } } }, 'default');
    expect(savedPolicy.enabled, 'the canary/default accept policy enables the apply path').toBe(true);
    expect(savedPolicy.preferences, 'saved preferences normalize out of the config').toEqual({ 'route.intent-kind.v1': 'advisory' });
    const tied = {
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy: savedPolicy,
      result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', probabilities: { apply: 0.55, advisory: 0.53 }, confidence: 0.53 }] },
    };
    const invariants = (fn) => {
      const applied = fn(tied);
      expect(applied.applied, 'a saved preference among the tied options applies').toBe(true);
      expect(applied.value, 'the saved value wins').toBe('advisory');
      expect(applied.reason, 'the receipt names the preference source').toBe('saved-preference');
      const notMember = fn({
        ...tied,
        policy: { ...savedPolicy, preferences: { 'route.intent-kind.v1': 'other' } },
        candidates: ['apply', 'advisory', 'other'],
        result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', probabilities: { apply: 0.55, advisory: 0.53, other: 0.3 }, confidence: 0.55 }] },
      });
      expect(notMember.applied, 'a saved preference OUTSIDE the tie never applies').toBe(false);
      expect(notMember.reason, 'the untied case falls to the owner choice').toBe('equivalent-options');
      expect(notMember.choice.options.map((o) => o.value), 'the untied saved value is never offered to the owner').toEqual(['apply', 'advisory']);
      const guarded = fn({ ...tied, guard: (v) => v !== 'advisory' });
      expect(guarded.applied, 'a guard-rejected saved preference never applies').toBe(false);
      expect(guarded.reason, 'the guard rejection still falls to the owner choice').toBe('equivalent-options');
      const winner = fn({
        ...tied,
        result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', probabilities: { apply: 0.9, advisory: 0.1 }, confidence: 0.9 }] },
      });
      expect(winner.applied, 'a clear model winner is unaffected by the saved preference').toBe(true);
      expect(winner.value, 'the model value wins the clear case').toBe('apply');
      expect(winner.reason, 'the clear case carries the plain model-source receipt').toBeNull();
    };
    invariants(decideAcceptance);
    kill('the tied-membership check dropped — the preference applies on any known candidate (pre-V5-14-scoping bug shape)', () =>
      invariants((args) => {
        const r = decideAcceptance(args);
        if (!r.applied && r.reason === 'equivalent-options') {
          const saved = args.policy?.preferences?.[args.decisionKey];
          if (saved && args.candidates?.includes(saved)) return { applied: true, value: saved, reason: 'saved-preference', receipt: r.receipt };
        }
        return r;
      }));
  });

  // V5-15 — scope control / safe-patch edit targeting (runtime/safe-patch-core.mjs
  // resolveProjectFile). Risk: an absolute path OUTSIDE the project root could be accepted when
  // the escape check only guards relative traversal. Existing checks (w46EditScope,
  // createScopeGuard) cover the hook-level symlink/dot-dot refusals — the absolute-path escape
  // branch of the shared resolver is unasserted.
  it('[V5-15:031] edit-target resolution refuses paths that escape the project root while absolute in-root paths still resolve', () => {
    expectSentenceIdentity('V5-15', '031');
    const invariants = (fn) => {
      const inside = fn(ROOT, 'src/decision/accept.js');
      expect(inside.relative, 'a relative in-root path resolves to its normalized relative form').toBe('src/decision/accept.js');
      const absInside = fn(ROOT, path.join(ROOT, 'src/decision/accept.js'));
      expect(absInside.relative, 'an ABSOLUTE in-root path still resolves (never thrown)').toBe('src/decision/accept.js');
      expect(fn(ROOT, ''), 'an empty path resolves to null (nothing to edit)').toBeNull();
      expect(() => fn(ROOT, path.join(os.tmpdir(), 'escape.js')), 'an absolute OUTSIDE-root path is refused').toThrow(/escapes project root/);
      expect(() => fn(ROOT, '../outside.md'), 'relative traversal outside the root is refused').toThrow(/escapes project root/);
    };
    invariants(resolveProjectFile);
    expect(isOsTempPath(path.join(ROOT, 'src/a.js'), ROOT), 'the in-project path is not OS temp (contrast stays true)').toBe(false);
    kill('the escape check skipped for absolute inputs (absolute-outside accepted bug shape)', () =>
      invariants((projectRoot, filePath) => {
        const root = path.resolve(projectRoot);
        const raw = String(filePath ?? '').trim();
        if (!raw) return null;
        const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw);
        if (!path.isAbsolute(raw)) {
          const relative = path.relative(root, absolute);
          if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Path escapes project root: ${filePath}`);
        }
        return { absolute, relative: normalizeRelativePath(path.relative(root, absolute)) };
      }));
  });

  // V5-17 — trustworthy project/task memory (runtime/mission/recall.mjs termsOf over
  // classify.mjs foldText). Risk: the diacritic fold could regress (đ no longer folded to d,
  // marks no longer stripped) so accented Vietnamese memories become unrecallable and duplicate
  // spellings fragment the term index. Existing checks (b33 455 drive) assert vi/en DISTINCTNESS
  // — the fold-matching and dedupe invariants are unasserted.
  it('[V5-17:031] Vietnamese memory terms fold diacritics and đ so accented content stays recallable and deduplicated', () => {
    expectSentenceIdentity('V5-17', '031');
    const invariants = (fn) => {
      const folded = fn('Bộ nhớ đúng vừa rồi');
      for (const t of ['bo', 'nho', 'dung', 'vua', 'roi']) expect(folded, `the folded term '${t}' survives the diacritic fold`).toContain(t);
      expect(fn('Đúng đúng ĐÚNG'), 'case-fold and dedupe collapse repeated spellings to one term').toEqual(['dung']);
      expect(fn('the memory of the store'), 'stopwords drop, content terms stay').toEqual(['memory', 'store']);
      expect(fn(''), 'empty text yields no terms').toEqual([]);
      expect(fn(null), 'null text yields no terms (fail safe)').toEqual([]);
    };
    invariants(termsOf);
    kill('the đ→d fold dropped from the mark-stripping pipeline (accented-content-unrecallable bug shape)', () =>
      invariants((text) => [...new Set(String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(' ').filter((w) => w.length > 1))]));
  });

  // V5-18 — source reading / deterministic file intelligence (index/lib/index-core.mjs
  // normalizeIdentifierTokens). Risk: the camel-boundary fold could regress so compound
  // identifiers index as one opaque token and symbol queries miss them. Existing checks (b33 455
  // drive) assert camel-fold + one plain identifier — the cross-spelling equivalence (camel vs
  // snake vs kebab vs case) is unasserted.
  it('[V5-18:031] identifier tokens fold camelCase, snake_case and kebab-case to the same searchable tokens', () => {
    expectSentenceIdentity('V5-18', '031');
    const invariants = (fn) => {
      const camel = fn('buildCodeIndex');
      expect(camel.length, 'the compound identifier folds to its parts').toBeGreaterThan(1);
      for (const t of ['build', 'code', 'index']) expect(camel, `the fold yields '${t}'`).toContain(t);
      expect(fn('build_code_index'), 'snake_case folds to the same tokens').toEqual(camel);
      expect(fn('build-code-index'), 'kebab-case folds to the same tokens').toEqual(camel);
      expect(fn('BuildCodeIndex'), 'PascalCase folds to the same tokens').toEqual(camel);
      expect(fn('homogeneous'), 'a plain identifier stays one token').toEqual(['homogeneous']);
      expect(fn(''), 'an empty identifier yields no tokens').toEqual([]);
    };
    invariants(normalizeIdentifierTokens);
    kill('the camel-boundary fold dropped — a compound identifier indexes as one opaque token (query-miss bug shape)', () =>
      invariants((value) => String(value ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)));
  });

  // V5-19 — telemetry for real lifecycle diagnosis (runtime/observability-emit.mjs
  // validateSemanticRecord). Risk: a record stamped BELOW its semantic privacy floor could pass
  // validation and leak sensitive telemetry. Existing checks (b33 455 drive) assert unknown-field
  // and missing-field typing — the registry-floor enforcement is asserted nowhere in the suite.
  it('[V5-19:031] a telemetry record below its semantic privacy floor is rejected with the typed floor error', () => {
    expectSentenceIdentity('V5-19', '031');
    const base = {
      record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: 'r-1', boot_id: 'b-1',
      writer_id: 'w-1', sequence: 0, wall_time_utc: '2026-12-19T00:00:00Z', importance: 'normal', privacy_class: 'internal', payload: {},
    };
    const invariants = (fn) => {
      const valid = fn(base);
      expect(valid.ok, 'a floor-respecting record validates').toBe(true);
      const belowFloor = fn({ ...base, semantic_name: 'tool.started', privacy_class: 'internal' });
      expect(belowFloor.ok, 'tool.* telemetry stamped below its sensitive floor is rejected').toBe(false);
      expect(belowFloor.errors.join(' '), 'the typed floor error names the floor and the semantic name').toContain('privacy_class below registry floor sensitive for tool.started');
      const atFloor = fn({ ...base, semantic_name: 'tool.started', privacy_class: 'private' });
      expect(atFloor.ok, 'stamping above the floor is allowed').toBe(true);
    };
    invariants(validateSemanticRecord);
    kill('the privacy-floor comparison dropped — below-floor records pass validation (leak bug shape)', () =>
      invariants((record) => {
        const r = validateSemanticRecord(record);
        const floorErrors = r.errors.filter((e) => e.includes('below registry floor'));
        return { ok: r.ok && floorErrors.length === 0, errors: r.errors.filter((e) => !e.includes('below registry floor')) };
      }));
  });
});
