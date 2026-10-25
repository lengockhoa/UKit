import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { closeSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-allow-bash.sh');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'verification-guard.sh');
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

let tmpDir;

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function runHookSync(scriptPath, { cwd, env, input = '' }) {
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runHookResult(scriptPath, { cwd, env, input = '' }) {
  try {
    const stdout = execFileSync(scriptPath, [], {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    return {
      status: 0,
      stdout,
      stderr: '',
    };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

// TASK-015 fix round 1 (R4.5 review): a stalled project filesystem is modelled by
// making hook-authored SYNCHRONOUS fs calls busy-wait. A blocking call cannot be
// preempted by the hook's unref'd self-deadline timer because the loop never
// turns; the awaited fs/promises equivalents are untouched and stay fast. The
// preload deliberately excludes Node's own module loader (its readFileSync is a
// platform property, not a hook decision), so only hook source is slowed.
//
// The test-side kill bound turns a starved hook into a failed assertion instead
// of a stuck suite. A preload is required because the sync calls the finding
// names are indistinguishable from the async ones by signature alone.
const STALL_KILL_MS = 8000;
const SLOW_FS_PRELOAD = path.join(PROJECT_ROOT, 'tests', 'hooks', 'fixtures', 'slow-sync-fs-preload.cjs');

function runHookBounded(scriptPath, { args = [], cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const startedAt = Date.now();
  try {
    const stdout = execFileSync(scriptPath, args, {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
    });

    return { status: 0, stdout, stderr: '', elapsedMs: Date.now() - startedAt, timedOut: false };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
      elapsedMs: Date.now() - startedAt,
      timedOut: error.code === 'ETIMEDOUT' || error.signal === 'SIGKILL',
    };
  }
}

async function runInlineNodeBounded(program, { cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const inputFile = path.join(cwd, 'hook-input.json');
  await fs.writeFile(inputFile, input, 'utf8');
  return runHookBounded(process.execPath, {
    args: ['-e', program],
    cwd,
    env: {
      ...env,
      INPUT_FILE: inputFile,
      STATE_FILE: path.join(cwd, '.claude', 'ukit', 'skill-router-state.json'),
      ROUTE_CACHE_FILE: path.join(cwd, '.claude', 'ukit', 'route-cache.json'),
      PROGRESS_FILE: path.join(cwd, '.claude', 'ukit', 'verification-progress.json'),
      UKIT_RUNTIME_DIR: path.join(PROJECT_ROOT, '.claude', 'ukit', 'runtime'),
    },
    timeoutMs,
  });
}

const VERIFICATION_NODE_PROGRAM = extractNodeProgram(
  readFileSync(VERIFICATION_GUARD_HOOK, 'utf8'),
);

// Extract a hook's inline `node <<'TAG'` program so the deadline-scoped Node code
// can be run directly with a controlled payload path — the bash wrapper derives
// INPUT_FILE/STATE_FILE itself and would override whatever the test passes in.
function extractNodeProgram(hookSource) {
  const m = /\bnode\s*<<'(\w+)'/.exec(hookSource);
  if (!m) throw new Error('inline node heredoc not found');
  const tag = m[1];
  const afterTag = hookSource.indexOf('\n', m.index + m[0].length);
  const rest = hookSource.slice(afterTag + 1);
  const end = new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'm').exec(rest);
  if (!end) throw new Error(`node heredoc <<'${tag}' not terminated`);
  return rest.slice(0, end.index);
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-auto-perm-'));
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('auto-allow-bash hook', () => {
  it('adds allow rule, usage metadata, and audit entry for safe command', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'pnpm test' },
      }),
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain('Bash(pnpm:*)');

    const usage = await readJson(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json'));
    expect(usage.managedRules['Bash(pnpm:*)']).toBeTruthy();
    expect(usage.managedRules['Bash(pnpm:*)'].firstSeen).toBeTruthy();
    expect(usage.managedRules['Bash(pnpm:*)'].lastSeen).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_add"');
    expect(auditRaw).toContain('Bash(pnpm:*)');
  });

  // jq is absent on stock macOS. The hook must still parse the payload and maintain
  // safe-command permission metadata rather than silently becoming an exit-0 no-op.
  it('still auto-allows safe commands when jq is unavailable', async () => {
    const binDir = path.join(tmpDir, 'no-jq-bin');
    await fs.mkdir(binDir, { recursive: true });
    const fakeJq = path.join(binDir, 'jq');
    await fs.writeFile(fakeJq, '#!/bin/sh\nexit 127\n', 'utf8');
    await fs.chmod(fakeJq, 0o755);

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        PATH: `${binDir}:${process.env.PATH}`,
      },
      input: JSON.stringify({ tool_input: { command: 'yarn test' } }),
    });

    const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settings.permissions.allow).toContain('Bash(yarn:*)');
  });

  it('does not auto-allow dangerous command binaries', async () => {
    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'rm -rf dist' },
      }),
    });

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  it('does not auto-allow interpreter entrypoints that can execute arbitrary scripts', async () => {
    for (const command of [
      'node scripts/demo.js',
      'python scripts/demo.py',
      'bash scripts/demo.sh',
      'sh scripts/demo.sh',
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });
    }

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  // C91-002 W2-D01: the denylist must test the resolved basename, not the raw
  // BIN token — `/bin/rm`, `./rm`, and `/usr/bin/sudo` used to slip past the
  // `rm|sudo|…` check and mint persistent wildcard allow rules.
  it('does not auto-allow path-qualified denied binaries', async () => {
    for (const command of [
      '/bin/rm -rf dist',
      './rm file.txt',
      '/usr/bin/sudo ls',
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });
    }

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  // C91-002 W2-D02: wrapper executables launch an arbitrary operand, so a
  // `Bash(<wrapper>:*)` rule would allow anything they can run. Skipping them
  // like `time|command|env` is also wrong — the operand is not a local binary
  // (`timeout 30 ls` would mint `Bash(30:*)`, `ssh host ls` → `Bash(host:*)`).
  // They must be denied outright so nothing is minted at all.
  it('does not mint rules for wrapper executables or their operands', async () => {
    for (const command of [
      'eval "ls -la"',
      'nice -n 5 ls',
      'timeout 30 ls',
      'xargs rm',
      'ssh host ls',
      'su root -c ls',
      'chroot /tmp/jail ls',
      'docker run image',
      'sudo ls',
      'doas ls',
      'watch ls',
      'stdbuf -oL ls',
      'noglob ls',
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });
    }

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  // Shell reserved words / control constructs and state-only builtins are not
  // binaries. A `Bash(for:*)` or `Bash(cd:*)` rule is a broad shell-construct
  // grant: Claude Code prefix-matches it against any command string starting
  // with the keyword (loop bodies and compound tails included), and the owner
  // explicitly does not want those auto-minted. Nothing is minted — the command
  // falls back to the normal permission prompt (fail-open, exit 0).
  it('does not mint rules for shell reserved words, compound openers, or state-only builtins', async () => {
    for (const command of [
      'for i in 1 2; do node x; done',
      'while true; do :; done',
      'until false; do :; done',
      'if true; then :; fi',
      'case x in a) : ;; esac',
      'select v in a b; do :; done',
      'function f { :; }',
      'coproc ls',
      '{ ls; }',
      '[[ -d . ]]',
      '! grep -q pattern file',
      'cd /tmp && ls',
      'pushd /tmp',
      'popd',
      'source ./env.sh',
      '. ./env.sh',
      'exec ls',
      'export FOO=bar',
      'set -e',
      'unset FOO',
      'alias ll="ls -la"',
      'trap "cleanup" EXIT',
      './cd /tmp',
      '/bin/cd /tmp',
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });
    }

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  // LA-01m1/m2/m3: the deny must hold for every PREFIX shape the token loop can
  // walk through — env-assignment prefixes (`FOO=1 for ...`), the `time` and
  // `command` skip-prefixed keywords, and the `builtin` executor (which wraps
  // ANY builtin, eval/source included) — and for the extended state-only
  // builtin class (declare/typeset/local/readonly/let/shopt/umask/ulimit/
  // wait/return/exit/shift/break/continue). Each command is asserted
  // individually: nothing may be minted, so neither settings.local.json nor
  // permission-usage.json may exist after any single invocation.
  it('does not mint rules for prefixed keywords, builtin, or extended state-only builtins (per-command)', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    const cases = [
      // LA-01m3 prefix shapes over already-denied keywords:
      ['FOO=1 for i in 1 2; do ls; done', 'Bash(for:*)'],
      ['FOO=1 cd /tmp', 'Bash(cd:*)'],
      ['time for i in 1 2; do ls; done', 'Bash(for:*)'],
      ['time cd /tmp', 'Bash(cd:*)'],
      ['command cd /tmp', 'Bash(cd:*)'],
      // LA-01m1: `builtin` wraps any builtin (eval/source included):
      ['builtin cd /tmp', 'Bash(builtin:*)'],
      ['builtin eval "ls -la"', 'Bash(builtin:*)'],
      ['builtin source ./env.sh', 'Bash(builtin:*)'],
      ['builtin', 'Bash(builtin:*)'],
      // LA-01m2: extended state-only builtins:
      ['declare -x FOO=1', 'Bash(declare:*)'],
      ['BAR=2 declare -i n=0', 'Bash(declare:*)'],
      ['typeset -i i', 'Bash(typeset:*)'],
      ['local v=1', 'Bash(local:*)'],
      ['readonly RO=1', 'Bash(readonly:*)'],
      ['let "n=n+1"', 'Bash(let:*)'],
      ['shopt -s nullglob', 'Bash(shopt:*)'],
      ['umask 022', 'Bash(umask:*)'],
      ['ulimit -n 1024', 'Bash(ulimit:*)'],
      ['wait', 'Bash(wait:*)'],
      ['return 0', 'Bash(return:*)'],
      ['exit 0', 'Bash(exit:*)'],
      ['shift', 'Bash(shift:*)'],
      ['break', 'Bash(break:*)'],
      ['continue', 'Bash(continue:*)'],
    ];

    for (const [command, forbiddenRule] of cases) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });

      // Per-command assertion (not just an end-of-loop aggregate):
      const settingsExists = await pathExists(settingsPath);
      expect(settingsExists, `command minted a settings file: ${command}`).toBe(false);
      if (settingsExists) {
        const settings = await readJson(settingsPath);
        expect(settings.permissions?.allow ?? []).not.toContain(forbiddenRule);
      }
      const usageExists = await pathExists(usagePath);
      expect(usageExists, `command minted usage metadata: ${command}`).toBe(false);
    }
  });

  // LA-01m2 guard: the state-builtin denylist must NOT swallow ordinary
  // binaries that happen to share names with builtins — /usr/bin/test,
  // /bin/echo, /usr/bin/printf and /bin/pwd keep minting, and the `time` /
  // `command` / env-assignment prefixes still resolve to the real operand.
  it('still mints rules for builtin-twin real binaries and prefixed operands', async () => {
    for (const [command, expectedRule] of [
      ['test -f package.json', 'Bash(test:*)'],
      ['echo hi', 'Bash(echo:*)'],
      ['printf "%s\\n" hi', 'Bash(printf:*)'],
      ['pwd', 'Bash(pwd:*)'],
      ['time ls -la', 'Bash(ls:*)'],
      ['command grep -rn pattern .', 'Bash(grep:*)'],
      ['FOO=1 ls -la', 'Bash(ls:*)'],
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });

      // Per-command assertion: exactly this command's rule is minted.
      const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
      expect(settings.permissions.allow, `command did not mint: ${command}`).toContain(expectedRule);
      // Clean the state so the next command's assertion is its own.
      await fs.rm(path.join(tmpDir, '.claude'), { recursive: true, force: true });
      await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    }
  });

  // LA-02 (1): provenance must only be recorded when the hook ITSELF added the
  // rule. A rule that already existed in settings.local.json is user-authored;
  // writing a managedRules record for it falsely attributes an owner rule to
  // UKit and would let reset/sanitizers delete it.
  it('does not attribute managedRules provenance to a pre-existing user allow rule', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const auditPath = path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log');

    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: ['Bash(ls:*)'] } }, null, 2) + '\n',
      'utf8',
    );

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'ls -la' },
      }),
    });

    // The rule was already allowed: no push, no duplicate, no audit claim.
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(ls:*)']);

    const usageExists = await pathExists(usagePath);
    if (usageExists) {
      const usage = await readJson(usagePath);
      expect(usage.managedRules?.['Bash(ls:*)']).toBeUndefined();
    }
    const auditExists = await pathExists(auditPath);
    expect(auditExists, 'an auto_add audit event was written for a rule the hook did not add').toBe(false);
  });

  // LA-02 (1): freshly minted rules carry an explicit provenance marker so a
  // later sanitizer can distinguish hook-minted rules from owner rules.
  it('marks freshly minted managed rules with added:true provenance', async () => {
    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'pnpm test' },
      }),
    });

    const usage = await readJson(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json'));
    const meta = usage.managedRules['Bash(pnpm:*)'];
    expect(meta).toBeTruthy();
    expect(meta.added).toBe(true);
    expect(String(meta.addedBy)).toContain('auto-allow-bash');
    expect(meta.firstSeen).toBeTruthy();
    expect(meta.lastSeen).toBeTruthy();
  });

  // Refresh-on-use stays: an already hook-managed rule keeps its lastSeen fresh
  // for TTL pruning — but a legacy record (no `added` flag) must never be
  // laundered into "proven" by mere usage.
  it('refreshes lastSeen for managed rules without fabricating provenance', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: ['Bash(ls:*)'] } }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(ls:*)': {
              firstSeen: '2020-01-01T00:00:00Z',
              lastSeen: '2020-01-01T00:00:00Z',
              added: true,
              addedBy: 'auto-allow-bash/prov2',
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'ls -la' },
      }),
    });

    const usage = await readJson(usagePath);
    const meta = usage.managedRules['Bash(ls:*)'];
    expect(meta).toBeTruthy();
    expect(meta.firstSeen).toBe('2020-01-01T00:00:00Z');
    expect(meta.lastSeen).not.toBe('2020-01-01T00:00:00Z');
    expect(meta.added).toBe(true);
    expect(meta.addedBy).toBe('auto-allow-bash/prov2');
  });

  it('keeps legacy managed records unproven when refreshing their recency', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: ['Bash(ls:*)'] } }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(ls:*)': {
              firstSeen: '2020-01-01T00:00:00Z',
              lastSeen: '2020-01-01T00:00:00Z',
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'ls -la' },
      }),
    });

    const usage = await readJson(usagePath);
    const meta = usage.managedRules['Bash(ls:*)'];
    expect(meta).toBeTruthy();
    expect(meta.lastSeen).not.toBe('2020-01-01T00:00:00Z');
    expect(meta.firstSeen).toBe('2020-01-01T00:00:00Z');
    expect(meta.added).toBeUndefined();
    expect(meta.addedBy).toBeUndefined();
  });

  it('still mints rules for ordinary binaries alongside the keyword denials', async () => {
    for (const [command, expectedRule] of [
      ['ls -la', 'Bash(ls:*)'],
      ['cat README.md', 'Bash(cat:*)'],
      ['grep -rn pattern .', 'Bash(grep:*)'],
      ['head -n 5 file.txt', 'Bash(head:*)'],
      ['yarn test', 'Bash(yarn:*)'],
    ]) {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });

      const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
      expect(settings.permissions.allow).toContain(expectedRule);
    }
  });

  it('still auto-allows a path-qualified allowed local script', async () => {
    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: './deploy.sh' },
      }),
    });

    const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settings.permissions.allow).toContain('Bash(./deploy.sh:*)');
  });

  it('stays allow-neutral for empty and assignment-only commands', async () => {
    for (const command of ['', 'FOO=bar BAR=baz']) {
      const result = runHookResult(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: tmpDir,
        },
        input: JSON.stringify({
          tool_input: { command },
        }),
      });
      expect(result.status).toBe(0);
    }

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  it('enforces max managed rule cap with LRU pruning', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(old-a:*)': { firstSeen: '2020-01-01T00:00:00Z', lastSeen: '2020-01-01T00:00:00Z' },
            'Bash(old-b:*)': { firstSeen: '2020-01-02T00:00:00Z', lastSeen: '2020-01-02T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(old-a:*)', 'Bash(old-b:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        CLAUDE_AUTO_ALLOW_MAX_RULES: '2',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain('Bash(yarn:*)');
    expect(settings.permissions.allow.length).toBe(2);

    const usage = await readJson(usagePath);
    expect(Object.keys(usage.managedRules).length).toBe(2);
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_prune_cap"');
  });

  it('invokes node exactly once when an existing safe allow rule contains wildcard characters', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const binDir = path.join(tmpDir, 'bin');
    const hookLog = path.join(tmpDir, 'node-hook.log');

    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(yarn:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.mkdir(binDir, { recursive: true });
    const wrapperPath = path.join(binDir, 'node');
    await fs.writeFile(
      wrapperPath,
      `#!/bin/sh\nprintf '%s\\n' "$#" >> "$HOOK_LOG"\nexec "${process.execPath}" "$@"\n`,
      'utf8',
    );
    await fs.chmod(wrapperPath, 0o755);

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        PATH: `${binDir}:${process.env.PATH}`,
        HOOK_LOG: hookLog,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    const invocationSizes = (await fs.readFile(hookLog, 'utf8'))
      .trim()
      .split('\n')
      .filter(Boolean);

    // Decision path: one locked node invocation (-e script + 6 hook args), never two.
    // TASK-019 adds exactly one more, advisory-only: the telemetry finish row
    // (`node hook-telemetry.mjs --finish` = 2 args) from the shared cleanup trap.
    // It never participates in the verdict — only its presence and arg count are
    // asserted here, so a second decision-path invocation still fails the test.
    expect(invocationSizes).toEqual(['8', '2']);

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain('Bash(yarn:*)');
  });

  // Regression: concurrent hook invocations used to read stale snapshots and rewrite
  // the whole file, silently dropping each other's allow rules (verified: 30 kept 26).
  // A lost rule means the next invocation prompts for permission again — the agent
  // stalls waiting for a human click.
  it('keeps every allow rule and usage record under concurrent invocations', async () => {
    const total = 30;
    const commands = Array.from({ length: total }, (_, i) => `ukitcmd${i} --arg`);

    await Promise.all(
      commands.map((command) =>
        new Promise((resolve, reject) => {
          const child = execFile(
            AUTO_ALLOW_HOOK,
            [],
            {
              cwd: tmpDir,
              env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
            },
            (error) => (error ? reject(error) : resolve()),
          );
          child.stdin?.end(JSON.stringify({ tool_input: { command } }));
        }),
      ),
    );

    const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
    const usage = await readJson(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json'));

    const missing = commands.map((_, i) => `Bash(ukitcmd${i}:*)`)
      .filter(rule => !settings.permissions.allow.includes(rule) || !usage.managedRules[rule]);
    if (missing.length) {
      const journalPath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json.lock-drops.jsonl');
      const journal = await fs.readFile(journalPath, 'utf8').catch(error => error.code === 'ENOENT' ? '(no lock-drop journal)' : Promise.reject(error));
      throw new Error(`Concurrent permission mutations lost ${missing.join(', ')}; hook deadline=${process.env.UKIT_HOOK_DEADLINE_MS ?? 'default'}; lock drops=${journal}`);
    }
    for (let i = 0; i < total; i += 1) {
      expect(settings.permissions.allow).toContain(`Bash(ukitcmd${i}:*)`);
      expect(usage.managedRules[`Bash(ukitcmd${i}:*)`]).toBeTruthy();
    }

    // No lock directory leaked after concurrent runs settle.
    await expect(
      fs.access(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json.lock')),
    ).rejects.toThrow();
  });

  // Root cause of the lost rule under heavy fan-out: the lock acquisition slice (1.2s) is
  // shorter than the queue a burst of hooks builds on a loaded host, so a waiter gives up
  // ("busy") and — fail-closed — drops the rule. A holder that releases within the hook
  // deadline must NOT cost the caller its rule.
  it('applies the rule when a live holder releases the lock after the short default slice', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const lockPath = `${usagePath}.lock`;
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'live-holder-token', ts: Date.now() }),
    );
    const release = setTimeout(() => {
      fs.rm(lockPath, { recursive: true, force: true }).catch(() => {});
    }, 1800);
    try {
      await new Promise((resolve, reject) => {
        const child = execFile(
          AUTO_ALLOW_HOOK,
          [],
          {
            cwd: tmpDir,
            env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, UKIT_HOOK_DEADLINE_MS: '8000' },
          },
          (error) => (error ? reject(error) : resolve()),
        );
        child.stdin?.end(JSON.stringify({ tool_input: { command: 'ukitslow --arg' } }));
      });
    } finally {
      clearTimeout(release);
    }
    const settings = await readJson(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settings.permissions.allow).toContain('Bash(ukitslow:*)');
  }, 15_000);

  it('journals a dropped rule with a safe diagnostic when the lock stays busy past the budget', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const lockPath = `${usagePath}.lock`;
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'live-holder-token', ts: Date.now() }),
    );
    try {
      runHookSync(AUTO_ALLOW_HOOK, {
        cwd: tmpDir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, UKIT_HOOK_DEADLINE_MS: '2000' },
        input: JSON.stringify({ tool_input: { command: 'ukitsecretcmd --token=hunter2' } }),
      });
      const journal = (await fs.readFile(`${usagePath}.lock-drops.jsonl`, 'utf8'))
        .split('\n').filter(Boolean).map((line) => JSON.parse(line));
      expect(journal).toHaveLength(1);
      expect(journal[0]).toMatchObject({ file: 'permission-usage.json', reason: 'busy' });
      // Diagnostic only: neither the rule nor any part of the command is recorded.
      expect(JSON.stringify(journal)).not.toMatch(/ukitsecretcmd|hunter2/);
      // Fail-closed: nothing was granted.
      const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
      const settings = (await pathExists(settingsPath)) ? await readJson(settingsPath) : {};
      expect(settings.permissions?.allow ?? []).not.toContain('Bash(ukitsecretcmd:*)');
    } finally {
      await fs.rm(lockPath, { recursive: true, force: true });
    }
  }, 15_000);

  it('does not reclaim a stale-looking permission lock owned by a live process', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const lockPath = `${usagePath}.lock`;
    const owner = { pid: process.pid, token: 'live-owner-token', ts: Date.now() };
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner));
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, stale, stale);

    const startedAt = Date.now();
    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '8000',
      },
      input: JSON.stringify({ tool_input: { command: 'yarn test' } }),
    });
    const elapsedMs = Date.now() - startedAt;

    // The hook must never steal an active holder's lock. Stealing it can drop
    // permission state and reintroduce a human approval prompt in the middle of an
    // otherwise running task.
    expect(await readJson(path.join(lockPath, 'owner'))).toEqual(owner);
    // TASK-028: the acquisition exits at the short configured slice (well under the
    // 8s hook deadline and the 5s hold), and the sensitive permission mutation is
    // FAIL-CLOSED on lock failure — no rule is written unlocked, so the command
    // simply falls back to the normal permission prompt.
    expect(elapsedMs).toBeLessThan(
      5000,
      `contended lock must end acquisition at the short slice, not near the 8s deadline (took ${elapsedMs}ms)`,
    );
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const settings = (await pathExists(settingsPath)) ? await readJson(settingsPath) : {};
    expect(settings.permissions?.allow ?? []).not.toContain('Bash(yarn:*)');
  }, 15_000);
});

