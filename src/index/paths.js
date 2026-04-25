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
};

export const INDEX_SCHEMA_VERSION = 6;

export function getIndexDir(rootDir) {
  return path.join(rootDir, '.cache', 'index');
}

export function getArtifactPath(rootDir, artifactName) {
  return path.join(getIndexDir(rootDir), artifactName);
}

export function normalizeRelative(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}
