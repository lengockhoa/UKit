import path from 'node:path';

export function buildPathConfig({ packageRoot, projectRoot }) {
  return {
    packageRoot,
    projectRoot,
    manifestPath: path.join(packageRoot, 'manifests', 'platform.full.yaml'),
    templatesRoot: path.join(packageRoot, 'templates'),
    historyRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'history'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
  };
}
