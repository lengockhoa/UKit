#!/usr/bin/env node
/**
 * unic-gateway.mjs (TASK-003, narrowed by TASK-007; alias-availability contract flipped 2026-09-11)
 *
 * Detects whether THIS Claude Code session's own outbound endpoint is pointed at the UNIC gateway
 * — i.e. the `ANTHROPIC_BASE_URL` hostname is `unicjsc.com` or a `*.unicjsc.com` subdomain — so the
 * vision lane can pin `unic-vision`.
 * The Codex model catalog can CONFIRM the alias (listing it) but its silence never denies it:
 * it is another tool's config and says nothing about what the gateway resolves server-side for
 * this session (live dispatch STATUS: OK on a machine whose catalog omits the alias, 2026-09-11).
 *
 * Self-contained: reads only env vars and local files. Does NOT read `.ukit/storage/config.json`,
 * so it has no dependency on TASK-001 and stays usable in Wave 1.
 *
 * Probe order (first hit sets `source`; every hit is recorded in `sources`):
 *   1. process.env.ANTHROPIC_BASE_URL                        -> 'env'
 *   2. project .claude/settings.json -> env.ANTHROPIC_BASE_URL -> 'claude-settings'
 *   3. ~/.claude/settings.json -> env.ANTHROPIC_BASE_URL       -> 'claude-settings'
 *
 * omp needs no probe of its own: verified against omp v17.4.2, it reads `ANTHROPIC_BASE_URL`
 * for the anthropic provider, so probe 1 covers an omp session for the same reason it covers a
 * Claude Code one. See the note above the probe list below for the two guessed omp probes this
 * replaced, and why they could never have fired.
 *
 * Every probe here is scoped to what changes the CALLING
 * runtime's OWN outbound endpoint — same rule that already governs probes 1-3. Cross-tool
 * configs are NOT probed. This module is only ever invoked from Claude Code / omp hooks
 * (vision-router.sh, route-task.mjs, and the omp bridge) to gate what THIS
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
 * `modelRoles` values TASK-003 writes unconditionally into `template_project/.omp/config.yml`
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

const UNIC_HOST = 'unicjsc.com';
const VISION_MODEL_ALIAS = 'unic-vision';

// RESOLVED 2026-08-22 against a real omp v17.4.2 install -- both omp-specific probes that
// shipped in 2.2.1 were guesses, and both were wrong:
//
//   * `OMP_BASE_URL` does not exist in omp. Its bundled provider resolver reads
//     `ANTHROPIC_BASE_URL` for the anthropic provider, falling back to
//     "https://api.anthropic.com" -- i.e. the exact variable probe 1 already reads.
//   * `.omp/config.yml` has no `baseUrl` key at any level. `omp config get baseUrl` answers
//     "Unknown setting", and omp's settings schema declares none.
//
// So omp needs no probe of its own: an omp session pointed at the UNIC gateway is detected by
// probe 1, on the same variable and for the same reason as a Claude Code session. That is what
// makes the rule stated in CLAUDE.md/AGENTS.md ("routing is decided ONLY by ANTHROPIC_BASE_URL")
// literally true on omp rather than an approximation of it. Both dead probes are removed rather
// than left in place returning a permanent false -- a probe that can never fire is worse than no
// probe, because it reads as coverage. Custom per-model `baseUrl` values do exist in omp, but
// they live in its models config, not in `.omp/config.yml`; if that ever needs probing it is a
// new probe against a verified path, not a revival of these.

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
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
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

// Host-exact match (W3-UG1): the token must be the URL's hostname — `unicjsc.com` itself or a
// subdomain like `anthropic.unicjsc.com`. A bare `includes()` substring check also matched spoofed
// superdomains (`unicjsc.com.evil.example`), path segments (`localhost:8080/unicjsc.com`), and
// userinfo (`unicjsc.com@evil.example`) — none of which route traffic to the gateway.
function urlPointsAtUnicGateway(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const hostname = (() => {
    try {
      return new URL(value).hostname;
    } catch {
      // Tolerate scheme-less hosts (`anthropic.unicjsc.com`); the retry with an https://
      // prefix still validates that the token sits in the hostname position.
      try {
        return new URL(`https://${value.trim()}`).hostname;
      } catch {
        return null;
      }
    }
  })();
  return hostname === UNIC_HOST || hostname?.endsWith(`.${UNIC_HOST}`) === true;
}

function probeEnvVar(name) {
  return urlPointsAtUnicGateway(process.env[name]);
}

// Key-scoped: only the ANTHROPIC_BASE_URL entry of the env block decides Claude Code's own
// gateway state. A different key (e.g. OPENAI_BASE_URL) parked in the same env block describes
// some other tool's endpoint and must NOT trip this probe.
function probeClaudeSettings(filePath) {
  const json = safeReadJson(filePath);
  const envBlock = json && typeof json === 'object' ? json.env : null;
  if (!envBlock || typeof envBlock !== 'object') return false;
  return urlPointsAtUnicGateway(envBlock.ANTHROPIC_BASE_URL);
}

// Narrow anchored regex probe (no YAML parsing) for the omp config file's `baseUrl` key. A
// missing file, unreadable path, or malformed YAML all degrade to "no hit" -- never throws.
/**
 * Checks what the Codex model catalog says about `unic-vision`.
 *
 * 2026-09-11 CONTRACT FLIP — the catalog may CONFIRM the alias but must never DENY it.
 * The catalog belongs to Codex, a different tool, and says nothing about what the UNIC
 * gateway resolves server-side for a Claude Code subagent dispatch. Live evidence from
 * 2026-09-11: on a machine whose ~/.codex/model-catalog.json omits the alias, dispatching
 * the alias through the real gateway returned STATUS: OK with real pixel data. The old
 * behaviour (missing / malformed / alias-absent catalog => aliasAvailable: false) made the
 * vision lane dead by default on every gateway machine — the exact "image reading always
 * errors" field report this flip closes. The analyst agent's own WRONG_MODEL self-check is
 * the in-band safety net: if the alias ever stops resolving, a dispatch fails loudly and
 * never guesses. `aliasAvailable: false` is therefore reserved for a future source of
 * POSITIVE unavailability evidence; no such source exists today.
 */
