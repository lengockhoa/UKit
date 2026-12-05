import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  TOOLS_FLAG_HELP,
  ADAPTER_BY_KEY,
  resolveOptionalToolKeys,
  formatSelectedTools,
  toSelectedAdapterItemIds,
} from '../../src/cli/adapters.js';
import { OPTIONAL_ADAPTER_ITEM_IDS } from '../../src/manifest/selectItems.js';

describe('optional adapter parsing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has no opencode key or alias in the registry', () => {
    expect(ADAPTER_BY_KEY.get('opencode')).toBeUndefined();
    expect(TOOLS_FLAG_HELP).not.toContain('opencode');
    expect(resolveOptionalToolKeys(null)).not.toContain('opencode');
    expect(resolveOptionalToolKeys('all')).not.toContain('opencode');
  });

  it('--tools=opencode warns on stderr and is ignored (exit 0, no throw)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(resolveOptionalToolKeys('opencode')).toEqual([]);
    expect(resolveOptionalToolKeys('claude,opencode')).toEqual([]);
    expect(resolveOptionalToolKeys('codex,opencode')).toEqual(['codex']);
    expect(resolveOptionalToolKeys('open-code')).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls.flat().join(' ')).toMatch(/opencode/i);
  });

  it('TOOLS_FLAG_HELP and default selection drop antigravity and opencode', () => {
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,omp');
    expect(resolveOptionalToolKeys(null)).toEqual(['codex', 'omp']);
    expect(resolveOptionalToolKeys('all')).toEqual(['codex', 'omp']);
  });

  it('formatSelectedTools no longer offers Antigravity or OpenCode', () => {
    expect(formatSelectedTools(['codex'])).toBe('Claude Code, OpenAI Codex');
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

  it('OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* or multi-opencode-* id', () => {
    expect([...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.includes('antigravity'))).toEqual([]);
    expect([...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.includes('opencode'))).toEqual([]);
  });

  it('omp is selectable and in the default set', () => {
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,omp');
    expect(resolveOptionalToolKeys(null)).toEqual(['codex', 'omp']);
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
      'multi-omp-agent-ukit-deep-reasoner',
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
