import fs from 'node:fs/promises';
import path from 'node:path';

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

export const INDEX_ARTIFACTS = {
  files: 'files.json',
  symbols: 'symbols.json',
  imports: 'imports.json',
  testsMap: 'tests-map.json',
  hotspots: 'hotspots.json',
};

export function getIndexDir(rootDir) {
  return path.join(rootDir, '.cache', 'index');
}

function getArtifactPath(rootDir, artifactName) {
  return path.join(getIndexDir(rootDir), artifactName);
}

function normalizeRelative(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}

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
      if (!TRACKED_EXTENSIONS.has(ext)) return null;
      const filePath = normalizeRelative(absoluteRoot, entry.absolutePath);
      return {
        filePath,
        domain: filePath.split('/')[0] ?? 'other',
        ext,
        mtimeMs: entry.mtimeMs,
        size: entry.size,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));

  const codeFiles = fileRecords.filter((f) => CODE_EXTENSIONS.has(f.ext));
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
    const content = await fs.readFile(path.join(absoluteRoot, filePath), 'utf8');
    symbols.push(...extractSymbols(filePath, content));
    imports.push(...extractImports(filePath, content));
  }

  const testsMap = buildTestsMap(fileRecords);
  const hotspots = await buildHotspots(absoluteRoot);
  const generatedAt = new Date().toISOString();

  await fs.mkdir(indexDir, { recursive: true });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: fileRecords });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: symbols });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.imports, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: imports });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: testsMap });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, { schemaVersion: INDEX_SCHEMA_VERSION, generatedAt, items: hotspots });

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

export async function queryCodeIndex({ rootDir = process.cwd(), query, limit = 5 } = {}) {
  if (!query || !query.trim()) return [];

  const [files, symbols, imports, testsMap, hotspots] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.files),
    readArtifact(rootDir, INDEX_ARTIFACTS.symbols),
    readArtifact(rootDir, INDEX_ARTIFACTS.imports),
    readArtifact(rootDir, INDEX_ARTIFACTS.testsMap),
    readArtifact(rootDir, INDEX_ARTIFACTS.hotspots),
  ]);

  const hotspotScores = new Map((hotspots.items ?? []).map((x) => [x.filePath, x.count]));
  const symbolMap = groupBy(symbols.items ?? [], (x) => x.filePath);
  const testsBySource = new Map((testsMap.items ?? []).map((x) => [x.sourceFile, x.tests ?? []]));
  const indexedFileSet = new Set((files.items ?? []).map((x) => x.filePath));
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const scores = new Map();
  for (const file of files.items ?? []) {
    const filePath = file.filePath;
    const lowerPath = filePath.toLowerCase();
    let score = 0;
    const reasons = [];

    for (const token of tokens) {
      if (lowerPath.includes(token)) {
        score += 5;
        reasons.push(`path:${token}`);
      }
    }

    for (const symbol of symbolMap.get(filePath) ?? []) {
      const lower = symbol.name.toLowerCase();
      for (const token of tokens) {
        if (lower === token) {
          score += 8;
          reasons.push(`symbol_exact:${symbol.name}`);
        } else if (lower.includes(token)) {
          score += 4;
          reasons.push(`symbol_contains:${symbol.name}`);
        }
      }
    }

    const hotspot = hotspotScores.get(filePath) ?? 0;
    if (hotspot > 0) {
      score += Math.min(hotspot * 2, 8);
      reasons.push(`hotspot:${hotspot}`);
    }

    if (score > 0) {
      scores.set(filePath, { filePath, score, reasons: [...new Set(reasons)], tests: testsBySource.get(filePath) ?? [] });
    }
  }

  const boosted = resolveRelativeImportBoost(imports.items ?? [], scores, indexedFileSet);
  return [...boosted.values()].sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath)).slice(0, limit);
}

export async function triageBug({ rootDir = process.cwd(), signature } = {}) {
  if (!signature || !signature.trim()) {
    throw new Error('Bug signature is required. Usage: node .claude/ukit/index/triage.mjs "<error signature>"');
  }

  const deepKeywords = ['race', 'flaky', 'intermittent', 'timeout', 'deadlock'];
  const queryResults = await queryCodeIndex({ rootDir, query: signature, limit: 3 });
  const prioritized = [...queryResults].sort((a, b) => {
    const as = a.filePath.startsWith('src/') ? 1 : 0;
    const bs = b.filePath.startsWith('src/') ? 1 : 0;
    if (as !== bs) return bs - as;
    return b.score - a.score;
  });

  const top = prioritized[0] ?? null;
  const lane = deepKeywords.some((k) => signature.toLowerCase().includes(k))
    ? 'deep'
    : (top && top.score >= 8 ? 'fast' : 'deep');

  return {
    signature,
    lane,
    confidence: top ? Math.min(top.score / 20, 1) : 0,
    suspectFiles: prioritized.map((x) => x.filePath),
    reasons: top?.reasons ?? [],
    recommendedTestCommand: await buildTestCommand(
      rootDir,
      (top?.tests?.length ?? 0) > 0 ? top.tests[0] : '<target-test-file>',
    ),
  };
}

async function buildTestCommand(rootDir, testFile) {
  const packageManager = await detectPackageManager(rootDir);

  if (packageManager === 'pnpm') return `pnpm test ${testFile}`;
  if (packageManager === 'yarn') return `yarn test ${testFile}`;
  if (packageManager === 'bun') return `bun test ${testFile}`;
  return `npm test -- ${testFile}`;
}

