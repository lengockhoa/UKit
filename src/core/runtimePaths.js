import path from 'node:path';

export function buildRuntimePaths(projectRoot) {
  const runtimeRoot = path.join(projectRoot, '.ukit');
  const storageRoot = path.join(runtimeRoot, 'storage');
  const memoryRoot = path.join(storageRoot, 'memory');
  const cacheRoot = path.join(storageRoot, 'cache');

  return {
    runtimeRoot,
    storageRoot,
    cacheRoot,
    memoryRoot,
    teeCacheDir: path.join(cacheRoot, 'tee'),
    configPath: path.join(storageRoot, 'config.json'),
    promptCachePath: path.join(cacheRoot, 'prompt-cache.json'),
    compactHistoryPath: path.join(cacheRoot, 'compact-history.json'),
    compactPressurePath: path.join(cacheRoot, 'compact-pressure.json'),
    outputHistoryPath: path.join(cacheRoot, 'output-history.json'),
    userMemoryPath: path.join(memoryRoot, 'user.json'),
    projectsDir: path.join(memoryRoot, 'projects'),
    sessionsDir: path.join(memoryRoot, 'sessions'),
  };
}
