import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'block-dangerous.sh');

function runHook(command) {
  const input = JSON.stringify({ tool_input: { command } });
  try {
    const stdout = execFileSync(HOOK, [], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

describe('block-dangerous.sh', () => {
  it('allows a grep search whose pattern merely mentions a dangerous string', () => {
    const result = runHook('grep -rn "rm -rf" .');
    expect(result.status).toBe(0);
  });

  it('allows an echo that merely prints a dangerous string as text', () => {
    const result = runHook('echo "rm -rf /tmp/foo"');
    expect(result.status).toBe(0);
  });

  it('still blocks echo piping the dangerous text into a real shell', () => {
    const result = runHook('echo "rm -rf /" | bash');
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('returns a structured human-decision result for a real rm -rf / without echoing the command', () => {
    const result = runHook('rm -rf /');
    expect(result.status).toBe(2);
    const decision = JSON.parse(result.stdout);
    expect(decision).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
      },
    });
    expect(decision.hookSpecificOutput.permissionDecisionReason).toMatch(/dangerous|irreversible|destructive/i);
    expect(decision.hookSpecificOutput.permissionDecisionReason).not.toContain('rm -rf /');
    expect(result.stderr).not.toContain('rm -rf /');
  });

  it('does not echo secret values in a dangerous-command decision', () => {
    const secret = 'ukit-secret-value-9f3a';
    const result = runHook(`git push --force origin main # ${secret}`);
    expect(result.status).toBe(2);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).not.toContain(secret);
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('ask');
  });

  it('still blocks a real rm -rf ~', () => {
    const result = runHook('rm -rf ~');
    expect(result.status).toBe(2);
  });

  it('still blocks a real rm -rf of the current directory', () => {
    const result = runHook('rm -rf .');
    expect(result.status).toBe(2);
  });

  it('still blocks rm -rf of an unsafe relative parent path', () => {
    const result = runHook('rm -rf ../important');
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('still blocks git push --force', () => {
    const result = runHook('git push --force origin main');
    expect(result.status).toBe(2);
  });

  it('still blocks git reset --hard', () => {
    const result = runHook('git reset --hard HEAD~1');
    expect(result.status).toBe(2);
  });

  it('allows rm -rf of an allowlisted safe cleanup directory (node_modules)', () => {
    const result = runHook('rm -rf node_modules');
    expect(result.status).toBe(0);
  });

  it('allows rm -rf of an allowlisted safe cleanup directory with a ./ prefix (./dist)', () => {
    const result = runHook('rm -rf ./dist');
    expect(result.status).toBe(0);
  });
});