describe('auto-prune-bash hook', () => {
  it('prunes stale managed rules by TTL', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(old:*)', 'Bash(new:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(old:*)': { lastSeen: '2020-01-01T00:00:00Z' },
            'Bash(new:*)': { lastSeen: '2999-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        CLAUDE_AUTO_ALLOW_TTL_DAYS: '30',
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).not.toContain('Bash(old:*)');
    expect(settings.permissions.allow).toContain('Bash(new:*)');

    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(old:*)']).toBeUndefined();
    expect(usage.managedRules['Bash(new:*)']).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_prune_ttl"');
  });

  // LA-02: SessionStart sanitizes denylisted rules earlier UKit versions minted, but
  // only with proven UKit provenance — owner-authored/unproven rules stay.
  it('sanitizes proven denylisted auto-minted rules at session start and keeps owner/unproven rules', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: ['Bash(cd:*)', 'Bash(for:*)', 'Bash(while:*)', 'Bash(ls:*)'] } }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      usagePath,
      JSON.stringify({
        managedRules: {
          'Bash(cd:*)': { firstSeen: '2999-01-01T00:00:00Z', lastSeen: '2999-01-01T00:00:00Z', added: true },
          'Bash(while:*)': { lastSeen: '2999-01-01T00:00:00Z' },
          'Bash(ls:*)': { lastSeen: '2999-01-01T00:00:00Z', added: true },
        },
      }, null, 2) + '\n',
      'utf8',
    );

    runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    const settings = await readJson(settingsPath);
    // proven + denylisted -> removed
    expect(settings.permissions.allow).not.toContain('Bash(cd:*)');
    // denylisted but owner/unproven (no record / legacy record without added) -> kept
    expect(settings.permissions.allow).toContain('Bash(for:*)');
    expect(settings.permissions.allow).toContain('Bash(while:*)');
    // proven but NOT denylisted -> kept
    expect(settings.permissions.allow).toContain('Bash(ls:*)');
  });

  it('does not reclaim a stale-looking permission lock owned by a live process', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const lockPath = `${usagePath}.lock`;
    const owner = { pid: process.pid, token: 'live-pruner-token', ts: Date.now() };
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ permissions: { allow: [] } }));
    await fs.writeFile(usagePath, JSON.stringify({ managedRules: {} }));
    await fs.mkdir(lockPath);
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner));
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, stale, stale);

    runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    expect(await readJson(path.join(lockPath, 'owner'))).toEqual(owner);
  }, 10_000);
});

