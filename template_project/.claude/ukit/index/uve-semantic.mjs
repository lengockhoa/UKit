// uve-semantic.mjs — EXPERIMENTAL, add-only semantic test suggestions (UVE M3, §33 711-740).
// Self-contained: consumed by the accounting ledger; owns no ledger and no selection engine.
// The model can only ADD test ids that exist in `universe`; nothing it says can make a test skippable.
// Remote decision contract only (no local model). Secret/sensitive filtering reuses the existing
// sensitive-file policy (lib/semantic-lane.mjs isSensitive) and runtime/sensitive-value-scanner.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isSensitive } from './lib/semantic-lane.mjs';
import { scanText } from '../runtime/sensitive-value-scanner.mjs';

export const SEMANTIC_SCHEMA_VERSION = 1;
export const SEMANTIC_DECISION_KEY = 'uve.add-test.v1';
const MAX_SNIPPET = 2000;
const MAX_CANDIDATES = 8;
const MAX_STORED = 200; // newest answers kept; the store is a cache, never evidence

const TRIGGERS = [
  ['contract', /(^|\/)(contracts?|protocol|interfaces?)(\/|\.|$)|\.d\.ts$|\.proto$|openapi|swagger/i],
  ['schema-migration', /(^|\/)(schemas?|migrations?|prisma|db)(\/|$)|\.sql$|schema\.[a-z]+$/i],
  ['security-auth', /auth|permission|acl|rbac|security|secret|credential|session|token|policy|\.env/i],
  ['business-rule', /(^|\/)(rules?|billing|pricing|payments?|domain|policies)(\/|$)/i],
  ['public-api', /(^|\/)(api|public)(\/|$)|(^|\/)index\.(m?[jt]s|[jt]sx)$/i],
];
const MANDATORY_RE = /auth|permission|rbac|acl|security|credential|secret|token|session/i;

const toList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const norm = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');
const sha256 = (t) => createHash('sha256').update(t).digest('hex');

export function shouldInvokeSemantic(change = {}) {
  const reasons = [];
  for (const p of toList(change.paths).map(norm)) {
    for (const [name, re] of TRIGGERS) if (re.test(p)) reasons.push(`${name}:${p}`);
  }
  for (const s of toList(change.symbols)) {
    if (MANDATORY_RE.test(s)) reasons.push(`security-auth-symbol:${s}`);
    if (change.publicExports && toList(change.publicExports).includes(s)) reasons.push(`public-api-symbol:${s}`);
  }
  if (toList(change.dynamicEdges).length || change.uncertainEdges === true) reasons.push('uncertain-or-dynamic-edges');
  if (change.evidenceComplete === false) reasons.push('incomplete-deterministic-evidence');
  return { invoke: reasons.length > 0, reasons: [...new Set(reasons)] };
}

function normUniverse(universe) {
  const map = new Map();
  for (const u of Array.isArray(universe) ? universe : []) {
    const id = typeof u === 'string' ? u : u?.id;
    if (typeof id !== 'string' || !id) continue;
    map.set(id, { id, mandatory: u?.mandatory === true || MANDATORY_RE.test(id) });
  }
  return map;
}

/** The at most `max` tests worth asking about: names sharing the most words with the changed paths first, then by name. */
export function pickCandidates(changed, ids, max = MAX_CANDIDATES) {
  const words = (p) => norm(p).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(src|lib|test|tests|spec|index|mjs|cjs|tsx|jsx)$/.test(w));
  const want = new Set(toList(changed).flatMap(words));
  const score = (id) => new Set(words(id).filter((w) => want.has(w))).size;
  return toList(ids).map((id) => [score(id), id]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1)).slice(0, max).map(([, id]) => id);
}

