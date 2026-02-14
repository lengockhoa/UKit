import path from 'node:path';

export function buildPathConfig({ packageRoot, projectRoot }) {
  return {
    packageRoot,
    projectRoot,
    manifestPath: path.join(packageRoot, 'manifests', 'platform.full.yaml'),
    templatesRoot: path.join(packageRoot, 'templates'),
    ukitRoot: path.join(projectRoot, '.claude', 'ukit'),
    backupsRoot: path.join(projectRoot, '.claude', 'ukit', 'backups'),
    historyRoot: path.join(projectRoot, '.claude', 'ukit', 'history'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', 'install.json'),
  };
}
