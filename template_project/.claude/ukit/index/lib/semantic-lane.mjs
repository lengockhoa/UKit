// Real-embedding lane for `ukit index query` (opt-in; no dependency; global fetch only).
//
// PRIVACY: building vectors SENDS FILE TEXT (path, symbol names, leading comment and,
// at most ~240 characters per file) to the endpoint in
// UKIT_INDEX_EMBED_URL, and queries send the question text. With no endpoint configured nothing
// here runs and nothing leaves the machine. Descriptors containing a secret value are skipped. Sensitive paths (.env, keys, credentials ...)
// are never embedded; only files already present in the index are considered.
//
// Byte-identical mirror: template_project/.claude/ukit/index/lib/semantic-lane.mjs
// (tests/index/semanticLane.test.js enforces it). Keep this file dependency-free.
//
// Env: UKIT_INDEX_EMBED_URL (base URL ending in /v1; 'off' disables), UKIT_INDEX_EMBED_MODEL,
//      UKIT_INDEX_EMBED_KEY (optional Bearer). Without UKIT_INDEX_EMBED_URL the user's explicitly
//      configured unic-decision gateway (UKIT_DECISION_* / ~/.ukit/storage/gatewayDecision.json)
//      is used — configuring that gateway is the opt-in.
// Build runs through embed-index.mjs. A resolved endpoint plus a per-repo opt-in (embedOptedIn:
// UKIT_INDEX_EMBED_AUTO=1, config index.semanticEmbed, or a manifest from a foreground run)
// lets `ukit install` and the git-hook index refresh start that script detached in the
// background (spawnBackgroundEmbed; UKIT_INDEX_EMBED_AUTO=0 always turns the automatic start off). Never inline in
// a hook. Query use is reachable only through queryCodeIndex({ semantic: true }), which only
// the CLI query path passes.
import fs from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, linkSync, rmSync, renameSync, mkdirSync, statSync, constants as fsConstants } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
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

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const baseOf = (url) => url.replace(/\/+$/, '').replace(/\/embeddings$/i, '');

export const DEFAULT_EMBED_MODEL = 'unic-embedding';
export const DEFAULT_EMBED_DIMENSION = 1024;
export const DEFAULT_DECISION_BASE = 'https://openai.unicjsc.com/v1';

function readGatewayFile(env) {
  const home = str(env.HOME) || str(env.USERPROFILE);
  if (!home) return {};
  try { return JSON.parse(readFileSync(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), 'utf8')) ?? {}; } catch { return {}; }
}
// Field from env first, then gatewayDecision.json (also accepts the UKIT_ENBEDDING_* misspelling).
const val = (v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : str(v));
const pick = (env, file, name) => str(env[name]) || val(file?.[name])
  || val(file?.[name.replace('EMBEDDING', 'ENBEDDING')]);

// Endpoint resolution. UKIT_INDEX_EMBED_URL is an explicit override ('off' disables the lane).
// Otherwise the unic-decision gateway is used: UKIT_DECISION_BASE_URL (env, then
// ~/.ukit/storage/gatewayDecision.json; empty = the default UNIC endpoint) with the explicitly
// configured UKIT_DECISION_API_KEY. No key = lane off: the shared ANTHROPIC token is never sent.
// Model: UKIT_EMBEDDING_MODEL (default unic-embedding). Target size: UKIT_EMBEDDING_DIMENSION
// (default 1024); the build checks the endpoint's real size and uses the smaller of the two.
export function embedConfigState(env = process.env) {
  const file = readGatewayFile(env);
  const model = str(env.UKIT_INDEX_EMBED_MODEL) || pick(env, file, 'UKIT_EMBEDDING_MODEL') || DEFAULT_EMBED_MODEL;
  const wanted = Number.parseInt(pick(env, file, 'UKIT_EMBEDDING_DIMENSION'), 10);
  const dims = Number.isInteger(wanted) && wanted > 0 ? wanted : DEFAULT_EMBED_DIMENSION;
  const raw = str(env.UKIT_INDEX_EMBED_URL);
  if (/^(?:off|0|false|none)$/i.test(raw)) return { state: 'off', cfg: null };
  if (raw) return { state: 'ok', cfg: { url: baseOf(raw), model, dims, key: str(env.UKIT_INDEX_EMBED_KEY), scheme: 'auth-token', source: 'env' } };
  const envKey = str(env.UKIT_DECISION_API_KEY);
  const key = envKey || str(file.UKIT_DECISION_API_KEY);
  if (!key) return { state: 'off', cfg: null };
  // Key and URL must come from the same source (env+env or file+file); the default URL matches
  // either. A key is never sent to a host from the other source.
  const envUrl = str(env.UKIT_DECISION_BASE_URL);
  const fileUrl = str(file.UKIT_DECISION_BASE_URL);
  if (envUrl && !envKey) return { state: 'unpaired', cfg: null, reason: 'env URL needs env key' };
  if (envKey && !envUrl && fileUrl) return { state: 'unpaired', cfg: null, reason: 'env key needs env URL' };
  const scheme = envKey ? str(env.UKIT_DECISION_SCHEME) : (str(env.UKIT_DECISION_SCHEME) || str(file.UKIT_DECISION_SCHEME));
  let url = baseOf(envUrl || fileUrl || DEFAULT_DECISION_BASE);
  if (!/\/v\d+$/i.test(url)) url = `${url}/v1`;
  return { state: 'ok', cfg: { url, model, dims, key, scheme: scheme === 'api-key' ? 'api-key' : 'auth-token', source: 'decision-gateway' } };
}
export function embedConfig(env = process.env) {
  return embedConfigState(env).cfg;
}

export function isSensitive(value) {
  const segments = String(value ?? '').replace(/\\/g, '/').split('/');
  const base = segments[segments.length - 1] ?? '';
  return base.toLowerCase().startsWith('.env')
    || /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(base)
    || /^(?:credentials?|\.git-credentials|\.npmrc|\.netrc|\.pypirc)(?:\.[^/]*)?$/i.test(base)
    || /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.[^/]*)?$/i.test(base)
    || segments.includes('.ssh') || segments.includes('.aws') || segments.includes('.gnupg');
}

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);

