#!/usr/bin/env node
// Recall of deterministic-only vs deterministic + (fake) semantic oracle over hidden-dependency fixtures (731).
// Live decide runs only when UKIT_DECISION_BASE_URL is configured; otherwise "live eval not run".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suggestAdditionalTests, createContractDecide, buildPrompt } from '../../template_project/.claude/ukit/index/uve-semantic.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/uve-semantic');
export const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
export const universe = JSON.parse(fs.readFileSync(path.join(dir, 'universe.json'), 'utf8'));
// Variant 'excerpts': changed region of the changed file + head/imports of each universe test (no rationale, no labels).
export const excerpts = JSON.parse(fs.readFileSync(path.join(dir, 'excerpts.json'), 'utf8'));
export const EXCERPT_CAP = 1500;
const variantArgs = (variant) => (variant === 'excerpts'
  ? { snippets: excerpts.changed, testSnippets: excerpts.tests, maxSnippet: EXCERPT_CAP } : {});

// Deterministic-only baseline: static imports cannot see any of these couplings -> selects nothing hidden.
const deterministic = () => [];
// Fake oracle: stands in for the model with perfect knowledge. Measures plumbing, not model quality.
const fakeDecide = (c) => async () => ({ status: 'ok', observedModel: 'fake-oracle',
  suggestions: c.hidden.map((testId) => ({ testId, action: 'add', reason: c.why, symbols: [] })) });

export async function evaluate({ decideFor, variant = 'names' }) {
  let total = 0; let hit = 0; let addedTotal = 0; const per = [];
  for (const c of cases) {
    const r = await suggestAdditionalTests({ change: { ...c.change, evidenceComplete: false }, universe, symbols: c.symbols, decide: decideFor(c), force: true, ...variantArgs(variant) });
    const got = r.added.filter((t) => c.hidden.includes(t)).length;
    total += c.hidden.length; hit += got; addedTotal += r.added.length;
    per.push({ id: c.id, status: r.status, recovered: got, expected: c.hidden.length,
      deterministicRecovered: c.hidden.filter((t) => deterministic(c).includes(t)).length,
      added: r.added, falsePositives: r.added.filter((t) => !c.hidden.includes(t)),
      rejected: r.rejected, ignored: r.ignored.length, modelId: r.modelId ?? null });
  }
  return { recall: total ? hit / total : 0, precision: addedTotal ? hit / addedTotal : null, per };
}

/** Req 732: the prompt must not carry the answer (hidden ids singled out, or the case rationale). */
export function leakageCheck(variant = 'names') {
  return cases.map((c) => {
    const { statePacket, text } = buildPrompt({ change: { ...c.change, evidenceComplete: false }, universe, symbols: c.symbols, ...variantArgs(variant) });
    const whyLeaked = text.includes(c.why);
    // Hidden ids may appear only as members of the full, sorted universe list (same for every case).
    const testsIsFullUniverse = JSON.stringify(statePacket.tests) === JSON.stringify([...universe].sort());
    const otherKeys = Object.keys(statePacket).filter((k) => !['stateVersion', 'boundary', 'paths', 'symbols', 'excerpts', 'tests', 'testExcerpts'].includes(k));
    // Test heads must be identical for every case (no per-case answer hint) and cover the whole universe or nothing.
    const te = statePacket.testExcerpts ?? {};
    const testHeadsUniform = variant !== 'excerpts' || JSON.stringify(Object.keys(te).sort()) === JSON.stringify([...universe].sort());
    return { id: c.id, chars: text.length, whyLeaked, testsIsFullUniverse, testHeadsUniform, unexpectedKeys: otherKeys,
      leaked: whyLeaked || !testsIsFullUniverse || !testHeadsUniform || otherKeys.length > 0 };
  });
}

/** Wrap a real requestBatch: count calls, time them, capture observed model + status (no payloads kept). */
export function instrument(requestBatch, now = () => performance.now()) {
  const calls = [];
  const wrapped = async (batch, opts) => {
    const t0 = now();
    const r = await requestBatch(batch, opts);
    calls.push({ ms: Math.round(now() - t0), status: r?.status ?? null, observedModel: r?.observedModel ?? 'UNKNOWN',
      fallbackCode: r?.fallbackCode ?? null, httpStatus: r?.httpStatus ?? null, questions: batch?.questions?.length ?? 0,
      validAnswers: (r?.answers ?? []).filter((a) => a?.validationStatus === 'valid').length });
    return r;
  };
  return { wrapped, calls };
}

/** Req 719 on the live path: append a fabricated id and a remove action to the real model answer. */
export function withFabricatedSuggestions(decide) {
  return async (req) => {
    const r = await decide(req);
    if (!r || !Array.isArray(r.answers)) return r;
    return { ...r, answers: [...r.answers,
      { decisionKey: 'uve.add-test.v1#tests/fabricated-ghost.test.js', value: 'add', validationStatus: 'valid' },
      { decisionKey: 'uve.add-test.v1#tests/unrelated.test.js', value: 'remove', validationStatus: 'valid' }] };
  };
}

const pct = (xs, p) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)]; };

