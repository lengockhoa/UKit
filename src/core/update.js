import { spawnSync as defaultSpawnSync } from 'node:child_process';

export const UKIT_PACKAGE_NAME = '@ngockhoale/ukit';

export function updateUkit({ spawnSync = defaultSpawnSync } = {}) {
  const result = spawnSync('npm', ['install', '-g', UKIT_PACKAGE_NAME], {
    stdio: 'inherit',
  });

  if (result.error) {
    throw new Error(`Failed to run npm install -g ${UKIT_PACKAGE_NAME}: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`npm install -g ${UKIT_PACKAGE_NAME} exited with code ${result.status}`);
  }

  return result;
}
