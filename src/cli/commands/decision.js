// `ukit decision` — decision-lane gateway setup (S6 follow-up 2026-09-26).
//
// The decision lane resolves its own endpoint/key independently of the
// engine's LLM gateway: ~/.ukit/storage/gatewayDecision.json →
// ~/.ukit/storage/config.json "decisionGateway" → UKIT_DECISION_* env →
// default https://openai.unicjsc.com + shared UNIC token fallback. This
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

const GATEWAY_FILE = path.join('.ukit', 'storage', 'gatewayDecision.json');
const UNIC_DEFAULT = 'https://openai.unicjsc.com';
// Template defaults — written on --clear/--set-unic so the file always keeps
// its full key set (empty = default endpoint + shared UNIC token). Field
// names mirror the env vars exactly.
const TEMPLATE_BLOCK = {
  _help: "unic-decision lane endpoint. Empty UKIT_DECISION_BASE_URL = default https://openai.unicjsc.com + shared UNIC token. UKIT_DECISION_SCHEME: 'auth-token' (Bearer) or 'api-key' (x-api-key).",
  UKIT_DECISION_BASE_URL: '',
  UKIT_DECISION_API_KEY: '',
  UKIT_DECISION_SCHEME: 'auth-token',
};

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

function redact(value) {
  if (!value) return null;
  return value.length <= 8 ? '***' : `${value.slice(0, 4)}…${value.slice(-4)}`;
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

  const json = await readGatewayFile(filePath);

  if (args.clear || args.setUnic) {
    // Reset to the full template block — the file always keeps its complete
    // key set so the user only has to fill in values.
    const out = { ...TEMPLATE_BLOCK };
    if (args.setUnic) out.UKIT_DECISION_BASE_URL = UNIC_DEFAULT;
    for (const key of Object.keys(json)) if (!(key in out)) out[key] = json[key];
    await writeGatewayFile(filePath, out);
    await printStatus(projectRoot, homeDir);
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

  await writeGatewayFile(filePath, out);
  await printStatus(projectRoot, homeDir);
}
