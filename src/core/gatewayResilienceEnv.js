import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Managed defaults that keep Claude Code responsive when it is pointed at a custom
// gateway (any non-empty ANTHROPIC_BASE_URL). `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`
// forces streaming mode so the client never falls back to a non-streaming POST that can
// stall for minutes waiting for the full response. `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`
// raises Claude Code's internal idle timeout from its default (the gateway-side keep-alive
// can sit idle longer than the default when the upstream is slow).
//
// These are written ONLY when no user-set value already lives in the project's
// `.claude/settings.json` env block — never clobber, always preserve. Re-running
// `ukit install` is a no-op once the keys are in place.
//
// Probe order mirrors `templates/.claude/ukit/index/unic-gateway.mjs` (env → project
// `.claude/settings.json` env → home `~/.claude/settings.json` env) but generalizes to ANY
// non-empty `ANTHROPIC_BASE_URL`, not only `unicjsc.com`. The runtime template stays
// scoped to UNIC because that's the lane-routing signal; here we only care that the user
// is pointed at ANY gateway, so we apply resilience regardless of vendor.

export const GATEWAY_RESILIENCE_ENV_DEFAULTS = Object.freeze({
  CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1',
  CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000',
});

const BASE_URL_ENV_VAR = 'ANTHROPIC_BASE_URL';
const SETTINGS_RELATIVE_PATH = path.join('.claude', 'settings.json');