/** Authorized, non-sensitive paths only; snippets with detected secrets are dropped. */
export function buildPrompt({ change = {}, universe = [], symbols = [], snippets = {}, testSnippets = {}, root = null, maxSnippet = MAX_SNIPPET } = {}) {
  if (root) root = path.resolve(root); // '/repo/' must not withhold 'tests/ok.test.js'
  const paths = [];
  const withheld = [];
  for (const raw of toList(change.paths)) {
    const p = norm(raw);
    const outside = path.isAbsolute(p) || p.split('/').includes('..');
    if (outside || isSensitive(p)) { withheld.push(p.split('/').pop()); continue; }
    if (root) {
      const abs = path.resolve(root, p);
      if (abs !== root && !abs.startsWith(root + path.sep)) { withheld.push('(outside-root)'); continue; }
    }
    paths.push(p);
  }
  const excerpts = {};
  for (const p of paths) {
    const text = snippets?.[p];
    if (typeof text !== 'string') continue;
    if (scanText(text).hasSecret) { withheld.push(`${p}#secret`); continue; }
    excerpts[p] = text.slice(0, Math.min(maxSnippet, MAX_SNIPPET));
  }
  // Optional heads of candidate test files (same filters); only ids in the universe, never sensitive paths.
  const uniIds = [...normUniverse(universe).keys()];
  const testExcerpts = {};
  for (const id of uniIds) {
    const text = testSnippets?.[id];
    if (typeof text !== 'string') continue;
    const tp = norm(id);
    if (path.isAbsolute(tp) || tp.split('/').includes('..') || isSensitive(tp)) { withheld.push(tp.split('/').pop()); continue; }
    if (root) {
      const abs = path.resolve(root, tp);
      if (abs !== root && !abs.startsWith(root + path.sep)) { withheld.push('(outside-root)'); continue; }
    }
    if (scanText(text).hasSecret) { withheld.push(`${tp}#secret`); continue; }
    testExcerpts[id] = text.slice(0, Math.min(maxSnippet, MAX_SNIPPET));
  }
  const statePacket = {
    stateVersion: 1, boundary: 'uve-semantic',
    paths, symbols: toList(symbols).sort(), excerpts,
    tests: [...uniIds].sort(),
  };
  if (Object.keys(testExcerpts).length) statePacket.testExcerpts = testExcerpts; // absent key keeps old digests
  const text = JSON.stringify(statePacket);
  return { statePacket, text, withheld, contextDigest: sha256(text) };
}

function readStore(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j?.schemaVersion === SEMANTIC_SCHEMA_VERSION && j.byDigest && typeof j.byDigest === 'object') return j;
  } catch { /* missing/corrupt/old schema -> fresh */ }
  return { schemaVersion: SEMANTIC_SCHEMA_VERSION, byDigest: {} };
}
function writeStore(file, store) {
  const ids = Object.keys(store.byDigest);
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_STORED))) delete store.byDigest[old];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, file);
}

/** Map a client.requestBatch-shaped result (answers) to suggestions; passes `suggestions` through. */
function suggestionsOf(res) {
  if (Array.isArray(res?.suggestions)) return res.suggestions;
  const out = [];
  for (const a of Array.isArray(res?.answers) ? res.answers : []) {
    if (a?.validationStatus && a.validationStatus !== 'valid') continue;
    if ((a?.value ?? a?.action) === 'no_change') continue;
    const id = a?.testId ?? a?.decisionKey?.split?.('#')?.[1];
    out.push({ testId: id, action: a?.value ?? a?.action, reason: a?.reason });
  }
  return out;
}

/**
 * decide(request) -> Promise<{status, observedModel?, suggestions|answers}>; request =
 * {decisionKey, statePacket, deadlineMs}. Any throw/timeout/invalid => unavailable, added [].
 */
