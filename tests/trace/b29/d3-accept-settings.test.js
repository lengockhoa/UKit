// @test-size small
// b29 lane D3 (CT decision rows): legitimate custom settings written in the project's real
// `.ukit/storage/config.json` (read through the product's own runtime config reader) stay effective
// along the unic-decision adapter result validation and the canonical runtime accept callers —
// threshold, margin, saved owner preference, stage gating, stale-decision validation and recovery —
// while the ownership protections (high-risk guard, saved-choice validity, stage fence) hold.
// Real accept cache + decisions.tsv in a temp project; the only stand-in is the external gateway CLI.
// 7 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cachedAns, mkRoot, route, tsv, writeConfig, writeAcceptCachedResult, ACCEPT_KEY,
} from './_d3-helpers.js';
import { fetchAcceptDecisionInline } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };
let root;
beforeEach(() => { root = mkRoot('ukit-b29d3-acc-'); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const cfgPlane = (accept = {}, stage = 'default') => ({ decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } });

describe('b29 D3: custom accept settings stay effective along the adapter and the canonical callers', () => {
  it('[V5-03:059] a custom confidenceThreshold from config.json governs both the unic-decision adapter result (inline fetch) and the canonical runtime accept caller, and the ownership guards hold', async () => {
    // adapter half: the enabled stage invokes the adapter once (external gateway stand-in) and its
    // validated answer is applied — under the PROJECT's custom threshold, not the default.
    const cliDir = path.join(root, 'fake-gateway');
    fs.mkdirSync(cliDir);
    const cli = path.join(cliDir, 'cli.mjs');
    fs.writeFileSync(cli, [
      "import fs from 'node:fs';",
      "let input='';",
      "process.stdin.on('data',(d)=>{input+=d;});",
      "process.stdin.on('end',()=>{",
      "  fs.appendFileSync(process.cwd()+'/gateway-calls.log', input+'\\n');",
      "  process.stdout.write(JSON.stringify({status:'accepted',contractVersion:'c1',observedModel:'stub-model',answers:[{decisionKey:'route.intent-kind.v1',value:'review',confidence:0.95,validationStatus:'valid',probabilities:{review:0.9,investigation:0.05}}]}));",
      '});',
    ].join('\n'));
    const ctx = { routeSummary: { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } }, routingContext: { promptText: 'inv' } };
    // config.json carries the custom strict threshold; the product reader loads it.
    const strictCfg = await writeConfig(root, cfgPlane({ confidenceThreshold: 0.99 }));
    const live = await fetchAcceptDecisionInline({ rootDir: root, config: strictCfg, ...ctx, deadlineMs: 5000, cliPath: cli });
    expect(live.status).toBe('accepted');
    expect(fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8')).toContain('route.intent-kind.v1');
    // the same validated adapter answer is refused under the custom threshold via the canonical
    // runtime caller: the setting stayed effective along BOTH halves of the path.
    writeAcceptCachedResult(root, 'inv', live, null);
    const strict = await route(root, strictCfg, 'inv');
    expect(strict.rs.intent.kind).toBe('mutation');
    expect(strict.outcome).toMatchObject({ applied: false, reason: 'low-confidence' });
    expect(strict.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence', threshold: 0.99, confidence: 0.95 });
    expect(tsv(root)).not.toContain('accept-applied');
    // the default threshold (no custom value in config.json) admits the same answer.
    const defCfg = await writeConfig(root, cfgPlane());
    const lenient = await route(root, defCfg, 'inv');
    expect(lenient.rs.intent.kind).toBe('review');
    expect(lenient.outcome).toMatchObject({ applied: true, value: 'review' });
    expect(lenient.rs.decisionPlane.accept).toMatchObject({ applied: true, threshold: 0.8 });
    // ownership protection: the high-risk floor never lets the adapter answer relax the route to
    // read-only informational.
    writeAcceptCachedResult(root, 'risky', cachedAns('informational', { probabilities: { informational: 0.96, review: 0.01 } }), null);
    const risky = await route(root, defCfg, 'risky', { floor: 'high-risk' });
    expect(risky.rs.intent.kind).toBe('mutation');
    expect(risky.outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
  });

  it('[V5-03:089] a custom equivalenceMargin from config.json scopes the decision request to the actually tied options, and an answer outside the question candidates is never applied', async () => {
    writeAcceptCachedResult(root, 'two', cachedAns('review', { probabilities: { review: 0.5, investigation: 0.49, delivery: 0.1 } }), null);
    writeAcceptCachedResult(root, 'spread', cachedAns('review', { probabilities: { review: 0.45, investigation: 0.28, delivery: 0.27 } }), null);
    // default margin: only review/investigation are genuinely tied for 'two'…
    const defCfg = await writeConfig(root, cfgPlane());
    const two = await route(root, defCfg, 'two');
    expect(two.outcome.reason).toBe('equivalent-options');
    expect(two.outcome.choice.options.map((o) => o.value)).toEqual(['review', 'investigation']);
    expect(two.outcome.choice.options[0]).toEqual({ value: 'review', recommended: true });
    expect(two.outcome.choice.difference.scores).toEqual({ review: 0.5, investigation: 0.49 });
    // …while 'spread' is NOT a tie under it: the recommendation applies outright.
    expect((await route(root, defCfg, 'spread')).outcome).toMatchObject({ applied: true, value: 'review' });
    // and the custom wider margin from config.json scopes the SAME request to three tied options.
    const wideCfg = await writeConfig(root, cfgPlane({ equivalenceMargin: 0.2 }));
    const three = await route(root, wideCfg, 'spread');
    expect(three.outcome.choice.options.map((o) => o.value)).toEqual(['review', 'investigation', 'delivery']);
    // ownership scope: the request is scoped to the question's real candidates — an answer outside
    // them is refused even at 0.99 confidence.
    writeAcceptCachedResult(root, 'out', cachedAns('someone-else', { probabilities: { 'someone-else': 0.99 } }), null);
    const out = await route(root, wideCfg, 'out');
    expect(out.outcome).toMatchObject({ applied: false, reason: 'off-candidate' });
    expect(out.rs.intent.kind).toBe('mutation');
    expect(tsv(root)).toContain('options=review|investigation|delivery');
  });

  it('[V5-03:120] the recommendation is invoked and applied only after the configured result validation passes; an invalid stored result falls back even when a saved owner choice exists', async () => {
    const prefCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    // a clear, validated recommendation is invoked (applied) along the caller…
    writeAcceptCachedResult(root, 'clear', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const ok = await route(root, prefCfg, 'clear');
    expect(ok.rs.intent.kind).toBe('review');
    expect(ok.outcome).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(ok.outcome.receipt.eligibility).toMatchObject({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8 });
    // …but a stored result that fails validation is never applied: the deterministic default stays.
    writeAcceptCachedResult(root, 'bad', cachedAns('review', { validationStatus: 'invalid', probabilities: TIE }), null);
    const bad = await route(root, prefCfg, 'bad');
    expect(bad.rs.intent.kind).toBe('mutation');
    expect(bad.outcome).toMatchObject({ applied: false, reason: 'invalid-answer', value: 'mutation' });
    // the same invalid result under a stricter custom threshold fails at validation, not only at the threshold.
    const strictCfg = await writeConfig(root, cfgPlane({ confidenceThreshold: 0.99, preferences: { [ACCEPT_KEY]: 'investigation' } }));
    writeAcceptCachedResult(root, 'bad2', cachedAns('review', { confidence: 0.3 }), null);
    const bad2 = await route(root, strictCfg, 'bad2');
    expect(bad2.outcome).toMatchObject({ applied: false, reason: 'low-confidence' });
    expect(bad2.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence', threshold: 0.99, confidence: 0.3 });
    // recovery: a valid stored result under the same custom setting applies again.
    writeAcceptCachedResult(root, 'bad2', cachedAns('review', { confidence: 0.99, probabilities: { review: 0.99, investigation: 0.01 } }), null);
    expect((await route(root, strictCfg, 'bad2')).rs.intent.kind).toBe('review');
  });

  it('[V5-03:211] a stale decision (dead controller lease / non-definitive stored status) is refused and the existing recovery paths restore application; accept disabled reads nothing', async () => {
    const cfg = await writeConfig(root, cfgPlane());
    // stale binding: the stored answer carries a controller lease from a mission that no longer holds it.
    writeAcceptCachedResult(root, 'p1', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }),
      { missionId: 'm-old', owner: 'session-a', generation: 1 });
    const stale = await route(root, cfg, 'p1');
    expect(stale.rs.intent.kind).toBe('mutation');
    expect(stale.outcome.applied).toBe(false);
    expect(stale.outcome.receipt.reason).toBe('controller-changed');
    expect(tsv(root)).toContain('reason=controller-changed');
    // existing recovery path: re-record the answer under the CURRENT (no-lease) controller and the
    // same stored answer applies again through the same caller.
    writeAcceptCachedResult(root, 'p1', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    expect((await route(root, cfg, 'p1')).rs.intent.kind).toBe('review');
    // a stored non-definitive copy (timeout) is never reused; the default stands with a typed reason.
    writeAcceptCachedResult(root, 'p2', { status: 'timeout', answers: [] }, null);
    const nondef = await route(root, cfg, 'p2');
    expect(nondef.outcome).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
    expect(nondef.rs.decisionPlane.accept.confidence).toBeNull();
    // ownership protection: with the custom accept.enabled=false setting nothing is read or applied at all.
    const offCfg = await writeConfig(root, cfgPlane({ enabled: false }));
    writeAcceptCachedResult(root, 'p3', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const off = await route(root, offCfg, 'p3');
    expect(off.outcome).toBeNull();
    expect(off.rs).toEqual({ intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } });
    expect(off.rs.decisionPlane).toBeUndefined();
  });

  it('[V5-14:059] the latest owner choice saved in config.json outranks the valid default and the current recommendation, replaces an earlier choice, and an invalid one is not granted', async () => {
    writeAcceptCachedResult(root, 'tie', cachedAns('review', { probabilities: TIE }), null);
    // no owner choice: the current recommendation (review) is only offered; the valid default (mutation) keeps running.
    const defCfg = await writeConfig(root, cfgPlane());
    const none = await route(root, defCfg, 'tie');
    expect(none.rs.intent.kind).toBe('mutation');
    expect(none.outcome).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(none.outcome.choice.recommended).toBe('review');
    // the owner's saved choice — not the recommendation and not the default — is what the route runs.
    const ownedCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    const owned = await route(root, ownedCfg, 'tie');
    expect(owned.rs.intent.kind).toBe('investigation');
    expect(owned.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    // the owner updates the choice: the LATEST saved preference replaces the earlier one.
    const laterCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'review' } }));
    const later = await route(root, laterCfg, 'tie');
    expect(later.rs.intent.kind).toBe('review');
    expect(later.outcome.reason).toBe('saved-preference');
    // a saved choice outside the tied options is not valid here: default stays, owner is asked again.
    const badCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'delivery' } }));
    const bad = await route(root, badCfg, 'tie');
    expect(bad.rs.intent.kind).toBe('mutation');
    expect(bad.outcome).toMatchObject({ applied: false, reason: 'equivalent-options' });
    // a clear recommendation needs no owner choice even when one is saved.
    writeAcceptCachedResult(root, 'sure', cachedAns('delivery', { probabilities: { delivery: 0.9, review: 0.05 } }), null);
    expect((await route(root, badCfg, 'sure')).rs.intent.kind).toBe('delivery');
  });

  it('[V5-14:089] the receipt names whether the saved preference or the model won and the default source follows the actual deterministic route; the custom margin steers the comparison', async () => {
    writeAcceptCachedResult(root, 'tie', cachedAns('review', { probabilities: TIE }), null);
    writeAcceptCachedResult(root, 'clear', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const prefCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    const pref = await route(root, prefCfg, 'tie');
    expect(pref.rs.decisionPlane.accept).toMatchObject({
      applied: true, reason: 'saved-preference', previousValue: 'mutation', appliedValue: 'investigation',
      eligibility: { source: 'saved-preference', tiedOptions: ['review', 'investigation'] },
    });
    const model = await route(root, prefCfg, 'clear');
    expect(model.rs.decisionPlane.accept).toMatchObject({
      applied: true, reason: null, previousValue: 'mutation', appliedValue: 'review', eligibility: { source: 'model' },
    });
    // the current default source follows the ACTUAL deterministic route: the same stored tie against
    // another default records that other default as prev, not the first one.
    const other = await route(root, prefCfg, 'tie', { kind: 'delivery' });
    expect(other.rs.decisionPlane.accept.previousValue).toBe('delivery');
    expect(other.rs.decisionPlane.accept.appliedValue).toBe('investigation');
    // the custom equivalence margin from config.json steers the preference comparison: with a wide
    // margin the once-clear recommendation becomes a tie again and the saved choice decides it.
    const wideCfg = await writeConfig(root, cfgPlane({ equivalenceMargin: 0.2, preferences: { [ACCEPT_KEY]: 'investigation' } }));
    writeAcceptCachedResult(root, 'narrow', cachedAns('review', { probabilities: { review: 0.5, investigation: 0.36, mutation: 0.05 } }), null);
    const wide = await route(root, wideCfg, 'narrow');
    expect(wide.rs.decisionPlane.accept).toMatchObject({ applied: true, reason: 'saved-preference', appliedValue: 'investigation' });
    const rows = tsv(root);
    expect(rows).toContain('reason=saved-preference prev=mutation new=investigation');
    expect(rows).toContain('reason=saved-preference prev=delivery new=investigation');
    expect(rows).toContain('reason=confident-in-candidate prev=mutation new=review');
  });

  it('[V5-14:150] the decision applies only where it is applicable: stage gating grants it at canary/default and refuses at shadow/off, and the saved choice never escapes its tie or the guard', async () => {
    writeAcceptCachedResult(root, 'tie', cachedAns('review', { probabilities: TIE }), null);
    writeAcceptCachedResult(root, 'lax', cachedAns('informational', { probabilities: { informational: 0.96, review: 0.01 } }), null);
    writeAcceptCachedResult(root, 'sure', cachedAns('delivery', { probabilities: { delivery: 0.9, review: 0.05 } }), null);
    const prefCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    // grant at the default stage…
    expect((await route(root, prefCfg, 'tie')).outcome).toMatchObject({ applied: true, reason: 'saved-preference' });
    // …and at canary.
    const canaryCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }, 'canary'));
    expect((await route(root, canaryCfg, 'tie')).outcome).toMatchObject({ applied: true, reason: 'saved-preference' });
    // no grant at shadow: the accept policy is not enabled there, the route is untouched.
    const shadowCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }, 'shadow'));
    const shadow = await route(root, shadowCfg, 'tie');
    expect(shadow.outcome).toBeNull();
    expect(shadow.rs.intent.kind).toBe('mutation');
    expect(shadow.rs.decisionPlane).toBeUndefined();
    // the saved choice is applicable only inside its tie: a clear recommendation wins without it.
    expect((await route(root, prefCfg, 'sure')).rs.intent.kind).toBe('delivery');
    // and the guard applicability: on a high-risk floor the read-only saved choice is refused.
    const guarded = await route(root, prefCfg, 'lax', { floor: 'high-risk' });
    expect(guarded.rs.intent.kind).toBe('mutation');
    expect(guarded.outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
    // on a normal floor the same saved choice applies.
    expect((await route(root, prefCfg, 'lax')).rs.intent.kind).toBe('informational');
  });
});
