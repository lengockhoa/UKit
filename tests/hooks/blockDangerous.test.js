import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveWindowsBash } from '../../template_project/.claude/ukit/runtime/hook-process.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'block-dangerous.mjs');

// TASK-223: decisions now exit 0 on the direct host, so stderr must be captured
// on the success path too — execFileSync only exposes stderr on a thrown error.
function runHook(command, { env = process.env, cwd } = {}) {
  const input = JSON.stringify({ tool_input: { command } });
  const result = spawnSync('node', [HOOK], { input, encoding: 'utf8', env, cwd });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('block-dangerous.mjs (CLI via test helper)', () => {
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
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('returns a structured human-decision result for a real rm -rf / without echoing the command', () => {
    const result = runHook('rm -rf /');
    expect(result.status).toBe(0);
    const decision = JSON.parse(result.stdout);
    expect(decision).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
      },
    });
    expect(decision.hookSpecificOutput.permissionDecisionReason).toMatch(/dangerous|irreversible|destructive/i);
    expect(decision.hookSpecificOutput.permissionDecisionReason).not.toContain('rm -rf /');
    expect(result.stderr).not.toContain('rm -rf /');
  });

  it('does not echo secret values in a dangerous-command decision', () => {
    const secret = 'ukit-secret-value-9f3a';
    const result = runHook(`git push --force origin main # ${secret}`);
    expect(result.status).toBe(0);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).not.toContain(secret);
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });

  it('still blocks a real rm -rf ~', () => {
    const result = runHook('rm -rf ~');
    expect(result.status).toBe(0);
  });

  it('still blocks a real rm -rf of the current directory', () => {
    const result = runHook('rm -rf .');
    expect(result.status).toBe(0);
  });

  it('still blocks rm -rf of an unsafe relative parent path', () => {
    const result = runHook('rm -rf ../important');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('still blocks git push --force', () => {
    const result = runHook('git push --force origin main');
    expect(result.status).toBe(0);
  });

  it('still blocks git reset --hard', () => {
    const result = runHook('git reset --hard HEAD~1');
    expect(result.status).toBe(0);
  });

  it('allows rm -rf of an allowlisted safe cleanup directory (node_modules)', () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-nm-'));
    try {
      fs.mkdirSync(path.join(project, 'node_modules'));
      const env = { ...process.env, CLAUDE_PROJECT_DIR: project };
      const result = runHook('rm -rf node_modules', { env, cwd: project });
      expect(result.status).toBe(0);
      expect(result.stderr).not.toMatch(/BLOCKED/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  it('still allows a plain ls -la (no dangerous words)', () => {
    const result = runHook('ls -la');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
    expect(result.stderr).not.toMatch(/BLOCKED/);
  });

  // ---------------------------------------------------------------------------
  // BUG-C90-04 (FR-001): shell word-0 quote/backslash splices — `r''m`, `r""m`,
  // `\rm` — all form the single shell word `rm`. The literal token comparison
  // must normalize quotes/escapes before comparing, or the deny gate is a
  // fail-open on exactly the destructive command it exists to stop.
  // ---------------------------------------------------------------------------
  it.each([
    ["empty-quote splice r''m", "r''m -rf /tmp/x"],
    ['empty-quote splice r""m', 'r""m -rf /tmp/x'],
    ['backslash-splice \\rm', '\\rm -rf /tmp/x'],
    ['interior backslash r\\m', 'r\\m -rf /tmp/x'],
    ["splice as a later segment", "ls -la; r''m -rf /tmp/x"],
  ])('blocks quote/escape-spliced rm word-0: %s', (_name, command) => {
    const result = runHook(command);
    expect(result.status).toBe(0);
    // Denied either by the dangerous-pattern table (\rm still contains the
    // literal "rm -rf /" substring) or by the normalized rm segment analysis.
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('still allows a quote-spliced rm targeting an allowlisted dir', () => {
    // Fixture project with a REAL node_modules dir: the containment gate
    // (TASK-013) correctly blocks a symlinked node_modules (git worktrees often
    // symlink it), so the repo checkout itself is not a deterministic fixture.
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-splice-'));
    try {
      fs.mkdirSync(path.join(project, 'node_modules'));
      const env = { ...process.env, CLAUDE_PROJECT_DIR: project };
      const result = runHook("r''m -rf node_modules", { env, cwd: project });
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('');
      expect(result.stderr).not.toMatch(/BLOCKED/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  it('allows rm -rf of an allowlisted safe cleanup directory with a ./ prefix (./dist)', () => {
    const result = runHook('rm -rf ./dist');
    expect(result.status).toBe(0);
  });

  // 2026-09-10 audit regressions: the old single-token flag regex only recognized
  // joined flags (-rf/-fr) or two enumerated long-form pairs, and the allowlist was
  // tested against the WHOLE command, so one safe word legitimised every sibling target.
  it('blocks split short flags: rm -r -f /x', () => {
    const result = runHook('rm -r -f /x');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks mixed long/short split flags: rm --force -r /x', () => {
    const result = runHook('rm --force -r /x');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks split long flags: rm --recursive --force /x', () => {
    const result = runHook('rm --recursive --force /x');
    expect(result.status).toBe(0);
  });

  it('blocks an unsafe sibling next to an allowlisted target: rm -rf dist /', () => {
    const result = runHook('rm -rf dist /');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks a non-allowlisted sibling next to a safe target: rm -rf build/ src/', () => {
    const result = runHook('rm -rf build/ src/');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/outside safe cleanup targets/);
  });

  it('blocks a wrapped rm against an absolute path inside quotes', () => {
    const result = runHook('bash -c "rm -r -f /etc/x"');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('blocks when only the second segment of a compound command is unsafe', () => {
    const result = runHook('rm -rf dist && rm -r -f /');
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Unsafe delete target/);
  });

  it('still allows a compound command whose rm segments are all allowlisted', () => {
    const result = runHook('rm -rf node_modules && rm -r -f ./dist');
    expect(result.status).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // TASK-013: canonical-path containment for the safe-cleanup allowlist. A
  // name-allowlisted target (`dist`, `build`, …) must ALSO resolve — via
  // realpath — inside realpath(projectRoot); symlinked or parent-escaping
  // targets downgrade the segment to the generic verdict (defer/deny), never
  // allow. Missing realpath fails closed.
  // ---------------------------------------------------------------------------

  function makeProjectFixture() {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-proj-'));
    return { project, env: { ...process.env, CLAUDE_PROJECT_DIR: project } };
  }

  it('allows rm -rf dist where dist is a real directory inside the project', () => {
    const { project, env } = makeProjectFixture();
    try {
      fs.mkdirSync(path.join(project, 'dist'));
      const result = runHook('rm -rf dist', { env, cwd: project });
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('');
      expect(result.stderr).not.toMatch(/BLOCKED/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  it('blocks rm -rf dist where dist is a symlink escaping the project root', () => {
    const { project, env } = makeProjectFixture();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-outside-'));
    try {
      fs.symlinkSync(outside, path.join(project, 'dist'));
      const result = runHook('rm -rf dist', { env, cwd: project });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/outside safe cleanup targets/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('blocks an allowlisted name containing a .. segment (rm -rf dist/../outside-name)', () => {
    const { project, env } = makeProjectFixture();
    try {
      fs.mkdirSync(path.join(project, 'dist'));
      fs.mkdirSync(path.join(project, 'outside-name'));
      const result = runHook('rm -rf dist/../outside-name', { env, cwd: project });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/outside safe cleanup targets/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  it('keeps existing deny verdicts and requires every rm target to be contained', () => {
    const { project, env } = makeProjectFixture();
    try {
      const root = runHook('rm -rf /', { env, cwd: project });
      expect(root.stderr).toMatch(/BLOCKED/);
      const home = runHook('rm -rf ~', { env, cwd: project });
      expect(home.stderr).toMatch(/BLOCKED/);
      const abs = runHook('rm -rf /etc/x', { env, cwd: project });
      expect(abs.stderr).toMatch(/BLOCKED/);
      // node_modules is allowlisted+contained, pkg/ is not — mixed verdict blocks.
      fs.mkdirSync(path.join(project, 'node_modules'));
      fs.mkdirSync(path.join(project, 'pkg'));
      const mixed = runHook('rm -rf node_modules pkg/', { env, cwd: project });
      expect(mixed.stderr).toMatch(/outside safe cleanup targets/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  it('still blocks dangerous commands when jq is unavailable (stock macOS)', () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-no-jq-'));
    try {
      const fakeJq = path.join(bin, 'jq');
      fs.writeFileSync(fakeJq, '#!/bin/sh\nexit 127\n');
      fs.chmodSync(fakeJq, 0o755);
      const result = runHook('rm -r -f /x', { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/Unsafe delete target/);
    } finally {
      fs.rmSync(bin, { recursive: true, force: true });
    }
  });
});
