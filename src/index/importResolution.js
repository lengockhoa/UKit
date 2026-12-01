import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeRelative } from './paths.js';

const RESOLUTION_SUFFIXES = [
  '',
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.mjs',
  '.cjs',
  '.vue',
  '/index.js',
  '/index.ts',
  '/index.jsx',
  '/index.tsx',
  '/index.mjs',
  '/index.cjs',
  '/index.vue',
];

const TS_SOURCE_FOR_EMITTED = { js: ['.ts', '.tsx'], jsx: ['.tsx'], mjs: ['.mts'], cjs: ['.cts'] };

const DEFAULT_ALIAS_RULES = [
  { pattern: '@/*', targets: ['src/*', '*'] },
  { pattern: '~/*', targets: ['*', 'src/*'] },
];
const ALIAS_CONTEXT_CACHE = new Map();
const ROOT_ALIAS_CONFIG_FILES = ['tsconfig.json', 'jsconfig.json'];
const MAX_CACHE_ENTRIES = 100;

function setBoundedCacheEntry(map, key, value, maxEntries = MAX_CACHE_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
}

export async function loadImportAliasContext({ rootDir }) {
  const loaded = await loadImportAliasContextState({ rootDir });
  return loaded.context;
}

export async function loadImportAliasContextState({ rootDir }) {
  const absoluteRoot = path.resolve(rootDir);
  const cached = ALIAS_CONTEXT_CACHE.get(absoluteRoot);
  if (cached) {
    const cachedEntry = await cached;
    if (await isAliasSnapshotValid(cachedEntry.snapshot)) {
      return cachedEntry;
    }
    ALIAS_CONTEXT_CACHE.delete(absoluteRoot);
  }

  const contextPromise = loadFreshImportAliasContext(absoluteRoot)
    .catch((error) => {
      ALIAS_CONTEXT_CACHE.delete(absoluteRoot);
      throw error;
    });
  setBoundedCacheEntry(ALIAS_CONTEXT_CACHE, absoluteRoot, contextPromise);

  return contextPromise;
}

export function importsNeedAliasContext(imports = []) {
  return imports.some((entry) => specifierNeedsAliasContext(entry?.to));
}

async function loadFreshImportAliasContext(rootDir) {
  const tracker = new Map();
  const tsconfigPath = path.join(rootDir, 'tsconfig.json');
  const jsconfigPath = path.join(rootDir, 'jsconfig.json');
  const config = await loadAliasConfig(tsconfigPath, new Set(), tracker)
    ?? await loadAliasConfig(jsconfigPath, new Set(), tracker);

  for (const configName of ROOT_ALIAS_CONFIG_FILES) {
    const configPath = path.resolve(rootDir, configName);
    if (!tracker.has(configPath)) {
      tracker.set(configPath, await readPathSnapshot(configPath));
    }
  }

  const configuredRules = config?.pathRules ?? [];
  const configuredBaseUrls = config?.baseUrlDirs ?? [];

  return {
    context: {
      rootDir,
      pathRules: [
        ...configuredRules,
        ...DEFAULT_ALIAS_RULES.map((rule) => buildAliasRule({
          pattern: rule.pattern,
          targets: rule.targets,
          rootDir,
          baseDir: rootDir,
        })),
      ],
      baseUrlDirs: dedupe(configuredBaseUrls),
    },
    snapshot: [...tracker.values()].sort((a, b) => a.filePath.localeCompare(b.filePath)),
  };
}

