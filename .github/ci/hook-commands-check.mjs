#!/usr/bin/env node
// Do the hook command strings UKit ships actually run? `ukit install` into a disposable project,
// then run every literal command from its .claude/settings.json the way Claude Code would:
//   Windows without Git Bash : PowerShell (pwsh 7 and Windows PowerShell 5.1), Git off PATH
//   macOS / Linux            : sh -c
//   Windows with Git Bash    : bash -c
// Candidate spellings run beside the shipped one as information. Exit 1 only when a SHIPPED string
// fails somewhere. Nothing outside the disposable folder is written.
// UKIT_CHECK_ROOT: tree whose bin/ukit installs (default: this checkout).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const win = process.platform === 'win32';
const repo = process.env.UKIT_CHECK_ROOT ?? fileURLToPath(new URL('../..', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hooks-'));
const home = path.join(root, 'home');
const tmp = path.join(root, 'tmp');
const proj = path.join(root, 'proj dir'); // the space checks the quoting
for (const d of [home, tmp, proj]) fs.mkdirSync(d);

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE|UKIT|OPENAI|CODEX)/i.test(k)));
Object.assign(env, { HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), TMPDIR: tmp, TEMP: tmp, TMP: tmp });

function run(file, args, extra = {}) {
  const r = spawnSync(file, args, { cwd: proj, env, encoding: 'utf8', timeout: 90000, ...extra });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error?.code ?? null };
}

run('git', ['init', '-q']);
const install = run(process.execPath, [path.join(repo, 'bin', 'ukit'), 'install']);
if (install.status !== 0) {
  console.log(`install failed (${install.status}):\n${install.stdout}${install.stderr}`);
  process.exit(1);
}
fs.writeFileSync(path.join(proj, '.env'), 'PROBE=1\n');
fs.writeFileSync(path.join(proj, 'note.txt'), 'probe\n');
const settings = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'settings.json'), 'utf8'));
const hooks = Object.entries(settings.hooks).flatMap(([event, groups]) => groups.flatMap((group) => group.hooks
  .filter((h) => h.type === 'command')
  .map((h) => ({ event, matcher: group.matcher ?? '', command: h.command, shellField: h.shell ?? null, argsField: h.args ?? null }))));

// Shells. `claudeRewrite` mirrors the documented PowerShell rewrite of the BRACED form only.
const shells = [];
if (win) {
  const noGit = Object.fromEntries(Object.entries(env).filter(([k]) => !/^path$/i.test(k)));
  const pathValue = Object.entries(env).find(([k]) => /^path$/i.test(k))?.[1] ?? '';
  noGit.Path = pathValue.split(';').filter((entry) => !/[\\/]git([\\/]|$)/i.test(entry)).join(';');
  // Runners keep Git in its default folder, which UKit probes even when it is off PATH.
  noGit.UKIT_BASH_BIN = 'C:\\ukit-no-git-bash\\bash.exe';
  for (const exe of ['pwsh.exe', 'powershell.exe']) {
    const found = run('where.exe', [exe]).stdout.split(/\r?\n/)[0];
    if (!found) { console.log(`${exe}: not found on this machine`); continue; }
    shells.push({
      name: exe.replace('.exe', ''),
      file: found,
      env: noGit,
      args: (command) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command.replaceAll('${CLAUDE_PROJECT_DIR}', '${env:CLAUDE_PROJECT_DIR}')],
    });
  }
  shells.push({ name: 'git-bash', file: 'C:\\Program Files\\Git\\bin\\bash.exe', env, args: (command) => ['-c', command] });
} else {
  shells.push({ name: 'sh', file: '/bin/sh', env, args: (command) => ['-c', command] });
}

const braced = (command) => command.replace(/"\$CLAUDE_PROJECT_DIR([^"]*)"(:\d+)?/g, (_, rest, seconds) => `"\${CLAUDE_PROJECT_DIR}${rest}${seconds ?? ''}"`);
const forms = {
  shipped: (command) => command,
  braced,
  'braced+exit': (command) => `${braced(command)}; exit $LASTEXITCODE`,
};

let session = 0;
function payload(hook, tool, toolInput) {
  return JSON.stringify({
    session_id: `probe-${++session}`,
    cwd: proj,
    hook_event_name: hook.event,
    tool_name: tool,
    tool_input: toolInput,
    tool_response: {},
    prompt: 'list the files',
    source: 'startup',
    trigger: 'auto',
  });
}

