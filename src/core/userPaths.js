import os from 'node:os';
import path from 'node:path';

export function buildUserPaths({ homeDir = os.homedir() } = {}) {
  const userRoot = path.join(homeDir, '.ukit');
  const storageRoot = path.join(userRoot, 'storage');
  const memoryRoot = path.join(storageRoot, 'memory');
  const memoryV2Dir = path.join(memoryRoot, 'v2');

  return {
    homeDir,
    userRoot,
    storageRoot,
    configPath: path.join(storageRoot, 'config.json'),
    playbooksDir: path.join(userRoot, 'playbooks'),
    memoryRoot,
    memoryV2Dir,
    memoryV2RecordsPath: path.join(memoryV2Dir, 'records.json'),
    installMetaPath: path.join(userRoot, 'install.json'),
  };
}
