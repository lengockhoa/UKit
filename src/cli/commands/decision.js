// `ukit decision` — decision-lane gateway setup (S6 follow-up 2026-09-26).
//
// The decision lane resolves its own endpoint/key independently of the
// engine's LLM gateway. Precedence (highest first): env UKIT_DECISION_* >
// ~/.ukit/storage/gatewayDecision.json > ~/.ukit/storage/config.json
// "decisionGateway" > default base https://openai.unicjsc.com. Both the
// decision and embedding lanes require an explicit UKIT_DECISION_API_KEY —
// Claude/engine credentials (ANTHROPIC_*) are never reused (3.5.40). This
// command edits gatewayDecision.json (one file per lane: gateway<Lane>.json)
// so a user who runs the engine on a non-UNIC provider (e.g. OpenAI) can
// point the decision lane at UNIC — or anywhere — without hand-editing JSON.
//
// Usage:
//   ukit decision --status            resolved baseUrl/key source + redacted key
//   ukit decision --set-unic          reset to UNIC defaults (empty overrides)
//   ukit decision --base-url <url> --key <k> [--scheme auth-token|api-key]
//   ukit decision --key <k>           update key only (keeps stored baseUrl)
//   ukit decision --clear             reset fields to template defaults
//
// Writes: every UKit writer (install/update fill, --set/--clear/--set-unic) holds one shared lock
// (gatewayDecision.json.lock, exclusive create + dead-pid/age takeover), re-reads and compares to
// what it read before (an external edit -> nothing written), then writes an fsynced tmp file with
// the existing file mode and renames it into place. Unknown keys are preserved verbatim.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveDecisionBaseUrl, resolveDecisionApiKey } from '../../core/gatewayProbe.js';
import { hostJsonText, parseHostJson } from '../../core/fileOps.js';
import { embedConfig, embedConfigState, embedRepoStatus } from '../../index/semanticLane.js';

const GATEWAY_FILE = path.join('.ukit', 'storage', 'gatewayDecision.json');
const UNIC_DEFAULT = 'https://openai.unicjsc.com';
// Template defaults — written on --clear/--set-unic so the file always keeps
// its full key set (empty = default endpoint, no key → lane off). Field
// names mirror the env vars exactly.
const TEMPLATE_BLOCK = {
  _help: "UNIC gateway for unic-decision (POST <base>/v1/chat/completions) and the index embedding lane (POST <base>/v1/embeddings). Empty UKIT_DECISION_BASE_URL = default https://openai.unicjsc.com. UKIT_DECISION_SCHEME: 'auth-token' (Bearer) or 'api-key' (x-api-key). Embedding needs UKIT_DECISION_API_KEY; UKIT_EMBEDDING_MODEL (default unic-embedding), UKIT_EMBEDDING_DIMENSION (default 1024, capped at the endpoint size). UKIT_EMBEDDING_REVISION: bump to force a new vector generation when the provider changes the model behind the same alias.",
  UKIT_DECISION_BASE_URL: '',
  UKIT_DECISION_API_KEY: '',
  UKIT_DECISION_SCHEME: 'auth-token',
  UKIT_EMBEDDING_MODEL: 'unic-embedding',
  UKIT_EMBEDDING_DIMENSION: 1024,
  UKIT_EMBEDDING_REVISION: '',
};

// Misspellings accepted on read and migrated to the canonical key.
const LEGACY_KEYS = { UKIT_ENBEDDING_MODEL: 'UKIT_EMBEDDING_MODEL', UKIT_ENBEDDING_DIMENSION: 'UKIT_EMBEDDING_DIMENSION' };

// Install/update: make sure ~/.ukit/storage/gatewayDecision.json carries every template key.
// Existing values are kept; only missing keys get their default. Never throws.
export async function ensureGatewayDecisionFile({ homeDir = os.homedir(), beforeWrite = null } = {}) {
  // The fill is an idempotent merge: when another writer changed the file between our read and
  // the locked compare, re-read and merge once more (bounded; never a loop).
  const first = await ensureOnce(homeDir, beforeWrite);
  if (first.reason !== 'changed-concurrently') return first;
  return ensureOnce(homeDir, null);
}