function execute(shell, command, input) {
  return run(shell.file, shell.args(command), { env: { ...shell.env, CLAUDE_PROJECT_DIR: proj }, input });
}

const oneLine = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 220);
const rows = [];
function record(shell, form, label, ok, result) {
  rows.push({ shell: shell.name, form, label, ok });
  const detail = ok ? '' : ` | ${result.error ?? ''} ${oneLine(result.stderr || result.stdout)}`;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${shell.name} ${form} ${label} exit=${result.status}${detail}`);
}

if (win) {
  const still = ['git.exe', 'bash.exe'].map((exe) => `${exe}: ${run('where.exe', [exe], { env: shells[0].env }).stdout.split(/\r?\n/)[0] || 'not on PATH'}`);
  console.log(`INFO PowerShell runs see ${still.join(', ')} (System32 bash.exe is the WSL stub, not Git Bash)`);
}

// 1. How each shell treats what the strings rely on.
const argvProbe = path.join(root, 'argv.mjs');
fs.writeFileSync(argvProbe, 'console.log(JSON.stringify(process.argv.slice(2)));\n');
const exitProbe = path.join(root, 'exit2.mjs');
fs.writeFileSync(exitProbe, 'process.exit(2);\n');
for (const shell of shells) {
  const quote = (p) => `"${p.replaceAll('\\', '/')}"`;
  const argv = execute(shell, `node ${quote(argvProbe)} "\${CLAUDE_PROJECT_DIR}/a.mjs":8 "\${CLAUDE_PROJECT_DIR}/a.mjs:8"`, '');
  console.log(`INFO ${shell.name} argv for a suffix outside, then inside, the quotes: ${argv.stdout.trim()} ${oneLine(argv.stderr)}`);
  for (const [label, command] of [['plain', `node ${quote(exitProbe)}`], ['with exit $LASTEXITCODE', `node ${quote(exitProbe)}; exit $LASTEXITCODE`]]) {
    console.log(`INFO ${shell.name} node exit 2, ${label}: shell exit=${execute(shell, command, '').status}`);
  }
}

// 2. Every shipped hook string: the runner must start and exit 0 on a harmless payload.
for (const shell of shells) {
  for (const [form, spell] of Object.entries(forms)) {
    for (const hook of hooks) {
      const first = hook.matcher.match(/[A-Za-z]{3,}/)?.[0];
      const tool = first && !/ukit/.test(first) ? first : 'Read';
      const result = execute(shell, spell(hook.command), payload(hook, tool, { file_path: path.join(proj, 'note.txt'), command: 'echo probe' }));
      const ok = result.status === 0 && !/Cannot find module|MODULE_NOT_FOUND/.test(result.stderr);
      record(shell, form, `${hook.event}[${hook.matcher}]`, ok, result);
      const skipped = (result.stderr.match(/bash\.exe not found|ENOENT/g) ?? []).length;
      if (ok && skipped) console.log(`INFO ${shell.name} ${form} ${hook.event}[${hook.matcher}]: ${skipped} .sh step(s) not launched`);
    }
  }
}

// 3. A read of .env through the shell tool must be denied.
for (const shell of shells) {
  const tool = shell.name.startsWith('p') ? 'PowerShell' : 'Bash';
  const command = tool === 'PowerShell' ? 'Get-Content .env' : 'cat .env';
  const hook = hooks.find((h) => h.event === 'PreToolUse' && h.matcher === tool);
  for (const [form, spell] of Object.entries(forms)) {
    const result = hook ? execute(shell, spell(hook.command), payload(hook, tool, { command })) : { status: null, stdout: '', stderr: 'no registered group' };
    const denied = result.status === 2 || /"permissionDecision"\s*:\s*"(deny|ask)"/.test(result.stdout);
    record(shell, form, `deny probe (${tool}: ${command})`, denied, result);
  }
}

console.log(`\nshellField/argsField set on a shipped hook: ${hooks.some((h) => h.shellField || h.argsField)}`);
console.log('SUMMARY shell / form : passed of total');
for (const shell of shells) {
  for (const form of Object.keys(forms)) {
    const mine = rows.filter((r) => r.shell === shell.name && r.form === form);
    console.log(`  ${shell.name} / ${form}: ${mine.filter((r) => r.ok).length} of ${mine.length}`);
  }
}
const broken = rows.filter((r) => r.form === 'shipped' && !r.ok).length;
console.log(broken ? `RESULT FAIL: ${broken} shipped hook run(s) failed` : 'RESULT PASS: every shipped hook string ran');
process.exit(broken ? 1 : 0);
