#!/usr/bin/env node
/**
 * unic-gateway.mjs (TASK-003)
 *
 * Detects whether any locally configured AI tool (Claude Code, Codex, or Kilo Code) is pointed at
 * the UNIC gateway — i.e. its base URL contains "unicjsc.com". Per the user's rule, a hit in ANY
 * tool activates UNIC routing (`unicMode: true`), so the vision lane can pin `unic-vision` when it
 * is available in the Codex model catalog, and fall back safely when it is not.
 *
 * Self-contained: reads only env vars and local files. Does NOT read `.ukit/storage/config.json`,
 * so it has no dependency on TASK-001 and stays usable in Wave 1.
 *
 * Probe order (first hit sets `source`; every hit is recorded in `sources`):
 *   1. process.env.ANTHROPIC_BASE_URL           -> 'env'
 *   2. process.env.OPENAI_BASE_URL              -> 'env'
 *   3. project .claude/settings.json -> env     -> 'claude-settings'
 *   4. ~/.claude/settings.json -> env            -> 'claude-settings'
 *   5. project .codex/config.toml                -> 'codex'
 *   6. ~/.codex/config.toml                       -> 'codex'
 *   7. ~/.kilocode/secrets.json (presence only)   -> 'kilo'
 *
 * SECURITY (non-negotiable): `~/.kilocode/secrets.json` is a real secrets file. This module only
 * ever tests it for substring presence of "unicjsc.com", then lets the buffer fall out of scope.
 * It never logs, returns, echoes, or otherwise embeds that file's contents anywhere — including in
 * error messages. Nothing derived from that file may appear in this module's output beyond the
 * literal source label "kilo".
 *
 * TOML (deliberate trade-off): no TOML parser dependency is added — repo `dependencies` is
 * `{"yaml":"^2.8.2"}` only, and adding a parser for one `base_url` line fails Simplicity First.
 * Codex config.toml is scanned with a narrow anchored regex that looks for a `base_url = "..."`
 * assignment containing "unicjsc.com" on a single line. It does not attempt real TOML parsing, so
 * exotic quoting/escaping (multi-line strings, unusual escapes) will not match. That degrades to
 * "no hit" (`unicMode: false`), which fails safe rather than throwing or false-negatively passing.
 *
 * Contract: this module must NEVER throw and must NEVER exit non-zero, in any case (missing files,
 * malformed JSON/TOML, unreadable paths, etc. all degrade to a clean "no hit").
 *
 * Test overrides: pass { rootDir, homeDir } directly to detectUnicGateway(), or set the env vars
 * UKIT_TEST_ROOT / UKIT_TEST_HOME (used only when explicit options are not supplied) so tests never
 * depend on the developer's real dotfiles.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UNIC_TOKEN = 'unicjsc.com';
const VISION_MODEL_ALIAS = 'unic-vision';

// Narrow, anchored: a `base_url` key assignment whose quoted value contains the UNIC token.
// See file header "TOML" note for why this is a regex and not a real parser.
const CODEX_BASE_URL_UNIC_RE = /\bbase_url\s*=\s*(["'])(?:(?!\1)[^\r\n])*unicjsc\.com(?:(?!\1)[^\r\n])*\1/i;

function safeReadFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function safeReadJson(filePath) {
  const raw = safeReadFile(filePath);
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function resolveHomeDir(overrideHome) {
  if (overrideHome) return overrideHome;
  if (process.env.UKIT_TEST_HOME) return process.env.UKIT_TEST_HOME;
  return os.homedir();
}

function resolveRootDir(overrideRoot) {
  if (overrideRoot) return overrideRoot;
  if (process.env.UKIT_TEST_ROOT) return process.env.UKIT_TEST_ROOT;
  return process.cwd();
}

function probeEnvVar(name) {
  const value = process.env[name];
  return typeof value === 'string' && value.includes(UNIC_TOKEN);
}

function probeClaudeSettings(filePath) {
  const json = safeReadJson(filePath);
  const envBlock = json && typeof json === 'object' ? json.env : null;
  if (!envBlock || typeof envBlock !== 'object') return false;
  return Object.values(envBlock).some(
    (value) => typeof value === 'string' && value.includes(UNIC_TOKEN),
  );
}

function probeCodexConfig(filePath) {
  const raw = safeReadFile(filePath);
  if (raw == null) return false;
  return CODEX_BASE_URL_UNIC_RE.test(raw);
}

/**
 * Presence-only check against a secrets file. Reads the file once, tests for the substring, and
 * returns a boolean. The raw content is never retained, logged, or returned — it falls out of
 * scope as soon as this function returns. A read failure (missing file, permission error, etc.)
 * is swallowed and treated as "no hit"; the error itself is never surfaced (it could, in theory,
 * embed a path — this function does not let it propagate at all).
 */