// POST /embeddings; returns arrays in input order or throws. Validates shape.
export async function embedTexts(texts, cfg, { timeoutMs = 60000 } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cfg.key && cfg.scheme === 'api-key') headers['x-api-key'] = cfg.key;
  else if (cfg.key) headers.authorization = `Bearer ${cfg.key}`;
  const response = await fetch(`${cfg.url}/embeddings`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: cfg.model, input: texts }),
    signal: AbortSignal.timeout(timeoutMs),
    // Never forward the payload or the key to a destination other than the configured one.
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`embedding endpoint HTTP ${response.status}`);
  const data = (await response.json())?.data;
  if (!Array.isArray(data) || data.length !== texts.length) throw new Error('embedding response shape mismatch');
  // Indices must be exactly 0..n-1 (unique, in range) or rows could be misaligned with inputs.
  const idx = data.map((d, i) => (d?.index ?? i));
  if (new Set(idx).size !== data.length || idx.some((n) => !Number.isInteger(n) || n < 0 || n >= texts.length)) {
    throw new Error('embedding response indices invalid');
  }
  const rows = [...data].map((d, i) => ({ d, n: idx[i] })).sort((a, b) => a.n - b.n).map(({ d }) => d?.embedding);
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
function documentParts({ filePath, symbols = [], content = '' }) {
  const allNames = [...new Set(symbols)].join(' ');
  const lines = String(content).split('\n');
  const lead = [];
  for (const line of lines.slice(0, 80)) {
    const t = line.trim();
    if (!t || t.startsWith('#!') || t === '---' || t.startsWith("'use ")) { if (lead.length) break; continue; }
    if (/^(\/\/|\/\*|\*|#|<!--|"""|--)/.test(t)) lead.push(t.replace(/^(\/\/+|\/\*+|\*+\/?|#+|<!--|-->|"""|--)\s?/, ''));
    else break;
  }
  const allLead = lead.length ? lead.join(' ') : '';
  const text = `${filePath}\n${allNames.slice(0, NAMES_CHARS)}\n${allLead.slice(0, LEAD_CHARS)}`;
  // `source` is the untruncated material the descriptor is cut from: a secret that a cut would
  // split (so the pattern no longer matches) is still detected there.
  return { text: text.length > DOC_CHARS ? text.slice(0, DOC_CHARS) : text, source: `${filePath}\n${allNames}\n${allLead}` };
}
export function buildDocumentText(input) {
  return documentParts(input).text;
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

// ---- Content filter (E1) -------------------------------------------------------------------
// `password: <value>` credentials. Code is no value: a path from a well-known object (`process.env.X`,
// `config.x`) or a closed call. Any other dotted word can be a password (`correct.horse.battery`).
// A name made of random characters is a value even in code form: two digit groups split by letters, or
// six 1-3 character pieces in a row (`Zx9KqLmPwRt`), which no ordinary name has. That second test
// needs real letter case, so the key words spell out both cases instead of using the `i` flag.
const anyCase = (words) => words.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`);
const CREDENTIAL_KEY = anyCase('(?:password|passwd|secret(?:[_-]?(?:access[_-]?)?key)?|api[_-]?key|access[_-]?token|auth[_-]?token)');
const KNOWN_OBJECT = anyCase('(?:process\\.env|import\\.meta\\.env|os\\.environ|config|cfg|conf|settings|options|opts|props|params|args|env|response|resp|res|request|req|result|data|body|payload|this|self|ctx|context|state)');
const RANDOM_PIECES = String.raw`(?:(?:[A-Z]{1,3}(?![A-Z])[a-z]?|[a-z]{1,2}|\d{1,3})(?![a-z])){6}`;
const GENERIC_CREDENTIAL_RE = new RegExp(
  String.raw`${CREDENTIAL_KEY}['"]?\s*[:=]\s*(?!${KNOWN_OBJECT}(?:\.(?![A-Za-z_$]*\d+[A-Za-z_$]+\d|[\w$]*?${RANDOM_PIECES})[A-Za-z_$][\w$]*)+!?(?=[\s;,)\]}\[:?|&'"\x60\\]|$)`
  + String.raw`|(?![\w$.]*?(?:\d[A-Za-z_$]+\d|${RANDOM_PIECES}))[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\((?:[^()\n]|\([^()\n]*\))*\)(?![A-Za-z0-9]))['"]?[A-Za-z0-9/+=_.\-]{16,}`,
  '',
);
// Dependency-free copy of the high-confidence value patterns of src/core/sensitiveValueScanner.js
// (this file is a byte-identical mirror and cannot import it). tests/index/semanticLaneOptIn.test.js
// checks this list agrees with scanText().hasSecret. A descriptor with a secret is never sent.
const SECRET_PATTERNS = [
  /\bsk-(?:proj-|ant-|svc-|acct-|admin-)?[A-Za-z0-9_-]{20,}/,
  /(?<![A-Za-z0-9+/_-])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9+/_-])/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /(?<![A-Za-z0-9+/_-])AIza[0-9A-Za-z_-]{20,}(?![A-Za-z0-9+/_-])/,
  /\b[srp]k_live_[A-Za-z0-9]{20,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/,
  GENERIC_CREDENTIAL_RE,
];
export function descriptorHasSecret(text) {
  const t = String(text ?? '');
  return SECRET_PATTERNS.some((re) => re.test(t));
}

// ---- Contract fingerprint (E2) -------------------------------------------------------------
export const DESCRIPTOR_VERSION = 1;
export const QUANT_VERSION = 1;
export const PROBE_TEXT = 'ukit-embedding-probe';
export const SEMANTIC_PENDING = 'embed.pending';
// Local marker left by a query whose live vector size no longer matches the store: the next build
// probes the endpoint even when no file changed (a no-change build otherwise sends nothing).
export const SEMANTIC_RECHECK = 'embed.recheck';
export const SEMANTIC_STAGING = 'semantic.staging.json';
export const SEMANTIC_STAGING_BIN = 'semantic.staging.bin';
export const SEMANTIC_PREV = 'semantic.prev.json';
// Per-generation previous-manifest file named by the active manifest's `prevManifest`. Written
// before the manifest rename, so a crash between the two writes leaves the old manifest pointing
// at its own (untouched) previous file: the rollback reference survives a half-done commit.
export const prevManifestName = (gen) => `semantic.prev.${gen}.json`;
const PREV_NAME = /^semantic\.prev(\.[0-9a-f]+-[0-9a-f]+)?\.json$/;
export const SEMANTIC_COMMIT_LOCK = 'semantic.commit.lock';

// UKIT_EMBEDDING_REVISION: env first, then gatewayDecision.json; bump it to force a rebuild.
export function embedRevision(env = process.env) {
  return pick(env, readGatewayFile(env), 'UKIT_EMBEDDING_REVISION');
}
// Never includes the key.
export function embeddingContract(cfg, sourceDims, outDims, revision = '') {
  return sha(['v2', cfg.url, cfg.model, sourceDims, outDims, DESCRIPTOR_VERSION, QUANT_VERSION, revision].join('\0'));
}

export const stagingBinName = (gen) => `semantic.staging.${gen}.bin`;
const BIN_NAME = /^semantic[.\w-]*\.bin$/;
const genOf = (m) => (m ? (m.gen ?? `v1:${m.createdAt}`) : null);

// Reads the store a manifest names (v1: semantic.bin; v2: manifest.bin). Any problem -> null.
async function loadStore(indexDir, manifestName = SEMANTIC_MANIFEST) {
  if (manifestName !== SEMANTIC_MANIFEST && manifestName !== SEMANTIC_STAGING && !PREV_NAME.test(manifestName)) return null;
  const manifest = await readJson(path.join(indexDir, manifestName));
  if (!manifest || !Array.isArray(manifest.order) || !Number.isInteger(manifest.dims) || manifest.dims < 0) return null;
  let binName;
  if (manifest.v === 1) binName = SEMANTIC_BIN;
  else if (manifest.v === 2 && typeof manifest.bin === 'string' && BIN_NAME.test(manifest.bin) && path.basename(manifest.bin) === manifest.bin) binName = manifest.bin;
  else return null;
  // A checkpoint is valid only with the bin written for its own generation.
  if (manifestName === SEMANTIC_STAGING && (manifest.v !== 2 || binName !== stagingBinName(manifest.gen))) return null;
  let bin;
  try { bin = await fs.readFile(path.join(indexDir, binName)); } catch { return null; }
  const rec = 4 + manifest.dims;
  if (bin.length !== rec * manifest.order.length) return null;
  if (manifest.v === 2 && manifest.binBytes !== undefined && manifest.binBytes !== bin.length) return null;
  // Content check (stores written from 3.5.39 on): a same-size damaged bin is rejected too.
  if (manifest.v === 2 && typeof manifest.binSha === 'string' && crypto.createHash('sha256').update(bin).digest('hex') !== manifest.binSha) return null;
  // A rollback target (semantic.prev.<gen>.json, v1 or v2) is restored only with a matching checksum.
  if (PREV_NAME.test(manifestName) && (typeof manifest.binSha !== 'string' || crypto.createHash('sha256').update(bin).digest('hex') !== manifest.binSha)) return null;
  return { manifest, bin, rec };
}

// beforeRename (sync) runs after the tmp file is written, synced and closed, immediately before the
// rename (the commit point); a throw there leaves the target untouched and removes the tmp file.
async function atomicWrite(file, data, beforeRename = null) {
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    const fh = await fs.open(tmp, 'w');
    try { await fh.writeFile(data); await fh.sync(); } finally { await fh.close(); }
    beforeRename?.();
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// Build step. Vectors are reused only from a v2 store (or checkpoint) whose contract equals the
// current one (url, model, sizes, descriptor/quantisation versions, revision). v1 stores are
// never reused. One probe embedding (constant text, vector not stored) learns the endpoint's
// vector size when a candidate exists. Commit protocol: bin first under a fresh name, manifest
// last (single commit point), then old generations are pruned. See the header of this section
// in docs/WORKLOG for failure semantics: incremental failure commits the partial store; a
// contract change that fails writes a checkpoint (semantic.staging.*) instead of replacing the
// working store.
export async function buildSemanticVectors({
  rootDir = process.cwd(), env = process.env, dims = 0,
  batchSize = 64, onProgress = null, rebuild = false, optIn = false, maxEmbed = 0, probeUnchanged = true,
} = {}) {
  const cfg = embedConfig(env);
  if (!cfg) throw new Error('no embedding endpoint: set UKIT_DECISION_API_KEY (ukit decision --key <key>) or UKIT_INDEX_EMBED_URL; semantic vectors are opt-in');
  const revision = embedRevision(env);
  // --dims is strict; the configured UKIT_EMBEDDING_DIMENSION is a target capped at the size the
  // endpoint actually returns (checked on every build).
  const target = dims ? 0 : (cfg.dims || 0);
  const fit = (n) => (target && n > target ? target : n);
  const root = path.resolve(rootDir);
  // Consent at the dispatch boundary: a foreground run (optIn) is explicit consent for this run;
  // anything else needs the repo opt-in, re-checked before every batch so a revocation stops
  // the run without committing anything it embedded after the revocation.
  // A foreground grant (optIn) survives only while no explicit revocation (config
  // index.semanticEmbed=false) appears after the run started. The destination is pinned too: a
  // gateway/model/key change mid-run stops the run instead of sending later batches elsewhere.
  // A revocation present at the start is overridden by the foreground grant only while it stays
  // exactly the same (same env value, same config bytes); any new or rewritten revocation stops.
  const revocationState = () => `${String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim()}\0${readRepoConfigRaw(root)}`;
  const revokedAtStart = embedRevoked(root, env);
  const stateAtStart = revocationState();
  const consented = () => (optIn
    ? (!embedRevoked(root, env) || (revokedAtStart && revocationState() === stateAtStart))
    : embedOptedIn(root, env));
  if (!consented()) throw new Error('embedding not opted in for this repo; run embed-index in the foreground or set index.semanticEmbed');
  // Destination and contract inputs are pinned: url, model, key, scheme, target size, revision.
  const pinOf = (c) => `${c.url}\0${c.model}\0${c.key ?? ''}\0${c.scheme ?? ''}\0${c.dims ?? ''}\0${embedRevision(env)}`;
  const pinned = pinOf(cfg);
  const guard = () => {
    if (!consented()) throw Object.assign(new Error('embedding consent revoked; nothing committed'), { code: 'CONSENT_REVOKED' });
    const now = embedConfig(env);
    if (!now || pinOf(now) !== pinned) {
      throw Object.assign(new Error('embedding endpoint configuration changed during the run; nothing committed, rerun'), { code: 'CONFIG_CHANGED' });
    }
  };
  const indexDir = path.join(root, '.cache', 'index');
  const filesArtifact = await readJson(path.join(indexDir, 'files.json'));
  const symbolsArtifact = await readJson(path.join(indexDir, 'symbols.json'));
  if (!filesArtifact?.items) throw new Error('index missing; run the index build first');
  // files.json may predate the current ignore rules: in a git repo only paths git still lists
  // (tracked, or untracked and not ignored — the same set index discovery uses) are sent.
  const allowed = currentGitFileSet(root);
  if (allowed === GIT_LIST_FAILED) throw Object.assign(new Error('could not list repo files with git; nothing sent (ignore rules cannot be verified)'), { code: 'SCOPE_UNVERIFIED' });
  // Before each batch the batch's paths are checked against the live git view again: a file that
  // became ignored or was removed during the run stops the run before it is sent.
  const rescope = (batch) => {
    if (!allowed) return;
    const now = currentGitFileSet(root);
    if (now === GIT_LIST_FAILED || batch.some((d) => !now.has(d.filePath))) {
      throw Object.assign(new Error('repo file set changed during the run (file ignored or removed); nothing committed, rerun'), { code: 'SCOPE_CHANGED' });
    }
  };
  const symbolsByFile = new Map();
  for (const s of symbolsArtifact?.items ?? []) {
    if (!symbolsByFile.has(s.filePath)) symbolsByFile.set(s.filePath, []);
    symbolsByFile.get(s.filePath).push(s.name);
  }
  const seen = await readJson(path.join(indexDir, SEMANTIC_MANIFEST));
  const seenGen = genOf(seen);
  const old = rebuild ? null : await loadStore(indexDir);
  const oldAny = await loadStore(indexDir); // exists even when it must not be reused
  const staging = rebuild ? null : await loadStore(indexDir, SEMANTIC_STAGING);
  // The CAS reference is the generation of the checkpoint whose vectors this run actually uses.
  const stagingSeenGen = staging ? (staging.manifest.gen ?? null) : ((await readJson(path.join(indexDir, SEMANTIC_STAGING)))?.gen ?? null);

  const realRoot = await fs.realpath(root);
  const docs = [];
  for (const item of filesArtifact.items) {
    const filePath = item.filePath;
    if (typeof filePath !== 'string' || isSensitive(filePath)) continue;
    if (allowed && !allowed.has(filePath)) continue;
    let content = '';
    try {
      // Never read through a symlink or outside the repo root.
      // Any symlinked component (final or intermediate) changes the canonical path -> skipped, so
      // the sensitive/exclude policy applied to filePath also holds for the file actually read.
      const abs = path.join(root, filePath);
      if ((await fs.lstat(abs)).isSymbolicLink()) continue;
      const real = await fs.realpath(abs);
      const rel = path.relative(realRoot, real);
      if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).join('/') !== path.normalize(filePath).split(path.sep).join('/')) continue;
      const fh = await fs.open(real, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      try {
        const st = await fh.stat();
        if (!st.isFile()) continue;
        // Bind the scope check to the opened descriptor: after the open, the repo path must still
        // resolve inside the root to this same inode. A parent directory swapped between the check
        // and the open fails here and the file is skipped.
        const again = await fs.realpath(abs);
        const again2 = await fs.stat(again);
        if (again !== real || again2.ino !== st.ino || again2.dev !== st.dev) continue;
        content = await fh.readFile('utf8');
      } finally { await fh.close(); }
    } catch { continue; }
    const { text, source } = documentParts({ filePath, symbols: symbolsByFile.get(filePath) ?? [], content });
    if (descriptorHasSecret(source) || descriptorHasSecret(text)) continue;
    docs.push({ filePath, text, hash: sha(`${cfg.model}\0${text}`) });
  }

  // probeUnchanged=false (background refresh): a no-change run sends nothing, not even the probe,
  // when the committed v2 store already holds exactly these descriptors under the contract the
  // live config gives for its recorded sizes. A provider that changes the vector size behind the
  // alias is caught by the per-query size check, which leaves embed.recheck so the next refresh
  // probes; a foreground run (default probeUnchanged=true) always probes.
  // The marker's content is remembered so a newer marker written while this run probes is kept.
  let recheck = null;
  try { recheck = await fs.readFile(path.join(indexDir, SEMANTIC_RECHECK), 'utf8'); } catch { /* none */ }
  const clearRecheck = () => { if (recheck !== null) clearMarkerIfUnchanged(path.join(indexDir, SEMANTIC_RECHECK), recheck); };
  if (!probeUnchanged && !rebuild && !staging && recheck === null && old?.manifest.v === 2) {
    const m = old.manifest;
    const sizesOk = dims ? m.dims === dims : m.dims === fit(m.sourceDims);
    const sameDocs = m.order.length === docs.length && docs.every((d, i) => m.order[i]?.[0] === d.filePath && m.order[i]?.[1] === d.hash);
    if (sizesOk && sameDocs && m.optIn === Boolean(optIn || m.optIn === true)
      && m.contract === embeddingContract(cfg, m.sourceDims, m.dims, revision)) {
      return { ok: true, deferred: false, files: docs.length, embedded: 0, reused: docs.length, dims: m.dims, sourceDims: m.sourceDims, rebuilt: false, bytes: old.bin.length, model: cfg.model, contract: m.contract, gen: m.gen, requests: 0 };
    }
  }

  const candidates = [old?.manifest.v === 2 ? old : null, staging?.manifest.v === 2 ? staging : null].filter(Boolean);
  let sourceDims = 0;
  let outDims = dims || 0;
  let contract = '';
  const oldByHash = new Map();
  let reusedOld = false;
  if (candidates.length && docs.length) {
    // Probe errors propagate before anything is written: existing files stay as they were.
    guard();
    const [row] = await embedTexts([PROBE_TEXT], cfg, { timeoutMs: 60000 });
    sourceDims = row.length;
    if (dims && sourceDims < dims) throw new Error('endpoint returned fewer dimensions than requested');
    outDims = dims || fit(sourceDims);
    contract = embeddingContract(cfg, sourceDims, outDims, revision);
    for (const store of candidates) {
      if (store.manifest.contract !== contract) continue;
      if (store === old) reusedOld = true;
      store.manifest.order.forEach(([, h], i) => {
        if (!oldByHash.has(h)) oldByHash.set(h, store.bin.subarray(i * store.rec, (i + 1) * store.rec));
      });
    }
  }
  const missing = [...new Map(docs.filter((d) => !oldByHash.has(d.hash)).map((d) => [d.hash, d])).values()];
  const reusedCount = docs.length - docs.filter((d) => !oldByHash.has(d.hash)).length;
  const rebuilt = Boolean(oldAny) && !reusedOld;
  if (maxEmbed > 0 && missing.length > maxEmbed) {
    return { ok: true, overBudget: true, toEmbed: missing.length, files: docs.length, embedded: 0, reused: reusedCount, rebuilt: false, deferred: false, dims: outDims, sourceDims, bytes: 0, model: cfg.model, contract, gen: null };
  }

  // Requests are strictly sequential: the embedding service is serial, so parallel requests
  // only queue. The progress total is fixed before the loop.
  const fresh = new Map();
  const failures = [];
  const total = missing.length;
  onProgress?.({ done: 0, total });
  try {
    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      guard();
      rescope(batch);
      const rows = await embedTexts(batch.map((d) => d.text), cfg, { timeoutMs: 180000 });
      if (rows.length !== batch.length) throw new Error('embedding batch size mismatch');
      if (!sourceDims) {
        sourceDims = rows[0].length;
        if (dims && sourceDims < dims) throw new Error('endpoint returned fewer dimensions than requested');
        outDims = dims || fit(sourceDims);
      }
      if (rows.some((r) => r.length !== sourceDims)) throw new Error(`embedding batch rejected: expected ${sourceDims} dimensions per vector`);
      batch.forEach((d, k) => fresh.set(d.hash, rows[k]));
      onProgress?.({ done: fresh.size, total });
    }
  } catch (e) { if (['CONSENT_REVOKED', 'CONFIG_CHANGED', 'SCOPE_CHANGED'].includes(e?.code)) throw e; failures.push(e); }
  if (!outDims && docs.length) throw new Error(`no vectors produced${failures[0] ? `: ${failures[0].message ?? failures[0]}` : ''}`);
  if (!contract) contract = embeddingContract(cfg, sourceDims, outDims, revision);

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
  // Nothing changed: keep the committed generation instead of rotating a byte-identical one.
  if (!rebuild && reusedOld && !failures.length && !fresh.size && old.manifest.contract === contract
    && old.manifest.dims === outDims && old.manifest.optIn === Boolean(optIn || seen?.optIn === true)
    && JSON.stringify(old.manifest.order) === JSON.stringify(order)) {
    clearRecheck();
    return { ok: true, deferred: false, files: docs.length, embedded: 0, reused: reusedCount, dims: outDims, sourceDims, rebuilt: false, bytes: old.bin.length, model: cfg.model, contract, gen: old.manifest.gen };
  }
  const gen = `${Date.now().toString(16)}-${process.pid.toString(16)}${crypto.randomBytes(3).toString('hex')}`;
  const failMessage = () => `partial store saved (${order.length}/${docs.length} files); rerun to resume: ${failures[0]?.message ?? failures[0]}`;
  const manifestFor = (binName, extra = {}) => ({
    v: 2, gen, bin: binName, binBytes: bin.length, binSha: crypto.createHash('sha256').update(bin).digest('hex'), contract, model: cfg.model, dims: outDims, sourceDims,
    revision, optIn: Boolean(optIn || seen?.optIn === true), prev: null, createdAt: new Date().toISOString(), order, ...extra,
  });

  if (failures.length && fresh.size === 0) throw failures[0];
  // A failed contract change must not replace the working store: checkpoint instead.
  if (failures.length && oldAny && !reusedOld) {
    // The checkpoint is published under the same commit lock as the store, and only when neither the
    // active generation nor the checkpoint changed since this run read them; otherwise it is dropped
    // (the failure is still reported) so a concurrent build's checkpoint bin is never deleted.
    guard();
    const stagedBin = stagingBinName(gen);
    const lockToken = acquireEmbedLock(indexDir, SEMANTIC_COMMIT_LOCK);
    let saved = false;
    if (lockToken) {
      try {
        const nowStaging = await readJson(path.join(indexDir, SEMANTIC_STAGING));
        if (genOf(await readJson(path.join(indexDir, SEMANTIC_MANIFEST))) === seenGen && (nowStaging?.gen ?? null) === stagingSeenGen) {
          await atomicWrite(path.join(indexDir, stagedBin), bin);
          try { await atomicWrite(path.join(indexDir, SEMANTIC_STAGING), JSON.stringify(manifestFor(stagedBin, { staging: true })), guard); } catch (e) { await fs.rm(path.join(indexDir, stagedBin), { force: true }).catch(() => {}); throw e; }
          saved = true;
          // Older checkpoint bins go only after the new manifest is in place.
          for (const n of await fs.readdir(indexDir).catch(() => [])) {
            if (n !== stagedBin && /^semantic\.staging(\..+)?\.bin$/.test(n)) await fs.rm(path.join(indexDir, n), { force: true }).catch(() => {});
          }
        }
      } finally { releaseEmbedLock(indexDir, lockToken, SEMANTIC_COMMIT_LOCK); }
    }
    throw new Error(`rebuild incomplete, ${saved ? `checkpoint saved (${order.length}/${docs.length} files)` : 'checkpoint not saved (another build is active)'}; existing store kept; rerun to resume: ${failures[0]?.message ?? failures[0]}`);
  }

  const binName = `semantic.${gen}.bin`;
  // Compare-and-swap commit: the generation check, the bin write, the manifest write and the
  // retirement all run under a short commit lock shared by every committer, so no other build can
  // commit in between and retirement never sees an uncommitted bin of a concurrent build.
  guard();
  const deferredResult = async () => {
    await fs.writeFile(path.join(indexDir, SEMANTIC_PENDING), String(Date.now())).catch(() => {});
    return { ok: false, deferred: true, files: docs.length, embedded: 0, reused: reusedCount, dims: outDims, sourceDims, rebuilt, bytes: 0, model: cfg.model, contract, gen: null };
  };
  const commitToken = acquireEmbedLock(indexDir, SEMANTIC_COMMIT_LOCK);
  if (!commitToken) return deferredResult();
  const prevBin = seen ? (seen.v === 1 ? SEMANTIC_BIN : (typeof seen.bin === 'string' && BIN_NAME.test(seen.bin) ? seen.bin : null)) : null;
  try {
    const current = await readJson(path.join(indexDir, SEMANTIC_MANIFEST));
    // Another writer committed while this build ran: do not overwrite it; ask for a re-run.
    if (genOf(current) !== seenGen) return deferredResult();
    await atomicWrite(path.join(indexDir, binName), bin);
    // Data rollback: the replaced manifest is kept whole (semantic.prev.<gen>.json) with its bin, so
    // `restoreSemanticGeneration` can put the previous generation back without a provider call.
    // A previous manifest from before 3.5.39 has no binSha: its bin is hashed here, under the lock,
    // so a later same-size corruption is caught (the check protects from this commit on). A bin
    // that cannot be read or does not match its recorded size is not kept as a rollback target.
    let prevRecord = null;
    if (seen && prevBin) {
      try {
        const pb = await fs.readFile(path.join(indexDir, prevBin));
        const shaNow = crypto.createHash('sha256').update(pb).digest('hex');
        const sizeOk = Number.isInteger(seen.dims) && Array.isArray(seen.order) && pb.length === (4 + seen.dims) * seen.order.length;
        if (sizeOk && (typeof seen.binSha !== 'string' || seen.binSha === shaNow)) prevRecord = { ...seen, binSha: shaNow };
      } catch { /* unreadable: no rollback target */ }
    }
    const prevName = prevRecord ? prevManifestName(gen) : null;
    if (prevName) await atomicWrite(path.join(indexDir, prevName), JSON.stringify(prevRecord));
    const manifest = manifestFor(binName, { prev: prevRecord ? prevBin : null, prevManifest: prevName });
    // Last consent/destination check before the commit point; a stop here removes this run's files.
    try { guard(); } catch (e) {
      await fs.rm(path.join(indexDir, binName), { force: true }).catch(() => {});
      if (prevName) await fs.rm(path.join(indexDir, prevName), { force: true }).catch(() => {});
      throw e;
    }
    try { await atomicWrite(path.join(indexDir, SEMANTIC_MANIFEST), JSON.stringify(manifest), guard); } catch (e) {
      await fs.rm(path.join(indexDir, binName), { force: true }).catch(() => {});
      if (prevName) await fs.rm(path.join(indexDir, prevName), { force: true }).catch(() => {});
      throw e;
    }
    // Retire (best effort, still under the commit lock so no concurrent commit's bin is removed):
    // only the active and the previous generation's bins survive.
    try {
      const keep = new Set([binName, prevRecord ? prevBin : null].filter(Boolean));
      for (const name of await fs.readdir(indexDir)) {
        if ((name === SEMANTIC_BIN || /^semantic\.[0-9a-f]+-[0-9a-f]+\.bin$/.test(name)) && !keep.has(name)) await fs.rm(path.join(indexDir, name), { force: true });
      }
      for (const name of await fs.readdir(indexDir)) {
        if (PREV_NAME.test(name) && name !== prevName) await fs.rm(path.join(indexDir, name), { force: true });
      }
      clearRecheck();
      await fs.rm(path.join(indexDir, SEMANTIC_STAGING), { force: true });
      for (const name of await fs.readdir(indexDir)) {
        if (/^semantic\.staging(\..+)?\.bin$/.test(name)) await fs.rm(path.join(indexDir, name), { force: true });
      }
    } catch { /* best effort */ }
  } finally {
    releaseEmbedLock(indexDir, commitToken, SEMANTIC_COMMIT_LOCK);
  }
  if (failures.length) throw new Error(failMessage());
  return { ok: true, deferred: false, files: docs.length, embedded: fresh.size, reused: reusedCount, dims: outDims, sourceDims, rebuilt, bytes: bin.length, model: cfg.model, contract, gen };
}

// Data rollback (one generation): swaps semantic.json with semantic.prev.json when the previous
// manifest and its bin are intact. Local files only, no provider call; the swapped-out manifest
// becomes the new semantic.prev.json, so a second call rolls forward again. Returns
// { ok, gen } or { ok: false, reason }. Config rollback (model/url/revision) is separate: the
// restored store ranks only while its contract matches the live config.
export async function restoreSemanticGeneration(rootDir) {
  const indexDir = path.join(path.resolve(rootDir), '.cache', 'index');
  const token = acquireEmbedLock(indexDir, SEMANTIC_COMMIT_LOCK);
  if (!token) return { ok: false, reason: 'busy' };
  try {
    const cur = await readJson(path.join(indexDir, SEMANTIC_MANIFEST));
    const prevFile = typeof cur?.prevManifest === 'string' ? cur.prevManifest : null;
    const prev = prevFile ? await loadStore(indexDir, prevFile) : null;
    if (!prev) return { ok: false, reason: 'no-previous-generation' };
    // The swapped-out manifest becomes the restored one's previous generation (roll forward again).
    const curBin = cur.v === 1 ? SEMANTIC_BIN : cur.bin;
    const backName = prevManifestName(`${Date.now().toString(16)}-${process.pid.toString(16)}${crypto.randomBytes(3).toString('hex')}`);
    await atomicWrite(path.join(indexDir, backName), JSON.stringify(cur));
    const restored = { ...prev.manifest, prev: curBin, prevManifest: backName };
    try { await atomicWrite(path.join(indexDir, SEMANTIC_MANIFEST), JSON.stringify(restored)); } catch (e) {
      await fs.rm(path.join(indexDir, backName), { force: true }).catch(() => {});
      throw e;
    }
    await fs.rm(path.join(indexDir, prevFile), { force: true }).catch(() => {});
    return { ok: true, gen: genOf(prev.manifest) };
  } finally {
    releaseEmbedLock(indexDir, token, SEMANTIC_COMMIT_LOCK);
  }
}

// Output size a build under the live config would produce for this store's source size.
function dimsTargetOf(cfg, m) {
  return cfg?.dims && m.sourceDims > cfg.dims ? cfg.dims : m.sourceDims;
}

function readRepoConfigRaw(root) {
  try { return readFileSync(path.join(root, '.ukit', 'storage', 'config.json'), 'utf8'); } catch { return ''; }
}

// Live git view of the repo files (tracked + untracked-not-ignored); null outside a git repo (the
// indexed list is used as is); GIT_LIST_FAILED when the repo exists but cannot be listed (callers
// fail closed). Local process only, never a network call.
const GIT_LIST_FAILED = Symbol('git-list-failed');
function currentGitFileSet(root) {
  const run = (args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 15000, windowsHide: true });
  // The root may be a subfolder of a work tree (monorepo package): ask git, not the filesystem.
  // Outside any work tree (or no git binary) -> null; a root that has .git but cannot be read
  // as a repo, or any other git error -> fail closed.
  const inside = run(['rev-parse', '--is-inside-work-tree']);
  if (inside.status !== 0 || String(inside.stdout).trim() !== 'true') {
    const notRepo = inside.error?.code === 'ENOENT' || /not a git repository/i.test(String(inside.stderr));
    return notRepo && !existsSync(path.join(root, '.git')) ? null : GIT_LIST_FAILED;
  }
  const tracked = run(['ls-files', '-z']);
  const untracked = run(['ls-files', '-z', '--others', '--exclude-standard']);
  if (tracked.status !== 0 || untracked.status !== 0) return GIT_LIST_FAILED;
  return new Set(`${tracked.stdout}${untracked.stdout}`.split('\0').filter(Boolean));
}

