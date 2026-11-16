// Real-embedding lane for `ukit index query` (opt-in; no dependency; global fetch only).
//
// PRIVACY: building vectors SENDS FILE TEXT (path, symbol names, leading comment and,
// at most ~240 characters per file) to the endpoint in
// UKIT_INDEX_EMBED_URL, and queries send the question text. With no URL configured nothing
// here runs and nothing leaves the machine. Sensitive paths (.env, keys, credentials ...)
// are never embedded; only files already present in the index are considered.
//
// Byte-identical mirror: template_project/.claude/ukit/index/lib/semantic-lane.mjs
// (tests/index/semanticLane.test.js enforces it). Keep this file dependency-free.
//
// Env: UKIT_INDEX_EMBED_URL (base URL ending in /v1), UKIT_INDEX_EMBED_MODEL,
//      UKIT_INDEX_EMBED_KEY (optional Bearer).
// Build is an explicit command (embed-index.mjs), never part of index build/refresh, never in
// a hook. Query use is reachable only through queryCodeIndex({ semantic: true }), which only
// the CLI query path passes.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const SEMANTIC_MANIFEST = 'semantic.json';
export const SEMANTIC_BIN = 'semantic.bin';
// A CLI query waits at most this long for the embedding of the question. Measured on the
// reference endpoint: warm question embedding ~0.45 s, 64 descriptors ~24 s (serial service).
export const QUERY_TIMEOUT_MS = 1500;
// One descriptor per file, ~60 tokens. Endpoint throughput is ~170-200 tokens/s and serial, so
// file bodies (>1 h for 2.4k files) are not embedded; descriptors build in minutes.
export const DOC_CHARS = 240;
const NAMES_CHARS = 90;
const LEAD_CHARS = 100;
const QUERY_INSTRUCTION = 'Instruct: Given a question about a code repository, retrieve the source file that answers it\nQuery: ';

export function embedConfig(env = process.env) {
  // Accepts the base (.../v1) or the full endpoint (.../v1/embeddings).
  const url = String(env.UKIT_INDEX_EMBED_URL ?? '').trim().replace(/\/+$/, '').replace(/\/embeddings$/i, '');
  if (!url) return null;
  return { url, model: String(env.UKIT_INDEX_EMBED_MODEL ?? '').trim() || 'unic-embedding', key: String(env.UKIT_INDEX_EMBED_KEY ?? '').trim() };
}

function isSensitive(value) {
  const segments = String(value ?? '').replace(/\\/g, '/').split('/');
  const base = segments[segments.length - 1] ?? '';
  return base.toLowerCase().startsWith('.env')
    || /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(base)
    || /^(?:credentials?|\.npmrc|\.netrc|\.pypirc)(?:\.[^/]*)?$/i.test(base)
    || /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.[^/]*)?$/i.test(base)
    || segments.includes('.ssh') || segments.includes('.aws') || segments.includes('.gnupg');
}

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);

// POST /embeddings; returns arrays in input order or throws. Validates shape.
export async function embedTexts(texts, cfg, { timeoutMs = 60000 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cfg.key) headers.authorization = `Bearer ${cfg.key}`;
  const response = await fetch(`${cfg.url}/embeddings`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: cfg.model, input: texts }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`embedding endpoint HTTP ${response.status}`);
  const data = (await response.json())?.data;
  if (!Array.isArray(data) || data.length !== texts.length) throw new Error('embedding response shape mismatch');
  const rows = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding);
  const dims = rows[0]?.length;
  if (!dims || rows.some((r) => !Array.isArray(r) || r.length !== dims || r.some((x) => !Number.isFinite(x)))) {
    throw new Error('embedding response vectors invalid');
  }
  return rows;
}

function normalizeTo(vec, dims) {
  const out = vec.slice(0, dims);
  let n = 0;
  for (const x of out) n += x * x;
  n = Math.sqrt(n) || 1;
  return out.map((x) => x / n);
}

