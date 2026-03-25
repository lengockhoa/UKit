import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS, normalizeRelative } from './paths.js';

const SOURCE_DIRS = ['src', 'tests', 'manifests'];
const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.cache',
  '.next',
  '.nuxt',
  '.output',
  '.vercel',
  '.turbo',
  '.yarn',
  'dist',
  'build',
  'out',
  'coverage',
  'tmp',
  'temp',
  'vendor',
  '.venv',
  'venv',
]);
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts']);
const TRACKED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.json', '.yaml', '.yml', '.md']);
const INDEX_SCHEMA_VERSION = 2;
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function buildCodeIndex({ rootDir = process.cwd() } = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  const [previousFilesArtifact, previousSymbolsArtifact, previousImportsArtifact] = await Promise.all([
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.files),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.symbols),
    readArtifactIfExists(absoluteRoot, INDEX_ARTIFACTS.imports),
  ]);

  const canReusePrevious = previousFilesArtifact?.schemaVersion === INDEX_SCHEMA_VERSION;

  const previousCodeMetaByPath = new Map(
    canReusePrevious
      ? (previousFilesArtifact.items ?? [])
          .filter((item) => CODE_EXTENSIONS.has(item?.ext))
          .map((item) => [item.filePath, { mtimeMs: Number(item.mtimeMs ?? -1), size: Number(item.size ?? -1) }])
      : [],
  );

  const previousSymbolsByPath = groupBy(previousSymbolsArtifact?.items ?? [], (item) => item.filePath);
  const previousImportsByPath = groupBy(previousImportsArtifact?.items ?? [], (item) => item.from);

  const discoveredFiles = await collectFiles(await resolveScanRoots(absoluteRoot));

  const fileRecords = discoveredFiles
    .map((entry) => {
      const ext = path.extname(entry.absolutePath).toLowerCase();
      if (!TRACKED_EXTENSIONS.has(ext)) {
        return null;
      }

      const filePath = normalizeRelative(absoluteRoot, entry.absolutePath);
      const domain = filePath.split('/')[0] ?? 'other';

      return {
        filePath,
        domain,
        ext,
        mtimeMs: entry.mtimeMs,
        size: entry.size,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));

  const codeFiles = fileRecords.filter((record) => CODE_EXTENSIONS.has(record.ext));

  const symbols = [];
  const imports = [];
  const filesToParse = [];
  let reusedCodeFileCount = 0;

  for (const file of codeFiles) {
    const previousMeta = previousCodeMetaByPath.get(file.filePath);
    const isUnchanged = previousMeta
      && previousMeta.mtimeMs === file.mtimeMs
      && previousMeta.size === file.size;

    if (isUnchanged) {
      symbols.push(...(previousSymbolsByPath.get(file.filePath) ?? []));
      imports.push(...(previousImportsByPath.get(file.filePath) ?? []));
      reusedCodeFileCount += 1;
      continue;
    }

    filesToParse.push(file.filePath);
  }

  for (const filePath of filesToParse) {
    const absolutePath = path.join(absoluteRoot, filePath);
    const content = await fs.readFile(absolutePath, 'utf8');
    symbols.push(...extractSymbols(filePath, content));
    imports.push(...extractImports(filePath, content));
  }

  const testsMap = buildTestsMap(fileRecords);
  const hotspots = await buildHotspots(absoluteRoot);

  const generatedAt = new Date().toISOString();

  await fs.mkdir(indexDir, { recursive: true });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    items: fileRecords,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    items: symbols,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.imports, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    items: imports,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    items: testsMap,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt,
    rootDir: absoluteRoot,
    items: hotspots,
  });

  return {
    indexDir,
    fileCount: fileRecords.length,
    symbolCount: symbols.length,
    importCount: imports.length,
    testsMapCount: testsMap.length,
    hotspotCount: hotspots.length,
    parsedCodeFileCount: filesToParse.length,
    reusedCodeFileCount,
  };
}

async function collectFiles(scanRoots) {
  const result = [];
  const stack = [...scanRoots];

  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDirectory(entry.name)) {
          continue;
        }
        stack.push(fullPath);
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        result.push({
          absolutePath: fullPath,
          mtimeMs: Math.floor(stat.mtimeMs),
          size: stat.size,
        });
      }
    }
  }

  return result;
}

function extractSymbols(filePath, content) {
  const symbols = [];
  const addMatches = (regex, type, groupIndex = 1) => {
    for (const match of content.matchAll(regex)) {
      const symbolName = match[groupIndex];
      if (!symbolName) {
        continue;
      }
      symbols.push({
        name: symbolName,
        type,
        filePath,
      });
    }
  };

  addMatches(/export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'function');
  addMatches(/export\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'class');
  addMatches(/(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(/g, 'callable');

  for (const match of content.matchAll(/export\s*\{([^}]+)\}/g)) {
    const block = match[1] ?? '';
    const candidates = block.split(',').map((part) => part.trim()).filter(Boolean);
    for (const candidate of candidates) {
      const aliasMatch = candidate.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/);
      if (!aliasMatch) {
        continue;
      }
      symbols.push({
        name: aliasMatch[2] ?? aliasMatch[1],
        type: 'named-export',
        filePath,
      });
    }
  }

  return dedupeBy(symbols, (item) => `${item.filePath}:${item.type}:${item.name}`);
}

