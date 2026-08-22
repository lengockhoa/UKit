import { describe, it, expect } from 'vitest';
import {
  TOOLS_FLAG_HELP,
  resolveOptionalToolKeys,
  formatSelectedTools,
} from '../../src/cli/adapters.js';
import { OPTIONAL_ADAPTER_ITEM_IDS } from '../../src/manifest/selectItems.js';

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

  it('TOOLS_FLAG_HELP and default selection drop antigravity', () => {
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,opencode');
    expect(resolveOptionalToolKeys(null)).toEqual(['codex', 'opencode']);
    expect(resolveOptionalToolKeys('all')).toEqual(['codex', 'opencode']);
  });

  it('formatSelectedTools no longer offers Antigravity', () => {
    expect(formatSelectedTools(['codex', 'opencode'])).toBe('Claude Code, OpenAI Codex, OpenCode');
  });

  it('--tools=antigravity throws a removal-specific error', () => {
    let error = null;
    try {
      resolveOptionalToolKeys('antigravity');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('Antigravity');
    expect(error.message).toContain('removed');
    expect(error.message).not.toContain("Unknown tool 'antigravity'");
  });

  it('OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* id', () => {
    expect([...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.includes('antigravity'))).toEqual([]);
  });
});