// Removes a marker only if it still holds `observed`. The marker is moved aside first (one atomic
// rename), so a newer marker written at any moment is never lost: it is either not moved, or is
// put back with an exclusive create (EEXIST = an even newer one already exists, which suffices).
function clearMarkerIfUnchanged(file, observed) {
  const aside = `${file}.clear-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try { renameSync(file, aside); } catch { return; }
  try {
    let moved = null;
    try { moved = readFileSync(aside, 'utf8'); } catch { /* gone */ }
    if (moved !== null && moved !== observed) {
      try { linkSync(aside, file); } catch (e) { if (NO_LINK.has(e?.code)) { try { writeFileSync(file, moved, { flag: 'wx' }); } catch { /* newer exists */ } } }
    }
  } finally { try { rmSync(aside, { force: true }); } catch { /* best effort */ } }
}

// ---- Build lock (E4) -----------------------------------------------------------------------
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Returns the owner token or null. A live holder is never stolen (no age limit); a dead holder
// or an unreadable lock is. The lock file appears atomically with its content (link of a tmp).
// Exclusive create of `target` with `body`. Prefers link-of-a-tmp (content appears atomically);
// volumes without hard links (exFAT/FAT32, some network shares) fall back to an O_EXCL write.
const LOCK_CREATE_GRACE_MS = 5000;
const NO_LINK = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS', 'EMLINK']);
function exclusiveCreate(target, body, tag) {
  const tmp = `${target}.new-${process.pid}-${tag}`;
  try {
    writeFileSync(tmp, body);
    linkSync(tmp, target);
    return true;
  } catch (e) {
    if (!NO_LINK.has(e?.code)) return false;
    try { writeFileSync(target, body, { flag: 'wx' }); return true; } catch { return false; }
  } finally { try { rmSync(tmp, { force: true }); } catch { /* best effort */ } }
}

export function acquireEmbedLock(indexDir, lockName = 'embed.lock') {
  const lockPath = path.join(indexDir, lockName);
  const token = crypto.randomBytes(8).toString('hex');
  const body = JSON.stringify({ pid: process.pid, token, at: Date.now() });
  const create = () => exclusiveCreate(lockPath, body, token);
  try { mkdirSync(indexDir, { recursive: true }); } catch { return null; }
  if (create()) return token;
  let raw = null;
  let held = null;
  try { raw = readFileSync(lockPath, 'utf8'); held = JSON.parse(raw); } catch { /* unreadable */ }
  if (held && pidAlive(held.pid)) return null;
  // The O_EXCL fallback (no hard links) creates the file before its content lands: a young empty
  // or unparseable lock may be a writer mid-create, so it is treated as held. Older = stale.
  if (!held) {
    try { if (Date.now() - statSync(lockPath).mtimeMs < LOCK_CREATE_GRACE_MS) return null; } catch { /* gone */ }
  }
  // Takeover is serialised by a reaper mutex (exclusive link, same pid-liveness rule) and replaces
  // the dead lock with an atomic rename of our own token file, so the lock path is never absent:
  // a new writer can only fail its exclusive create (EEXIST) until the replacement is complete.
  const reapPath = `${lockPath}.reap`;
  const reaping = exclusiveCreate(reapPath, JSON.stringify({ pid: process.pid, token, at: Date.now() }), token);
  if (!reaping) {
    // A dead reaper's mutex is cleared atomically: rename it to a private name (only one process
    // can win the rename), then check what was actually moved. A live holder's mutex moved by
    // mistake is restored with an exclusive create, so it is never silently dropped. This start
    // yields; the next one retries.
    try {
      const r = readFileSync(reapPath, 'utf8');
      let reaperPid = null;
      try { reaperPid = JSON.parse(r).pid; } catch { /* empty or torn */ }
      // An unreadable mutex is a writer mid-create while young (fallback O_EXCL path), dead once old.
      const dead = reaperPid !== null ? !pidAlive(reaperPid) : Date.now() - statSync(reapPath).mtimeMs >= LOCK_CREATE_GRACE_MS;
      if (dead) {
        const grave = `${reapPath}.dead-${process.pid}-${token}`;
        renameSync(reapPath, grave);
        let moved = null;
        try { moved = readFileSync(grave, 'utf8'); } catch { /* gone */ }
        let movedPid = null;
        try { movedPid = JSON.parse(moved).pid; } catch { /* unreadable = dead */ }
        if (moved !== null && moved !== r && pidAlive(movedPid)) exclusiveCreate(reapPath, moved, `${token}r`);
        rmSync(grave, { force: true });
      }
    } catch { /* gone or unreadable */ }
    return null;
  }
  try {
    // Re-verify under the mutex: the lock must still be exactly what we judged stale.
    let now = null;
    try { now = readFileSync(lockPath, 'utf8'); } catch { /* gone */ }
    if (now !== null && now !== raw) return null; // someone re-created it meanwhile
    if (now === null) return create() ? token : null;
    const own = `${lockPath}.take-${process.pid}-${token}`;
    try {
      writeFileSync(own, body);
      renameSync(own, lockPath);
    } catch { try { rmSync(own, { force: true }); } catch { /* best effort */ } return null; }
    try { return JSON.parse(readFileSync(lockPath, 'utf8')).token === token ? token : null; } catch { return null; }
  } finally {
    try { if (JSON.parse(readFileSync(reapPath, 'utf8')).token === token) rmSync(reapPath, { force: true }); } catch { /* best effort */ }
  }
}

export function releaseEmbedLock(indexDir, token, lockName = 'embed.lock') {
  const lockPath = path.join(indexDir, lockName);
  try {
    const held = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (held.token === token) { rmSync(lockPath, { force: true }); return true; }
  } catch { /* already gone */ }
  return false;
}

// ---- Auto-start opt-in (E0) ----------------------------------------------------------------
// Sending file descriptors off-machine needs a per-repo yes: UKIT_INDEX_EMBED_AUTO=1, the repo's
// .ukit/storage/config.json index.semanticEmbed === true, or a manifest written by an explicit
// foreground embed-index run (optIn:true). Stores that predate the marker do not count.
// index.semanticEmbed === false revokes (beats the manifest marker); only AUTO=1 overrides it.
// Explicit revocation only (env AUTO=0 or config index.semanticEmbed=false).
export function embedRevoked(rootDir, env = process.env) {
  if (String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim() === '0') return true;
  try { return JSON.parse(readFileSync(path.join(path.resolve(rootDir), '.ukit', 'storage', 'config.json'), 'utf8'))?.index?.semanticEmbed === false; } catch { return false; }
}

export function embedOptedIn(rootDir, env = process.env) {
  if (String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim() === '0') return false;
  if (String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim() === '1') return true;
  const root = path.resolve(rootDir);
  try {
    const cfg = JSON.parse(readFileSync(path.join(root, '.ukit', 'storage', 'config.json'), 'utf8'));
    if (cfg?.index?.semanticEmbed === true) return true;
    if (cfg?.index?.semanticEmbed === false) return false; // explicit revocation beats the manifest marker
  } catch { /* no config */ }
  try {
    const m = JSON.parse(readFileSync(path.join(root, '.cache', 'index', SEMANTIC_MANIFEST), 'utf8'));
    if (m?.v === 2 && m.optIn === true) return true;
  } catch { /* no manifest */ }
  return false;
}

// Per-repo status without a provider call: opt-in source and the store's contract state.
export function embedRepoStatus(rootDir, env = process.env) {
  const root = path.resolve(rootDir);
  const auto = String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim();
  let cfgOptIn;
  try { cfgOptIn = JSON.parse(readFileSync(path.join(root, '.ukit', 'storage', 'config.json'), 'utf8'))?.index?.semanticEmbed; } catch { /* none */ }
  let m = null;
  try { m = JSON.parse(readFileSync(path.join(root, '.cache', 'index', SEMANTIC_MANIFEST), 'utf8')); } catch { /* none */ }
  const optInSource = auto === '0' ? 'disabled (UKIT_INDEX_EMBED_AUTO=0)' : auto === '1' ? 'env UKIT_INDEX_EMBED_AUTO=1'
    : cfgOptIn === true ? 'config index.semanticEmbed' : cfgOptIn === false ? 'revoked (config index.semanticEmbed=false)' : (m?.v === 2 && m.optIn === true) ? 'foreground embed-index run' : 'not opted in';
  let contract = 'none';
  if (m && m.v !== 2) contract = 'legacy-v1 (kept, not ranked; re-run embed-index to rebuild)';
  else if (m) {
    const cfg = embedConfig(env);
    contract = !cfg ? 'unverified (lane off)'
      : m.contract !== embeddingContract(cfg, m.sourceDims, m.dims, embedRevision(env)) ? 'mismatch (rebuild needed)'
        : dimsTargetOf(cfg, m) !== m.dims ? 'mismatch (dimension target changed; rebuild needed)' : 'match';
  }
  return {
    optedIn: embedOptedIn(root, env), optInSource,
    store: m ? { version: m.v ?? 1, dims: m.dims ?? null, files: Array.isArray(m.order) ? m.order.length : null, contract } : null,
  };
}

// "decision-gateway" or "env URL" plus the host only; never the key or the full URL.
export function embedSourceLabel(cfg) {
  let host = '';
  try { host = new URL(cfg.url).host; } catch { /* keep empty */ }
  return `${cfg.source === 'decision-gateway' ? 'decision-gateway' : 'env URL'}${host ? ` (${host})` : ''}`;
}

// Starts embed-index.mjs detached so install / git-hook refresh never wait on the endpoint.
// Starts only when UKIT_INDEX_EMBED_AUTO is not '0', an endpoint resolves and the repo opted in
// (embedOptedIn). The script holds a lock, so overlapping starts exit early. Never throws.
export function spawnBackgroundEmbed({ rootDir = process.cwd(), env = process.env, spawnImpl = spawn } = {}) {
  try {
    const cfg = embedConfig(env);
    if (!cfg) return { started: false, reason: 'off' };
    if (String(env.UKIT_INDEX_EMBED_AUTO ?? '').trim() === '0') return { started: false, reason: 'auto-off' };
    const root = path.resolve(rootDir);
    if (!embedOptedIn(root, env)) return { started: false, reason: 'not-opted-in', source: embedSourceLabel(cfg) };
    const script = path.join(root, '.claude', 'ukit', 'index', 'embed-index.mjs');
    if (!existsSync(script)) return { started: false, reason: 'no-script' };
    const child = spawnImpl(process.execPath, [script, '--root', root, '--background'], {
      cwd: root, env, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on?.('error', () => {});
    child.unref?.();
    return { started: true, pid: child.pid, source: embedSourceLabel(cfg) };
  } catch (error) {
    return { started: false, reason: error?.message ?? String(error) };
  }
}

// Cache-key part for query results (persistent CLI cache and in-process cache). It covers
// everything that decides whether the semantic lane may answer: lane on/off, consent, the store
// generation + its contract, and whether that contract matches the live config (url, model,
// sizes, revision). Changing any of them invalidates cached results. Never contains the key.
export async function semanticCacheSignature(rootDir, env = process.env) {
  try {
    const cfg = embedConfig(env);
    if (!cfg) return 'off';
    const root = path.resolve(rootDir);
    if (!embedOptedIn(root, env)) return 'no-consent';
    const file = path.join(root, '.cache', 'index', SEMANTIC_MANIFEST);
    let stat;
    try { stat = await fs.stat(file); } catch { return 'none'; }
    const m = await readJson(file);
    const at = `${stat.mtimeMs}:${stat.size}`;
    if (!m || m.v !== 2) return `legacy:${at}`;
    const live = embeddingContract(cfg, m.sourceDims, m.dims, embedRevision(env));
    return `${m.gen}:${m.contract}:${live === m.contract ? 'match' : `mismatch:${live}`}:dims${dimsTargetOf(cfg, m)}:${at}`;
  } catch {
    return 'error';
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
    if (!embedOptedIn(rootDir, env)) return null; // no consent: the query text is never sent
    const indexDir = path.join(path.resolve(rootDir), '.cache', 'index');
    const stat = await fs.stat(path.join(indexDir, SEMANTIC_MANIFEST));
    const key = `${indexDir}:${stat.mtimeMs}:${stat.size}`;
    let store = STORE_CACHE.get(key);
    if (!store) { store = await loadStore(indexDir); if (!store) return null; STORE_CACHE.clear(); STORE_CACHE.set(key, store); }
    const { manifest, bin, rec } = store;
    if (manifest.v !== 2 || manifest.model !== cfg.model) return null; // legacy v1 is never ranked
    // Static contract check before any request: a store built under another contract sends nothing.
    if (manifest.contract !== embeddingContract(cfg, manifest.sourceDims, manifest.dims, embedRevision(env))) return null;
    if (descriptorHasSecret(String(query ?? ''))) return null; // never send a secret-bearing query
    const [raw] = await embedTexts([`${queryInstruction}${query}`], cfg, { timeoutMs });
    if (raw.length !== manifest.sourceDims) {
      // The provider changed the vector size behind the alias: ask the next build to probe.
      await fs.writeFile(path.join(indexDir, SEMANTIC_RECHECK), `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`).catch(() => {});
      return null;
    }
    // Only a v2 store whose whole contract (url, model, sizes, versions, revision) matches the
    // live config is ranked; legacy v1 (no contract) is never ranked.
    if (manifest.v !== 2 || raw.length !== manifest.sourceDims
      || manifest.contract !== embeddingContract(cfg, raw.length, manifest.dims, embedRevision(env))) return null;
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
