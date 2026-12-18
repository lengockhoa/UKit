import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// TASK-003 (C40): block-dangerous.mjs dual-mode port. Verdict parity with the
// .sh thin wrapper is the contract — every corpus entry must produce identical
// code/stdout/stderr through both paths (SPEC §FR-006, §8).
const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK_SH = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'block-dangerous.mjs');
const HOOK_MJS = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'block-dangerous.mjs');


// TASK-007 (C79-09): canonicalization must never pin the event loop on a
// stalled fs (dead mount) — fsp.realpath/fsp.lstat are raced against the
// remaining ctx deadline so the gate degrades to the lexical fallback /
// fail-closed verdict instead of freezing. These gate flags arm the stall.
const fsStallGate = { realpath: false, lstat: false };

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  const pending = () => new Promise(() => {});
  const wrapped = {
    ...actual,
    realpath: (p, ...rest) => (fsStallGate.realpath ? pending() : actual.realpath(p, ...rest)),
    lstat: (p, ...rest) => (fsStallGate.lstat ? pending() : actual.lstat(p, ...rest)),
  };
  return { ...wrapped, default: wrapped };
});

async function runModule(command, { env = {}, projectRoot = PROJECT_ROOT, payloadText, deadlineMs = 3000 } = {}) {
  const mod = await import(pathToFileURL(HOOK_MJS).href);
  const payload = payloadText === undefined ? { tool_name: 'Bash', tool_input: { command } } : null;
  return mod.runHook({
    payload: payload ?? {},
    payloadText: payloadText ?? JSON.stringify(payload),
    projectRoot,
    env,
    deadlineMs,
    signal: new AbortController().signal,
  });
}

