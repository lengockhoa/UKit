// @test-size small
// b29 lane B3 (BG rows V5-15:093 / V5-15:215): decisions the accept plane applies are bound to their
// current inputs — the cached accepted decision applies only to the exact prompt it was produced for
// (task), the route's current requirement re-gates it at apply time (risk floor / confidence policy),
// and an answer outside the shipped candidate set is refused (candidate). The deterministic default
// stays in force whenever any input differs. Real accept cache file, real decisions.tsv, real adapter
// child process; the only stand-in is the external gateway CLI. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCEPT_FALLBACK_REASONS } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import { ACCEPT_KEY, applyRouteDecisionAccept, fetchAcceptDecisionInline, hasAcceptCachedResult } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const CFG = (accept = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept } } });

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-decision-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };

// The gateway stand-in: answers 'value' with a confident per-label distribution for whatever batch it gets.
function writeCli(value, probabilities) {
  const dir = path.join(root, 'fake-gateway');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `cli-${value}.mjs`);
  fs.writeFileSync(file, [
    "import fs from 'node:fs';",
    "let input = '';",
    "process.stdin.on('data', (d) => { input += d; });",
    "process.stdin.on('end', () => {",
    "  const batch = JSON.parse(input);",
    "  const key = batch.questions?.[0]?.decisionKey || 'route.intent-kind.v1';",
    `  fs.appendFileSync('gateway-calls.log', JSON.stringify({ key, target: batch.statePacket?.targetClass, task: batch.statePacket?.taskClass }) + '\\n');`,
    `  process.stdout.write(JSON.stringify({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: key, value: ${JSON.stringify(value)}, confidence: 0.95, validationStatus: 'valid', probabilities: ${JSON.stringify(probabilities)} }] }));`,
    '});',
  ].join('\n'));
  return file;
}

async function ask(prompt, cli) {
  return fetchAcceptDecisionInline({
    rootDir: root,
    config: CFG(),
    routeSummary: { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } },
    routingContext: { promptText: prompt },
    deadlineMs: 8000,
    cliPath: cli,
  });
}

async function route(prompt, { kind = 'mutation', floor = 'normal', config = CFG() } = {}) {
  const rs = { intent: { kind }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged; // the decisions.tsv row is written by this promise
  return { rs, outcome };
}

const REVIEW_DIST = { review: 0.9, investigation: 0.05 };
const INFO_DIST = { informational: 0.96, review: 0.04 };

describe('b29 B3: accept decisions are bound to current task, requirement and candidate', () => {
  it('[V5-15-093-binding] a stored decision applies to its own prompt only, is reused for the same inputs, and an off-candidate answer is refused', async () => {
    const reviewCli = writeCli('review', REVIEW_DIST);
    // the gateway is really asked for this prompt and its answer is cached by the product
    const live = await ask('narrow-patch-scope', reviewCli);
    expect(live.status).toBe('accepted');
    expect(JSON.parse(fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8').trim()).task).toBe('unknown');
    expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json'))).toBe(true);
    // task binding: the decision applies to the route of the exact prompt it was produced for
    const own = await route('narrow-patch-scope');
    expect(own.rs.intent.kind).toBe('review');
    expect(own.outcome).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(tsv()).toContain('reason=confident-in-candidate prev=mutation new=review');
    // ... and to no other task: a different prompt finds no decision and the deterministic default stands
    const other = await route('unrelated-refactor-prompt');
    expect(other.rs.intent.kind).toBe('mutation');
    expect(other.outcome).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
    expect(ACCEPT_FALLBACK_REASONS).toContain(other.outcome.reason);
    // reuse for unchanged inputs: the stored decision is served again without a new gateway call
    expect(hasAcceptCachedResult(root, 'narrow-patch-scope')).toBe(true);
    expect(fs.readFileSync(path.join(root, 'gateway-calls.log'), 'utf8').trim().split('\n')).toHaveLength(1);
    const again = await route('narrow-patch-scope');
    expect(again.rs.intent.kind).toBe('review');
    expect(again.outcome.applied).toBe(true);
    // candidate binding: an answer outside the shipped candidate set is refused for its own prompt too
    const rogueCli = writeCli('deploy-to-prod', { 'deploy-to-prod': 0.99 });
    await ask('off-candidate-prompt', rogueCli);
    const rogue = await route('off-candidate-prompt');
    expect(rogue.rs.intent.kind).toBe('mutation');
    expect(rogue.outcome).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    expect(rogue.rs.decisionPlane.accept.appliedValue).toBe('mutation');
  });

  it('[V5-15-215-binding] the same accepted answer survives only while the current requirement (risk floor, confidence policy) still allows it', async () => {
    const infoCli = writeCli('informational', INFO_DIST);
    const live = await ask('perf-choice-prompt', infoCli);
    expect(live.status).toBe('accepted');
    // the accepted answer applies under the requirement it was evaluated against (normal floor)
    const normal = await route('perf-choice-prompt');
    expect(normal.rs.intent.kind).toBe('informational');
    expect(normal.outcome).toMatchObject({ applied: true, value: 'informational' });
    expect(normal.rs.decisionPlane.accept).toMatchObject({ previousValue: 'mutation', appliedValue: 'informational', threshold: 0.8 });
    // the SAME stored answer is refused when the route's current requirement is high-risk:
    // a model answer may never relax a high-risk route to read-only informational
    const risky = await route('perf-choice-prompt', { floor: 'high-risk' });
    expect(risky.rs.intent.kind).toBe('mutation');
    expect(risky.outcome).toMatchObject({ applied: false, reason: 'guard-blocked', value: 'mutation' });
    // ... and repository policy re-checked at apply time: a stricter threshold keeps the default
    const strict = await route('perf-choice-prompt', { config: CFG({ confidenceThreshold: 0.99 }) });
    expect(strict.rs.intent.kind).toBe('mutation');
    expect(strict.outcome).toMatchObject({ applied: false, reason: 'low-confidence' });
    expect(strict.rs.decisionPlane.accept.confidence).toBe(0.95);
    // the application is registered in decisions.tsv; every refusal reason is typed on the route receipt
    expect(tsv()).toContain('reason=confident-in-candidate prev=mutation new=informational');
    expect(risky.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'guard-blocked' });
    expect(strict.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence' });
  });
});