export function resolveImportSpecifier({
  rootDir,
  fromFilePath,
  specifier,
  indexedFileSet,
  aliasContext,
}) {
  if (typeof specifier !== 'string' || !specifier.trim()) {
    return null;
  }

  if (specifier.startsWith('.')) {
    // A relative specifier cannot be resolved without the importing file, so a
    // malformed (non-string) edge.from must skip the edge instead of throwing
    // inside path.posix.dirname.
    if (typeof fromFilePath !== 'string') {
      return null;
    }
    const fromDir = path.posix.dirname(fromFilePath);
    const base = path.posix.normalize(path.posix.join(fromDir, specifier));
    return resolveCandidateBase(base, indexedFileSet);
  }

  if (specifier.startsWith('/')) {
    return resolveCandidateBase(specifier.slice(1), indexedFileSet);
  }

  for (const rule of aliasContext?.pathRules ?? []) {
    const wildcardValue = matchAliasPattern(specifier, rule.pattern);
    if (wildcardValue === null) {
      continue;
    }

    for (const targetPattern of rule.targets) {
      const replacedTarget = wildcardValue === null
        ? targetPattern
        : targetPattern.replaceAll('*', wildcardValue);
      const absoluteBase = path.resolve(rule.baseDir, replacedTarget);
      const relativeBase = normalizeRelative(rootDir, absoluteBase);
      const resolved = resolveCandidateBase(relativeBase, indexedFileSet);
      if (resolved) {
        return resolved;
      }
    }
  }

  for (const baseUrlDir of aliasContext?.baseUrlDirs ?? []) {
    const absoluteBase = path.resolve(baseUrlDir, specifier);
    const relativeBase = normalizeRelative(rootDir, absoluteBase);
    const resolved = resolveCandidateBase(relativeBase, indexedFileSet);
    if (resolved) {
      return resolved;
    }
  }

  return null;
}