function readBaseUrlFromEnvValue(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readBaseUrlFromEnvBlock(envBlock) {
  if (!envBlock || typeof envBlock !== 'object' || Array.isArray(envBlock)) {
    return null;
  }
  return readBaseUrlFromEnvValue(envBlock[BASE_URL_ENV_VAR]);
}

// Sync probe over a settings file. The probe is bounded to two small files at install
// time (project + home), so a synchronous fs read keeps the detector's call signature
// simple and matches the task interface contract (`detectCustomGateway` is sync). Errors
// (ENOENT, EACCES, malformed JSON) are swallowed and treated as "no base URL found here"
// so a corrupt user file can never crash the detector.
function readBaseUrlFromSettingsFileSync(settingsPath) {
  let raw;
  try {
    raw = fsSync.readFileSync(settingsPath, 'utf8');
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return readBaseUrlFromEnvBlock(parsed?.env);
}

/**
 * Detect whether ANY non-empty ANTHROPIC_BASE_URL is in scope, mirroring the probe order of
 * `templates/.claude/ukit/index/unic-gateway.mjs` but generalized. Probe order is strictly
 * env → project `.claude/settings.json` → home `~/.claude/settings.json`; first non-empty
 * hit wins, and the returned `source` tells the caller which one matched.
 *
 * Synchronous by contract — the probe reads at most two small settings files via
 * `fs.readFileSync` (cheap on install; never touches the network). Errors reading or
 * parsing any file are swallowed so a corrupt settings file cannot crash the detector.
 *
 * @param {{ rootDir: string, homeDir: string, env?: object }} options
 * @returns {{ customGateway: boolean, baseUrl: string|null, source: 'env'|'claude-settings'|null }}
 */
export function detectCustomGateway({ rootDir, homeDir, env } = {}) {
  const envValue = env ? readBaseUrlFromEnvValue(env[BASE_URL_ENV_VAR]) : null;
  if (envValue) {
    return { customGateway: true, baseUrl: envValue, source: 'env' };
  }

  if (rootDir) {
    const projectSettingsPath = path.join(rootDir, SETTINGS_RELATIVE_PATH);
    const projectValue = readBaseUrlFromSettingsFileSync(projectSettingsPath);
    if (projectValue) {
      return { customGateway: true, baseUrl: projectValue, source: 'claude-settings' };
    }
  }

  if (homeDir) {
    const homeSettingsPath = path.join(homeDir, SETTINGS_RELATIVE_PATH);
    const homeValue = readBaseUrlFromSettingsFileSync(homeSettingsPath);
    if (homeValue) {
      return { customGateway: true, baseUrl: homeValue, source: 'claude-settings' };
    }
  }

  return { customGateway: false, baseUrl: null, source: null };
}

/**
 * Async variant used by `applyGatewayResilienceEnv` so the settings-file probes can run
 * without blocking the event loop. Mirrors `detectCustomGateway` exactly; the only
 * difference is the Promise wrapper for callers that already sit in an async pipeline.
 */
export function detectCustomGatewayAsync({ rootDir, homeDir, env } = {}) {
  return Promise.resolve(detectCustomGateway({ rootDir, homeDir, env }));
}

function backupPathFor(settingsPath) {
  return `${settingsPath}.ukit-backup`;
}

/**
 * Apply the managed env defaults to the project's `.claude/settings.json` env block when
 * a custom gateway is detected. Skips a key the user has set to a non-default value —
 * the contract is "add or already-at-default", never "overwrite".
 *
 * @param {{ projectRoot: string, homeDir?: string, env?: object }} options
 * @returns {Promise<{
 *   customGateway: boolean,
 *   source: 'env'|'claude-settings'|null,
 *   baseUrl: string|null,
 *   applied: string[],
 *   unchanged: string[],
 *   skipped: string[],
 *   changed: boolean,
 *   reason?: string,
 * }>}
 */
export async function applyGatewayResilienceEnv({
  projectRoot,
  homeDir = os.homedir(),
  env = process.env,
} = {}) {
  const detection = detectCustomGateway({ rootDir: projectRoot, homeDir, env });

  if (!detection.customGateway) {
    return {
      customGateway: false,
      source: null,
      baseUrl: null,
      applied: [],
      unchanged: [],
      skipped: [],
      changed: false,
    };
  }

  const settingsPath = path.join(projectRoot, SETTINGS_RELATIVE_PATH);
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });

  let raw;
  try {
    raw = await fs.readFile(settingsPath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      raw = null;
    } else {
      return {
        ...detection,
        applied: [],
        unchanged: [],
        skipped: [],
        changed: false,
        reason: `failed to read settings: ${error?.message ?? String(error)}`,
      };
    }
  }

  let settings;
  if (raw === null) {
    settings = {};
  } else {
    try {
      settings = JSON.parse(raw);
    } catch (error) {
      return {
        ...detection,
        applied: [],
        unchanged: [],
        skipped: [],
        changed: false,
        reason: `failed to parse settings JSON: ${error?.message ?? String(error)}`,
      };
    }
  }

  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return {
      ...detection,
      applied: [],
      unchanged: [],
      skipped: [],
      changed: false,
      reason: 'settings JSON is not an object',
    };
  }

  if (!settings.env || typeof settings.env !== 'object' || Array.isArray(settings.env)) {
    settings.env = {};
  }

  const applied = [];
  const unchanged = [];
  const skipped = [];
  let mutated = false;

  for (const [key, defaultValue] of Object.entries(GATEWAY_RESILIENCE_ENV_DEFAULTS)) {
    if (!(key in settings.env)) {
      settings.env[key] = defaultValue;
      applied.push(key);
      mutated = true;
      continue;
    }
    const currentValue = settings.env[key];
    if (typeof currentValue === 'string' && currentValue === defaultValue) {
      unchanged.push(key);
      continue;
    }
    // User owns a non-default value — never touch it.
    skipped.push(key);
  }

  if (!mutated) {
    return {
      ...detection,
      applied,
      unchanged,
      skipped,
      changed: false,
    };
  }

  // Backup-then-write, same convention as `src/core/repairBrokenHooks.js`.
  if (raw !== null) {
    await fs.writeFile(backupPathFor(settingsPath), raw, 'utf8');
  }
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');

  return {
    ...detection,
    applied,
    unchanged,
    skipped,
    changed: true,
  };
}

/**
 * Human-readable lines for the install report. Empty when nothing was applied and there
 * is no gateway to report on.
 */
export function formatGatewayResilienceReport(report) {
  if (!report) {
    return [];
  }

  const lines = [];

  if (!report.customGateway) {
    lines.push('No custom gateway detected (ANTHROPIC_BASE_URL unset in env, project, and home settings).');
    return lines;
  }

  const sourceLabel = report.source === 'env'
    ? 'environment'
    : 'Claude Code settings';
  lines.push(
    `Custom gateway detected (${sourceLabel}: ${report.baseUrl}). Writing resilience env defaults to project .claude/settings.json.`,
  );

  for (const key of report.applied || []) {
    lines.push(`  - ${key} = ${JSON.stringify(GATEWAY_RESILIENCE_ENV_DEFAULTS[key])} (applied)`);
  }
  for (const key of report.unchanged || []) {
    lines.push(`  - ${key} = ${JSON.stringify(GATEWAY_RESILIENCE_ENV_DEFAULTS[key])} (already set)`);
  }
  for (const key of report.skipped || []) {
    lines.push(`  - ${key} = <user value preserved>`);
  }

  if (report.changed) {
    lines.push('Backup: .claude/settings.json.ukit-backup');
  }

  if (report.reason) {
    lines.push(`Note: ${report.reason}`);
  }

  return lines;
}
