import fs from 'node:fs/promises';
import { buildRuntimePaths } from './runtimePaths.js';

const VALID_AGENTS = new Set(['claude-code', 'codex', 'antigravity', 'opencode']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeObjects(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? base : override;
  }

  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = merged[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      merged[key] = mergeObjects(current, value);
      continue;
    }

    merged[key] = value;
  }

  return merged;
}

function pushBooleanError(errors, value, label) {
  if (typeof value !== 'boolean') {
    errors.push(`${label} must be boolean.`);
  }
}

function pushPositiveNumberError(errors, value, label) {
  if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) {
    errors.push(`${label} must be a positive number.`);
  }
}

export function buildDefaultRuntimeConfig(overrides = {}) {
  const safeOverrides = isPlainObject(overrides) ? overrides : {};

  return mergeObjects({
    version: '1.1.6',
    agent: 'claude-code',
    compact: {
      enabled: true,
      tokenThreshold: 100_000,
      contextRotDetection: true,
      askBeforeDrop: true,
    },
    tokenPipeline: {
      inputCompression: true,
      outputCompression: true,
      promptCache: true,
    },
    router: {
      enabled: true,
      defaultModel: 'claude-sonnet-4-6',
      advisorModel: 'claude-opus-4-6',
      advisorEnabled: true,
      maxAdvisorCalls: 3,
    },
    memory: {
      enabled: true,
      autoCapture: true,
      progressiveRetrieval: true,
      maxInjectionTokens: 1000,
      archiveAfterDays: 30,
      maxSessions: 20,
      redactSecrets: true,
    },
    validation: {
      enabled: true,
      autoRetry: true,
      maxRetries: 1,
      confidenceThreshold: 50,
    },
  }, safeOverrides);
}

export function validateRuntimeConfig(config) {
  const errors = [];

  if (!isPlainObject(config)) {
    return { valid: false, errors: ['Runtime config root must be an object.'] };
  }

  if (typeof config.version !== 'string' || config.version.trim() === '') {
    errors.push('version must be a non-empty string.');
  }

  if (!VALID_AGENTS.has(config.agent)) {
    errors.push(`agent must be one of: ${[...VALID_AGENTS].join(', ')}.`);
  }

  if (!isPlainObject(config.compact)) {
    errors.push('compact must be an object.');
  } else {
    pushBooleanError(errors, config.compact.enabled, 'compact.enabled');
    pushPositiveNumberError(errors, config.compact.tokenThreshold, 'compact.tokenThreshold');
    pushBooleanError(errors, config.compact.contextRotDetection, 'compact.contextRotDetection');
    pushBooleanError(errors, config.compact.askBeforeDrop, 'compact.askBeforeDrop');
  }

  if (!isPlainObject(config.tokenPipeline)) {
    errors.push('tokenPipeline must be an object.');
  } else {
    pushBooleanError(errors, config.tokenPipeline.inputCompression, 'tokenPipeline.inputCompression');
    pushBooleanError(errors, config.tokenPipeline.outputCompression, 'tokenPipeline.outputCompression');
    pushBooleanError(errors, config.tokenPipeline.promptCache, 'tokenPipeline.promptCache');
  }

  if (!isPlainObject(config.router)) {
    errors.push('router must be an object.');
  } else {
    pushBooleanError(errors, config.router.enabled, 'router.enabled');
    if (typeof config.router.defaultModel !== 'string' || config.router.defaultModel.trim() == '') {
      errors.push('router.defaultModel must be a non-empty string.');
    }
    if (typeof config.router.advisorModel !== 'string' || config.router.advisorModel.trim() == '') {
      errors.push('router.advisorModel must be a non-empty string.');
    }
    pushBooleanError(errors, config.router.advisorEnabled, 'router.advisorEnabled');
    pushPositiveNumberError(errors, config.router.maxAdvisorCalls, 'router.maxAdvisorCalls');
  }

  if (!isPlainObject(config.memory)) {
    errors.push('memory must be an object.');
  } else {
    pushBooleanError(errors, config.memory.enabled, 'memory.enabled');
    pushBooleanError(errors, config.memory.autoCapture, 'memory.autoCapture');
    pushBooleanError(errors, config.memory.progressiveRetrieval, 'memory.progressiveRetrieval');
    pushPositiveNumberError(errors, config.memory.maxInjectionTokens, 'memory.maxInjectionTokens');
    pushPositiveNumberError(errors, config.memory.archiveAfterDays, 'memory.archiveAfterDays');
    pushPositiveNumberError(errors, config.memory.maxSessions, 'memory.maxSessions');
    pushBooleanError(errors, config.memory.redactSecrets, 'memory.redactSecrets');
  }

  if (!isPlainObject(config.validation)) {
    errors.push('validation must be an object.');
  } else {
    pushBooleanError(errors, config.validation.enabled, 'validation.enabled');
    pushBooleanError(errors, config.validation.autoRetry, 'validation.autoRetry');
    pushPositiveNumberError(errors, config.validation.maxRetries, 'validation.maxRetries');
    pushPositiveNumberError(errors, config.validation.confidenceThreshold, 'validation.confidenceThreshold');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export async function inspectRuntimeConfig(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  let exists = false;
  let rawConfig = null;
  let parseError = null;

  try {
    const raw = await fs.readFile(runtimePaths.configPath, 'utf8');
    exists = true;
    rawConfig = JSON.parse(raw);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      exists = true;
      parseError = error?.message ?? String(error);
    }
  }

  const config = buildDefaultRuntimeConfig(rawConfig);
  const validation = validateRuntimeConfig(config);
  const errors = parseError ? [`config.json parse error: ${parseError}`, ...validation.errors] : validation.errors;

  return {
    exists,
    rawConfig,
    config,
    parseError,
    valid: exists && !parseError && validation.valid,
    errors,
  };
}

export async function loadRuntimeConfig(projectRoot) {
  const inspection = await inspectRuntimeConfig(projectRoot);
  return inspection.config;
}