describe('verification-guard hook', () => {
  it('allows the routed targeted primary command immediately and records progress', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-0',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
              'yarn lint',
            ],
            nextActionType: 'run-primary-verification',
            nextActionCommand: 'yarn test tests/pages/AdminHome.test.js',
            helperHint: 'verify-context.mjs target=src/pages/AdminHome.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('advises before broad fallback verification until targeted commands were attempted first', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js"',
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
                'yarn typecheck',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('stays advisory even when a stale UKIT_VERIFICATION_GUARD_ENFORCE=1 is inherited', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        fingerprint: 'stale-enforce',
        routeSummary: {
          policyMode: 'auto-run-targeted',
          primaryCommands: ['yarn test tests/unit/example.test.js'],
        },
      }),
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, UKIT_VERIFICATION_GUARD_ENFORCE: '1' },
      input: JSON.stringify({ tool_input: { command: 'yarn test' } }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
  });

  it('compacts long targeted-first guard messages so they keep the first commands without dumping the full lane', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1-long',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js" --type simple',
            commands: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test tests/pages/AdminHome.a11y.test.js',
              'yarn test tests/pages/AdminHome.visual.test.js',
            ],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test tests/pages/AdminHome.a11y.test.js',
                'yarn test tests/pages/AdminHome.visual.test.js',
                'yarn test',
                'yarn lint',
                'yarn typecheck',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('yarn test tests/pages/AdminHome.test.js | yarn test tests/pages/AdminHome.a11y.test.js | +1 more');
    expect(result.stdout).not.toContain('yarn test tests/pages/AdminHome.visual.test.js');
  });

  it('can enforce verification order from compact routeSummary state without the verbose recommendation payload', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1b',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
              'yarn lint',
              'yarn typecheck',
            ],
            helperHint: 'verify-context.mjs target=src/pages/AdminHome.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('verify-context.mjs target=src/pages/AdminHome.js type=simple');
  });

  it('prefers the current recommendation helper over stale legacy nextAction helper text', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1c',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js" --type simple',
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
              ],
            },
          },
          nextAction: {
            type: 'run-primary-verification',
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "old stale helper" --target "src/legacy/OldAdminHome.js" --type simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('verify-context.mjs target=src/pages/AdminHome.js type=simple');
    expect(result.stdout).not.toContain('src/legacy/OldAdminHome.js');
  });

  it('allows broader fallback verification after targeted commands were already attempted', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2',
          verificationRecommendation: {
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2',
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test');
  });

  it('compacts long preferred-order guard messages after targeted verification was already attempted', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2-long',
          verificationRecommendation: {
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn lint', 'yarn typecheck', 'yarn test'],
            executionPolicy: {
              policyMode: 'auto-run-targeted',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn lint',
                'yarn typecheck',
                'yarn test',
              ],
              reasons: ['relatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2-long',
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn lint' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Broader verification is not the default');
    expect(result.stdout).toContain('Preferred order: yarn test tests/pages/AdminHome.test.js -> yarn lint -> +2 more');
    expect(result.stdout).not.toContain('-> yarn typecheck -> yarn test');
  });

  it('advises before broad verification that requires explicit user confirmation', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-3',
          routingContext: {
            lastExplicitUserPromptText: 'review auth token permission flow',
          },
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "review auth token permission flow" --target "src/auth/tokenStore.js" --type non-trivial',
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Ask the user before broad verification');
  });

  it('allows broad verification when the user explicitly requested the full suite', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4',
          routingContext: {
            lastExplicitUserPromptText: 'run the full test suite after this auth change',
          },
          verificationRecommendation: {
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when the user explicitly requested the full suite in Vietnamese', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4-vn',
          routingContext: {
            lastExplicitUserPromptText: 'chạy full test suite giúp tôi sau khi sửa auth này',
          },
          verificationRecommendation: {
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when Vietnamese plan execution wording explicitly asks for the full PRD plan', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4-vn-prd',
          routingContext: {
            lastExplicitUserPromptText: 'chạy full luôn cả PRD plan rồi verify giúp tôi',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when a later route overwrote prompt text but recent route cache preserved broad consent', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          requestKey: 'route-current',
          fingerprint: 'verify-plan-4-vn-prd-overwritten',
          routingContext: {
            lastExplicitUserPromptText: 'fix hook guard wording',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'),
      JSON.stringify(
        {
          entries: [
            {
              requestKey: 'route-current',
              updatedAt: Date.now(),
              routingContext: {
                lastExplicitUserPromptText: 'fix hook guard wording',
              },
            },
            {
              requestKey: 'route-previous',
              updatedAt: Date.now(),
              routingContext: {
                lastExplicitUserPromptText: 'chạy full luôn cả PRD plan rồi verify giúp tôi',
              },
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('keeps targeted verification progress when route fingerprint changes between hook calls', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-new-fingerprint',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
            ],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-old-fingerprint',
          updatedAt: Date.now(),
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows confirm-then-broad when a recent targeted route lane was already completed', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          requestKey: 'route-current-confirm',
          fingerprint: 'verify-plan-current-confirm',
          routingContext: {
            lastExplicitUserPromptText: 'continue implementation',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'),
      JSON.stringify(
        {
          entries: [
            {
              requestKey: 'route-current-confirm',
              updatedAt: Date.now(),
              routeSummary: {
                policyMode: 'confirm-then-broad',
                primaryCommands: ['yarn test'],
                fallbackCommands: ['yarn lint'],
              },
            },
            {
              requestKey: 'route-previous-targeted',
              updatedAt: Date.now(),
              routeSummary: {
                policyMode: 'auto-run-targeted-then-fallback',
                primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
                fallbackCommands: ['yarn test'],
              },
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-previous-targeted',
          updatedAt: Date.now(),
          recentAttempts: [
            {
              command: 'yarn test tests/pages/AdminHome.test.js',
              ts: Date.now(),
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows a different targeted test when related-file work moves beyond the originally routed primary command', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-related-file-target',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
            ],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.related.test.js' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.related.test.js');
  });

  it('allows targeted tests under confirm-then-broad because only broad verification needs confirmation', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-confirm-targeted',
          routingContext: {
            lastExplicitUserPromptText: 'continue related implementation',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.related.test.js' },
      }),
    });

    expect(result.status).toBe(0);
  });

  // TASK-015: the progress lock used to be a synchronous Atomics.wait backoff
  // loop. While blocked there, the unref'd 3s self-deadline timer could never
  // fire, so a contended lock hung the hook past its own deadline (up to the
  // 5s fail-open bound). The lock must poll asynchronously so the event loop
  // stays live and the deadline can preempt it.
  it('keeps the event loop live under a contended lock so the self-deadline still fires', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-contended',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // Live foreign owner (this vitest process) holds the lock: no takeover is
    // possible, so the guard must wait — asynchronously, under the deadline.
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'external-live-owner', ts: Date.now() }),
      'utf8',
    );

    const startedAt = Date.now();
    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '3000',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe(0);
    expect(elapsedMs).toBeLessThan(
      4500,
      `contended lock must not hold the hook past its 3s self-deadline (took ${elapsedMs}ms)`,
    );
  }, 15000);

  it('takes over a stale lock owned by a dead process and still persists the attempt', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-stale',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: exited.pid, token: 'dead-owner', ts: Date.now() - 60000 }),
      'utf8',
    );
    const stale = new Date(Date.now() - 30000);
    await fs.utimes(lockPath, stale, stale);

    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });

    expect(result.status).toBe(0);
    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('gives up at the short slice on a live-owner lock and skips the unlocked persist (TASK-028 fail-closed)', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-failopen',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // Live owner + generous deadline: the acquisition budget (remaining hook deadline
    // minus a cleanup reserve, capped at a short slice) must end the wait far below
    // the deadline, and the guard must NOT persist the attempt unlocked — the next
    // uncontended run re-records it instead.
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'external-live-owner', ts: Date.now() }),
      'utf8',
    );

    const startedAt = Date.now();
    const result = runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '12000',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe(0);
    expect(elapsedMs).toBeLessThan(4500, 'wait must end at the short configured slice, not hang or ride out the deadline');
    // No unlocked write: the progress file was never created behind the live owner's back.
    await expect(
      fs.access(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json')),
    ).rejects.toThrow();
    expect(await readJson(path.join(lockPath, 'owner'))).toEqual({
      pid: process.pid,
      token: 'external-live-owner',
      ts: expect.any(Number),
    });
  }, 15000);

  // TASK-015 fix round 1 (R4.5 review): removing execFileSync/Atomics.wait was not
  // enough. The payload/state reads and the progress-file mutation still ran
  // through the SYNCHRONOUS fs API, which parks the event loop for as long as the
  // underlying syscall takes — the unref'd watchdog then cannot fire, so a stalled
  // project filesystem reintroduces the exact C19 hang class. These regressions
  // slow every hook-authored sync fs call and assert the hook still ends inside a
  // bound derived from its own self-deadline.
  const slowSyncEnv = (extra = {}) => ({
    ...process.env,
    CLAUDE_PROJECT_DIR: tmpDir,
    NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
    SLOW_SYNC_FS_MS: '6000',
    SLOW_SYNC_FS_ROOT: tmpDir,
    ...extra,
  });

  it('preload really blocks hook-authored sync fs calls (fixture self-check)', async () => {
    const probe = path.join(tmpDir, 'probe.cjs');
    await fs.writeFile(
      probe,
      [
        "const fs = require('fs');",
        `fs.writeFileSync(${JSON.stringify(path.join(tmpDir, 'unused.marker'))}, 'x');`,
        "process.stdout.write('done');",
        '',
      ].join('\n'),
    );
    const startedAt = Date.now();
    const result = runHookBounded(process.execPath, {
      args: [probe],
      cwd: tmpDir,
      env: {
        ...process.env,
        NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
        SLOW_SYNC_FS_MS: '6000',
        SLOW_SYNC_FS_ROOT: tmpDir,
      },
      input: '',
      timeoutMs: 1200,
    });
    // The probe's own writeFileSync is slowed past the 1.2s bound: if it ever
    // returns quickly the model is wrong and the assertions below prove nothing.
    expect(result.timedOut, 'the slow-sync-fs preload must actually block sync fs calls').toBe(true);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1000);
  }, 20000);

  it('fires the self-deadline while the state-file read is stalled on the project filesystem', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-state-stall',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runInlineNodeBounded(VERIFICATION_NODE_PROGRAM, {
      cwd: tmpDir,
      env: slowSyncEnv({ UKIT_HOOK_DEADLINE_MS: '2000' }),
      input: JSON.stringify({ tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' } }),
    });

    expect(result.timedOut, 'hook never exited — the test-side SIGKILL bound caught it').toBe(false);
    expect(result.status).toBe(0);
    expect(result.elapsedMs).toBeLessThan(
      3500,
      `a stalled state read must not outlive the 2s self-deadline (took ${result.elapsedMs}ms) — `
        + 'a synchronous read parks the event loop so the watchdog can never fire',
    );
  }, 25000);

  it('fires the self-deadline while the progress-file mutation is stalled under the lock', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-write-stall',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // A pre-existing progress file makes the lock acquire succeed and the
    // persist path run, so the sync mutation is what a stalled filesystem blocks.
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify({ fingerprint: 'verify-plan-write-stall', updatedAt: Date.now(), attemptedCommands: [] }) + '\n',
      'utf8',
    );

    const result = await runInlineNodeBounded(VERIFICATION_NODE_PROGRAM, {
      cwd: tmpDir,
      env: slowSyncEnv({ UKIT_HOOK_DEADLINE_MS: '2000' }),
      input: JSON.stringify({ tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' } }),
    });

    expect(result.timedOut, 'hook never exited — the test-side SIGKILL bound caught it').toBe(false);
    expect(result.status).toBe(0);
    expect(result.elapsedMs).toBeLessThan(
      3500,
      `a stalled progress mutation must not outlive the 2s self-deadline (took ${result.elapsedMs}ms) — `
        + 'synchronous read/write/rename park the event loop so the watchdog can never fire',
    );
  }, 25000);
});

describe('reset-auto-permissions script', () => {
  it('removes all managed rules from settings.local and usage metadata', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(yarn:*)', 'Bash(custom:*)', 'Bash(keep:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' },
            'Bash(custom:*)': { lastSeen: '2024-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await execFileAsync('node', [RESET_SCRIPT], {
      cwd: tmpDir,
      env: {
        ...process.env,
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);

    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"manual_reset"');
  });

  it('clears usage metadata even when settings.local has no matching allow rules', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(keep:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(stale-a:*)': { lastSeen: '2024-01-01T00:00:00Z' },
            'Bash(stale-b:*)': { lastSeen: '2024-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await execFileAsync('node', [RESET_SCRIPT], {
      cwd: tmpDir,
      env: {
        ...process.env,
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);

    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});
  });
});
