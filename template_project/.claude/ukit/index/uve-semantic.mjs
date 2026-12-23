// uve-semantic.mjs — EXPERIMENTAL, add-only semantic test suggestions (UVE M3, §33 711-740).
// Self-contained: consumed by the accounting ledger; owns no ledger and no selection engine.
// The model can only ADD test ids that exist in `universe`; nothing it says can make a test skippable.
// Remote decision contract only (no local model). Secret/sensitive filtering reuses the existing
// sensitive-file policy (lib/semantic-lane.mjs isSensitive) and runtime/sensitive-value-scanner.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { isSensitive } from './lib/semantic-lane.mjs';
import { scanText } from '../runtime/sensitive-value-scanner.mjs';

export const SEMANTIC_SCHEMA_VERSION = 1;
export const SEMANTIC_DECISION_KEY = 'uve.add-test.v1';
const MAX_SNIPPET = 2000;
const MAX_CANDIDATES = 8;
const MAX_STORED = 200;
/** Bounds of one lane run: at most batches x perBatch tests asked, each batch's state within stateTokens. */
export const SEMANTIC_LIMITS = Object.freeze({ batches: 4, perBatch: 8, stateTokens: 2048, changedChars: 1500, testChars: 450, readBytes: 65536 });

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
  asked = null, storePath = null, deadlineMs = 15000, force = false, provenUnaffected = [], selected = [], now = () => new Date().toISOString(),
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

  // `asked` narrows what the model is shown; answers are still validated against the whole universe.
  const prompt = buildPrompt({ change, universe: Array.isArray(asked) ? asked.filter((id) => uni.has(id)) : universe, symbols, snippets, testSnippets, maxSnippet, root });
  const store = storePath ? readStore(storePath) : null;
  const hit = store?.byDigest[prompt.contextDigest];
  if (hit) {
    const added = hit.hypotheses.filter((h) => h.status === 'validated').map((h) => h.testId);
    return { ...base, status: 'ok', cached: true, added, hypotheses: hit.hypotheses, contextDigest: prompt.contextDigest, modelId: hit.modelId ?? 'UNKNOWN',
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
  // A partial answer is used but never cached: the unanswered tests must be asked again.
  if (store && res.status !== 'partial') {
    store.byDigest[prompt.contextDigest] = { modelId, hypotheses, at: now() };
    const keys = Object.keys(store.byDigest);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STORED))) delete store.byDigest[k];
    try { writeStore(storePath, store); } catch { /* cache best-effort */ }
  }
  return { ...base, status: 'ok', added, rejected, ignored, hypotheses, contextDigest: prompt.contextDigest, modelId, uncertain: uncertainOf(added) };
}

// ---------------------------------------------------------------- bounded code evidence

const IMPORT_RE = /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
const TERM_RE = /[A-Za-z_$][\w$]*(?:[.\-/][\w$]+)*/g;
const COMMON = new Set('const export import from return function async await class this true false null undefined default describe test expect toBe toEqual require module exports string number object'.split(' '));
const termsOf = (text) => new Set((String(text).match(TERM_RE) ?? []).filter((t) => t.length >= 4 && !COMMON.has(t)));

