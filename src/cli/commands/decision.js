// `ukit decision` — decision-lane gateway setup (S6 follow-up 2026-09-26).
//
// The decision lane resolves its own endpoint/key independently of the
// engine's LLM gateway. Precedence (highest first): env UKIT_DECISION_* >
// ~/.ukit/storage/gatewayDecision.json > ~/.ukit/storage/config.json
// "decisionGateway" > default base https://openai.unicjsc.com. The key falls
// back to the shared UNIC token for the decision lane; the embedding lane
// requires an explicit UKIT_DECISION_API_KEY. This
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
// Writes are atomic-ish (tmp + rename); unknown keys are preserved verbatim.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveDecisionBaseUrl, resolveDecisionApiKey } from '../../core/gatewayProbe.js';
import { embedConfig, embedConfigState, embedRepoStatus } from '../../index/semanticLane.js';

const GATEWAY_FILE = path.join('.ukit', 'storage', 'gatewayDecision.json');
const UNIC_DEFAULT = 'https://openai.unicjsc.com';
// Template defaults — written on --clear/--set-unic so the file always keeps
// its full key set (empty = default endpoint + shared UNIC token). Field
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
export async function ensureGatewayDecisionFile({ homeDir = os.homedir() } = {}) {
  const filePath = path.join(homeDir, GATEWAY_FILE);
  try {
    let raw = null;
    try { raw = await fs.readFile(filePath, 'utf8'); } catch (err) {
      if (err?.code !== 'ENOENT') return { changed: false, reason: 'unreadable' };
    }
    let json = {};
    if (raw !== null) {
      try { json = JSON.parse(raw); } catch { return { changed: false, reason: 'unreadable' }; }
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
    const next = JSON.stringify(ordered, null, 2) + '\n';
    if (next === raw) return { changed: false, added };
    // Concurrent writer guard: skip this fill rather than overwrite a parallel edit.
    const res = await guardedWrite(filePath, raw, ordered);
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
    if (value === undefined || value.startsWith('-')) {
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
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return {};
  }
}

async function writeGatewayFile(filePath, json) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  await fs.writeFile(tmp, JSON.stringify(json, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(tmp, filePath);
}

// Create-only write: never replaces a file that appeared after we saw ENOENT. Returns false on EEXIST.
async function createGatewayFile(filePath, json) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  await fs.writeFile(tmp, JSON.stringify(json, null, 2) + '\n', { mode: 0o600 });
  try { await fs.link(tmp, filePath); return true; } catch (e) { if (e?.code === 'EEXIST') return false; throw e; } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
}

// Test seam: runs between the read and the guarded write.
export const gatewayHooks = { beforeWrite: null };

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

// Guarded write: `raw` is what the caller read (null = ENOENT). Skips when the file changed since.
async function guardedWrite(filePath, raw, out) {
  await gatewayHooks.beforeWrite?.(filePath);
  if (raw === null) return (await createGatewayFile(filePath, out)) ? 'written' : 'changed-concurrently';
  let current = null;
  try { current = await fs.readFile(filePath, 'utf8'); } catch (err) {
    return err?.code === 'ENOENT' ? 'changed-concurrently' : 'unreadable';
  }
  if (current !== raw) return 'changed-concurrently';
  await writeGatewayFile(filePath, out);
  return 'written';
}

function redact(value) {
  if (!value) return null;
  return value.length <= 8 ? '***' : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

const nonEmpty = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '');

// Where an embedding field comes from: env name(s) > gatewayDecision.json (incl.
// the UKIT_ENBEDDING_* misspelling) > default. Sources only — never values of secrets.
function fieldSource(env, file, envNames, fileKey) {
  if (envNames.some((n) => nonEmpty(env[n]))) return 'env';
  if (nonEmpty(file?.[fileKey]) || nonEmpty(file?.[fileKey.replace('EMBEDDING', 'ENBEDDING')])) return 'gatewayDecision.json';
  return 'default';
}

function embeddingStatus(homeDir, file) {
  const env = { ...process.env, HOME: homeDir, USERPROFILE: homeDir };
  const state = embedConfigState(env);
  const cfg = state.cfg;
  return {
    model: cfg?.model ?? embedConfig({ ...env, UKIT_INDEX_EMBED_URL: '' , UKIT_DECISION_API_KEY: 'x' })?.model ?? null,
    modelSource: fieldSource(env, file, ['UKIT_INDEX_EMBED_MODEL', 'UKIT_EMBEDDING_MODEL'], 'UKIT_EMBEDDING_MODEL'),
    dimension: cfg?.dims ?? embedConfig({ ...env, UKIT_INDEX_EMBED_URL: '', UKIT_DECISION_API_KEY: 'x' })?.dims ?? null,
    dimensionSource: fieldSource(env, file, ['UKIT_EMBEDDING_DIMENSION'], 'UKIT_EMBEDDING_DIMENSION'),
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

export async function runDecision({ projectRoot, argv, homeDir = os.homedir() }) {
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

  const filePath = path.join(homeDir, GATEWAY_FILE);

  if (args.status || (!args.baseUrl && !args.key && !args.setUnic && !args.clear)) {
    await printStatus(projectRoot, homeDir);
    return;
  }

  let raw = null;
  let json = {};
  try { raw = await fs.readFile(filePath, 'utf8'); } catch { /* missing/unreadable: treated as empty */ }
  if (raw !== null) {
    try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed; } catch { /* corrupt: replaced as before */ }
  }
  migrateLegacy(json);
  const save = async (out) => {
    const res = await guardedWrite(filePath, raw, out);
    if (res === 'written') return true;
    console.error(`gatewayDecision.json ${res === 'changed-concurrently' ? 'changed while updating; nothing written, rerun the command' : 'could not be read'}`);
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
