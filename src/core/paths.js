import path from 'node:path';

export function buildPathConfig({ packageRoot, projectRoot }) {
  return {
    packageRoot,
    projectRoot,
    manifestPath: path.join(packageRoot, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(packageRoot, 'manifests', 'platform.user.yaml'),
    templatesRoot: path.join(packageRoot, 'template_project'),
    userTemplatesRoot: path.join(packageRoot, 'template_user'),
    ukitRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
  };
}