export async function suggestAdditionalTests({
  change = {}, universe = [], symbols = [], decide, snippets = {}, testSnippets = {}, maxSnippet = MAX_SNIPPET, root = null,
  storePath = null, contentKey = null, deadlineMs = 15000, force = false, provenUnaffected = [], selected = [], now = () => new Date().toISOString(),
} = {}) {
  const uni = normUniverse(universe);
  const mandatory = [...uni.values()].filter((u) => u.mandatory).map((u) => u.id);
  const trigger = shouldInvokeSemantic(change);
  const proven = new Set(toList(provenUnaffected).filter((id) => uni.has(id) && !uni.get(id).mandatory));
  const sel = new Set(toList(selected));
  const base = { added: [], mandatory, rejected: 0, ignored: [], hypotheses: [], cached: false, reasons: trigger.reasons, provenUnaffected: [...proven] };
  const uncertainOf = (added) => (trigger.invoke
    ? [...uni.keys()].filter((id) => !sel.has(id) && !proven.has(id) && !added.includes(id) && !uni.get(id).mandatory)
    : []);

  if (!trigger.invoke && !force) return { ...base, status: 'skipped', uncertain: [] };
  if (typeof decide !== 'function') return { ...base, status: 'unavailable', uncertain: uncertainOf([]) };

  const prompt = buildPrompt({ change, universe, symbols, snippets, testSnippets, maxSnippet, root });
  const store = storePath ? readStore(storePath) : null;
  // The prompt names files, not their bytes: the caller's content key makes an answer expire with the content it was about.
  const storeKey = contentKey ? sha256(`${prompt.contextDigest}\0${contentKey}`) : prompt.contextDigest;
  const hit = store?.byDigest[storeKey];
  if (Array.isArray(hit?.hypotheses)) {
    const added = hit.hypotheses.filter((h) => h?.status === 'validated' && uni.has(h.testId)).map((h) => h.testId);
    return { ...base, status: 'ok', cached: true, added, modelId: hit.modelId ?? 'UNKNOWN', hypotheses: hit.hypotheses, contextDigest: prompt.contextDigest,
      rejected: hit.hypotheses.filter((h) => h.status === 'rejected').length, uncertain: uncertainOf(added) };
  }

  let res;
  try {
    res = await decide({ decisionKey: SEMANTIC_DECISION_KEY, statePacket: prompt.statePacket, deadlineMs });
  } catch { res = null; }
  const okStatus = res && (res.status === 'ok' || res.status === 'accepted' || res.status === 'partial');
  if (!okStatus) return { ...base, status: 'unavailable', contextDigest: prompt.contextDigest, uncertain: uncertainOf([]) };

  const modelId = typeof res.observedModel === 'string' && res.observedModel ? res.observedModel : 'UNKNOWN';
  const symSet = new Set(toList(symbols));
  const added = []; const hypotheses = []; const ignored = []; let rejected = 0;
  for (const s of suggestionsOf(res).slice(0, 200)) {
    const action = String(s?.action ?? 'add').toLowerCase();
    if (action !== 'add') { ignored.push({ testId: s?.testId ?? null, action }); continue; } // add-only
    const testId = s?.testId;
    const refs = toList(s?.symbols);
    const valid = typeof testId === 'string' && uni.has(testId) && refs.every((r) => symSet.has(r));
    if (!valid) rejected++;
    hypotheses.push({ testId: typeof testId === 'string' ? testId : null, reason: String(s?.reason ?? '').slice(0, 300),
      modelId, contextDigest: prompt.contextDigest, status: valid ? 'validated' : 'rejected', at: now() });
    if (valid && !added.includes(testId)) added.push(testId);
    if (hypotheses.length >= MAX_CANDIDATES * 25) break;
  }
  if (store) { store.byDigest[storeKey] = { modelId, hypotheses }; try { writeStore(storePath, store); } catch { /* cache best-effort */ } }
  return { ...base, status: 'ok', added, rejected, ignored, hypotheses, contextDigest: prompt.contextDigest, modelId, uncertain: uncertainOf(added) };
}

/**
 * Bridge to the existing decision contract (unic-decision.mjs requestBatch): one `choice` question
 * per candidate test (add | no_change), at most 8 per batch. Only 'add' answers become suggestions.
 * Never throws; non-ok outcomes surface as their status so the caller reports `unavailable`.
 */
export function createContractDecide(requestBatch, opts = {}) {
  return async function decide({ statePacket, deadlineMs }) {
    const tests = (statePacket?.tests ?? []).slice(0, 8);
    if (!tests.length) return { status: 'invalid' };
    const questions = tests.map((t) => ({
      decisionKey: `${SEMANTIC_DECISION_KEY}#${t}`, kind: 'choice',
      instruction: 'Given the changed paths/symbols, should this test be ADDED to the run (hidden dependency)? Never remove tests.',
      candidates: ['add', 'no_change'],
    }));
    try {
      const r = await requestBatch({ boundary: 'uve-semantic', statePacket, questions, deadlineMs }, opts);
      const answers = (r?.answers ?? []).filter((a) => a?.validationStatus === 'valid');
      return { status: r?.status === 'accepted' || r?.status === 'partial' ? r.status : (r?.status ?? 'unavailable'),
        observedModel: r?.observedModel, answers: answers.map((a) => ({ ...a, value: a.value })) };
    } catch { return { status: 'unavailable' }; }
  };
}
