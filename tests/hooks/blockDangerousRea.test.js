import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HOOK_MJS = path.join(process.cwd(), 'template_project', '.claude', 'hooks', 'block-dangerous.mjs');

async function run(command) {
  const mod = await import(pathToFileURL(HOOK_MJS).href);
  const payload = { tool_name: 'Bash', tool_input: { command } };
  return mod.runHook({
    payload, payloadText: JSON.stringify(payload), projectRoot: process.cwd(), env: {}, deadlineMs: 3000,
    signal: new AbortController().signal,
  });
}

describe('block-dangerous: direct REA invocation', () => {
  it.each([
    'rea analyze-javascript-application ./app',
    'rea-agents --version',
    'npx rea-agents analyze ./app',
    'npx -y rea-agents@6.7.0 analyze ./app',
    'npx --yes rea-agents analyze x',
    'cd app && rea analyze x',
    'FOO=1 npx rea-agents x',
    'npm exec rea-agents -- x',
    '/tmp/node_modules/.bin/rea-agents x',
  ])('denies %s', async (cmd) => {
    const r = await run(cmd);
    expect(r.stdout).toContain('"permissionDecision":"deny"');
    expect(r.stdout).toContain('ukit rea analyze');
  });

  it.each([
    'ukit rea analyze ./app',
    'ukit rea status --json',
    'node bin/ukit.js rea decide --target app',
    'echo "rea-agents is wrapped by ukit"',
    'git log --grep=rea',
    'cat docs/TECHNICAL_INTELLIGENCE.md',
    'ls area',
  ])('allows %s', async (cmd) => {
    const r = await run(cmd);
    expect(r.stdout).not.toContain('"permissionDecision":"deny"');
  });
});
