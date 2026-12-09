// V5-03 (reqs 427/428/430/447/484): accept-cache lifecycle — steering mid-decision, older persisted
// format, duplicate callbacks/attempts, saved owner preference surviving to the emitted route.
// Stub data only; no gateway/transport. 12 cases (integration budget).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, hasAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ROUTE_CONTRACT_VERSION } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

const CFG = (accept = { enabled: true }) => ({ decisionPlane: { enabled: true, stage: 'default', accept } });
const route = () => ({ intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } });
const accepted = (value = 'review', confidence = 0.95, probabilities = undefined) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence, probabilities, validationStatus: 'valid' }],
});
const cachePath = (root) => path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');
const keyOf = (prompt) => crypto.createHash('sha256').update(`${ROUTE_CONTRACT_VERSION}\n${prompt}`).digest('hex').slice(0, 32);

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-life-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

async function apply(prompt, config = CFG()) {
  const rs = route();
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('owner steering mid-decision supersedes a pending recommendation', () => {
  it('a recommendation cached for the earlier prompt is not applied to the steering prompt', async () => {
    writeAcceptCachedResult(root, 'refactor the parser', accepted('review'));
    const steered = await apply('actually just fix the typo');
    expect(steered.outcome.applied).toBe(false);
    expect(steered.outcome.reason).toBe('unavailable');
    expect(steered.rs.intent.kind).toBe('mutation');
    // the old prompt's entry is untouched and still keyed to the old prompt only
    expect((await apply('refactor the parser')).rs.intent.kind).toBe('review');
  });

  it('a late answer for the superseded prompt never leaks onto the current prompt', async () => {
    const before = await apply('new owner instruction');
    expect(before.outcome.applied).toBe(false);
    writeAcceptCachedResult(root, 'old superseded prompt', accepted('delivery'));
    const after = await apply('new owner instruction');
    expect(after.outcome.applied).toBe(false);
    expect(after.rs.intent.kind).toBe('mutation');
  });

  it('a contract-version bump re-opens the decision (older-keyed entry is not read)', async () => {
    const stale = `${'0'.repeat(31)}1`;
    fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
    fs.writeFileSync(cachePath(root), JSON.stringify({ entries: { [stale]: { status: 'accepted', answers: [accepted().answers[0]] } } }));
    expect((await apply('same prompt')).outcome.reason).toBe('unavailable');
  });
});

describe('decision data persisted by an older UKit version', () => {
  // Shape written by the first accept-cache release (git aeb32bd3): status 'accepted' only,
  // answers filtered to the intent key, nullable contractVersion/observedModel.
  const legacyEntry = (over = {}) => ({
    status: 'accepted', contractVersion: null, observedModel: null,
    answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.93, validationStatus: 'valid' }], ...over,
  });
  const seed = (prompt, entry) => {
    fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
    fs.writeFileSync(cachePath(root), JSON.stringify({ entries: { [keyOf(prompt)]: entry } }));
  };

  it('reads a legacy entry and applies it with UNKNOWN provenance, not a crash', async () => {
    seed('legacy prompt', legacyEntry());
    const { rs, outcome } = await apply('legacy prompt');
    expect(outcome.applied).toBe(true);
    expect(rs.intent.kind).toBe('review');
    expect(outcome.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN' });
  });

  it('a legacy entry still goes through today\'s threshold and candidate checks', async () => {
    seed('legacy low', legacyEntry({ answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.2, validationStatus: 'valid' }] }));
    expect((await apply('legacy low')).outcome.reason).toBe('low-confidence');
    seed('legacy off', legacyEntry({ answers: [{ decisionKey: ACCEPT_KEY, value: 'removed-kind', confidence: 0.99, validationStatus: 'valid' }] }));
    expect((await apply('legacy off')).outcome.reason).toBe('off-candidate');
  });

  it.each([
    ['entry without status', { answers: [] }],
    ['non-object entry', 'accepted'],
  ])('malformed legacy data (%s) falls back to the deterministic route', async (_n, entry) => {
    seed('bad prompt', entry);
    const { rs, outcome } = await apply('bad prompt');
    expect(outcome.applied).toBe(false);
    expect(rs.intent.kind).toBe('mutation');
  });

  it('a corrupt cache file reads as a miss and is healed by the next write', async () => {
    fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
    fs.writeFileSync(cachePath(root), '{not json');
    expect(hasAcceptCachedResult(root, 'p')).toBe(false);
    writeAcceptCachedResult(root, 'p', accepted());
    expect(hasAcceptCachedResult(root, 'p')).toBe(true);
  });
});

describe('duplicate callbacks and reruns at the accept seam', () => {
  it('the same late result delivered twice is stored once and applied once', async () => {
    writeAcceptCachedResult(root, 'dup', accepted('review'));
    writeAcceptCachedResult(root, 'dup', accepted('review'));
    expect(Object.keys(JSON.parse(fs.readFileSync(cachePath(root), 'utf8')).entries)).toHaveLength(1);
    const { rs, outcome } = await apply('dup');
    expect(outcome.applied).toBe(true);
    expect(outcome.receipt.previousValue).toBe('mutation');
    // rerun over an already-applied route re-derives from the deterministic baseline, never stacks
    const again = await apply('dup');
    expect(again.rs.intent.kind).toBe(rs.intent.kind);
    expect(again.outcome.receipt.previousValue).toBe('mutation');
  });

  it('every applied rerun appends one reason row; the row count equals the attempt count', async () => {
    writeAcceptCachedResult(root, 'count me', accepted('review'));
    for (let i = 0; i < 3; i += 1) await apply('count me');
    const tsv = path.join(root, '.ukit', 'storage', 'decisions.tsv');
    const rows = fs.existsSync(tsv)
      ? fs.readFileSync(tsv, 'utf8').split('\n').filter((l) => l.includes('accept-applied'))
      : [];
    expect(rows).toHaveLength(3);
  });
});

describe('saved owner preference survives to the emitted route', () => {
  const tie = { review: 0.42, mutation: 0.4 };
  it('settles a tie to the saved option on the route and the receipt, without asking again', async () => {
    writeAcceptCachedResult(root, 'tie prompt', accepted('review', 0.42, tie));
    const { rs, outcome } = await apply('tie prompt', CFG({ enabled: true, preferences: { [ACCEPT_KEY]: 'mutation' } }));
    expect(outcome).toMatchObject({ applied: true, value: 'mutation', reason: 'saved-preference' });
    expect(outcome.choice).toBeUndefined();
    expect(rs.intent.kind).toBe('mutation');
    expect(rs.decisionPlane.accept).toMatchObject({ reason: 'saved-preference', appliedValue: 'mutation' });
  });

  it('a saved preference outside the tied options is ignored and the owner gets the choice', async () => {
    writeAcceptCachedResult(root, 'tie prompt 2', accepted('review', 0.42, tie));
    const { outcome } = await apply('tie prompt 2', CFG({ enabled: true, preferences: { [ACCEPT_KEY]: 'delivery' } }));
    expect(outcome.applied).toBe(false);
    expect(outcome.reason).toBe('equivalent-options');
    expect(outcome.choice.options.map((o) => o.value)).toEqual(['review', 'mutation']);
  });
});
