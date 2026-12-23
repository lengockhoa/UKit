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
const MAX_STORED = 200; // newest answers kept; the store is a cache, never evidence
/** Bounds of one lane run: at most batches x perBatch tests asked, each batch's state within stateTokens. */
export const SEMANTIC_LIMITS = Object.freeze({ batches: 4, perBatch: 8, stateTokens: 2048, changedChars: 1500, testChars: 450, readBytes: 65536 });

/**
 * What this lane may be called. It is `experimental` until docs/release/uve-evidence/semantic-evaluation.json holds an evaluation of
 * exactly this module, made by someone other than its author, over enough hidden dependencies taken from real changes, in which no
 * required test was lost and nothing outside the candidates came in. A record that is missing, old or incomplete promotes nothing.
 */
export const SEMANTIC_EVALUATION = 'docs/release/uve-evidence/semantic-evaluation.json';
export const MIN_EVALUATED_CASES = 20;
export function semanticReadiness(record, moduleSha = sha256(fs.readFileSync(new URL(import.meta.url), 'utf8'))) {
  const name = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
  const why = !record || typeof record !== 'object' ? 'no independent evaluation is recorded'
    : !name(record.evaluator) || !name(record.author) || name(record.evaluator) === name(record.author) ? 'the evaluator is not named or is the author'
      : record.moduleSha256 !== moduleSha ? 'the evaluation is of another version of this module'
        : !(record.realHiddenDependencyCases >= MIN_EVALUATED_CASES) ? `fewer than ${MIN_EVALUATED_CASES} hidden dependencies from real changes`
          : record.requiredTestsLost !== 0 || record.idsOutsideCandidates !== 0 ? 'a required test was lost, an unknown test came in, or neither was counted' : null;
  return { maturity: why ? 'experimental' : 'production', reason: why };
}
export const recordedReadiness = (root) => { let r = null; try { r = JSON.parse(fs.readFileSync(path.join(root, SEMANTIC_EVALUATION), 'utf8')); } catch { /* none */ } return semanticReadiness(r); };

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

const wordsOf = (p) => norm(p).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !/^(src|lib|test|tests|spec|index|docs|mjs|cjs|tsx|jsx|and|the|for)$/.test(w));
/** The at most `max` items whose text shares the most words with the changed paths, then by text. */
function nearest(changed, items, max, textOf = (x) => x) {
  const want = new Set(toList(changed).flatMap(wordsOf));
  const score = (x) => new Set(wordsOf(textOf(x)).filter((w) => want.has(w))).size;
  return items.map((x) => [score(x), textOf(x), x]).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).slice(0, max).map(([, , x]) => x);
}
/** The at most `max` tests worth asking about: names sharing the most words with the changed paths first, then by name. */
export const pickCandidates = (changed, ids, max = MAX_CANDIDATES) => nearest(changed, toList(ids), max);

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
  asked = null, storePath = null, contentKey = null, deadlineMs = 15000, force = false, provenUnaffected = [], selected = [], now = () => new Date().toISOString(),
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
  // A partial answer is used but never cached: the unanswered tests must be asked again.
  if (store && res.status !== 'partial') { store.byDigest[storeKey] = { modelId, hypotheses, at: now() }; try { writeStore(storePath, store); } catch { /* cache best-effort */ } }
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

