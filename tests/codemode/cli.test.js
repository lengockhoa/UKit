// `ukit codemode` command (src/cli/commands/codemode.js): help, status, reset and the refusal of unknown/uninstalled use.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as breaker from '../../template_project/.claude/ukit/codemode/breaker.mjs';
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

  it('status with an open circuit shows its scope, state and retry time (json and human)', async () => {
    const { root } = mkProject();
    const until = Date.now() + 90_000;
    const state = breaker.emptyState();
    breaker.forceOpen(state, 'model:claude|anthropic|m1|sonnet', Date.now(), until, { breaker: { cooldownMs: 60_000 } });
    breaker.forceOpen(state, 'tool:grep', Date.now(), until, { breaker: { cooldownMs: 60_000 } });
    fs.mkdirSync(path.join(root, '.ukit/storage/codemode'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/codemode/policy-state.json'), JSON.stringify(state));
    const s = JSON.parse((await cli(root, ['status', '--json'])).join('\n'));
    const byScope = Object.fromEntries(s.breaker.circuits.map((c) => [c.scope, c]));
    expect(byScope.model).toMatchObject({ state: 'open', until });
    expect(byScope.tool).toMatchObject({ state: 'open' });
    expect(byScope.model.retryAfterMs).toBeGreaterThan(0);
    expect(byScope.model.retryAfterMs).toBeLessThanOrEqual(90_000);
    const text = (await cli(root, ['status'])).join('\n');
    expect(text).toContain('2 not closed');
    expect(text).toMatch(/circuit tool:grep \(scope tool\): open, retry in \d+s \(at \d{4}-\d\d-\d\dT/);
    expect(text).toMatch(/circuit model:claude\|anthropic\|m1\|sonnet \(scope model\): open, retry in (?:8\d|9\d|90)s/);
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