async function ensureOnce(homeDir, beforeWrite) {
  const filePath = path.join(homeDir, GATEWAY_FILE);
  try {
    let raw = null;
    try { raw = await fs.readFile(filePath, 'utf8'); } catch (err) {
      if (err?.code !== 'ENOENT') return { changed: false, reason: 'unreadable' };
    }
    let json = {};
    if (raw !== null) {
      try { json = parseHostJson(raw); } catch { return { changed: false, reason: 'unreadable' }; }
      if (!json || typeof json !== 'object' || Array.isArray(json)) return { changed: false, reason: 'unreadable' };
    }
    const out = { ...json };
    migrateLegacy(out);
    const added = [];
    for (const [k, v] of Object.entries(TEMPLATE_BLOCK)) {
      if (!(k in out) || (v !== '' && k.startsWith('UKIT_EMBEDDING_') && out[k] === '')) { out[k] = v; added.push(k); }
    }
    const ordered = {};
    for (const k of Object.keys(TEMPLATE_BLOCK)) ordered[k] = out[k];
    for (const k of Object.keys(out)) if (!(k in ordered)) ordered[k] = out[k];
    const next = hostJsonText(raw, ordered);
    if (next === raw) {
      // The file holds the decision API key. The user-layer seed copies it with the default mode
      // (0644), and earlier writers kept that mode: make it owner-only even when no key is missing.
      if (raw !== null) await ownerOnly(filePath);
      return { changed: false, added };
    }
    // Concurrent writer guard: skip this fill rather than overwrite a parallel edit.
    const res = await guardedWrite(filePath, raw, ordered, { beforeWrite });
    if (res !== 'written') return { changed: false, reason: res };
    return { changed: true, added };
  } catch (error) {
    return { changed: false, reason: error?.message ?? String(error) };
  }
}

const VALID_SCHEMES = new Set(['auth-token', 'api-key']);
const HELP_FLAGS = new Set(['--help', '-h', 'help']);

function printUsage(stream = console.log) {
  stream('Usage: ukit decision --status');
  stream('       ukit decision --base-url <url> --key <key> [--scheme auth-token|api-key]');
  stream('       ukit decision --key <key>');
  stream('       ukit decision --set-unic | --clear');
  stream('');
  stream('Configure the decision-lane gateway (unic-decision plane), stored in');
  stream(`~/${GATEWAY_FILE.replaceAll(path.sep, '/')}. The decision`);
  stream('lane is independent of the engine LLM endpoint (ANTHROPIC_BASE_URL etc.) —');
  stream('point it at UNIC even when Claude/Codex/omp run on another provider.');
}

function parseArgs(argv) {
  const out = { setUnic: false, clear: false, status: false };
  // Value-taking flags must not swallow the NEXT flag: `--key --status` used
  // to write the literal string '--status' into gatewayDecision.json.
  const takeValue = (i, flag) => {
    const value = argv[i + 1];
    if (!value?.trim() || value.startsWith('-')) {
      return { error: `${flag} requires a value` };
    }
    return { value };
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base-url' || a === '--key' || a === '--scheme') {
      const taken = takeValue(i, a);
      if (taken.error) return { error: taken.error };
      if (a === '--base-url') out.baseUrl = taken.value;
      else if (a === '--key') out.key = taken.value;
      else out.scheme = taken.value;
      i += 1;
    }
    else if (a === '--set-unic') out.setUnic = true;
    else if (a === '--clear') out.clear = true;
    else if (a === '--status') out.status = true;
    else return { error: `unknown flag: ${a}` };
  }
  return out;
}

async function readGatewayFile(filePath) {
  try {
    return parseHostJson(await fs.readFile(filePath, 'utf8'));
  } catch {
    return {};
  }
}