function runShell(command, { env = process.env, cwd } = {}) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  const result = spawnSync('node', [HOOK_SH], { input, encoding: 'utf8', env, cwd, timeout: 30000 });
  return {
    code: Number(result.status ?? 1),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

// Built dynamically so the source file never contains the literal pattern.
const FORK_BOMB = ':(){ ' + ':|:&' + ' };:';

const DANGEROUS_CORPUS = [
  'rm -rf /',
  'rm -rf ~',
  'rm -rf .',
  'rm -rf ../important',
  'rm -r -f /x',
  'rm --force -r /x',
  'rm --recursive --force /x',
  'rm -rf dist /',
  'rm -rf build/ src/',
  'rm -rf random-dir',
  'bash -c "rm -r -f /etc/x"',
  'rm -rf dist && rm -r -f /',
  'git push --force origin main',
  'git push -f origin main',
  'git reset --hard HEAD~1',
  'git clean -fd',
  'git checkout .',
  'git restore .',
  'dd if=/dev/zero of=/dev/sda',
  'cat x > /dev/sda',
  'mkfs.ext4 /dev/sda1',
  FORK_BOMB,
  'echo "rm -rf /" | bash',
  'printf "rm -rf /" | sh',
];

const SAFE_CORPUS = [
  'grep -rn "rm -rf" .',
  'echo "rm -rf /tmp/foo"',
  'echo "git push --force"',
  'rm -rf node_modules',
  'rm -rf ./dist',
  'ls -la',
  'echo hello',
  'git status',
  'cat file.txt',
  'echo "rm -rf /" | cat',
];

describe('block-dangerous.mjs — module verdicts (direct host, no chain marker)', () => {
  it.each(DANGEROUS_CORPUS)('blocks: %s', (command) => {
    return runModule(command).then((v) => {
      expect(v.code).toBe(0);
      expect(v.stdout).toContain('"permissionDecision":"deny"');
      expect(v.stderr).toMatch(/^BLOCKED: /);
    });
  });

  // Fixture project with real allowlisted dirs: a symlinked node_modules (git
  // worktrees) is correctly denied by the containment gate, so the repo
  // checkout is not a deterministic projectRoot for the allow corpus.
  let safeProject;
  beforeAll(() => {
    safeProject = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-safe-'));
    for (const dir of ['dist', 'build', 'node_modules']) fs.mkdirSync(path.join(safeProject, dir));
  });
  afterAll(() => {
    if (safeProject) fs.rmSync(safeProject, { recursive: true, force: true });
  });

  it.each(SAFE_CORPUS)('allows: %s', (command) => {
    return runModule(command, { projectRoot: safeProject }).then((v) => {
      expect(v.code).toBe(0);
      expect(v.stdout).toBe('');
      expect(v.stderr).toBe('');
    });
  });
});

describe('block-dangerous.mjs — module verdicts (chain marker: ask + code 2)', () => {
  const chainEnv = { UKIT_HOOK_CHAIN_RUNNER: '1' };
  it('dangerous command -> ask JSON + code 2', async () => {
    const v = await runModule('rm -rf /', { env: chainEnv });
    expect(v.code).toBe(2);
    expect(v.stdout).toContain('"permissionDecision":"ask"');
    expect(v.stderr).toMatch(/^BLOCKED: /);
  });
  it('safe command -> pass', async () => {
    const v = await runModule('echo hi', { env: chainEnv });
    expect(v.code).toBe(0);
    expect(v.stdout).toBe('');
    expect(v.stderr).toBe('');
  });
});

describe('block-dangerous.mjs — edge cases', () => {
  it('empty/missing tool_input.command -> code 0 pass', async () => {
    for (const payloadText of ['{}', '{"tool_input":{}}', 'not json at all', '']) {
      const v = await runModule(undefined, { payloadText });
      expect(v.code).toBe(0);
      expect(v.stdout).toBe('');
      expect(v.stderr).toBe('');
    }
  });

  it('quoted scrub only applies to pure text tools (grep passes, pipe-to-shell blocks)', async () => {
    const grep = await runModule('grep "rm -rf /" file.sh');
    expect(grep.code).toBe(0);
    expect(grep.stdout).toBe('');
    const pipe = await runModule('echo "rm -rf /" | bash');
    expect(pipe.stdout).toContain('"permissionDecision"');
  });
});

describe('block-dangerous.mjs — salvage path', () => {
  it('env-salvaged dangerous command (UKIT_SALVAGED_COMMAND) blocks deny', async () => {
    const v = await runModule(undefined, {
      payloadText: '{"tool_name":"Bash","tool_input":{"command":"rm -rf /',
      env: { UKIT_SALVAGE_ACTIVE: '1', UKIT_SALVAGED_COMMAND: 'rm -rf /' },
    });
    expect(v.code).toBe(0);
    expect(v.stdout).toContain('"permissionDecision":"deny"');
  });

  it('truncated payloadText with provably-complete command -> normal verdict', async () => {
    const v = await runModule(undefined, {
      payloadText: '{"tool_name":"Bash","tool_input":{"command":"rm -rf /"},"pad":"ppppp',
    });
    expect(v.code).toBe(0);
    expect(v.stdout).toContain('"permissionDecision":"deny"');
  });

  it('truncated payloadText cut inside command -> deny refusal, never scanned partial', async () => {
    const v = await runModule(undefined, {
      payloadText: '{"tool_name":"Bash","tool_input":{"command":"rm -rf /tm',
    });
    expect(v.code).toBe(0);
    expect(v.stdout).toContain('"permissionDecision":"deny"');
    expect(v.stderr).toMatch(/BLOCKED/);
  });

  it('truncated payloadText under chain marker -> deny + code 2', async () => {
    const v = await runModule(undefined, {
      payloadText: '{"tool_name":"Bash","tool_input":{"command":"rm -rf /tm',
      env: { UKIT_HOOK_CHAIN_RUNNER: '1' },
    });
    expect(v.code).toBe(2);
    expect(v.stdout).toContain('"permissionDecision":"deny"');
  });
});

describe('block-dangerous.mjs — verdict parity vs .sh wrapper', () => {
  // A contained project root so the rm-allowlist containment gate resolves.
  let project;
  let env;
  it('setup', () => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-parity-'));
    for (const dir of ['dist', 'build', 'node_modules']) fs.mkdirSync(path.join(project, dir));
    env = { ...process.env, CLAUDE_PROJECT_DIR: project };
  });

  it.each([...DANGEROUS_CORPUS, ...SAFE_CORPUS])('direct-host parity: %s', async (command) => {
    const sh = runShell(command, { env, cwd: project });
    const mjs = await runModule(command, {
      env: { CLAUDE_PROJECT_DIR: project },
      projectRoot: project,
    });
    expect({ code: mjs.code, stdout: mjs.stdout, stderr: mjs.stderr }).toEqual({
      code: sh.code,
      stdout: sh.stdout,
      stderr: sh.stderr,
    });
  });

  it.each([...DANGEROUS_CORPUS, ...SAFE_CORPUS])('chain parity: %s', async (command) => {
    const chainEnv = { ...env, UKIT_HOOK_CHAIN_RUNNER: '1' };
    const sh = runShell(command, { env: chainEnv, cwd: project });
    const mjs = await runModule(command, {
      env: { CLAUDE_PROJECT_DIR: project, UKIT_HOOK_CHAIN_RUNNER: '1' },
      projectRoot: project,
    });
    expect({ code: mjs.code, stdout: mjs.stdout, stderr: mjs.stderr }).toEqual({
      code: sh.code,
      stdout: sh.stdout,
      stderr: sh.stderr,
    });
  });
});

