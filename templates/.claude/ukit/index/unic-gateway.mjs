#!/usr/bin/env node
/**
 * unic-gateway.mjs (TASK-003, narrowed by TASK-007)
 *
 * Detects whether THIS Claude Code session's own outbound endpoint is pointed at the UNIC gateway
 * — i.e. `ANTHROPIC_BASE_URL` contains "unicjsc.com" — so the vision lane can pin `unic-vision`
 * when it is available in the Codex model catalog, and fall back safely when it is not.
 *
 * Self-contained: reads only env vars and local files. Does NOT read `.ukit/storage/config.json`,
 * so it has no dependency on TASK-001 and stays usable in Wave 1.
 *
 * Probe order (first hit sets `source`; every hit is recorded in `sources`):
 *   1. process.env.ANTHROPIC_BASE_URL                        -> 'env'
 *   2. project .claude/settings.json -> env.ANTHROPIC_BASE_URL -> 'claude-settings'
 *   3. ~/.claude/settings.json -> env.ANTHROPIC_BASE_URL       -> 'claude-settings'
 *   4. process.env.OMP_BASE_URL (TASK-004, name unverified)   -> 'omp-env'
 *   5. project .omp/config.yml -> baseUrl (TASK-004, key unverified) -> 'omp-config'
 *
 * Every probe here (including the two omp probes) is scoped to what changes the CALLING
 * runtime's OWN outbound endpoint — same rule that already governs probes 1-3. Cross-tool
 * configs are NOT probed. This module is only ever invoked from Claude Code / omp hooks
 * (vision-router.sh, vision-gate.sh, route-task.mjs, and the omp bridge) to gate what THIS
 * session does — a Codex `config.toml` `base_url`, a Kilo `secrets.json` endpoint, or an
 * `OPENAI_BASE_URL` env var describe a completely different tool's outbound endpoint and say
 * nothing about where Claude Code or omp itself is sending requests. Treating them as evidence
 * produced permanent false positives (any machine with Codex/Kilo pointed at the UNIC gateway
 * would report `unicMode: true` for every plain Claude Code session, deadlocking Edit/Write on
 * any image-mentioning turn).
 *
 * Fail-safe direction (do not re-flip this): `unicMode` keeps BINARY semantics on every runtime
 * — `unicMode = sources.length > 0`, default `false`. Inconclusive detection never resolves to
 * `true`. The "assume UNIC when ambiguous" fail-safe some tools want belongs ONLY to the static
 * `modelRoles` values TASK-003 writes unconditionally into `templates/.omp/config.yml`
 * (`@vision: unic-vision`, no probe involved) — never to this module's boolean, because this
 * module is shared by every runtime and flipping its default would make Codex/Kilo/OPENAI_BASE_URL
 * sessions with zero omp/Claude signal start false-positively reporting UNIC mode.
 *
 * Contract: this module must NEVER throw and must NEVER exit non-zero, in any case (missing files,
 * malformed JSON, unreadable paths, etc. all degrade to a clean "no hit").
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

// TODO(verify): omp's own base-URL env var name is a guess -- omp is not installed on this
// machine and no source/schema is vendored, so this has never been confirmed against a real
// omp runtime. Resolve via TASK-008's manual smoke test before treating this as confirmed.
const OMP_BASE_URL_ENV_VAR = 'OMP_BASE_URL';

// TODO(verify): the `.omp/config.yml` key path (`baseUrl`, top-level) is a guess for the same
// reason as OMP_BASE_URL_ENV_VAR above. Deliberately matched with a narrow anchored regex
// instead of importing the `yaml` package at runtime -- this file is installed into end-user
// projects via `ukit install` and must not risk depending on `yaml` being resolvable from a
// target project's own node_modules tree for a single-key check. This mirrors the codebase's
// own established precedent for the analogous Codex `config.toml` probe (see git history:
// CODEX_BASE_URL_UNIC_RE, pre-TASK-007), which rejected a TOML parser dependency for the same
// reason and documented the trade-off: a malformed/unexpected file just degrades to no hit,
// which fails safe rather than throwing.
const OMP_CONFIG_BASE_URL_UNIC_RE = /^\s*baseUrl\s*:\s*["']?[^"'\r\n#]*unicjsc\.com[^"'\r\n#]*["']?\s*(?:#.*)?$/m;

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

// Key-scoped: only the ANTHROPIC_BASE_URL entry of the env block decides Claude Code's own
// gateway state. A different key (e.g. OPENAI_BASE_URL) parked in the same env block describes
// some other tool's endpoint and must NOT trip this probe.
function probeClaudeSettings(filePath) {
  const json = safeReadJson(filePath);
  const envBlock = json && typeof json === 'object' ? json.env : null;
  if (!envBlock || typeof envBlock !== 'object') return false;
  const value = envBlock.ANTHROPIC_BASE_URL;
  return typeof value === 'string' && value.includes(UNIC_TOKEN);
}

// Narrow anchored regex probe (no YAML parsing) for the omp config file's `baseUrl` key. A
// missing file, unreadable path, or malformed YAML all degrade to "no hit" -- never throws.
function probeOmpConfig(filePath) {
  const raw = safeReadFile(filePath);
  if (raw == null) return false;
  return OMP_CONFIG_BASE_URL_UNIC_RE.test(raw);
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
 * Runs all three probes in the documented order and returns the output contract object. Never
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
    () => recordHit(probeClaudeSettings(path.join(rootDir, '.claude', 'settings.json')), 'claude-settings'),
    () => recordHit(probeClaudeSettings(path.join(homeDir, '.claude', 'settings.json')), 'claude-settings'),
    () => recordHit(probeEnvVar(OMP_BASE_URL_ENV_VAR), 'omp-env'),
    () => recordHit(probeOmpConfig(path.join(rootDir, '.omp', 'config.yml')), 'omp-config'),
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