// gatewayDecision.json carries UKIT_DECISION_API_KEY: never group/world readable. A linked file
// (dotfiles folder) is tightened at its target. Best-effort (Windows ignores POSIX bits).
const OWNER_ONLY = (mode) => mode & 0o700;
async function ownerOnly(filePath) {
  try {
    const target = await fs.realpath(filePath);
    const mode = (await fs.stat(target)).mode & 0o777;
    if (mode & 0o077) await fs.chmod(target, OWNER_ONLY(mode));
  } catch { /* advisory */ }
}

// fsynced tmp file (never left behind on failure). mode: the existing file's owner bits, else 0600.
async function writeTmp(filePath, json, mode = 0o600, original = '') {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  try {
    const fh = await fs.open(tmp, 'wx', mode);
    try { await fh.writeFile(hostJsonText(original, json)); await fh.chmod(mode); await fh.sync(); } finally { await fh.close(); }
    return tmp;
  } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}

async function writeGatewayFile(filePath, json, mode, original) {
  // A linked file (a dotfiles folder) stays a link: the file it leads to is replaced.
  const target = await fs.realpath(filePath).catch(() => filePath);
  const tmp = await writeTmp(target, json, mode, original);
  try { await fs.rename(tmp, target); } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}

// Create-only write: never replaces a file that appeared after we saw ENOENT. Returns false on EEXIST.
async function createGatewayFile(filePath, json) {
  const tmp = await writeTmp(filePath, json);
  try { await fs.link(tmp, filePath); return true; } catch (e) { if (e?.code === 'EEXIST') return false; throw e; } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
}

// Shared writer lock for gatewayDecision.json. A live holder is waited for (bounded); a dead pid
// or a lock older than LOCK_STALE_MS is taken over by an atomic rename. Returns a release fn or
// null (busy -> caller reports 'locked', nothing written).
const LOCK_STALE_MS = 30_000;
const pidAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export async function acquireGatewayLock(filePath, { waitMs = 2000, pollMs = 25 } = {}) {
  const lockPath = `${filePath}.lock`;
  const token = `${process.pid}-${Math.random().toString(16).slice(2)}`;
  const body = JSON.stringify({ pid: process.pid, token, at: Date.now() });
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fh = await fs.open(lockPath, 'wx', 0o600);
      try { await fh.writeFile(body); } finally { await fh.close(); }
      break;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
    }
    let held = null; let age = 0;
    try { held = JSON.parse(await fs.readFile(lockPath, 'utf8')); } catch { /* empty = mid-create */ }
    try { age = Date.now() - (await fs.stat(lockPath)).mtimeMs; } catch { continue; } // vanished: retry now
    // A live holder is never taken over, however old its lock (a writer that lost its lock could
    // otherwise still rename over a newer commit); age alone counts only for an unreadable lock.
    if (held ? !pidAlive(held.pid) : age > LOCK_STALE_MS) {
      // Takeover: move the stale lock aside (only one taker wins the rename), then retry create.
      const grave = `${lockPath}.stale-${token}`;
      try { await fs.rename(lockPath, grave); await fs.rm(grave, { force: true }); } catch { /* another taker won */ }
      continue;
    }
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return async () => {
    try { if (JSON.parse(await fs.readFile(lockPath, 'utf8')).token === token) await fs.rm(lockPath, { force: true }); } catch { /* gone */ }
  };
}

// Migrates misspelled keys in place (see LEGACY_KEYS).
function migrateLegacy(out) {
  for (const [legacy, canonical] of Object.entries(LEGACY_KEYS)) {
    if (legacy in out) {
      const canon = out[canonical];
      if (!(canonical in out) || canon === '' || canon == null) { out[canonical] = out[legacy]; delete out[legacy]; }
      else if (String(canon) === String(out[legacy]) || out[legacy] === '' || out[legacy] == null) delete out[legacy];
      // both non-empty and different: keep canonical, leave legacy in place
    }
  }
}