function checkCodexVisionAlias(catalogPath) {
  const json = safeReadJson(catalogPath);
  if (json == null) {
    return { checked: false, catalogListed: null, aliasAvailable: true };
  }
  const models = Array.isArray(json?.models)
    ? json.models
    : Array.isArray(json)
      ? json
      : [];
  const catalogListed = models.some((entry) => {
    const slug = entry && typeof entry === 'object' ? entry.slug ?? entry.id ?? entry.name : null;
    return slug === VISION_MODEL_ALIAS;
  });
  return { checked: true, catalogListed, aliasAvailable: true };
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

  // Silence ≠ denial (W3-UG2): checkCodexVisionAlias already maps a missing/malformed catalog to
  // "unverified → lane stays available". A probe that throws before answering is transport
  // silence too — it carries no positive unavailability evidence, so it must keep the same
  // aliasAvailable: true (not a false denial, which was the pre-W3-UG2 bug).
  let catalogInfo = { checked: false, catalogListed: null, aliasAvailable: true };
  try {
    catalogInfo = checkCodexVisionAlias(path.join(homeDir, '.codex', 'model-catalog.json'));
  } catch {
    catalogInfo = { checked: false, catalogListed: null, aliasAvailable: true };
  }

  const result = {
    unicMode,
    source,
    sources,
    visionModel: VISION_MODEL_ALIAS,
    aliasAvailable: catalogInfo.aliasAvailable,
    catalogListed: catalogInfo.catalogListed,
  };

  const advisoryParts = [];
  if (!unicMode) {
    advisoryParts.push(
      'No tool on this machine is pointed at the UNIC gateway (unicjsc.com); UNIC routing stays disabled.',
    );
  }
  // Informational only — never a lane denial (see checkCodexVisionAlias above).
  if (!catalogInfo.checked) {
    advisoryParts.push(
      `${VISION_MODEL_ALIAS} availability is unverified locally (Codex model catalog not found); the gateway resolves the alias server-side.`,
    );
  } else if (!catalogInfo.catalogListed) {
    advisoryParts.push(
      `${VISION_MODEL_ALIAS} not listed in the local Codex model catalog; the gateway resolves the alias server-side, so the lane stays available.`,
    );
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
    // Silence is never denial (2026-09-11 flip): an unexpected detection failure carries no
    // positive unavailability evidence, so it must not deny the vision lane either.
    aliasAvailable: true,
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
    const invoked = process.argv[1] ?? '';
    const self = path.resolve(fileURLToPath(import.meta.url));
    if (self === path.resolve(invoked)) return true;
    // `.codex/ukit` links to `.claude/ukit`: argv keeps the link, import.meta.url does not.
    // The name test keeps a plain import from touching the file system.
    return path.basename(invoked) === 'unic-gateway.mjs' && fs.realpathSync(invoked) === self;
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