function probeKiloSecretsPresence(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw.includes(UNIC_TOKEN);
  } catch {
    return false;
  }
}

/**
 * Checks whether the Codex model catalog exists and, if so, whether it lists `unic-vision`.
 * A missing/unreadable/malformed catalog is never an error — it degrades to "unknown" and the
 * caller treats that as aliasAvailable: false with an explanatory advisory.
 */
function checkCodexVisionAlias(catalogPath) {
  const json = safeReadJson(catalogPath);
  if (json == null) {
    return { checked: false, aliasAvailable: false };
  }
  const models = Array.isArray(json?.models)
    ? json.models
    : Array.isArray(json)
      ? json
      : [];
  const aliasAvailable = models.some((entry) => {
    const slug = entry && typeof entry === 'object' ? entry.slug ?? entry.id ?? entry.name : null;
    return slug === VISION_MODEL_ALIAS;
  });
  return { checked: true, aliasAvailable };
}

/**
 * Runs all seven probes in the documented order and returns the output contract object. Never
 * throws — any unexpected error in an individual probe is contained so the overall result still
 * reflects whatever was determined so far.
 *
 * @param {{ rootDir?: string, homeDir?: string }} [options]
 */
export function detectUnicGateway(options = {}) {
  const homeDir = resolveHomeDir(options.homeDir);
  const rootDir = resolveRootDir(options.rootDir);

  const sources = [];
  const recordHit = (hit, label) => {
    if (hit && !sources.includes(label)) sources.push(label);
  };

  const probes = [
    () => recordHit(probeEnvVar('ANTHROPIC_BASE_URL'), 'env'),
    () => recordHit(probeEnvVar('OPENAI_BASE_URL'), 'env'),
    () => recordHit(probeClaudeSettings(path.join(rootDir, '.claude', 'settings.json')), 'claude-settings'),
    () => recordHit(probeClaudeSettings(path.join(homeDir, '.claude', 'settings.json')), 'claude-settings'),
    () => recordHit(probeCodexConfig(path.join(rootDir, '.codex', 'config.toml')), 'codex'),
    () => recordHit(probeCodexConfig(path.join(homeDir, '.codex', 'config.toml')), 'codex'),
    () => recordHit(probeKiloSecretsPresence(path.join(homeDir, '.kilocode', 'secrets.json')), 'kilo'),
  ];
  for (const probe of probes) {
    try {
      probe();
    } catch {
      // A single probe failing must never abort detection or throw; skip and continue.
    }
  }

  const unicMode = sources.length > 0;
  const source = sources[0] ?? null;

  let catalogInfo = { checked: false, aliasAvailable: false };
  try {
    catalogInfo = checkCodexVisionAlias(path.join(homeDir, '.codex', 'model-catalog.json'));
  } catch {
    catalogInfo = { checked: false, aliasAvailable: false };
  }

  const result = {
    unicMode,
    source,
    sources,
    visionModel: VISION_MODEL_ALIAS,
    aliasAvailable: catalogInfo.aliasAvailable,
  };

  const advisoryParts = [];
  if (!unicMode) {
    advisoryParts.push(
      'No tool on this machine is pointed at the UNIC gateway (unicjsc.com); UNIC routing stays disabled.',
    );
  }
  if (catalogInfo.checked && !catalogInfo.aliasAvailable) {
    advisoryParts.push(`${VISION_MODEL_ALIAS} not listed in the Codex model catalog; vision requests may fall back.`);
  }
  if (advisoryParts.length > 0) {
    result.advisory = advisoryParts.join(' ');
  }

  return result;
}

function formatHuman(result) {
  const lines = [
    `unicMode: ${result.unicMode}`,
    `source: ${result.source ?? '-'}`,
    `sources: ${result.sources.length > 0 ? result.sources.join(', ') : '-'}`,
    `visionModel: ${result.visionModel}`,
    `aliasAvailable: ${result.aliasAvailable}`,
  ];
  if (result.advisory) lines.push(`advisory: ${result.advisory}`);
  return lines.join('\n');
}

function safeFallbackResult() {
  return {
    unicMode: false,
    source: null,
    sources: [],
    visionModel: VISION_MODEL_ALIAS,
    aliasAvailable: false,
    advisory: 'unic-gateway detection failed unexpectedly; defaulting to unicMode: false.',
  };
}

function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');

  let result;
  try {
    result = detectUnicGateway();
  } catch {
    result = safeFallbackResult();
  }

  try {
    if (jsonMode) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      process.stdout.write(`${formatHuman(result)}\n`);
    }
  } catch {
    // Even output formatting must never throw the process into a non-zero exit.
  }

  process.exitCode = 0;
}

const isMainModule = (() => {
  try {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1] ?? '');
  } catch {
    return false;
  }
})();

if (isMainModule) {
  try {
    main();
  } catch {
    process.exitCode = 0;
  }
}