// Guarded write: `raw` is what the caller read (null = ENOENT). Under the shared lock the file is
// re-read and compared; any change since the caller's read -> nothing written. `beforeWrite` is an
// injected test barrier (runs after the lock is taken, before the re-read).
async function guardedWrite(filePath, raw, out, { beforeWrite = null, lockWaitMs } = {}) {
  const release = await acquireGatewayLock(filePath, lockWaitMs === undefined ? {} : { waitMs: lockWaitMs });
  if (!release) return 'locked';
  try {
    await beforeWrite?.(filePath);
    if (raw === null) return (await createGatewayFile(filePath, out)) ? 'written' : 'changed-concurrently';
    let current = null;
    let mode = 0o600;
    try { current = await fs.readFile(filePath, 'utf8'); mode = OWNER_ONLY((await fs.stat(filePath)).mode & 0o777); } catch (err) {
      return err?.code === 'ENOENT' ? 'changed-concurrently' : 'unreadable';
    }
    if (current !== raw) return 'changed-concurrently';
    await writeGatewayFile(filePath, out, mode, raw);
    return 'written';
  } finally {
    await release();
  }
}

function redact(value) {
  if (!value) return null;
  return value.length <= 8 ? '***' : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

const nonEmpty = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '');

// Where an embedding field comes from: env name(s) > gatewayDecision.json (incl.
// the UKIT_ENBEDDING_* misspelling) > default. Sources only — never values of secrets.
// `valid` mirrors the runtime parse: a value the runtime ignores (e.g. dimension 'abc') is reported
// as 'default (invalid <source> value ignored)', never as its source.
function fieldSource(env, file, envNames, fileKey, valid = () => true) {
  const fromEnv = envNames.find((n) => nonEmpty(env[n]));
  const fileVal = nonEmpty(file?.[fileKey]) ? file[fileKey] : file?.[fileKey.replace('EMBEDDING', 'ENBEDDING')];
  // The runtime takes the first non-empty value (env, then file) and parses only that one.
  if (fromEnv) return valid(env[fromEnv]) ? 'env' : 'default (invalid env value ignored)';
  if (nonEmpty(fileVal)) return valid(fileVal) ? 'gatewayDecision.json' : 'default (invalid gatewayDecision.json value ignored)';
  return 'default';
}
const validDimension = (v) => { const n = Number.parseInt(String(v), 10); return Number.isInteger(n) && n > 0; };

function embeddingStatus(homeDir, file) {
  const env = { ...process.env, HOME: homeDir, USERPROFILE: homeDir };
  const state = embedConfigState(env);
  const cfg = state.cfg;
  return {
    // Lane off: model/dimension are still resolved for display through an env-URL probe config
    // (no key, never used for a request).
    model: cfg?.model ?? embedConfig({ ...env, UKIT_INDEX_EMBED_URL: 'http://status.invalid' })?.model ?? null,
    modelSource: fieldSource(env, file, ['UKIT_INDEX_EMBED_MODEL', 'UKIT_EMBEDDING_MODEL'], 'UKIT_EMBEDDING_MODEL'),
    dimension: cfg?.dims ?? embedConfig({ ...env, UKIT_INDEX_EMBED_URL: 'http://status.invalid' })?.dims ?? null,
    dimensionSource: fieldSource(env, file, ['UKIT_EMBEDDING_DIMENSION'], 'UKIT_EMBEDDING_DIMENSION', validDimension),
    endpointSource: cfg ? (cfg.source === 'env' ? 'env URL' : 'decision-gateway') : (state.state === 'unpaired' ? `unpaired: ${state.reason}` : 'off'),
    ...(state.state === 'unpaired' ? { unpaired: state.reason } : {}),
    keyConfigured: Boolean(cfg?.key),
  };
}

async function printStatus(projectRoot, homeDir = os.homedir()) {
  const base = resolveDecisionBaseUrl({ homeDir });
  const key = await resolveDecisionApiKey({ projectRoot, homeDir });
  console.log(JSON.stringify({
    baseUrl: base.baseUrl,
    baseUrlSource: base.source,
    apiKey: redact(key.value),
    apiKeySource: key.source,
    scheme: key.scheme,
    overrideFile: path.join(homeDir, GATEWAY_FILE),
    embedding: embeddingStatus(homeDir, await readGatewayFile(path.join(homeDir, GATEWAY_FILE))),
    embeddingRepo: embedRepoStatus(projectRoot, { ...process.env, HOME: homeDir, USERPROFILE: homeDir }),
  }, null, 2));
}

