import path from 'node:path';

export function buildPathConfig({ packageRoot, projectRoot }) {
  return {
    packageRoot,
    projectRoot,
    manifestPath: path.join(packageRoot, 'manifests', 'platform.full.yaml'),
    templatesRoot: path.join(packageRoot, 'templates'),
    ukitRoot: path.join(projectRoot, 'ukit', '.ukit'),
    backupsRoot: path.join(projectRoot, 'ukit', '.ukit', 'backups'),
    historyRoot: path.join(projectRoot, 'ukit', '.ukit', 'history'),
    installMetaPath: path.join(projectRoot, 'ukit', '.ukit', 'install.json'),
  };
}