// Descriptor for one file: path + exported/declared symbol names + leading doc comment,
// capped at DOC_CHARS. The path is never truncated; names and comment share the remainder.
export function buildDocumentText({ filePath, symbols = [], content = '' }) {
  const names = [...new Set(symbols)].join(' ').slice(0, NAMES_CHARS);
  const lines = String(content).split('\n');
  const lead = [];
  for (const line of lines.slice(0, 80)) {
    const t = line.trim();
    if (!t || t.startsWith('#!') || t === '---' || t.startsWith("'use ")) { if (lead.length) break; continue; }
    if (/^(\/\/|\/\*|\*|#|<!--|"""|--)/.test(t)) lead.push(t.replace(/^(\/\/+|\/\*+|\*+\/?|#+|<!--|-->|"""|--)\s?/, ''));
    else break;
  }
  const leading = (lead.length ? lead.join(' ') : '').slice(0, LEAD_CHARS);
  const text = `${filePath}\n${names}\n${leading}`;
  return text.length > DOC_CHARS ? text.slice(0, DOC_CHARS) : text;
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

async function loadStore(indexDir) {
  const manifest = await readJson(path.join(indexDir, SEMANTIC_MANIFEST));
  if (!manifest || manifest.v !== 1 || !Array.isArray(manifest.order)) return null;
  let bin;
  try { bin = await fs.readFile(path.join(indexDir, SEMANTIC_BIN)); } catch { return null; }
  const rec = 4 + manifest.dims;
  if (bin.length !== rec * manifest.order.length) return null;
  return { manifest, bin, rec };
}

// Explicit build step. Embeds only documents whose hash (document text + model) is not in the
// existing store. Returns stats. Never called from index build/refresh or hooks.
export async function buildSemanticVectors({
  rootDir = process.cwd(), env = process.env, dims = 0,
  batchSize = 64, onProgress = null,
} = {}) {
  const cfg = embedConfig(env);
  if (!cfg) throw new Error('UKIT_INDEX_EMBED_URL is not set; semantic vectors are opt-in');
  const root = path.resolve(rootDir);
  const indexDir = path.join(root, '.cache', 'index');
  const filesArtifact = await readJson(path.join(indexDir, 'files.json'));
  const symbolsArtifact = await readJson(path.join(indexDir, 'symbols.json'));
  if (!filesArtifact?.items) throw new Error('index missing; run the index build first');
  const symbolsByFile = new Map();
  for (const s of symbolsArtifact?.items ?? []) {
    if (!symbolsByFile.has(s.filePath)) symbolsByFile.set(s.filePath, []);
    symbolsByFile.get(s.filePath).push(s.name);
  }
  // Reuse vectors from a store built with the same model and truncation.
  const old = await loadStore(indexDir);
  const reusable = old && old.manifest.model === cfg.model
    && (!dims || old.manifest.dims === dims) ? old : null;
  const oldByHash = new Map();
  if (reusable) reusable.manifest.order.forEach(([, h], i) => oldByHash.set(h, reusable.bin.subarray(i * reusable.rec, (i + 1) * reusable.rec)));

  const docs = [];
  for (const item of filesArtifact.items) {
    const filePath = item.filePath;
    if (typeof filePath !== 'string' || isSensitive(filePath)) continue;
    let content = '';
    try { content = await fs.readFile(path.join(root, filePath), 'utf8'); } catch { continue; }
    const text = buildDocumentText({ filePath, symbols: symbolsByFile.get(filePath) ?? [], content });
    docs.push({ filePath, text, hash: sha(`${cfg.model}\0${text}`) });
  }
  const missing = [...new Map(docs.filter((d) => !oldByHash.has(d.hash)).map((d) => [d.hash, d])).values()];
  const fresh = new Map();
  let outDims = dims || reusable?.manifest.dims || 0;
  // Requests are strictly sequential: the embedding service is serial, so parallel requests
  // only queue. Partial progress is saved: a failed batch leaves its files without vectors and
  // the error is rethrown after the store is written, so a rerun only embeds what is missing.
  const failures = [];
  try {
    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      const rows = await embedTexts(batch.map((d) => d.text), cfg, { timeoutMs: 180000 });
      if (!outDims) outDims = rows[0].length;
      if (rows[0].length < outDims) throw new Error('endpoint returned fewer dimensions than requested');
      batch.forEach((d, k) => fresh.set(d.hash, rows[k]));
      onProgress?.({ done: fresh.size, total: missing.length });
    }
  } catch (e) { failures.push(e); }
  if (!outDims) outDims = old?.manifest.dims ?? 0;
  if (!outDims && docs.length) throw new Error('no vectors produced');

  const rec = 4 + outDims;
  const order = docs.filter((d) => fresh.has(d.hash) || oldByHash.has(d.hash)).map((d) => [d.filePath, d.hash]);
  const bin = Buffer.alloc(rec * order.length);
  order.forEach(([, hash], i) => {
    const off = i * rec;
    const prior = oldByHash.get(hash);
    if (prior) { prior.copy(bin, off); return; }
    const v = normalizeTo(fresh.get(hash), outDims);
    const maxAbs = Math.max(...v.map(Math.abs)) || 1;
    bin.writeFloatLE(maxAbs / 127, off);
    for (let k = 0; k < outDims; k += 1) bin.writeInt8(Math.max(-127, Math.min(127, Math.round(v[k] / maxAbs * 127))), off + 4 + k);
  });
  const manifest = { v: 1, model: cfg.model, dims: outDims, createdAt: new Date().toISOString(), order };
  const tmp = `.tmp-${process.pid}`;
  await fs.writeFile(path.join(indexDir, SEMANTIC_BIN + tmp), bin);
  await fs.writeFile(path.join(indexDir, SEMANTIC_MANIFEST + tmp), JSON.stringify(manifest));
  await fs.rename(path.join(indexDir, SEMANTIC_BIN + tmp), path.join(indexDir, SEMANTIC_BIN));
  await fs.rename(path.join(indexDir, SEMANTIC_MANIFEST + tmp), path.join(indexDir, SEMANTIC_MANIFEST));
  if (failures.length) throw new Error(`partial store saved (${order.length}/${docs.length} files); rerun to resume: ${failures[0]?.message ?? failures[0]}`);
  return { files: docs.length, embedded: fresh.size, reused: docs.length - missing.length, dims: outDims, bytes: bin.length, model: cfg.model };
}

// Cache-key part: changes when the vector store is built, rebuilt or removed, so a result cached
// before `embed-index` ran never outlives the vectors. Never throws.
export async function semanticStoreSignature(rootDir) {
  try {
    const stat = await fs.stat(path.join(path.resolve(rootDir), '.cache', 'index', SEMANTIC_MANIFEST));
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'none';
  }
}

const STORE_CACHE = new Map();

// Query-side ranking. Returns [{ filePath, similarity }] (best first) or null on ANY problem
// (lane off, no vectors, model/dimension mismatch, timeout, HTTP error). Never throws.
export async function semanticCandidates({
  rootDir, query, env = process.env, timeoutMs = QUERY_TIMEOUT_MS, limit = 100,
  queryInstruction = QUERY_INSTRUCTION, accept = () => true, weight = () => 1,
} = {}) {
  try {
    const cfg = embedConfig(env);
    if (!cfg) return null;
    const indexDir = path.join(path.resolve(rootDir), '.cache', 'index');
    const stat = await fs.stat(path.join(indexDir, SEMANTIC_MANIFEST));
    const key = `${indexDir}:${stat.mtimeMs}:${stat.size}`;
    let store = STORE_CACHE.get(key);
    if (!store) { store = await loadStore(indexDir); if (!store) return null; STORE_CACHE.clear(); STORE_CACHE.set(key, store); }
    const { manifest, bin, rec } = store;
    if (manifest.model !== cfg.model) return null;
    const [raw] = await embedTexts([`${queryInstruction}${query}`], cfg, { timeoutMs });
    if (raw.length < manifest.dims) return null;
    const q = normalizeTo(raw, manifest.dims);
    const scored = [];
    for (let i = 0; i < manifest.order.length; i += 1) {
      const filePath = manifest.order[i][0];
      if (!accept(filePath)) continue;
      const off = i * rec;
      let dot = 0;
      for (let k = 0; k < manifest.dims; k += 1) dot += q[k] * bin.readInt8(off + 4 + k);
      scored.push({ filePath, similarity: dot * bin.readFloatLE(off) * weight(filePath) });
    }
    scored.sort((a, b) => b.similarity - a.similarity || a.filePath.localeCompare(b.filePath));
    return scored.slice(0, limit);
  } catch {
    return null;
  }
}

// Plain-language gate: >= 4 words, no path separators or code punctuation, no quotes/colons,
// no trailing period (a finished statement is error-message shaped), no error-leading word, and
// no identifier-shaped token (camelCase, snake_case, kebab with digits, dotted name, file
// extension, token containing a digit, ALL-CAPS code such as ENOENT). Non-ASCII text
// (Vietnamese) and ordinary lowercase sentences pass; everything else keeps the lexical result.
const ERROR_LEADS = /^(?:error|errors|failed|failure|cannot|can't|unable|exception|invalid|unexpected|uncaught|warning|fatal|missing|undefined|null|typeerror|referenceerror)\b/i;
function identifierShaped(token) {
  const t = token.replace(/^[^\w]+|[^\w]+$/g, '');
  if (!t) return false;
  return /[a-z][A-Z]/.test(t) || /_/.test(t) || /\d/.test(t) || /\w\.\w/.test(t) || /\w-\w*\d/.test(t)
    || /^[A-Z]{3,}$/.test(t) || /^[A-Z][a-z]+[A-Z]/.test(t) || /\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|go|rs|java|rb|yml|yaml|sh)\b/i.test(token);
}
export function looksLikeQuestion(query) {
  const q = String(query ?? '').trim();
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length < 4 || /[\\/]|[(){}\[\]=;<>@#$%^&*|~`'"]|::|=>|:/.test(q.replace(/[^\x00-\x7f]/g, ''))) return false;
  if (/[^\x20-\x7e]/.test(q)) return true;
  if (/\.\s*$/.test(q) || ERROR_LEADS.test(q) || words.some(identifierShaped)) return false;
  return true;
}

// Combine: weighted RRF over the lexical ranking and the semantic list. Semantic-only files
// are injected with a floor score. Returns null (caller keeps lexical) when no candidates.
export function fuseSemantic({ ranked, candidates, rrfK = 5, weight = 1, depth = 100 }) {
  if (!candidates?.length) return null;
  const rrf = new Map();
  ranked.slice(0, depth).forEach((e, i) => rrf.set(e.filePath, 1 / (rrfK + i + 1)));
  candidates.slice(0, depth).forEach((c, i) => rrf.set(c.filePath, (rrf.get(c.filePath) ?? 0) + weight / (rrfK + i + 1)));
  const byPath = new Map(ranked.map((e) => [e.filePath, e]));
  const floor = ranked.length ? ranked[ranked.length - 1].score : 0.01;
  // The printed `score` is the fused (RRF) value the order was sorted by, so it is monotonic
  // with rank; the pre-fusion lexical score is kept as `lexicalScore`.
  return [...rrf.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([filePath, fusedScore]) => {
      const lexical = byPath.get(filePath);
      const score = Number(fusedScore.toFixed(4));
      return lexical
        ? { ...lexical, score, lexicalScore: lexical.score }
        : { filePath, score, lexicalScore: Math.min(0.01, floor), reasons: ['semantic:vector'], tests: [] };
    });
}
