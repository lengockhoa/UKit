// @test-size small
// b27 lane D — the route accept adapter (the path the router hook and route-task share): owner preference vs the
// deterministic default vs the current recommendation, the receipt that names its source, invalid/unavailable model
// results falling back, option scoping, and the off stage never invoking the gateway adapter. Real accept cache file,
// real decisions.tsv; the only stand-in is the external gateway CLI. 7 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCEPT_FALLBACK_REASONS } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, fetchAcceptDecisionInline, ACCEPT_KEY,
} from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const CFG = (accept = {}, stage = 'default') => ({ decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } });
const ans = (value, { confidence = 0.95, probabilities, validationStatus = 'valid', calibration } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus, ...(calibration ? { calibration } : {}), ...(probabilities ? { probabilities } : {}) }],
});
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-accept-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
const cacheFile = () => path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');
async function route(prompt, config = CFG(), { kind = 'mutation', floor = 'normal' } = {}) {
  const rs = { intent: { kind }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('latest owner choice, valid default and current recommendation', () => {
  it('[D-248] a saved owner preference settles a tie over the default and over the recommendation, the latest preference wins, an invalid one is not used', async () => {
    writeAcceptCachedResult(root, 'p1', ans('review', { probabilities: TIE }), null);
    // current recommendation (review) + valid default (mutation) with no owner choice: nothing applied, owner asked.
    const none = await route('p1');
    expect(none.rs.intent.kind).toBe('mutation');
    expect(none.outcome).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(none.outcome.choice.recommended).toBe('review');
    // saved owner choice: it, not the recommendation and not the default, is what the route runs.
    const owned = await route('p1', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(owned.rs.intent.kind).toBe('investigation');
    expect(owned.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(owned.outcome.choice).toBeUndefined();
    // the owner changes the saved choice: the latest one replaces the earlier one on the next route.
    const later = await route('p1', CFG({ preferences: { [ACCEPT_KEY]: 'review' } }));
    expect(later.rs.intent.kind).toBe('review');
    expect(later.outcome.reason).toBe('saved-preference');
    // a saved choice that is not one of the tied options is not valid here: default stays, owner is asked.
    const bad = await route('p1', CFG({ preferences: { [ACCEPT_KEY]: 'delivery' } }));
    expect(bad.rs.intent.kind).toBe('mutation');
    expect(bad.outcome).toMatchObject({ applied: false, reason: 'equivalent-options' });
    // a saved choice the high-risk guard forbids is not applied either (policy outranks the saved choice).
    writeAcceptCachedResult(root, 'p2', ans('review', { probabilities: { review: 0.46, informational: 0.44 } }), null);
    const guarded = await route('p2', CFG({ preferences: { [ACCEPT_KEY]: 'informational' } }), { floor: 'high-risk' });
    expect(guarded.rs.intent.kind).toBe('mutation');
    expect(guarded.outcome.applied).toBe(false);
    // a clear recommendation needs no owner choice.
    writeAcceptCachedResult(root, 'p3', ans('delivery', { probabilities: { delivery: 0.9, review: 0.05 } }), null);
    expect((await route('p3', CFG({ preferences: { [ACCEPT_KEY]: 'review' } }))).rs.intent.kind).toBe('delivery');
  });
});

describe('failure injection and recovery along owner choice, default and recommendation', () => {
  it('[D-249] an invalid, off-candidate, uncalibrated, low-confidence or missing model result falls back to the default with a registered reason, and a later valid answer recovers', async () => {
    const owner = CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } });
    const injected = [
      ['invalid-answer', ans('review', { validationStatus: 'invalid', probabilities: TIE })],
      ['off-candidate', ans('deploy-to-prod', { probabilities: { 'deploy-to-prod': 0.99 } })],
      ['uncalibrated', ans('review', { probabilities: TIE, calibration: 'uncalibrated' })],
      ['low-confidence', ans('review', { confidence: 0.3 })],
      ['no-answer', { status: 'accepted', answers: [] }],
    ];
    for (const [reason, result] of injected) {
      writeAcceptCachedResult(root, reason, result, null);
      const r = await route(reason, owner);
      // the valid default stays in force; the saved owner choice is not applied from a result that is not valid.
      expect(r.rs.intent.kind, reason).toBe('mutation');
      expect(r.outcome, reason).toMatchObject({ applied: false, reason, value: 'mutation' });
      expect(ACCEPT_FALLBACK_REASONS).toContain(r.outcome.reason);
      expect(r.rs.decisionPlane.accept).toMatchObject({ applied: false, reason, appliedValue: 'mutation', previousValue: 'mutation' });
    }
    // an unavailable/timeout gateway result is never cached: the route sees no answer and invents none.
    writeAcceptCachedResult(root, 'gone', { status: 'timeout', answers: [] }, null);
    writeAcceptCachedResult(root, 'gone2', { status: 'unavailable', answers: [] }, null);
    for (const p of ['gone', 'gone2']) {
      const r = await route(p, owner);
      expect(r.outcome).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
      expect(r.rs.decisionPlane.accept.confidence).toBeNull();
    }
    // recovery: the same prompt answered validly later (cache replaced) applies from then on.
    writeAcceptCachedResult(root, 'off-candidate', ans('delivery', { probabilities: { delivery: 0.9, review: 0.05 } }), null);
    const rec = await route('off-candidate', owner);
    expect(rec.rs.intent.kind).toBe('delivery');
    expect(rec.outcome).toMatchObject({ applied: true, value: 'delivery' });
  });
});

describe('preference comparison and the current default source', () => {
  it('[D-294] the receipt and the decisions row name whether the saved preference or the model won and which default it replaced', async () => {
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: TIE }), null);
    writeAcceptCachedResult(root, 'clear', ans('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const pref = await route('tie', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(pref.rs.decisionPlane.accept).toMatchObject({
      applied: true, reason: 'saved-preference', previousValue: 'mutation', appliedValue: 'investigation',
      eligibility: { source: 'saved-preference', tiedOptions: ['review', 'investigation'] },
    });
    const model = await route('clear');
    expect(model.rs.decisionPlane.accept).toMatchObject({ applied: true, reason: null, previousValue: 'mutation', appliedValue: 'review', eligibility: { source: 'model' } });
    // the default source follows the actual deterministic route: the same tie against another default.
    const other = await route('tie', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }), { kind: 'delivery' });
    expect(other.rs.decisionPlane.accept.previousValue).toBe('delivery');
    const rows = tsv();
    expect(rows).toContain('reason=saved-preference prev=mutation new=investigation');
    expect(rows).toContain('reason=confident-in-candidate prev=mutation new=review');
    expect(rows).toContain('reason=saved-preference prev=delivery new=investigation');
  });
});

