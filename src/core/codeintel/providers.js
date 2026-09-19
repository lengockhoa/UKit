import fs from 'node:fs';

import { getFileOutline } from '../../index/queryIndex.js';
import { getArtifactPath, INDEX_ARTIFACTS } from '../../index/paths.js';

/**
 * Provider contracts (SPEC §8) — the future LSP adapter seam. Contract only, no new deps.
 *
 * SyntaxProvider (plain object or class instance):
 *   .name                         → string, unique across the registry
 *   .supports(filePath)           → bool (sync, cheap — no I/O beyond an existence check)
 *   .symbols(filePath, src?)      → Promise<[{ name, kind, line }]>
 *   .outline(filePath, src?)      → Promise<[{ kind, line }]>
 *
 * SemanticProvider:
 *   .name                         → string
 *   .capabilities()               → { defs: bool, refs: bool, types: bool }
 *   .resolve(symbol, ctx)         → Promise<edge[] | null>
 *
 * Every returned edge carries: { from, to, kind, confidence, provider, evidence, snapshot }.
 */

export class UnsupportedOperation extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsupportedOperation';
  }
}

/**
 * Canonical edge shape for codeintel results (SPEC §8). `confidence` is 0..1,
 * `provider` names the producing provider, `evidence` records where the edge came
 * from (artifact, rule, probe), `snapshot` ties it to the index/content revision.
 */
export function createEdge({ from, to, kind, confidence = 1, provider = 'unknown', evidence = null, snapshot = null } = {}) {
  return Object.freeze({
    from: from ?? null,
    to: to ?? null,
    kind: kind ?? 'unknown',
    confidence: typeof confidence === 'number' ? confidence : 1,
    provider,
    evidence,
    snapshot,
  });
}

/**
 * Syntax provider backed by the existing `.cache/index/` artifacts — zero new
 * parsing. Reads `symbols.json` through `getFileOutline` (`src/index/queryIndex.js`),
 * which already handles the artifact cache, schema guard, and never-throws contract.
 */
export class IndexFileSyntaxProvider {
  constructor({ rootDir = process.cwd() } = {}) {
    this.name = 'index-file';
    this.rootDir = rootDir;
  }

  // Sync existence check only — the expensive read stays inside getFileOutline's
  // cached artifact load, and a missing index must never throw.
  supports(filePath) {
    if (!filePath) {
      return false;
    }
    try {
      return fs.existsSync(getArtifactPath(this.rootDir, INDEX_ARTIFACTS.symbols));
    } catch {
      return false;
    }
  }

  async symbols(filePath) {
    const outline = await this.#outline(filePath);
    return outline.map((item) => ({
      name: item.name,
      kind: item.type,
      line: item.line,
    }));
  }

  async outline(filePath) {
    const outline = await this.#outline(filePath);
    return outline.map((item) => ({ kind: item.type, line: item.line }));
  }

  async #outline(filePath) {
    if (!filePath) {
      return [];
    }
    try {
      return await getFileOutline({ rootDir: this.rootDir, filePath, limit: Number.MAX_SAFE_INTEGER });
    } catch {
      return [];
    }
  }
}

/**
 * Default semantic provider: advertises no capabilities and resolves nothing.
 * Keeps call sites uniform until a real provider (e.g. LspSemanticProvider, CI-2xx)
 * registers over it.
 */
export class NullSemanticProvider {
  constructor() {
    this.name = 'null';
  }

  capabilities() {
    return { defs: false, refs: false, types: false };
  }

  async resolve() {
    return null;
  }
}

const registeredProviders = [];
const registeredNames = new Set();
let semanticProvider = null;

/**
 * Register a provider instance. Custom providers dispatch ahead of the built-in
 * `index-file` provider (which is appended lazily so it is always the fallback).
 * Duplicate names are rejected — a name collision would make dispatch ambiguous.
 */
export function registerProvider(provider) {
  if (!provider || typeof provider !== 'object') {
    throw new TypeError('registerProvider expects a provider object');
  }
  if (typeof provider.name !== 'string' || provider.name.length === 0) {
    throw new TypeError('provider.name must be a non-empty string');
  }
  if (registeredNames.has(provider.name)) {
    throw new UnsupportedOperation(`provider already registered: ${provider.name}`);
  }
  registeredNames.add(provider.name);

  if (typeof provider.resolve === 'function' && typeof provider.capabilities === 'function'
    && typeof provider.symbols !== 'function') {
    semanticProvider = provider;
    return provider;
  }

  const indexFile = registeredProviders.find((entry) => entry.name === 'index-file');
  if (indexFile) {
    registeredProviders.splice(registeredProviders.indexOf(indexFile), 0, provider);
  } else {
    registeredProviders.push(provider);
  }
  return provider;
}

export function listProviders() {
  ensureBuiltins();
  return [...registeredProviders];
}

/**
 * First registered provider whose `supports(filePath)` returns true, checked in
 * registration order with `index-file` always last (the fallback).
 */
export function getSyntaxProvider(filePath) {
  ensureBuiltins();
  for (const provider of registeredProviders) {
    try {
      if (provider.supports(filePath)) {
        return provider;
      }
    } catch {
      // A throwing supports() must not break dispatch — treat as unsupported.
    }
  }
  return null;
}

/**
 * The registered SemanticProvider, or NullSemanticProvider when none was
 * registered (the `codeIntel.providers.semantic: "null"` default).
 */
export function getSemanticProvider() {
  return semanticProvider ?? new NullSemanticProvider();
}

let builtinsEnsured = false;
function ensureBuiltins() {
  if (builtinsEnsured) {
    return;
  }
  builtinsEnsured = true;
  if (!registeredProviders.some((entry) => entry.name === 'index-file')) {
    registeredProviders.push(new IndexFileSyntaxProvider({}));
    registeredNames.add('index-file');
  }
}

// Exported for tests: clears registry state back to defaults.
export function resetProvidersForTest() {
  registeredProviders.length = 0;
  registeredNames.clear();
  semanticProvider = null;
  builtinsEnsured = false;
}