/** Text of a regular, non-sensitive file inside root ('' otherwise): no symlinks, bounded bytes. */
function readInside(root, rel, bytes = SEMANTIC_LIMITS.readBytes) {
  const p = norm(rel);
  if (path.isAbsolute(p) || p.split('/').includes('..') || isSensitive(p)) return '';
  let fd;
  try {
    const abs = path.join(root, p);
    if (!fs.lstatSync(abs).isFile() || fs.realpathSync(abs) !== path.join(fs.realpathSync(root), p)) return '';
    fd = fs.openSync(abs, 'r');
    const buf = Buffer.alloc(bytes);
    const text = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, bytes, 0));
    return text.includes('\0') ? '' : text;
  } catch { return ''; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

/** The changed hunks against `base` (default HEAD); the head of the file when git shows none (new file, no repository). */
function changedRegion(root, rel, base) {
  const text = readInside(root, rel);
  if (!text && (isSensitive(norm(rel)) || fs.existsSync(path.join(root, rel)))) return ''; // withheld or unreadable
  const d = spawnSync('git', ['diff', '--no-color', '--no-ext-diff', '-U3', base || 'HEAD', '--', rel], { cwd: root, encoding: 'utf8', timeout: 10000 });
  const at = d.status === 0 ? d.stdout.indexOf('\n@@') : -1;
  return at >= 0 ? d.stdout.slice(at + 1) : text;
}

function importsOf(root, rel, text) {
  const out = [];
  for (const m of text.matchAll(IMPORT_RE)) {
    const base = path.posix.join(path.posix.dirname(norm(rel)), m[1]);
    const hit = [base, `${base}.js`, `${base}.ts`, `${base}.mjs`, `${base}.tsx`, `${base}/index.js`, `${base}/index.ts`].find((f) => {
      try { return fs.statSync(path.join(root, f)).isFile(); } catch { return false; }
    });
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out.slice(0, 6);
}

/**
 * Bounded code evidence for the model. Candidates are ranked by the rare terms they share with the change, in the test itself or
 * in a module it imports directly; the best batches x perBatch are asked, each with the lines that carry those terms.
 * links[test] names the shared terms and the file they were found in, so an addition can be checked without the model.
 */
export function collectEvidence({ root, changed = [], base = null, candidates = [], limits = SEMANTIC_LIMITS } = {}) {
  const paths = toList(changed).map(norm);
  const snippets = {}; const wanted = new Set();
  const each = Math.max(300, Math.floor(limits.changedChars / Math.max(1, Math.min(paths.length, 5))));
  for (const p of paths.slice(0, 5)) {
    const region = changedRegion(root, p, base);
    if (region) snippets[p] = region.slice(0, each);
    for (const t of termsOf(`${readInside(root, p)}\n${region}`)) wanted.add(t);
    const stem = path.posix.basename(p).replace(/\.[^.]+$/, ''); if (stem.length >= 3) wanted.add(stem);
  }
  const cache = new Map();
  const load = (f) => { if (!cache.has(f)) { const text = readInside(root, f); cache.set(f, { text, terms: termsOf(text) }); } return cache.get(f); };
  const rows = toList(candidates).map((id) => {
    const own = load(id); const files = [id, ...importsOf(root, id, own.text)];
    const hits = new Map();
    for (const f of files) for (const t of load(f).terms) if (wanted.has(t) && !hits.has(t)) hits.set(t, f);
    return { id, files, hits };
  });
  const seen = new Map();
  for (const r of rows) for (const t of r.hits.keys()) seen.set(t, (seen.get(t) ?? 0) + 1);
  const weight = (t) => Math.log(1 + rows.length / seen.get(t));
  for (const r of rows) r.score = [...r.hits.keys()].reduce((n, t) => n + weight(t), 0);
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const asked = rows.slice(0, limits.batches * limits.perBatch);
  const testSnippets = {}; const links = {};
  for (const r of asked) {
    const terms = [...r.hits.keys()].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1)).slice(0, 6);
    links[r.id] = terms.map((t) => ({ term: t, file: r.hits.get(t) }));
    const lines = [];
    for (const f of r.files) {
      const tag = f === r.id ? '' : `${f}: `;
      for (const l of load(f).text.split('\n')) if (terms.some((t) => l.includes(t))) lines.push(tag + l.trim().slice(0, 160));
    }
    const head = load(r.id).text.split('\n').filter((l) => /^\s*(import|describe|it|test)\b|require\(/.test(l)).map((l) => l.trim().slice(0, 120));
    const text = [...new Set([...lines.slice(0, 6), ...head])].join('\n').slice(0, limits.testChars);
    if (text) testSnippets[r.id] = text;
  }
  return { snippets, testSnippets, asked: asked.map((r) => r.id), links, candidates: rows.length };
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
const tokensOf = (v) => { const s = JSON.stringify(v); return Math.max(Math.ceil(s.length / 4), Math.ceil(Buffer.byteLength(s) / 3)); };

/** Shorten excerpts (never the paths or test ids) until the state fits the token budget the gateway client enforces. */
function fitState(packet, budget) {
  let p = packet;
  for (let i = 0; i < 8 && tokensOf(p) > budget; i++) {
    const cut = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v.slice(0, Math.floor(v.length * 0.7))]));
    p = { ...p, excerpts: cut(p.excerpts), ...(p.testExcerpts ? { testExcerpts: cut(p.testExcerpts) } : {}) };
  }
  return p;
}

/**
 * Bridge to the existing decision contract (unic-decision.mjs requestBatch): one `choice` question
 * per candidate test (add | no_change), at most 8 per batch, `batches` batches in parallel. Only 'add' answers become suggestions.
 * Never throws; when no batch answered, the first outcome's status surfaces so the caller reports `unavailable`.
 */
export function createContractDecide(requestBatch, opts = {}, { batches = 1, stateTokens = null, onCall = null } = {}) {
  return async function decide({ statePacket, deadlineMs }) {
    const all = statePacket?.tests ?? [];
    if (!all.length) return { status: 'invalid' };
    const groups = [];
    for (let i = 0; i < all.length && groups.length < batches; i += MAX_CANDIDATES) groups.push(all.slice(i, i + MAX_CANDIDATES));
    const ask = async (tests) => {
      const part = groups.length === 1 && tests.length === all.length ? statePacket
        : { ...statePacket, tests, ...(statePacket.testExcerpts ? { testExcerpts: pick(statePacket.testExcerpts, tests) } : {}) };
      const state = stateTokens ? fitState(part, stateTokens) : part;
      const questions = tests.map((t) => ({
        decisionKey: `${SEMANTIC_DECISION_KEY}#${t}`, kind: 'choice',
        instruction: 'Given the changed paths/symbols, should this test be ADDED to the run (hidden dependency)? Never remove tests.',
        candidates: ['add', 'no_change'],
      }));
      const t0 = Date.now();
      let r = null;
      try { r = await requestBatch({ boundary: 'uve-semantic', statePacket: state, questions, deadlineMs }, opts); } catch { /* unavailable */ }
      const answers = (r?.answers ?? []).filter((a) => a?.validationStatus === 'valid');
      const status = r?.status ?? 'unavailable';
      onCall?.({ questions: questions.length, validAnswers: answers.length, status, fallbackCode: r?.fallbackCode ?? null, stateTokens: tokensOf(state), ms: Date.now() - t0 });
      return { status, answers, observedModel: r?.observedModel, answered: status === 'accepted' || status === 'partial' };
    };
    const done = await Promise.all(groups.map(ask));
    const good = done.filter((d) => d.answered);
    if (!good.length) return { status: done[0].status, observedModel: done[0].observedModel, answers: [] };
    return { status: done.every((d) => d.status === 'accepted') ? 'accepted' : 'partial',
      observedModel: good.find((d) => d.observedModel)?.observedModel, answers: good.flatMap((d) => d.answers) };
  };
}
