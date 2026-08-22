import { describe, it, expect } from 'vitest';
import {
  TOOLS_FLAG_HELP,
  resolveOptionalToolKeys,
  formatSelectedTools,
  toSelectedAdapterItemIds,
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
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,opencode,omp');
    expect(resolveOptionalToolKeys(null)).toEqual(['codex', 'opencode', 'omp']);
    expect(resolveOptionalToolKeys('all')).toEqual(['codex', 'opencode', 'omp']);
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

  it('omp is selectable and in the default set', () => {
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,opencode,omp');
    expect(resolveOptionalToolKeys(null)).toEqual(['codex', 'opencode', 'omp']);
    expect(resolveOptionalToolKeys('claude,omp')).toEqual(['omp']);
    expect(formatSelectedTools(['omp'])).toContain('Oh My Pi');
  });

  it('both omp aliases resolve', () => {
    expect(resolveOptionalToolKeys('omp')).toEqual(['omp']);
    expect(resolveOptionalToolKeys('oh-my-pi')).toEqual(['omp']);
    expect(resolveOptionalToolKeys('OMP')).toEqual(['omp']);
  });

  it('toSelectedAdapterItemIds returns the 11 omp ids', () => {
    expect(toSelectedAdapterItemIds(['omp'])).toEqual([
      'multi-omp-agents-md',
      'multi-omp-rules',
      'multi-omp-config',
      'multi-omp-readme',
      'multi-omp-hook-bridge',
      'multi-omp-agent-bug-debugger',
      'multi-omp-agent-code-reviewer',
      'multi-omp-agent-feature-implementer',
      'multi-omp-agent-handoff-planner',
      'multi-omp-agent-ukit-small-task-maintainer',
      'multi-omp-agent-ukit-vision-analyst',
    ]);
  });

  it('--tools=antigravity remains a clean removal error after adding omp', () => {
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
});
