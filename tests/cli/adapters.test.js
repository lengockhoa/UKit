import { describe, it, expect } from 'vitest';
import {
  TOOLS_FLAG_HELP,
  resolveOptionalToolKeys,
  formatSelectedTools,
} from '../../src/cli/adapters.js';

describe('optional adapter parsing', () => {
  it('includes opencode in help text and default selection', () => {
    expect(TOOLS_FLAG_HELP).toContain('opencode');
    expect(resolveOptionalToolKeys(null)).toContain('opencode');
    expect(resolveOptionalToolKeys('all')).toContain('opencode');
  });

  it('supports selecting OpenCode explicitly', () => {
    expect(resolveOptionalToolKeys('claude,opencode')).toEqual(['opencode']);
    expect(formatSelectedTools(['opencode'])).toContain('OpenCode');
  });
});
