import path from 'node:path';

export function buildRuntimePaths(projectRoot) {
  const runtimeRoot = path.join(projectRoot, '.ukit');
  const storageRoot = path.join(runtimeRoot, 'storage');
  const memoryRoot = path.join(storageRoot, 'memory');
  const memoryV2Dir = path.join(memoryRoot, 'v2');
  const cacheRoot = path.join(storageRoot, 'cache');

  return {
    runtimeRoot,
    storageRoot,
    cacheRoot,
    memoryRoot,
    memoryV2Dir,
    memoryV2RecordsPath: path.join(memoryV2Dir, 'records.json'),
    teeCacheDir: path.join(cacheRoot, 'tee'),
    configPath: path.join(storageRoot, 'config.json'),
    promptCachePath: path.join(cacheRoot, 'prompt-cache.json'),
    compactHistoryPath: path.join(cacheRoot, 'compact-history.json'),
    compactPressurePath: path.join(cacheRoot, 'compact-pressure.json'),
    outputHistoryPath: path.join(cacheRoot, 'output-history.json'),
    userMemoryPath: path.join(memoryRoot, 'user.json'),
    projectsDir: path.join(memoryRoot, 'projects'),
    // Reserved identity hint slot (SPEC §14): a hint only — the user-level
    // registry ~/.ukit/storage/projects/registry.json is the authority.
    projectIdentityPath: path.join(memoryRoot, 'project.json'),
    sessionsDir: path.join(memoryRoot, 'sessions'),
  };
}
