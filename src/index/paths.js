import path from 'node:path';

export const INDEX_ARTIFACTS = {
  meta: 'meta.json',
  files: 'files.json',
  symbols: 'symbols.json',
  imports: 'imports.json',
  calls: 'calls.json',
  testsMap: 'tests-map.json',
  hotspots: 'hotspots.json',
  archetypes: 'archetypes.json',
  relations: 'relations.json',
  analogs: 'analogs.json',
  cochange: 'cochange.json',
  codegraph: 'codegraph.json',
};

// v9: symbols.json gains global-registered ('global') and Vue 'method' rows,
// SQL 'column' rows with parent/schema, and calls.json gains per-object SQL
// reference records — a v8 cached artifact must not be reused for unchanged
// files or the new extractions silently vanish.
// v10: symbols.json gains unexported function/class ('local-function', 'local-class'),
// function-expression consts, class 'method' rows and TS interface/enum/type ('type') rows.
// v14: class method rows carry parent (owning class); see index-core.mjs.
// v12: file records and the source fingerprint carry a content sha256, so an
// edit that keeps size and mtime is no longer served from a stale index.
export const INDEX_SCHEMA_VERSION = 19;
// Files above this size are fingerprinted by size+mtime only (sha256 null) —
// the same cap the native backend applies, so both backends agree.
export const MAX_CONTENT_HASH_BYTES = 8 * 1024 * 1024;

export function getIndexDir(rootDir) {
  return path.join(rootDir, '.cache', 'index');
}

export function getArtifactPath(rootDir, artifactName) {
  return path.join(getIndexDir(rootDir), artifactName);
}

export function normalizeRelative(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}

export function isLikelyTestFilePath(rawFilePath) {
  const filePath = String(rawFilePath).replace(/\\/g, '/');
  const lower = filePath.toLowerCase();
  return (
    lower.startsWith('__tests__/')
    || lower.startsWith('test/')
    || lower.startsWith('tests/')
    || lower.startsWith('spec/')
    || lower.startsWith('specs/')
    || lower.includes('/__tests__/')
    || lower.includes('/test/')
    || lower.includes('/tests/')
    || lower.includes('/spec/')
    || lower.includes('/specs/')
    || lower.endsWith('.test.js')
    || lower.endsWith('.test.ts')
    || lower.endsWith('.test.vue')
    || lower.endsWith('.test.tsx')
    || lower.endsWith('.test.jsx')
    || lower.endsWith('.test.mjs')
    || lower.endsWith('.test.cjs')
    || lower.endsWith('.spec.js')
    || lower.endsWith('.spec.ts')
    || lower.endsWith('.spec.vue')
    || lower.endsWith('.spec.tsx')
    || lower.endsWith('.spec.jsx')
    || lower.endsWith('.spec.mjs')
    || lower.endsWith('.spec.cjs')
    || /(?:_test\.(?:go|py|rb|rs)|_spec\.rb|(?:^|\/)test_[^/]+\.py|[a-z0-9]Tests?\.(?:java|cs|php))$/.test(filePath)
  );
}