describe('scoped decision request, actual options and result validation', () => {
  it('[D-293][D-316] the owner is offered only the options that are really tied, and the diagnostic row lists them', async () => {
    writeAcceptCachedResult(root, 'two', ans('review', { probabilities: { review: 0.5, investigation: 0.49, delivery: 0.1 } }), null);
    writeAcceptCachedResult(root, 'three', ans('review', { probabilities: { review: 0.4, investigation: 0.39, delivery: 0.38 } }), null);
    const two = await route('two');
    expect(two.outcome.reason).toBe('equivalent-options');
    expect(two.outcome.choice.options.map((o) => o.value)).toEqual(['review', 'investigation']);
    expect(two.outcome.choice.options[0]).toEqual({ value: 'review', recommended: true });
    expect(two.outcome.choice.difference.scores).toEqual({ review: 0.5, investigation: 0.49 });
    const three = await route('three');
    expect(three.outcome.choice.options.map((o) => o.value)).toEqual(['review', 'investigation', 'delivery']);
    const rows = tsv();
    expect(rows).toContain('reason=equivalent-options recommended=review options=review|investigation');
    expect(rows).toContain('options=review|investigation|delivery');
    // a result outside the question's candidate set is rejected, and the route is unchanged.
    writeAcceptCachedResult(root, 'out', ans('someone-else', { probabilities: { 'someone-else': 0.99 } }), null);
    const out = await route('out');
    expect(out.outcome).toMatchObject({ applied: false, reason: 'off-candidate' });
    expect(out.rs.intent.kind).toBe('mutation');
  });
});