function resolveCandidateBase(relativeBase, indexedFileSet) {
  const normalizedBase = relativeBase.replace(/\\/g, '/');

  for (const suffix of RESOLUTION_SUFFIXES) {
    const candidate = path.posix.normalize(`${normalizedBase}${suffix}`);
    if (indexedFileSet.has(candidate)) {
      return candidate;
    }
  }

  // TS ESM convention: `./foo.js` names the emitted file; the indexed source is foo.ts/.tsx.
  const emitted = normalizedBase.match(/^(.*)\.(js|jsx|mjs|cjs)$/);
  if (emitted) {
    for (const ext of TS_SOURCE_FOR_EMITTED[emitted[2]]) {
      const candidate = path.posix.normalize(`${emitted[1]}${ext}`);
      if (indexedFileSet.has(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

function specifierNeedsAliasContext(specifier) {
  const normalized = String(specifier ?? '').trim();
  if (!normalized) {
    return false;
  }

  return !normalized.startsWith('.') && !normalized.startsWith('/');
}

function matchAliasPattern(specifier, pattern) {
  if (!pattern.includes('*')) {
    return specifier === pattern ? '' : null;
  }

  const [prefix, suffix] = pattern.split('*');
  if (!specifier.startsWith(prefix)) {
    return null;
  }
  if (suffix && !specifier.endsWith(suffix)) {
    return null;
  }
  if (specifier.length < prefix.length + suffix.length) {
    return null;
  }

  return specifier.slice(prefix.length, specifier.length - suffix.length);
}

function buildAliasRule({ pattern, targets, rootDir, baseDir }) {
  return {
    pattern,
    targets: targets.map((target) => target.replace(/\\/g, '/')),
    rootDir,
    baseDir,
  };
}

async function loadAliasConfig(configPath, visited = new Set(), tracker = null) {
  const resolvedPath = path.resolve(configPath);
  if (visited.has(resolvedPath)) {
    return null;
  }
  visited.add(resolvedPath);

  const snapshot = await readPathSnapshot(resolvedPath);
  if (tracker) {
    tracker.set(resolvedPath, snapshot);
  }
  if (!snapshot.exists) {
    return null;
  }

  let raw;
  try {
    raw = await fs.readFile(resolvedPath, 'utf8');
  } catch {
    return null;
  }

  let parsed;
  try {
    parsed = parseJsonc(raw);
  } catch {
    return null;
  }
  const configDir = path.dirname(resolvedPath);
  const compilerOptions = parsed?.compilerOptions ?? {};

  let inherited = null;
  const extendsValue = typeof parsed?.extends === 'string' ? parsed.extends.trim() : '';
  if (extendsValue) {
    const inheritedPath = await resolveExtendedConfigPath(configDir, extendsValue);
    inherited = inheritedPath ? await loadAliasConfig(inheritedPath, visited, tracker) : null;
  }

  const inheritedRules = inherited?.pathRules ?? [];
  const inheritedBaseUrls = inherited?.baseUrlDirs ?? [];
  const currentRules = buildPathRules({
    rootDir: configDir,
    compilerOptions,
  });
  const currentBaseUrls = buildBaseUrlDirs({
    rootDir: configDir,
    compilerOptions,
  });

  const pathRuleMap = new Map(inheritedRules.map((rule) => [rule.pattern, rule]));
  for (const rule of currentRules) {
    pathRuleMap.set(rule.pattern, rule);
  }

  return {
    pathRules: [...pathRuleMap.values()],
    baseUrlDirs: dedupe([...currentBaseUrls, ...inheritedBaseUrls]),
  };
}

function buildPathRules({ rootDir, compilerOptions }) {
  const paths = compilerOptions?.paths;
  if (!paths || typeof paths !== 'object') {
    return [];
  }

  const baseDir = path.resolve(rootDir, String(compilerOptions?.baseUrl ?? '.'));

  return Object.entries(paths)
    .filter(([pattern, targets]) => typeof pattern === 'string' && Array.isArray(targets) && targets.length > 0)
    .map(([pattern, targets]) => buildAliasRule({
      pattern,
      targets: targets.filter((target) => typeof target === 'string'),
      rootDir,
      baseDir,
    }));
}

function buildBaseUrlDirs({ rootDir, compilerOptions }) {
  const baseUrl = String(compilerOptions?.baseUrl ?? '').trim();
  if (!baseUrl) {
    return [];
  }

  return [path.resolve(rootDir, baseUrl)];
}

async function resolveExtendedConfigPath(configDir, extendsValue) {
  if (extendsValue.startsWith('.') || extendsValue.startsWith('/')) {
    const withExtension = extendsValue.endsWith('.json')
      ? extendsValue
      : `${extendsValue}.json`;
    return path.resolve(configDir, withExtension);
  }

  // Package specifiers split on the RAW value: appending `.json` first would
  // turn a bare `extends: "acme-base"` into the package name `acme-base.json`,
  // which never exists under node_modules.
  const parts = extendsValue.split('/').filter(Boolean);
  if (parts.length === 0) {
    return null;
  }

  const packageName = extendsValue.startsWith('@')
    ? parts.slice(0, 2).join('/')
    : parts[0];
  const packageRest = parts.slice(packageName.startsWith('@') ? 2 : 1).join('/');
  const packageRoot = await findNodeModulePackageRoot(configDir, packageName);
  if (!packageRoot) {
    return null;
  }

  const rest = packageRest && !packageRest.endsWith('.json')
    ? `${packageRest}.json`
    : packageRest;
  return path.join(packageRoot, rest || 'tsconfig.json');
}

async function findNodeModulePackageRoot(startDir, packageName) {
  let currentDir = path.resolve(startDir);
  while (true) {
    const candidate = path.join(currentDir, 'node_modules', packageName);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        return candidate;
      }
    } catch {}

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      return null;
    }
    currentDir = parentDir;
  }
}

async function isAliasSnapshotValid(snapshot = []) {
  const current = await Promise.all(snapshot.map((entry) => readPathSnapshot(entry.filePath)));
  return current.every((entry, index) => isSameSnapshotEntry(entry, snapshot[index]));
}

async function readPathSnapshot(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return {
      filePath,
      exists: true,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return {
      filePath,
      exists: false,
      size: null,
      mtimeMs: null,
    };
  }
}

function isSameSnapshotEntry(current, previous) {
  return current.filePath === previous.filePath
    && current.exists === previous.exists
    && current.size === previous.size
    && current.mtimeMs === previous.mtimeMs;
}

function parseJsonc(raw) {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  const withoutComments = stripJsoncComments(withoutBom);
  const withoutTrailingCommas = stripJsoncTrailingCommas(withoutComments);

  return JSON.parse(withoutTrailingCommas);
}

function stripJsoncComments(raw) {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    const nextChar = raw[index + 1];

    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === '/' && nextChar === '/') {
      while (index < raw.length && raw[index] !== '\n') index += 1;
      if (index < raw.length) result += '\n';
      continue;
    }

    if (char === '/' && nextChar === '*') {
      index += 2;
      while (index < raw.length && !(raw[index] === '*' && raw[index + 1] === '/')) index += 1;
      index += 1;
      continue;
    }

    result += char;
  }

  return result;
}

function stripJsoncTrailingCommas(raw) {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];

    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === ',') {
      let nextIndex = index + 1;
      while (/\s/.test(raw[nextIndex] ?? '')) nextIndex += 1;
      if (raw[nextIndex] === '}' || raw[nextIndex] === ']') continue;
    }

    result += char;
  }

  return result;
}

function dedupe(values) {
  return [...new Set(values)];
}