function extractImports(filePath, content) {
  const imports = [];

  for (const match of content.matchAll(/import\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'import',
    });
  }

  for (const match of content.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    imports.push({
      from: filePath,
      to: match[1],
      kind: 'require',
    });
  }

  return imports;
}

function buildTestsMap(fileRecords) {
  const testFiles = fileRecords.filter((file) => isLikelyTestFile(file.filePath));
  const sourceFiles = fileRecords.filter((file) => CODE_EXTENSIONS.has(file.ext) && !isLikelyTestFile(file.filePath));

  return sourceFiles.map((sourceFile) => {
    const sourceBase = path.basename(sourceFile.filePath, sourceFile.ext);
    const sourceDirName = sourceFile.filePath.split('/')[1] ?? '';

    const matches = testFiles
      .filter((testFile) => {
        const testName = path.basename(testFile.filePath, path.extname(testFile.filePath));
        return (
          testName.includes(sourceBase)
          || testFile.filePath.includes(`/${sourceBase}.`)
          || (sourceDirName && testFile.filePath.includes(`/${sourceDirName}/`))
        );
      })
      .map((match) => match.filePath)
      .slice(0, 10);

    return {
      sourceFile: sourceFile.filePath,
      tests: matches,
    };
  });
}

async function buildHotspots(rootDir) {
  const bugIndexPath = path.join(rootDir, 'docs', 'BUG_INDEX.md');
  let content = '';
  try {
    content = await fs.readFile(bugIndexPath, 'utf8');
  } catch {
    return [];
  }

  const scores = new Map();
  const filePattern = /([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.(?:js|ts|mjs|cjs))/g;

  for (const match of content.matchAll(filePattern)) {
    const filePath = match[1];
    scores.set(filePath, (scores.get(filePath) ?? 0) + 1);
  }

  return [...scores.entries()]
    .map(([filePath, count]) => ({ filePath, count }))
    .sort((a, b) => b.count - a.count || a.filePath.localeCompare(b.filePath));
}

async function resolveScanRoots(rootDir) {
  const concreteRoots = [];

  for (const relativeDir of SOURCE_DIRS) {
    const dirPath = path.join(rootDir, relativeDir);
    try {
      const stat = await fs.stat(dirPath);
      if (stat.isDirectory()) {
        concreteRoots.push(dirPath);
      }
    } catch {
      // ignore
    }
  }

  return concreteRoots.length > 0 ? concreteRoots : [rootDir];
}

function shouldSkipDirectory(name) {
  if (EXCLUDED_DIR_NAMES.has(name)) {
    return true;
  }

  return name.startsWith('.') && name !== '.claude' && name !== '.codex' && name !== '.antigravity';
}

function isLikelyTestFile(filePath) {
  const lower = filePath.toLowerCase();
  return (
    lower.startsWith('tests/')
    || lower.includes('/__tests__/')
    || lower.includes('/test/')
    || lower.endsWith('.test.js')
    || lower.endsWith('.test.ts')
    || lower.endsWith('.spec.js')
    || lower.endsWith('.spec.ts')
  );
}

async function writeArtifact(rootDir, artifactName, payload) {
  const artifactPath = getArtifactPath(rootDir, artifactName);
  await fs.writeFile(artifactPath, JSON.stringify(payload, null, 2));
}

async function readArtifactIfExists(rootDir, artifactName) {
  try {
    const artifactPath = getArtifactPath(rootDir, artifactName);
    const raw = await fs.readFile(artifactPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
  }
  return map;
}

function dedupeBy(list, keyFn) {
  const seen = new Set();
  const result = [];

  for (const item of list) {
    const key = keyFn(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }

  return result;
}

export async function getIndexArtifactGeneratedAt({
  rootDir = process.cwd(),
  artifactName = INDEX_ARTIFACTS.files,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const artifact = await readArtifactIfExists(absoluteRoot, artifactName);
  const generatedAtRaw = String(artifact?.generatedAt ?? '').trim();

  if (!generatedAtRaw) {
    return null;
  }

  const generatedAtMs = Date.parse(generatedAtRaw);
  if (Number.isNaN(generatedAtMs)) {
    return null;
  }

  return generatedAtMs;
}

export async function isIndexStale({
  rootDir = process.cwd(),
  maxAgeMs = DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  now = Date.now(),
} = {}) {
  const generatedAtMs = await getIndexArtifactGeneratedAt({ rootDir, artifactName: INDEX_ARTIFACTS.files });
  if (generatedAtMs === null) {
    return true;
  }

  if (typeof maxAgeMs !== 'number' || Number.isNaN(maxAgeMs) || maxAgeMs < 0) {
    return true;
  }

  return (now - generatedAtMs) >= maxAgeMs;
}
