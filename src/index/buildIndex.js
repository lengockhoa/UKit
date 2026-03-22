import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, getIndexDir, INDEX_ARTIFACTS, normalizeRelative } from './paths.js';

const SOURCE_DIRS = ['src', 'tests', 'manifests'];
const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts']);
const TRACKED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.json', '.yaml', '.yml', '.md']);

export async function buildCodeIndex({ rootDir = process.cwd() } = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const indexDir = getIndexDir(absoluteRoot);

  const allFiles = [];
  for (const sourceDir of SOURCE_DIRS) {
    const dirPath = path.join(absoluteRoot, sourceDir);
    const entries = await collectFiles(dirPath);
    allFiles.push(...entries);
  }

  const fileRecords = allFiles
    .map((absolutePath) => {
      const ext = path.extname(absolutePath).toLowerCase();
      if (!TRACKED_EXTENSIONS.has(ext)) {
        return null;
      }

      const filePath = normalizeRelative(absoluteRoot, absolutePath);
      const domain = filePath.split('/')[0] ?? 'other';

      return {
        filePath,
        domain,
        ext,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.filePath.localeCompare(b.filePath));

  const codeFiles = fileRecords.filter((record) => CODE_EXTENSIONS.has(record.ext));

  const symbols = [];
  const imports = [];

  for (const file of codeFiles) {
    const absolutePath = path.join(absoluteRoot, file.filePath);
    const content = await fs.readFile(absolutePath, 'utf8');
    symbols.push(...extractSymbols(file.filePath, content));
    imports.push(...extractImports(file.filePath, content));
  }

  const testsMap = buildTestsMap(fileRecords);
  const hotspots = await buildHotspots(absoluteRoot);

  await fs.mkdir(indexDir, { recursive: true });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.files, {
    generatedAt: new Date().toISOString(),
    rootDir: absoluteRoot,
    items: fileRecords,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.symbols, {
    generatedAt: new Date().toISOString(),
    rootDir: absoluteRoot,
    items: symbols,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.imports, {
    generatedAt: new Date().toISOString(),
    rootDir: absoluteRoot,
    items: imports,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.testsMap, {
    generatedAt: new Date().toISOString(),
    rootDir: absoluteRoot,
    items: testsMap,
  });
  await writeArtifact(absoluteRoot, INDEX_ARTIFACTS.hotspots, {
    generatedAt: new Date().toISOString(),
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
  };
}

async function collectFiles(dirPath) {
  try {
    const stat = await fs.stat(dirPath);
    if (!stat.isDirectory()) {
      return [];
    }
  } catch {
    return [];
  }

  const result = [];
  const stack = [dirPath];

  while (stack.length > 0) {
    const current = stack.pop();
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }

      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        result.push(fullPath);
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
  const testFiles = fileRecords.filter((file) => file.filePath.startsWith('tests/'));
  const sourceFiles = fileRecords.filter((file) => file.filePath.startsWith('src/'));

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
  const filePattern = /(src\/[A-Za-z0-9_./-]+\.(?:js|ts|mjs|cjs))/g;

  for (const match of content.matchAll(filePattern)) {
    const filePath = match[1];
    scores.set(filePath, (scores.get(filePath) ?? 0) + 1);
  }

  return [...scores.entries()]
    .map(([filePath, count]) => ({ filePath, count }))
    .sort((a, b) => b.count - a.count || a.filePath.localeCompare(b.filePath));
}

async function writeArtifact(rootDir, artifactName, payload) {
  const artifactPath = getArtifactPath(rootDir, artifactName);
  await fs.writeFile(artifactPath, JSON.stringify(payload, null, 2));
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