// ---------------------------------------------------------------- what else the change may touch
// A second request, only after the first was answered: which business areas, files, stored data and permissions the change may
// touch, and whether the chosen tests would notice a mistake. It names files, headings and declared names, never code. The
// answers are opinions: they are shown and may add tests, they never lower one.
export const IMPACT_DECISION_KEY = 'uve.impact.v1';
const DOMAIN_DOC_RE = /(^|\/)(PROJECT|ARCHITECTURE|CODE_MAP|DOMAIN|BUSINESS|WORKFLOWS?)[^/]*\.mdx?$|(^|\/)docs\/(domain|business|architecture|adr|workflows?|product)\/.*\.mdx?$/i;
const STORED_RE = /(^|\/)(schemas?|migrations?|models?|entities|prisma|contracts?)(\/|\.|$)|\.(sql|proto|prisma|graphql|avsc)$|openapi|swagger/i;
const DECLARED_RE = /\b(?:create\s+table(?:\s+if\s+not\s+exists)?|alter\s+table|type|interface|message|model|enum|class|function|const)\s+["'`]?([A-Za-z_][\w.]*)/gi;
const CODE_RE = /\.([cm]?[jt]sx?|py|rs)$/;
const MAX_PACKET = 1400; // bytes: above this the decision contract may refuse the request as too large
const RISK_TESTS = { data: /migrat|schema|legacy|compat|upgrade/i, security: /auth|permission|acl|rbac|security|secret|credential|session|token|policy|integrity/i };

/** What the project itself says about the area of a change: business headings, stored-data files and files no import connects to it. */
export function impactContext({ root, files = [], changed = [], linked = [], reached = [], tests = [] } = {}) {
  const real = fs.realpathSync(root); const skip = new Set([...reached, ...changed]); const near = new Set(linked);
  const ok = (f) => !path.isAbsolute(f) && !f.split('/').includes('..') && !isSensitive(f);
  const read = (f) => { try { const p = fs.realpathSync(path.join(real, f)); return p.startsWith(real + path.sep) ? fs.readFileSync(p, 'utf8').slice(0, 65_536) : ''; } catch { return ''; } };
  const safe = (list) => [...new Set(list)].filter((t) => !scanText(t).hasSecret);
  const names = (f) => safe([...read(f).matchAll(DECLARED_RE)].map((m) => m[1])).slice(0, 4);
  const paths = toList(changed).filter(ok); const own = files.filter(ok); const isTest = new Set(tests);
  const domain = own.filter((f) => DOMAIN_DOC_RE.test(f)).slice(0, 20).flatMap((file) => safe([...read(file).matchAll(/^#{1,3}[ \t]+(.+?)[ \t#]*$/gm)].map((m) => m[1].slice(0, 80))).map((heading) => ({ file, heading })));
  const how = (f) => (paths.includes(f) ? 'changed' : near.has(f) ? 'linked' : 'same words');
  const alike = new Set(paths.flatMap(wordsOf));
  const stored = own.filter((f) => STORED_RE.test(f) && !isTest.has(f) && (how(f) !== 'same words' || wordsOf(f).some((w) => alike.has(w))));
  const consumers = own.filter((f) => CODE_RE.test(f) && !isTest.has(f) && !skip.has(f));
  return {
    paths: paths.slice(0, 8), names: [...new Set(paths.filter((f) => CODE_RE.test(f)).flatMap(names))].slice(0, 8), domain: nearest(paths, domain, 6, (d) => `${d.file} ${d.heading}`),
    stored: nearest(paths, stored, 4).sort((a, b) => (how(a) === 'same words') - (how(b) === 'same words')).map((file) => ({ file, how: how(file), names: names(file) })), consumers: nearest(paths, consumers, 2),
  };
}

function impactQuestions({ domain, consumers }) {
  const q = (name, instruction, candidates) => ({ decisionKey: `${IMPACT_DECISION_KEY}#${name}`, kind: 'choice', instruction, candidates });
  return [
    ...domain.slice(0, 3).map((d, i) => q(`workflow-${i + 1}`, `Can the change in "paths" alter how this part of the business works: "${d.heading}"?`, ['affected', 'not_affected'])),
    ...consumers.map((f, i) => q(`consumer-${i + 1}`, `Does ${f} depend on what changed in a way no import shows (shared data, events, configuration, names)?`, ['depends', 'independent'])),
    q('data', 'Can data or messages written before the change be misread after it, or do they have to be migrated?', ['none', 'compatibility', 'migration']),
    q('security', 'Which protection could the change weaken?', ['none', 'authorization', 'security', 'integrity']),
    q('coverage', 'Would the tests in "tests" fail if the change were wrong?', ['covered', 'missing']),
  ];
}

/** Ask once per content. Resolves { status: 'ok', workflows, consumers, data, security, coverage, … }; anything unanswered is null. Never throws. */
export async function askImpact({ context, tests = [], requestBatch, options = {}, storePath = null, contentKey = '', deadlineMs = 15000 } = {}) {
  if (!context?.paths?.length) return { status: 'skipped', reason: 'nothing-to-name' };
  const questions = impactQuestions(context);
  const { consumers, ...shown } = context; const packet = { stateVersion: 1, boundary: 'uve-impact', ...shown, tests: tests.filter((t) => !isSensitive(t)).slice(0, 8) };
  for (const key of ['tests', 'stored', 'domain', 'names', 'paths']) while (packet[key].length > 1 && Buffer.byteLength(JSON.stringify(packet)) > MAX_PACKET) packet[key] = packet[key].slice(0, -1);
  const contextDigest = sha256(JSON.stringify([packet, questions])); const key = sha256(`${contextDigest}\0${contentKey}`);
  const store = storePath ? readStore(storePath) : null; let kept = store?.byDigest[key]; const cached = Boolean(kept?.answers);
  if (!cached) {
    let r; try { r = await requestBatch({ boundary: 'uve-impact', statePacket: packet, questions, deadlineMs }, options); } catch { r = null; }
    const known = new Map(questions.map((q) => [q.decisionKey, q.candidates]));
    const answers = Object.fromEntries((r?.answers ?? []).filter((a) => a?.validationStatus === 'valid' && known.get(a.decisionKey)?.includes(a.value)).map((a) => [a.decisionKey.split('#')[1], a.value]));
    if (!Object.keys(answers).length) return { status: 'unavailable', contextDigest };
    kept = { modelId: typeof r.observedModel === 'string' && r.observedModel ? r.observedModel : 'UNKNOWN', answers };
    if (store && r.status !== 'partial' && Object.keys(answers).length === questions.length) { store.byDigest[key] = kept; try { writeStore(storePath, store); } catch { /* cache best-effort */ } }
  }
  const a = kept.answers;
  return { status: 'ok', cached, modelId: kept.modelId, contextDigest, workflows: context.domain.slice(0, 3).filter((d, i) => a[`workflow-${i + 1}`] === 'affected'),
    consumers: consumers.filter((f, i) => a[`consumer-${i + 1}`] === 'depends'), data: a.data ?? null, security: a.security ?? null, coverage: a.coverage ?? null };
}

/** Tests named after a risk the model sees; a hint to run them, not a finding. */
export function testsForRisks(impact, changed, ids) {
  const areas = Object.keys(RISK_TESTS).filter((k) => impact[k] && impact[k] !== 'none').map((k) => RISK_TESTS[k]);
  return pickCandidates(changed, toList(ids).filter((id) => areas.some((re) => re.test(id))));
}