describe('owner steering, established defaults and repository policy in the normal route workflow', () => {
  it('[V5-03:270][V5-03:271] steering wins a tie, the established default stands without it, and repository policy (threshold, high-risk guard, accept off) outranks the model; each outcome is readable on the route and in decisions.tsv', async () => {
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: TIE }), null);
    writeAcceptCachedResult(root, 'sure', ans('review', { confidence: 0.95, probabilities: { review: 0.95, investigation: 0.02 } }), null);
    writeAcceptCachedResult(root, 'lax', ans('informational', { probabilities: { informational: 0.96, review: 0.01 } }), null);
    // owner steering
    const steer = await route('tie', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(steer.rs.decisionPlane.accept).toMatchObject({ applied: true, reason: 'saved-preference', appliedValue: 'investigation' });
    // established default
    const dflt = await route('tie');
    expect(dflt.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'equivalent-options', previousValue: 'mutation', appliedValue: 'mutation' });
    // repository policy: a stricter confidence threshold keeps the default even for a confident model answer ...
    const strict = await route('sure', CFG({ confidenceThreshold: 0.99 }));
    expect(strict.rs.intent.kind).toBe('mutation');
    expect(strict.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence', threshold: 0.99, confidence: 0.95 });
    // ... the same answer passes under the default threshold ...
    expect((await route('sure')).rs.intent.kind).toBe('review');
    // ... the high-risk floor never lets a model answer relax the route to read-only ...
    const risky = await route('lax', CFG(), { floor: 'high-risk' });
    expect(risky.rs.intent.kind).toBe('mutation');
    expect(risky.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'guard-blocked' });
    expect((await route('lax')).rs.intent.kind).toBe('informational');
    // ... and with accept not enabled (shadow default) the route is untouched and carries no accept record.
    const off = await route('sure', { decisionPlane: { enabled: true, stage: 'default' } });
    expect(off.outcome).toBeNull();
    expect(off.rs).toEqual({ intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } });
    const rows = tsv();
    expect(rows).toContain('reason=saved-preference prev=mutation new=investigation');
    expect(rows).toContain('reason=equivalent-options recommended=review');
    expect(rows).toContain('reason=confident-in-candidate prev=mutation new=review');
  });
});

describe('invocation of the gateway adapter', () => {
  const writeCli = () => {
    const dir = path.join(root, 'fake-gateway');
    fs.mkdirSync(dir);
    const file = path.join(dir, 'cli.mjs');
    fs.writeFileSync(file, [
      "import fs from 'node:fs';",
      "let input = '';",
      "process.stdin.on('data', (d) => { input += d; });",
      "process.stdin.on('end', () => {",
      "  fs.appendFileSync(process.cwd() + '/gateway-calls.log', input + '\\n');",
      "  process.stdout.write(JSON.stringify({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'review', confidence: 0.95, validationStatus: 'valid', probabilities: { review: 0.9, investigation: 0.05 } }] }));",
      '});',
    ].join('\n'));
    return file;
  };
  const ctx = { routeSummary: { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } }, routingContext: { promptText: 'inv' } };
  it('[D-271][D-316] the off stage never invokes the gateway adapter and keeps the default, while an enabled stage invokes it once and its validated answer is applied', async () => {
    const cli = writeCli();
    const calls = () => (fs.existsSync(path.join(root, 'gateway-calls.log')) ? fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8').trim().split('\n').length : 0);
    for (const cfg of [CFG({}, 'off'), CFG({ enabled: false }), { decisionPlane: { enabled: false, stage: 'default', accept: { enabled: true } } }]) {
      const r = await fetchAcceptDecisionInline({ rootDir: root, config: cfg, ...ctx, deadlineMs: 5000, cliPath: cli });
      expect(r).toMatchObject({ status: 'unavailable', fallbackCode: 'accept-disabled' });
      const routed = await route('inv', cfg);
      expect(routed.outcome).toBeNull();
      expect(routed.rs.intent.kind).toBe('mutation');
    }
    expect(calls()).toBe(0);
    expect(fs.existsSync(cacheFile())).toBe(false);
    // enabled: one adapter call, the answer is cached and applied through the shared policy.
    const live = await fetchAcceptDecisionInline({ rootDir: root, config: CFG(), ...ctx, deadlineMs: 5000, cliPath: cli });
    expect(live.status).toBe('accepted');
    expect(calls()).toBe(1);
    const routed = await route('inv');
    expect(routed.rs.intent.kind).toBe('review');
    expect(routed.outcome).toMatchObject({ applied: true, value: 'review' });
  });
  it('[D-272] a failing gateway adapter (spawn error or bad exit) yields a typed unavailable result with no confidence and leaves the default route', async () => {
    const missing = path.join(root, 'no-such-cli.mjs');
    const r = await fetchAcceptDecisionInline({ rootDir: root, config: CFG(), ...ctx, deadlineMs: 5000, cliPath: missing });
    expect(r.status).toBe('unavailable');
    expect(r.confidence).toBeUndefined();
    expect(r.answers).toBeUndefined();
    expect(fs.existsSync(cacheFile())).toBe(false);
    const routed = await route('inv');
    expect(routed.outcome).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
    expect(routed.rs.decisionPlane.accept.confidence).toBeNull();
  });
});
