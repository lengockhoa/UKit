import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { closeSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { evaluateAutoAllowBash } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';
import { evaluateVerificationGuard } from '../../template_project/.claude/ukit/runtime/verification-guard-core.mjs';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'auto-allow-bash.mjs');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

const RUNTIME_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
let tmpDir;
// Bulk cases call the hook cores in-process (same functions the CLI entries run); calls marked `{ boundary: true }`
// (<=2 per hook) still go through the real CLI process, stdio and exit code.
async function inProcess(scriptPath, { env, input }) {
  const root = env?.CLAUDE_PROJECT_DIR || process.cwd();
  let payload = {};
  try { payload = JSON.parse(input || '{}'); } catch {}
  const deadlineMs = Number.parseInt(env?.UKIT_HOOK_DEADLINE_MS || '', 10) || (scriptPath === AUTO_ALLOW_HOOK ? 8000 : 3000);
  if (scriptPath === AUTO_ALLOW_HOOK) {
    return { status: 0, stdout: await evaluateAutoAllowBash({ payload, projectRoot: root, env, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
  }
  return { status: 0, stdout: await evaluateVerificationGuard({ payload, projectRoot: root, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
}


async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function runHookSync(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) { await inProcess(scriptPath, { env, input }); return; }
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function runHookResult(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) return inProcess(scriptPath, { env, input });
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
    args: [program],
    cwd,
    env: {
      ...env,
      INPUT_FILE: inputFile,
      PROJECT_ROOT: cwd,
    },
    timeoutMs,
  });
}

// The guard logic lives in the runtime core module (CLI entry: INPUT_FILE + PROJECT_ROOT env).
const VERIFICATION_NODE_PROGRAM = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'verification-guard-core.mjs');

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

    await runHookSync(AUTO_ALLOW_HOOK, {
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

    await runHookSync(AUTO_ALLOW_HOOK, {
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
    await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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

    await runHookSync(AUTO_ALLOW_HOOK, {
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
    await runHookSync(AUTO_ALLOW_HOOK, {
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

    await runHookSync(AUTO_ALLOW_HOOK, {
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

    await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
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
    await runHookSync(AUTO_ALLOW_HOOK, {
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
      const result = await runHookResult(AUTO_ALLOW_HOOK, {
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

    await runHookSync(AUTO_ALLOW_HOOK, {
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
      await runHookSync(AUTO_ALLOW_HOOK, {
        boundary: true, // boundary: a live FOREIGN lock owner needs a real separate process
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
    await runHookSync(AUTO_ALLOW_HOOK, {
      boundary: true, // boundary: a live FOREIGN lock owner needs a real separate process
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