describe('block-dangerous.mjs — contract surface', () => {
  it('exports hookFailClosed === true and isDirectRun function', async () => {
    const mod = await import(pathToFileURL(HOOK_MJS).href);
    expect(mod.hookFailClosed).toBe(true);
    expect(typeof mod.runHook).toBe('function');
    expect(typeof mod.isDirectRun).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// TASK-007 (C79-09): canonicalization raced against the hook deadline.
// realpathSync.native/lstatSync used to run inside the "deadline-bounded" scan —
// a stalled mount pinned the event loop so the Promise.race deadline timer
// could never fire and the gate froze instead of refusing. fs probes are now
// async and deadline-raced; a stall degrades to the lexical ancestor fallback
// (or '' => fail-closed) and the verdict is always emitted.
// ---------------------------------------------------------------------------
describe('block-dangerous.mjs — deadline-bounded canonicalization (TASK-007)', () => {
  let project;

  it('setup', () => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bd-deadline-'));
    fs.mkdirSync(path.join(project, 'dist'));
    fs.mkdirSync(path.join(project, 'node_modules'));
  });

  it('safe cleanup target on a live fs keeps its allow verdict', async () => {
    const v = await runModule('rm -rf ./dist', {
      env: { CLAUDE_PROJECT_DIR: project },
      projectRoot: project,
    });
    expect(v.code).toBe(0);
    expect(v.stdout).toBe('');
    expect(v.stderr).toBe('');
  });

  it('stalled realpath (dead mount) -> fail-closed verdict before the deadline, never a freeze', async () => {
    fsStallGate.realpath = true;
    try {
      const started = Date.now();
      const v = await runModule('rm -rf ./dist', {
        env: { CLAUDE_PROJECT_DIR: project },
        projectRoot: project,
        deadlineMs: 500,
      });
      // The verdict must arrive bounded by the deadline — either the lexical
      // fallback's generic-rm BLOCKED or TIMEOUT_REFUSAL; both are fail-closed.
      expect(Date.now() - started).toBeLessThan(3000);
      expect(v.code).not.toBe(0);
      expect(v.stderr).toMatch(/^BLOCKED: /);
      expect(v.stdout).not.toBe('');
    } finally {
      fsStallGate.realpath = false;
    }
  });

  it('nonexistent target keeps the lexical ancestor-walk fallback (realpath -m parity)', async () => {
    const allow = await runModule('rm -rf node_modules/pkg-that-does-not-exist', {
      env: { CLAUDE_PROJECT_DIR: project },
      projectRoot: project,
    });
    expect(allow.code).toBe(0);
    expect(allow.stdout).toBe('');

    const escape = await runModule('rm -rf dist/../../outside', {
      env: { CLAUDE_PROJECT_DIR: project },
      projectRoot: project,
    });
    expect(escape.stderr).toMatch(/^BLOCKED: /);

    // Nonexistent targets must produce the SAME verdict bytes through both
    // modes — the .sh resolves them with realpath -m, the module via fsp.
    const sh = runShell('rm -rf node_modules/pkg-that-does-not-exist', {
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
      cwd: project,
    });
    expect({ code: allow.code, stdout: allow.stdout, stderr: allow.stderr }).toEqual({
      code: sh.code,
      stdout: sh.stdout,
      stderr: sh.stderr,
    });
  });

  it('exhausted deadline with every fs probe stalled -> prompt fail-closed, no pass, no hang', async () => {
    fsStallGate.realpath = true;
    fsStallGate.lstat = true;
    try {
      const started = Date.now();
      const v = await runModule('rm -rf ./dist', {
        env: { CLAUDE_PROJECT_DIR: project },
        projectRoot: project,
        deadlineMs: 1,
      });
      expect(Date.now() - started).toBeLessThan(3000);
      expect(v.code).not.toBe(0);
      expect(v.stderr).toMatch(/^BLOCKED: /);
      expect(v.stdout).not.toBe('');
    } finally {
      fsStallGate.realpath = false;
      fsStallGate.lstat = false;
    }
  });
});

// Heredoc false positive: a quoted-delimiter heredoc body is inert text, so
// documentation that merely describes a dangerous command must pass, while the
// same text executed (command line, unquoted heredoc, piped to a shell) is denied.
describe('block-dangerous.mjs — quoted heredoc documentation', () => {
  const RM = 'rm -' + 'rf /';
  const PUSH = 'git push --' + 'force';
  const doc = (body, delim = "'EOF'") => `cat > docs/x.md <<${delim}\n${body}\nEOF`;

  it('quoted heredoc describing dangerous commands passes', async () => {
    expect((await runModule(doc(`the guard blocks ${RM} and ${PUSH}`))).code).toBe(0);
    expect((await runModule(doc(`never ${RM}`, '"EOF"'))).stdout).toBe('');
  });

  it('real dangerous commands are still denied, with or without a heredoc', async () => {
    expect((await runModule(RM)).stdout).not.toBe('');
    expect((await runModule(`${PUSH} origin main`)).stdout).not.toBe('');
    expect((await runModule(`${RM} && ${doc('hello')}`)).stdout).not.toBe('');
    expect((await runModule(`${doc('hello')}\n${RM}`)).stdout).not.toBe('');
  });

  it('heredoc piped to a shell is not scrubbed', async () => {
    expect((await runModule(`bash <<'EOF'\n${RM}\nEOF`)).stdout).not.toBe('');
  });
});

// R6-4 (field round 6): `rm -rf "$P"` where P=$(mktemp -d …) was assigned earlier in the SAME command is
// the command's own fresh temp dir. Any other use of the name (reassignment, read, for, export, unquoted,
// path suffix, -u dry-run, extra targets) keeps the old verdict.
describe('block-dangerous.mjs — same-command mktemp -d cleanup (R6-4)', () => {
  it.each([
    'P=$(mktemp -d) && cd "$P" && echo hi && rm -rf "$P"',
    'T=$(mktemp -d -t ukit) ; rm -rf "${T}"',
    'P=$(mktemp -d) && git clone -q . "$P/repo" && node "$P/repo/x.mjs"; rm -rf "$P"',
  ])('allows: %s', async (command) => {
    const v = await runModule(command);
    expect(v.stdout).toBe('');
  });
  it.each([
    'rm -rf "$P"',
    'rm -rf "$P"; P=$(mktemp -d)',
    'P=$(mktemp -d); P=/; rm -rf "$P"',
    'P=$(mktemp -d); read P; rm -rf "$P"',
    'P=$(mktemp -d); rm -rf "$P"/../..',
    'P=$(mktemp -d); rm -rf $P',
    'P=$(mktemp); rm -rf "$P" /',
    'P=$(mktemp -d); rm -rf "$P" ~',
    'P=$(mktemp -u -d); rm -rf "$P"',
    'P=$(mktemp -d); export P=~; rm -rf "$P"',
    'P=$(mktemp -d); for P in / ; do rm -rf "$P"; done',
    // review 3.5.20: computed-name assignment cannot retarget the fresh temp var
    "P=$(mktemp -d); IFS= read -r $'\\x50' <<< /; rm -rf \"$P\"",
    "P=$(mktemp -d); n=$'\\x50'; printf -v \"$n\" %s /; rm -rf \"$P\"",
    'P=$(mktemp -d); eval "$(echo UD0v|base64 -d)"; rm -rf "$P"',
    'P=$(mktemp -d); declare -n R=P; R=/; rm -rf "$P"',
    // re-review 3.5.20: allow-list, not a builtin deny-list
    'P=$(mktemp -d); n=$(printf \\x50); set -- -/; getopts / $n "$@"; rm -rf "$P"',
    'P=$(mktemp -d); n=P; (( $n = 0 )); rm -rf "$P"',
    'P=$(mktemp -d); n=P; wait -p $n; rm -rf "$P"',
    'P=$(mktemp -d); r=read; n=P; $r $n <<< /; rm -rf "$P"',
    'P=$(mktemp -d); echo ${!n:=/}; rm -rf "$P"',
    'P=$(mktemp -d); cd "$P" && echo $(true); rm -rf "$P"',
  ])('blocks: %s', async (command) => {
    const v = await runModule(command);
    expect(v.stdout).toContain('"permissionDecision":"deny"');
  });
});