async function runLive(variant, passes) {
  const { requestBatch } = await import('../../template_project/.claude/ukit/index/unic-decision.mjs');
  // Excerpt prompts (~2.3k chars) exceed the default english state budget (512 est. tokens) -> raised for this eval only.
  const opts = { homeDir: os.homedir(), ...(variant === 'excerpts' ? { config: { decisionPlane: { maxStateTokens: { english: 2048, multilingual: 2048 } } } } : {}) };
  const out = [];
  for (let i = 0; i < passes; i++) {
    const guard = i === passes - 1; // last pass also injects a fabricated id + remove into the real answers (719)
    const { wrapped, calls } = instrument(requestBatch);
    const t0 = performance.now();
    const mk = () => createContractDecide(wrapped, opts);
    const r = await evaluate({ variant, decideFor: () => (guard ? withFabricatedSuggestions(mk()) : mk()) });
    const ms = calls.map((c) => c.ms);
    out.push({ pass: i + 1, guardInjected: guard, observedModels: [...new Set(calls.map((c) => c.observedModel))],
      recall: r.recall, precision: r.precision, callCount: calls.length, wallMs: Math.round(performance.now() - t0),
      latencyMs: { min: Math.min(...ms), p50: pct(ms, 0.5), max: Math.max(...ms) }, calls,
      fabricatedAdded: r.per.some((p) => p.added.includes('tests/fabricated-ghost.test.js')),
      rejectedTotal: r.per.reduce((n, p) => n + p.rejected, 0), ignoredTotal: r.per.reduce((n, p) => n + p.ignored, 0), per: r.per });
  }
  return { variant, excerptCapChars: variant === 'excerpts' ? EXCERPT_CAP : null,
    stateBudgetOverride: variant === 'excerpts' ? { english: 2048, multilingual: 2048, note: 'default english budget 512 est. tokens would return state-too-large for these prompts' } : null,
    leakage: leakageCheck(variant), passes: out };
}

async function main() {
  const vi = process.argv.indexOf('--variant');
  if (vi > 0 && process.argv[vi + 1] === 'excerpts') {
    // Adds a separate variant to an existing artifact; names-only results there are kept untouched.
    const oi = process.argv.indexOf('--merge');
    if (!process.env.UKIT_DECISION_BASE_URL || oi < 0) { console.log('live eval not run (needs UKIT_DECISION_BASE_URL and --merge <artifact>)'); return; }
    const file = process.argv[oi + 1];
    const art = JSON.parse(fs.readFileSync(file, 'utf8'));
    art.variants = { ...(art.variants ?? {}), excerpts: await runLive('excerpts', 2) };
    fs.writeFileSync(file, JSON.stringify(art, null, 2) + '\n');
    console.log(JSON.stringify(art.variants.excerpts.passes.map((p) => ({ pass: p.pass, recall: p.recall, precision: p.precision, models: p.observedModels, p50: p.latencyMs.p50 }))));
    return;
  }
  const detHit = cases.reduce((n, c) => n + c.hidden.filter((t) => deterministic(c).includes(t)).length, 0);
  const total = cases.reduce((n, c) => n + c.hidden.length, 0);
  const out = { cases: cases.length, hiddenDeps: total, deterministicOnlyRecall: detHit / total,
    fakeOracleRecall: (await evaluate({ decideFor: fakeDecide })).recall,
    note: 'fake-oracle recall measures plumbing only; it is not evidence of model quality (EXPERIMENTAL).' };
  out.leakage = leakageCheck();
  if (process.env.UKIT_DECISION_BASE_URL) {
    const { requestBatch } = await import('../../template_project/.claude/ukit/index/unic-decision.mjs');
    const { wrapped, calls } = instrument(requestBatch);
    const t0 = performance.now();
    // homeDir lets the client resolve the lane key from ~/.ukit/storage/gatewayDecision.json itself.
    const opts = { homeDir: os.homedir() };
    const live = await evaluate({ decideFor: () => createContractDecide(wrapped, opts) });
    const wallMs = Math.round(performance.now() - t0);
    const guardCalls = instrument(requestBatch);
    const guard = await evaluate({ decideFor: () => withFabricatedSuggestions(createContractDecide(guardCalls.wrapped, opts)) });
    const ms = calls.map((c) => c.ms);
    const models = [...new Set(calls.map((c) => c.observedModel))];
    out.live = { baseUrlHost: new URL(process.env.UKIT_DECISION_BASE_URL).host, requestedAlias: 'unic-decision',
      observedModels: models, recall: live.recall, precision: live.precision, deterministicOnlyRecall: out.deterministicOnlyRecall,
      callCount: calls.length, wallMs, latencyMs: { min: Math.min(...ms), p50: pct(ms, 0.5), max: Math.max(...ms) },
      calls, per: live.per,
      guardProbe: { note: 'second live pass; a fabricated id and a remove action are appended to each real answer set',
        callCount: guardCalls.calls.length, recall: guard.recall,
        fabricatedAdded: guard.per.some((p) => p.added.includes('tests/fabricated-ghost.test.js')),
        rejectedTotal: guard.per.reduce((n, p) => n + p.rejected, 0), ignoredTotal: guard.per.reduce((n, p) => n + p.ignored, 0),
        per: guard.per.map((p) => ({ id: p.id, status: p.status, added: p.added, rejected: p.rejected, ignored: p.ignored })) } };
  } else out.live = 'live eval not run';
  const json = JSON.stringify(out, null, 2);
  const oi = process.argv.indexOf('--out');
  if (oi > 0 && process.argv[oi + 1]) fs.writeFileSync(process.argv[oi + 1], json + '\n');
  console.log(json);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
