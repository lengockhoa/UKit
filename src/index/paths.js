import path from 'node:path';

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

export function getArtifactPath(rootDir, artifactName) {
  return path.join(getIndexDir(rootDir), artifactName);
}

export function normalizeRelative(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}
