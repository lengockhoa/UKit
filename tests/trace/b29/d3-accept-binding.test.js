// @test-size small
// b29 lane D3 (BG/RC/CP decision rows): the typed accept decisions are bound to the current task
// (prompt), requirement (decision key) and candidate set; stored copies are rechecked against the
// current policy instead of being reused; stored packets carry no prompt text (privacy) and typed
// fallback reasons (diagnosis); and the live inline ask is distinguished from the controlled replay
// of a stored answer. Real accept cache + decisions.tsv; the only stand-in is the external gateway CLI.
// 5 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cachedAns, mkRoot, route, tsv, writeConfig, writeAcceptCachedResult, ACCEPT_KEY,
} from './_d3-helpers.js';
import { fetchAcceptDecisionInline, hasAcceptCachedResult } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const cfgPlane = (accept = {}, stage = 'default') => ({ decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } });
let root;
beforeEach(() => { root = mkRoot('ukit-b29d3-bind-'); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const cacheFile = () => path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');

describe('b29 D3: decisions bound to current task, requirement and candidate; stored copies rechecked', () => {
  it('[V5-01:215] the accept decision is bound to the current task (prompt), requirement (decision key) and candidate: a changed task gets no stale reuse, a foreign-key answer is no-answer, an off-candidate value is refused', async () => {
    const cfg = await writeConfig(root, cfgPlane());
    // task binding: the stored answer answers THIS prompt only — a different prompt never replays it.
    writeAcceptCachedResult(root, 'task-a', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    expect((await route(root, cfg, 'task-a')).rs.intent.kind).toBe('review');
    const other = await route(root, cfg, 'task-b');
    expect(other.outcome).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
    // requirement binding: the stored packet must answer the route accept decision key itself; an
    // answer for a different key is 'no-answer', never applied to this requirement.
    writeAcceptCachedResult(root, 'foreign', cachedAns('review', { probabilities: { review: 0.9 }, decisionKey: 'other.capability.v1' }), null);
    const foreign = await route(root, cfg, 'foreign');
    expect(foreign.outcome).toMatchObject({ applied: false, reason: 'no-answer', value: 'mutation' });
    // candidate binding: a value outside the question's candidate set is refused even at 0.99.
    writeAcceptCachedResult(root, 'offcand', cachedAns('deploy-to-prod', { probabilities: { 'deploy-to-prod': 0.99 } }), null);
    expect((await route(root, cfg, 'offcand')).outcome).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    // the same value inside the candidates is applied: only the current inputs govern.
    writeAcceptCachedResult(root, 'offcand', cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    expect((await route(root, cfg, 'offcand')).rs.intent.kind).toBe('review');
  });

  it('[V5-06:215] independent decision capabilities stay separate and the policy interaction (guard × threshold × owner preference) decides jointly', async () => {
    const cfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    // independent capabilities: the accept store only carries the route accept key; a packet holding
    // another capability's answer never leaks into this decision.
    writeAcceptCachedResult(root, 'multi', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
      answers: [
        { decisionKey: 'other.capability.v1', value: 'informational', confidence: 0.99, validationStatus: 'valid', probabilities: { informational: 0.99 } },
        { decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.4, validationStatus: 'valid', probabilities: { review: 0.9, investigation: 0.05 } },
      ],
    }, null);
    const multi = await route(root, cfg, 'multi');
    // policy interaction: the model names a clear winner, but its confidence is below the configured
    // threshold — threshold × answer interact and refuse.
    expect(multi.outcome).toMatchObject({ applied: false, reason: 'low-confidence', value: 'mutation' });
    const stored = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')).entries;
    expect(Object.values(stored)[0].answers).toHaveLength(1);
    expect(Object.values(stored)[0].answers[0].decisionKey).toBe(ACCEPT_KEY);
    // the interaction resolves jointly: a genuine tie × the saved owner choice × the guard together
    // decide — the saved choice applies where all three allow it.
    writeAcceptCachedResult(root, 'multi2', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
      answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.95, validationStatus: 'valid', probabilities: { review: 0.46, investigation: 0.44 } }],
    }, null);
    const applied = await route(root, cfg, 'multi2');
    expect(applied.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    // and the guard still outranks the interaction: on high-risk the read-only answer is refused.
    writeAcceptCachedResult(root, 'multi3', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
      answers: [{ decisionKey: ACCEPT_KEY, value: 'informational', confidence: 0.95, validationStatus: 'valid', probabilities: { informational: 0.96 } }],
    }, null);
    const guarded = await route(root, cfg, 'multi3', { floor: 'high-risk' });
    expect(guarded.outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
  });

  it('[V5-17:215] privacy and diagnosis: the stored packet never carries prompt text and every non-apply carries a typed, diagnosable fallback reason on the receipt', async () => {
    const cfg = await writeConfig(root, cfgPlane());
    const secretPrompt = 'rotate the AWS_SECRET_ACCESS_KEY in src/deploy.js before shipping';
    writeAcceptCachedResult(root, secretPrompt, cachedAns('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    // privacy: the persisted packet is structured answers only — the prompt text is nowhere in it.
    const raw = fs.readFileSync(cacheFile(), 'utf8');
    expect(raw).not.toContain('AWS_SECRET_ACCESS_KEY');
    expect(raw).not.toContain('src/deploy.js');
    const entry = Object.values(JSON.parse(raw).entries)[0];
    expect(entry).toMatchObject({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model' });
    expect(entry.answers[0]).toMatchObject({ decisionKey: ACCEPT_KEY, value: 'review', validationStatus: 'valid' });
    expect(Object.keys(entry)).toEqual(expect.arrayContaining(['status', 'contractVersion', 'observedModel', 'answers', 'controller']));
    // diagnosis: each refusal names its exact typed reason on the applied receipt (and decisions.tsv
    // keeps the diagnostic row), so an operator can tell WHY the deterministic value stayed in force.
    const diag = [
      ['no-answer', cachedAns('review', { decisionKey: 'other.capability.v1' })],
      ['invalid-answer', cachedAns('review', { validationStatus: 'invalid' })],
      ['off-candidate', cachedAns('deploy-to-prod', { probabilities: { 'deploy-to-prod': 0.99 } })],
      ['uncalibrated', cachedAns('review', { probabilities: TIE2, calibration: 'uncalibrated' })],
      ['low-confidence', cachedAns('review', { confidence: 0.3 })],
    ];
    for (const [prompt, result] of diag) {
      writeAcceptCachedResult(root, prompt, result, null);
      const r = await route(root, cfg, prompt);
      expect(r.outcome.applied, prompt).toBe(false);
      expect(r.outcome.reason, prompt).toBe(prompt);
      expect(r.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: prompt });
    }
  });

  it('[V5-12:178] stored copies are rechecked against the current behavior — the same stored data under a changed policy yields a different outcome, waiting offers the choice while the default runs, and decisions.tsv reconciles each outcome', async () => {
    const tie = cachedAns('review', { probabilities: { review: 0.46, investigation: 0.44, mutation: 0.05 } });
    writeAcceptCachedResult(root, 'p1', tie, null);
    // recommendation half: under the current policy the tie is NOT applied — the choice is offered
    // (waiting) and the deterministic default keeps running.
    const base = await writeConfig(root, cfgPlane());
    const waiting = await route(root, base, 'p1');
    expect(waiting.rs.intent.kind).toBe('mutation');
    expect(waiting.outcome).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(waiting.outcome.choice.recommended).toBe('review');
    // the SAME stored copy is rechecked after the behavior changes (owner preference saved): now it applies.
    const prefCfg = await writeConfig(root, cfgPlane({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    const after = await route(root, prefCfg, 'p1');
    expect(after.rs.intent.kind).toBe('investigation');
    expect(after.outcome).toMatchObject({ applied: true, reason: 'saved-preference' });
    // and after the policy changes again (preference removed), the stored copy is rechecked once more.
    const baseAgain = await writeConfig(root, cfgPlane());
    const again = await route(root, baseAgain, 'p1');
    expect(again.outcome).toMatchObject({ applied: false, reason: 'equivalent-options' });
    // evidence reconciliation: decisions.tsv carries one row per observed outcome, in order.
    const rows = tsv(root).trim().split('\n').filter((l) => l && !l.startsWith('ts\t'));
    expect(rows[0]).toContain('choice-offered');
    expect(rows[0]).toContain('reason=equivalent-options recommended=review options=review|investigation');
    expect(rows[1]).toContain('accept-applied');
    expect(rows[1]).toContain('reason=saved-preference prev=mutation new=investigation');
    expect(rows[2]).toContain('choice-offered');
    expect(rows).toHaveLength(3);
  });

  it('[V5-03:259] live observation and controlled replay are distinguished when the advice causes the observable route operation: the live ask invokes the adapter, the replay of the stored answer invokes nothing', async () => {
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
    const ctx = { routeSummary: { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } }, routingContext: { promptText: 'live1' } };
    const cfg = await writeConfig(root, cfgPlane());
    const calls = () => (fs.existsSync(path.join(root, 'gateway-calls.log')) ? fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8').trim().split('\n').length : 0);
    // controlled replay first: with no stored answer yet the cache-only apply reports unavailable and
    // the adapter is NOT invoked (a replay never invents a live observation).
    const replay = await route(root, cfg, 'live1');
    expect(replay.outcome).toMatchObject({ applied: false, reason: 'unavailable' });
    expect(calls()).toBe(0);
    expect(fs.existsSync(cacheFile())).toBe(false);
    // live observation: the inline ask invokes the adapter exactly once, stores the observed answer…
    const live = await fetchAcceptDecisionInline({ rootDir: root, config: cfg, ...ctx, deadlineMs: 5000, cliPath: cli });
    expect(live.status).toBe('accepted');
    expect(calls()).toBe(1);
    expect(fs.existsSync(cacheFile())).toBe(true);
    // …and the observed advice causes the observable operation: the route runs the advised kind.
    const caused = await route(root, cfg, 'live1');
    expect(caused.rs.intent.kind).toBe('review');
    expect(caused.outcome).toMatchObject({ applied: true, value: 'review', reason: null });
    // replay of the stored answer: the same route now applies WITHOUT any adapter invocation.
    expect(hasAcceptCachedResult(root, 'live1')).toBe(true);
    const replayed = await route(root, cfg, 'live1');
    expect(replayed.rs.intent.kind).toBe('review');
    expect(replayed.outcome.applied).toBe(true);
    expect(calls()).toBe(1);
    // the distinction is persisted: the stored packet records the live observation it replays
    // (contractVersion + observedModel) and the live batch tagged its own origin.
    const entry = Object.values(JSON.parse(fs.readFileSync(cacheFile(), 'utf8')).entries)[0];
    expect(entry).toMatchObject({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model' });
    expect(fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8')).toContain('route-accept-');
  });
});

const TIE2 = { review: 0.46, investigation: 0.44 };
