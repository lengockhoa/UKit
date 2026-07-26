import { describe, it, expect, vi } from 'vitest';
import { updateUkit, UKIT_PACKAGE_NAME } from '../../src/core/update.js';

describe('updateUkit', () => {
  it('runs npm install -g @ngockhoale/ukit', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 0, error: null });

    updateUkit({ spawnSync });

    expect(spawnSync).toHaveBeenCalledWith(
      'npm',
      ['install', '-g', UKIT_PACKAGE_NAME],
      expect.objectContaining({ stdio: 'inherit' }),
    );
  });

  it('throws when the child process fails to spawn', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: null, error: new Error('ENOENT') });

    expect(() => updateUkit({ spawnSync })).toThrow('Failed to run npm install -g');
  });

  it('throws when npm exits with a non-zero status', () => {
    const spawnSync = vi.fn().mockReturnValue({ status: 1, error: null });

    expect(() => updateUkit({ spawnSync })).toThrow('exited with code 1');
  });
});
