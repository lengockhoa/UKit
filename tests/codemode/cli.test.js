// `ukit codemode` command (src/cli/commands/codemode.js): help, status, reset and the refusal of unknown/uninstalled use.
import { afterEach, describe, expect, it } from 'vitest';
import { runCodeMode } from '../../src/cli/commands/codemode.js';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

async function cli(projectRoot, argv) {
  const lines = [];
  await runCodeMode({ projectRoot, argv, log: (l) => lines.push(String(l)) });
  return lines;
}

describe('ukit codemode', () => {
  it('prints the usage for no sub-command', async () => {
    const { root } = mkProject();
    const lines = await cli(root, []);
    expect(lines[0]).toBe('Usage: ukit codemode <command>');
    expect(lines.join('\n')).toContain('OFF by default');
  });

  it('status --json reports Code Mode off by default, the runtime used and the registration state', async () => {
    const { root } = mkProject();
    const s = JSON.parse((await cli(root, ['status', '--json'])).join('\n'));
    expect(s.enabled).toBe(false);
    expect(s.runtime).toBe('package');
    expect(typeof s.engine.id).toBe('string');
    expect(typeof s.engine.available).toBe('boolean');
    expect(s.breaker.circuits).toEqual([]);
    expect(s.suspensions).toEqual([]);
    expect(s.registration).toHaveProperty('mcp');
  });

  it('status prints the human summary lines', async () => {
    const { root } = mkProject();
    const text = (await cli(root, ['status'])).join('\n');
    expect(text).toMatch(/^Code Mode: disabled/);
    expect(text).toContain('Breaker: threshold');
    expect(text).toContain('MCP registration:');
  });

  it('reset clears the breaker state and says enabled/disabled is unchanged', async () => {
    const { root } = mkProject();
    expect((await cli(root, ['reset'])).join('\n')).toContain('enabled/disabled is unchanged');
  });

  it('refuses enable when the runtime is not installed, and an unknown sub-command', async () => {
    const { root } = mkProject();
    await expect(cli(root, ['enable'])).rejects.toThrow(/not installed/);
    await expect(cli(root, ['frobnicate'])).rejects.toThrow(/Unknown codemode command: frobnicate/);
  });
});
