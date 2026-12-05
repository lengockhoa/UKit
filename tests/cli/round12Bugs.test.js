// round12Bugs.test.js - CLI entrypoint injection gaps.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/cli/commands/update.js', () => ({ runUpdate: vi.fn().mockResolvedValue(undefined) }));

import { runCli } from '../../src/cli/index.js';
import { runUpdate } from '../../src/cli/commands/update.js';

describe('round 12: cli routing honours injected projectRoot', () => {
  it('update receives the injected projectRoot as cwd', async () => {
    await runCli({ argv: ['update', '--no-install'], packageRoot: '/pkg', projectRoot: '/injected/proj', packageVersion: '1.0.0' });
    expect(runUpdate).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/injected/proj' }));
  });
});