export async function runDecision({ projectRoot, argv, homeDir = os.homedir(), beforeWrite = null }) {
  if (argv.some((a) => HELP_FLAGS.has(a))) {
    printUsage();
    return;
  }
  const args = parseArgs(argv);
  if (args.error) {
    console.error(args.error);
    printUsage(console.error);
    process.exitCode = 1;
    return;
  }
  if (args.scheme && !VALID_SCHEMES.has(args.scheme)) {
    console.error(`--scheme must be one of: ${[...VALID_SCHEMES].join(', ')}`);
    process.exitCode = 1;
    return;
  }

  if (args.baseUrl && !/^https?:\/\/[^/]/i.test(args.baseUrl)) {
    console.error(`--base-url must be an http:// or https:// URL, got: ${args.baseUrl}`);
    process.exitCode = 1;
    return;
  }

  const filePath = path.join(homeDir, GATEWAY_FILE);

  if (args.status || (!args.baseUrl && !args.key && !args.scheme && !args.setUnic && !args.clear)) {
    await printStatus(projectRoot, homeDir);
    return;
  }

  let raw = null;
  let json = {};
  try { raw = await fs.readFile(filePath, 'utf8'); } catch (error) {
    // missing/unreadable: treated as empty
    if (error?.code === 'ENOENT' && await fs.lstat(filePath).then((st) => st.isSymbolicLink(), () => false)) {
      console.error(`gatewayDecision.json is a link that leads nowhere. Nothing was written. Restore the file it points to or remove the link ${filePath}, then rerun the command.`);
      process.exitCode = 1;
      return;
    }
  }
  // A file that is not a JSON object still holds the owner's URL and keys: it is never replaced by a fresh one.
  if (raw?.replace(/^\uFEFF/, '').trim()) {
    let why = 'it is not a JSON object';
    try { json = parseHostJson(raw); } catch { json = null; why = 'it is not valid JSON'; }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      console.error(`gatewayDecision.json cannot be used: ${why}. Nothing was written. Fix ${filePath}, or move it away to start over, then rerun the command.`);
      process.exitCode = 1;
      return;
    }
  }
  migrateLegacy(json);
  const save = async (out) => {
    const res = await guardedWrite(filePath, raw, out, { beforeWrite });
    if (res === 'written') return true;
    const why = { 'changed-concurrently': 'changed while updating; nothing written, rerun the command', locked: 'is being updated by another ukit process; nothing written, rerun the command' }[res] ?? 'could not be read';
    console.error(`gatewayDecision.json ${why}`);
    process.exitCode = 1;
    return false;
  };

  if (args.clear || args.setUnic) {
    // Reset to the full template block — the file always keeps its complete
    // key set so the user only has to fill in values.
    const out = { ...TEMPLATE_BLOCK };
    for (const k of ['UKIT_EMBEDDING_MODEL', 'UKIT_EMBEDDING_DIMENSION', 'UKIT_EMBEDDING_REVISION']) if (json[k] !== undefined && json[k] !== '') out[k] = json[k];
    if (args.setUnic) out.UKIT_DECISION_BASE_URL = UNIC_DEFAULT;
    for (const key of Object.keys(json)) if (!(key in out)) out[key] = json[key];
    if (await save(out)) await printStatus(projectRoot, homeDir);
    return;
  }

  if (!args.baseUrl && !args.key && !args.scheme) {
    console.error('nothing to set — pass --base-url, --key and/or --scheme');
    process.exitCode = 1;
    return;
  }
  const out = { ...TEMPLATE_BLOCK, ...json };
  if (args.baseUrl) out.UKIT_DECISION_BASE_URL = args.baseUrl;
  if (args.key) out.UKIT_DECISION_API_KEY = args.key;
  if (args.scheme) out.UKIT_DECISION_SCHEME = args.scheme;

  if (await save(out)) await printStatus(projectRoot, homeDir);
}