async function detectPackageManager(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  try {
    const raw = await fs.readFile(packageJsonPath, 'utf8');
    const pkg = JSON.parse(raw);
    const declared = String(pkg?.packageManager ?? '').toLowerCase();
    if (declared.startsWith('pnpm')) return 'pnpm';
    if (declared.startsWith('yarn')) return 'yarn';
    if (declared.startsWith('bun')) return 'bun';
    if (declared.startsWith('npm')) return 'npm';
  } catch {
    // fallback below
  }

  const checks = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ];

  for (const [lockfile, pm] of checks) {
    try {
      await fs.access(path.join(rootDir, lockfile));
      return pm;
    } catch {
      // continue
    }
  }

  return 'npm';
}

async function collectFiles(scanRoots) {
  const stack = [...scanRoots];
  const out = [];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDirectory(entry.name)) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        const stat = await fs.stat(full);
        out.push({
          absolutePath: full,
          mtimeMs: Math.floor(stat.mtimeMs),
          size: stat.size,
        });
      }
    }
  }

  return out;
}

function extractSymbols(filePath, content) {
  const out = [];
  const addMatches = (regex, type, idx = 1) => {
    for (const match of content.matchAll(regex)) {
      const name = match[idx];
      if (!name) continue;
      out.push({ name, type, filePath });
    }
  };

  addMatches(/export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'function');
  addMatches(/export\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)/g, 'class');
  addMatches(/(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(/g, 'callable');

  for (const match of content.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of (match[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const parsed = part.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/);
      if (!parsed) continue;
      out.push({ name: parsed[2] ?? parsed[1], type: 'named-export', filePath });
    }
  }

  const seen = new Set();
  return out.filter((item) => {
    const key = `${item.filePath}:${item.type}:${item.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractImports(filePath, content) {
  const out = [];
  for (const match of content.matchAll(/import\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g)) {
    out.push({ from: filePath, to: match[1], kind: 'import' });
  }
  for (const match of content.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    out.push({ from: filePath, to: match[1], kind: 'require' });
  }
  return out;
}

function buildTestsMap(fileRecords) {
  const tests = fileRecords.filter((x) => isLikelyTestFile(x.filePath));
  const sources = fileRecords.filter((x) => CODE_EXTENSIONS.has(x.ext) && !isLikelyTestFile(x.filePath));

  return sources.map((source) => {
    const sourceBase = path.basename(source.filePath, source.ext);
    const sourceDirName = source.filePath.split('/')[1] ?? '';
    const matches = tests
      .filter((test) => {
        const testName = path.basename(test.filePath, path.extname(test.filePath));
        return (
          testName.includes(sourceBase)
          || test.filePath.includes(`/${sourceBase}.`)
          || (sourceDirName && test.filePath.includes(`/${sourceDirName}/`))
        );
      })
      .map((test) => test.filePath)
      .slice(0, 10);

    return { sourceFile: source.filePath, tests: matches };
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
    const fp = match[1];
    scores.set(fp, (scores.get(fp) ?? 0) + 1);
  }

  return [...scores.entries()].map(([filePath, count]) => ({ filePath, count })).sort((a, b) => b.count - a.count || a.filePath.localeCompare(b.filePath));
}

async function writeArtifact(rootDir, artifactName, payload) {
  await fs.writeFile(getArtifactPath(rootDir, artifactName), JSON.stringify(payload, null, 2));
}

async function readArtifact(rootDir, artifactName) {
  const artifactPath = getArtifactPath(path.resolve(rootDir), artifactName);
  const content = await fs.readFile(artifactPath, 'utf8');
  return JSON.parse(content);
}

async function readArtifactIfExists(rootDir, artifactName) {
  try {
    const artifactPath = getArtifactPath(rootDir, artifactName);
    const content = await fs.readFile(artifactPath, 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function tokenize(query) {
  return query.toLowerCase().split(/[^a-z0-9_./-]+/).map((x) => x.trim()).filter((x) => x.length >= 2);
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

function resolveRelativeImportBoost(imports, baseScores, indexedFileSet) {
  const scores = new Map(baseScores);

  for (const edge of imports) {
    if (!edge?.from || !edge?.to || !edge.to.startsWith('.')) continue;
    const source = scores.get(edge.from);
    if (!source) continue;
    const target = tryResolveRelativeEdge(edge.from, edge.to, indexedFileSet);
    if (!target) continue;

    const existing = scores.get(target) ?? { filePath: target, score: 0, reasons: [], tests: [] };
    existing.score += 1;
    existing.reasons = [...new Set([...existing.reasons, `imported_by:${edge.from}`])];
    scores.set(target, existing);
  }

  return scores;
}

function tryResolveRelativeEdge(fromFilePath, relativeSpecifier, indexedFileSet) {
  const fromDir = path.posix.dirname(fromFilePath);
  const base = path.posix.normalize(path.posix.join(fromDir, relativeSpecifier));
  const attempts = [base, `${base}.js`, `${base}.ts`, `${base}.mjs`, `${base}.cjs`, `${base}/index.js`, `${base}/index.ts`];

  for (const candidate of attempts) {
    if (indexedFileSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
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
