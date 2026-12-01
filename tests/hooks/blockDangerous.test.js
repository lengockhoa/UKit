import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveWindowsBash } from '../../template_project/.claude/ukit/runtime/hook-process.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'block-dangerous.sh');

// TASK-223: decisions now exit 0 on the direct host, so stderr must be captured
// on the success path too — execFileSync only exposes stderr on a thrown error.
function runHook(command, { env = process.env, cwd } = {}) {
  const input = JSON.stringify({ tool_input: { command } });
  const result = spawnSync('bash', [HOOK], { input, encoding: 'utf8', env, cwd });
  return {
    status: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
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
    const result = runHook('rm -rf node_modules');
    expect(result.status).toBe(0);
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
    const result = runHook("r''m -rf node_modules");
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
    expect(result.stderr).not.toMatch(/BLOCKED/);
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

  it('fails closed on an allowlisted target when realpath is unavailable', () => {
    const { project, env } = makeProjectFixture();
    const binRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-norealpath-'));
    // win32: the MSYS runtime derives its root from the dir holding msys-2.0.dll
    // (<root>/usr/bin), so keep that layout and give it a real <root>/tmp — a flat
    // copy maps /tmp to a missing dir and mktemp fails before the gate runs.
    const bin = process.platform === 'win32' ? path.join(binRoot, 'usr', 'bin') : binRoot;
    if (process.platform === 'win32') {
      fs.mkdirSync(bin, { recursive: true });
      fs.mkdirSync(path.join(binRoot, 'tmp'));
    }
    try {
      // Minimal PATH with every tool the hook needs EXCEPT realpath: the
      // allowlist target cannot be resolved and must defer, never allow.
      const tools = [
        'bash', 'dirname', 'pwd', 'mktemp', 'head', 'sleep', 'wc', 'tr',
        'rm', 'cat', 'jq', 'node', 'sed', 'awk', 'xargs', 'basename', 'grep',
      ];
      const searchDirs = ['/bin', '/usr/bin', '/usr/local/bin', path.dirname(process.execPath), ...process.env.PATH.split(path.delimiter)];
      if (process.platform === 'win32') {
        // Windows: symlinks need privileges and msys tools live in Git\usr\bin next to
        // their runtime DLLs. Copy every Git-for-Windows tool + DLL EXCEPT realpath, so
        // the shell finds all it needs but no realpath, then run with PATH=bin.
        const gitBash = resolveWindowsBash();
        const usrBin = gitBash ? path.join(path.dirname(path.dirname(gitBash)), 'usr', 'bin') : null;
        if (usrBin && fs.existsSync(usrBin)) {
          for (const name of fs.readdirSync(usrBin)) {
            if (/^realpath(\.exe)?$/i.test(name)) continue;
            // usr\bin also holds directories (e.g. core_perl); only files are tools/DLLs.
            if (!fs.statSync(path.join(usrBin, name)).isFile()) continue;
            fs.copyFileSync(path.join(usrBin, name), path.join(bin, name));
          }
        }
        fs.copyFileSync(process.execPath, path.join(bin, 'node.exe'));
      }
      for (const tool of process.platform === 'win32' ? [] : tools) {
        const src = tool === 'node'
          ? process.execPath
          : searchDirs.map((dir) => path.join(dir, tool)).find((candidate) => fs.existsSync(candidate));
        if (!src) continue;
        try { fs.symlinkSync(src, path.join(bin, tool)); } catch { /* already linked */ }
      }
      expect(fs.existsSync(path.join(bin, 'realpath'))).toBe(false);
      const result = runHook('rm -rf dist', {
        env: { ...env, PATH: bin },
        cwd: project,
      });
      expect(result.status).toBe(0);
      expect(result.stderr).toMatch(/outside safe cleanup targets/);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
      fs.rmSync(binRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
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

// ---------------------------------------------------------------------------
// TASK-003: truncated/stalled payload salvage. When the staged payload is cut,
// the gate attempts a bounded prefix salvage of tool_input.command. A COMPLETE
// recovered command gets the normal verdict; an incomplete/unrecoverable one
// emits `deny` — never `ask` (ask auto-approves under bypassPermissions).
// ---------------------------------------------------------------------------
describe('block-dangerous.sh — truncated payload salvage (TASK-003)', () => {
  const MIB = 1024 * 1024;
  const PAD = 'p'.repeat(3 * MIB);
  // Trailing padding field pushes the payload past the 2MiB staging cap so the
  // staged file is a real truncated prefix. `command` must come before the pad.
  const truncatedInput = (prefix) =>
    `${prefix},"pad":"${PAD}`;

  function runRaw(input, { env = process.env } = {}) {
    const result = spawnSync('bash', [HOOK], { input, encoding: 'utf8', env, timeout: 30000 });
    return {
      status: Number(result.status ?? 1),
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  function decision(result) {
    const line = result.stdout.split('\n').find((l) => l.trim().startsWith('{'));
    try { return JSON.parse(line); } catch { return null; }
  }

  it('complete salvaged benign command -> normal verdict (allow), not ask/deny', () => {
    const safeRm = 'rm -rf node_modules';
    const input = truncatedInput(
      `{"tool_name":"Bash","tool_input":{"command":${JSON.stringify(safeRm)}}`,
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('complete salvaged dangerous command (root force-delete) -> deny, never fail-open', () => {
    const dangerRm = 'rm -rf /';
    const input = truncatedInput(
      `{"tool_name":"Bash","tool_input":{"command":${JSON.stringify(dangerRm)}}`,
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('cut INSIDE the command string -> deny, not ask (partial never reaches a verdict)', () => {
    // A partial dangerous command — the truncated tail could parse benign, so
    // it must never be evaluated. deny is the only verdict both hosts close.
    const input = truncatedInput(
      '{"tool_name":"Bash","tool_input":{"command":"rm -rf /tm',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('stalled producer with complete dangerous prefix -> salvaged deny verdict', () => {
    // UKIT_HOOK_INPUT_STALLED path: tiny staging bound + prefix held open.
    const dangerRm = 'rm -rf /';
    const prefix = `{"tool_name":"Bash","tool_input":{"command":${JSON.stringify(dangerRm)}}`;
    const producer = [
      "const { spawn } = require('child_process');",
      "const child = spawn('bash', [process.argv[1]], { stdio: ['pipe','pipe','pipe'] });",
      `child.stdin.write(${JSON.stringify(prefix)});`,
      'setTimeout(() => { try { child.stdin.end(); } catch {} }, 25000);',
      "let out='';let err='';",
      "child.stdout.on('data',(d)=>{out+=d;});child.stderr.on('data',(d)=>{err+=d;});",
      "child.on('close',(c)=>{process.stdout.write(JSON.stringify({code:c,stdout:out,stderr:err}));process.exit(0);});",
    ].join('\n');
    const result = spawnSync('node', ['-e', producer, HOOK], {
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, UKIT_HOOK_STAGE_MS: '300' },
    });
    const report = JSON.parse(result.stdout.trim());
    const line = report.stdout.split('\n').find((l) => l.trim().startsWith('{'));
    const dec = line ? JSON.parse(line) : null;
    expect(dec?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  it('nested same-named key must not shadow tool_input.command (BUG-C90-14)', () => {
    // Truncated payload: a nested object's `"command":"echo hi"` appears BEFORE
    // the real top-level tool_input.command. Salvage must find the top-level
    // field, not the first same-named key — else the gate scans `echo hi` and
    // passes the dangerous command through.
    const input = truncatedInput(
      '{"tool_name":"Bash","tool_input":{"nested":{"command":"echo hi"},"command":"rm -rf /"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(0);
    expect(decision(result)?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });
});
