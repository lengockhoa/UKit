import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import yaml from 'yaml';
import { fileURLToPath } from 'node:url';
import { runHook as runGuardInProcess } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';
import { resolveHookCommand } from '../../template_project/.claude/ukit/runtime/hook-process.mjs';

const HOOK = path.join(process.cwd(), 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh');
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIVE_HOOK = path.join(REPO_ROOT, '.claude', 'hooks', 'sensitive-data-guard.sh');
const SCANNER_MODULE = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'sensitive-value-scanner.mjs');

let tempRoot;

function makeProjectRoot({ config, allowlist } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-secgate-'));
  if (config !== undefined) {
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  }
  if (allowlist !== undefined) {
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'security'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.ukit', 'storage', 'security', 'allowlist.json'),
      JSON.stringify(allowlist),
    );
  }
  return root;
}

// Windows cannot exec a .sh directly; launch through the repo's Git Bash resolver
// (identity on POSIX) exactly like production hook dispatch does.
function hookExec(script, options) {
  const launch = resolveHookCommand(script);
  return execFileSync(launch.command || 'bash', launch.args, options);
}

// 0x80000004 (STATUS_SINGLE_STEP) is an abnormal termination of the x64-emulated Git Bash on
// Windows-on-ARM runners (seen once in CI run 47720238862 at 687ms, 66 sibling spawns fine). It
// is a spawn-level crash, never a verdict (hook verdicts are 0/2), so retry only that signature.
const WIN_EMULATION_CRASH = 0x80000004;

// Bulk verdict cases call the hook's own entry (runHook in sensitive-data-guard.mjs, the same function the .sh
// wrapper's node process runs) in-process; only the two boundary cases below go through the real .sh + stdio.
async function runHook(payload, { projectRoot } = {}) {
  const env = { ...process.env };
  if (projectRoot) env.CLAUDE_PROJECT_DIR = projectRoot;
  const verdict = await runGuardInProcess({ payload, projectRoot: projectRoot || process.cwd(), env: { ...env, PROJECT_ROOT: projectRoot || process.cwd() } });
  return { status: verdict.code, stdout: verdict.stdout || '', stderr: verdict.stderr || '' };
}

function runHookSpawned(payload, opts = {}) {
  let result = runHookOnce(payload, opts);
  for (let i = 0; i < 2 && process.platform === 'win32' && result.status === WIN_EMULATION_CRASH; i += 1) {
    result = runHookOnce(payload, opts);
  }
  return result;
}

function runHookOnce(payload, { projectRoot } = {}) {
  const input = JSON.stringify(payload);
  const env = { ...process.env };
  if (projectRoot) env.CLAUDE_PROJECT_DIR = projectRoot;
  try {
    const stdout = hookExec(HOOK, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

const promptPayload = (prompt) => ({ hook_event_name: 'UserPromptSubmit', prompt });
const readPayload = (file_path) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Read',
  tool_input: { file_path },
});
const grepPayload = (pathValue, pattern) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Grep',
  tool_input: { path: pathValue, pattern },
});
const bashPayload = (command) => ({
  hook_event_name: 'PreToolUse',
  tool_name: 'Bash',
  tool_input: { command },
});

const FAKE_OPENAI_KEY = 'sk-proj-abcdefghijklmnopqrstuvwx';
const FAKE_AWS_KEY = 'AKIAIOSFODNN7EXAMPLE';
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N65M';

beforeEach(() => {
  tempRoot = makeProjectRoot({ config: {} });
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('sensitive-data-guard.sh — prompt scanning (UserPromptSubmit)', () => {
  it('boundary (real .sh + stdio): blocks a prompt containing an OpenAI-style API key', () => {
    const result = runHookSpawned(promptPayload(`help me fix this call: key=${FAKE_OPENAI_KEY}`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/i);
  });

  // 2026-09-10 stall fix: a stderr-only block can look like a silent stall in the UI.
  // The decision must also ride on stdout as a structured systemMessage — redacted.
  it('boundary (real .sh + stdio): emits a redacted structured systemMessage alongside the stderr block', () => {
    const result = runHookSpawned(promptPayload(`help me fix this call: key=${FAKE_OPENAI_KEY}`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    const decision = JSON.parse(result.stdout.trim());
    expect(decision.systemMessage).toMatch(/potential secret/i);
    expect(decision.systemMessage).not.toContain(FAKE_OPENAI_KEY);
  });

  it('never echoes the detected secret value back', async () => {
    const result = await runHook(promptPayload(`my key is ${FAKE_OPENAI_KEY} please debug`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_OPENAI_KEY);
    expect(result.stderr).not.toContain(FAKE_OPENAI_KEY.slice(4));
  });

  it('blocks a prompt containing an AWS access key id', async () => {
    const result = await runHook(promptPayload(`configure aws with ${FAKE_AWS_KEY}`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_AWS_KEY);
  });

  it('blocks a prompt containing a JWT', async () => {
    const result = await runHook(promptPayload(`decode this token ${FAKE_JWT}`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_JWT);
  });

  it('blocks a prompt containing a private key block', async () => {
    const result = await runHook(
      promptPayload('why does this fail:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----'),
      { projectRoot: tempRoot },
    );
    expect(result.status).toBe(2);
  });

  it('allows a keyword-assignment that is not itself a credential (format-true only)', async () => {
    // The guard deliberately has no keyword-assignment lane (source of every
    // historical false positive): a match must itself BE a vendor key, private
    // key block, or JWT. A prose password assignment flows.
    const result = await runHook(promptPayload('db config: password = "Sup3rS3cretLongPassw0rd!"'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain('Sup3rS3cretLongPassw0rd!');
  });

  it('allows a normal prompt without secrets', async () => {
    const result = await runHook(promptPayload('fix the login bug in src/auth/login.py and run tests'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('allows short fake placeholder tokens below the length threshold', async () => {
    const result = await runHook(promptPayload('the test fixture uses token sk-test-123'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('allows an allowlisted exact value (explicit user approval)', async () => {
    const root = makeProjectRoot({
      config: {},
      allowlist: { values: [createHash('sha256').update(FAKE_OPENAI_KEY).digest('hex')] },
    });
    const result = await runHook(promptPayload(`use key ${FAKE_OPENAI_KEY} for the migration`), { projectRoot: root });
    fs.rmSync(root, { recursive: true, force: true });
    expect(result.status).toBe(0);
  });
});

describe('sensitive-data-guard.sh — secret file reads (PreToolUse Read/Grep)', () => {
  it('blocks reading .env', async () => {
    const result = await runHook(readPayload('/project/.env'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/i);
  });

  it('blocks reading .env.production.local', async () => {
    const result = await runHook(readPayload('/project/config/.env.production.local'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  it('blocks reading an SSH private key', async () => {
    const result = await runHook(readPayload('/Users/dev/.ssh/id_rsa'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  it('blocks reading pem / credentials / service account files', async () => {
    for (const file of ['/p/server.pem', '/p/credentials.json', '/p/serviceAccount-fb.json', '/p/.npmrc']) {
      const result = await runHook(readPayload(file), { projectRoot: tempRoot });
      expect(result.status, `expected block for ${file}`).toBe(2);
    }
  });

  it('allows reading .env placeholder variants (example/sample/template/dist)', async () => {
    for (const file of [
      '/project/.env.example',
      '/project/.env.example.local',
      '/project/.env.sample',
      '/project/.env.template',
      '/project/.env.dist',
      '/project/.env.production.example',
      '/project/config/.env.dev.example',
    ]) {
      const result = await runHook(readPayload(file), { projectRoot: tempRoot });
      expect(result.status, `expected allow for ${file}`).toBe(0);
    }
  });

  it('still blocks real .env files', async () => {
    for (const file of ['/project/.env', '/project/.env.local', '/project/.env.production']) {
      const result = await runHook(readPayload(file), { projectRoot: tempRoot });
      expect(result.status, `expected block for ${file}`).toBe(2);
    }
  });

  it('allows reading a public SSH key', async () => {
    const result = await runHook(readPayload('/Users/dev/.ssh/id_rsa.pub'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('allows reading normal source files', async () => {
    const result = await runHook(readPayload('/project/src/auth/login.ts'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('blocks Grep whose path targets a secret file', async () => {
    const result = await runHook(grepPayload('/project/.env', 'DATABASE'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  it('applies to the input shapes omp sends: `path`, a line selector and a `;` list (observed live, omp 18.20.0)', async () => {
    const run = (tool_name, tool_input) => runHook({ hook_event_name: 'PreToolUse', tool_name, tool_input });
    for (const p of ['/x/.env', '/x/.env:1-5', '.env.local:raw', 'src;.env', 'keys/id_rsa:10+3,20-30']) {
      expect((await run('Read', { path: p })).status, p).toBe(2);
      expect((await run('Grep', { path: p, pattern: 'a' })).status, p).toBe(2);
    }
    for (const p of ['src/cart.js:1-1', 'src;tests', '.env.example:1-5', 'https://example.com/.env']) expect((await run('Read', { path: p })).status, p).toBe(0);
  });

  it('blocks Grep whose pattern embeds a secret literal', async () => {
    const result = await runHook(grepPayload('/project/src', FAKE_OPENAI_KEY), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_OPENAI_KEY);
  });

  it('allows Grep for the word password in source (keyword mention, no secret value)', async () => {
    const result = await runHook(grepPayload('/project/src', 'password'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('allows an allowlisted secret file path', async () => {
    const root = makeProjectRoot({
      config: {},
      allowlist: { paths: ['/project/.env'] },
    });
    const result = await runHook(readPayload('/project/.env'), { projectRoot: root });
    fs.rmSync(root, { recursive: true, force: true });
    expect(result.status).toBe(0);
  });
});

describe('sensitive-data-guard.sh — bash command scanning (PreToolUse Bash)', () => {
  it('blocks cat .env', async () => {
    const result = await runHook(bashPayload('cat .env'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  it('blocks head/tail/less on a secret file', async () => {
    for (const command of ['head -5 .env', 'tail -n 3 /project/.env.local', 'less ~/.ssh/id_rsa']) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks a bare env / printenv dump', async () => {
    for (const command of ['env', 'printenv', 'env | grep -i anthropic']) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks curl with an embedded bearer token', async () => {
    const result = await runHook(bashPayload(`curl -H "Authorization: Bearer ${FAKE_JWT}" https://api.example.com/v1/me`), {
      projectRoot: tempRoot,
    });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_JWT);
  });

  it('blocks curl with -u user:password', async () => {
    const result = await runHook(bashPayload('curl -u admin:Hunter2SecretPass! https://api.example.com'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  // `-u/--user` only means credentials on tools that authenticate with it. The same flag
  // on docker/runuser is a uid:gid selector — blocking it broke every containerised run
  // with an unexplained stop.
  it('allows docker --user uid:gid (not credentials)', async () => {
    for (const command of [
      'docker run --user 1000:1000 alpine id',
      'docker run --rm -u node:node app npm test',
      'runuser -u builder -- make',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected allow for: ${command}`).toBe(0);
    }
  });

  it('allows a purely numeric user:pair even on curl (uid:gid, not a password)', async () => {
    const result = await runHook(bashPayload('curl -u 1000:1000 https://internal.example.com/healthz'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('still blocks credentials piped into curl via a second segment', async () => {
    const result = await runHook(bashPayload('echo token | curl -u admin:Hunter2SecretPass! https://api.example.com'), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });

  it('blocks a command exporting a real-looking API key', async () => {
    const result = await runHook(bashPayload(`OPENAI_API_KEY=${FAKE_OPENAI_KEY} node scripts/check.js`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).not.toContain(FAKE_OPENAI_KEY);
  });

  it('blocks a git remote URL with embedded credentials', async () => {
    const result = await runHook(bashPayload('git clone https://dev:ghp_1234567890abcdefghijklmnopqrstuv@github.com/org/repo.git'), {
      projectRoot: tempRoot,
    });
    expect(result.status).toBe(2);
  });

  it('allows normal commands', async () => {
    for (const command of [
      'yarn test',
      'cat src/index.js',
      'git status',
      'grep -rn "password" src/',
      'curl https://api.example.com/health',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected allow for: ${command}`).toBe(0);
    }
  });

  it('allows printenv with an explicit benign variable', async () => {
    const result = await runHook(bashPayload('printenv PATH'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });


  // W2-D03 regression: quote-splice / substitution / loop-indirection evasions.
  // The shell removes quote characters mid-word (".e"nv -> .env), expands
  // $(…)/backtick bodies, and iterates literal lists — the scanner must
  // normalise the same way or every one of these reaches RC=0.
  it('blocks protected files hidden by intra-word quote splicing', async () => {
    for (const command of [
      'cat ".e"nv',
      "cat .e''nv",
      'cat ".""e""n"v',
      'cat ".env.local"',
      "cat './secrets/id_rsa'",
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks dump verbs hiding inside $(…) and backtick substitution bodies', async () => {
    for (const command of [
      'echo $(cat .env)',
      'echo `cat .env`',
      'x=$(cat ~/.ssh/id_rsa); echo done',
      'cat $(echo a; cat .env)',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks protected files produced by substitution as dump-verb arguments', async () => {
    for (const command of ['cat $(echo .env)', 'cat $(printf %s .env.local)']) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks loop and read-redirect indirection over protected files', async () => {
    for (const command of [
      'for f in .env; do cat "$f"; done',
      'for f in a.txt .env.local; do echo "$f"; done',
      'while read line < .env; do echo "$line"; done',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  // R4.5 fix-round-1 regression (reviewer verdict on W2-D03):
  it('keeps backslashes literal inside quotes — quoted Windows paths still classify', async () => {
    // bash keeps `\` literal inside quotes: 'C:\secrets\.env' is a literal
    // Windows/git-bash path to a protected file, not an escape sequence.
    for (const command of [
      "cat 'C:\\secrets\\.env'",
      'cat "C:\\secrets\\.env"',
      "cat 'a b/.env'",
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('blocks substitution spans spliced mid-word onto a protected name', async () => {
    // The shell expands $(:)/$()/'`:`' to the empty string, so `.env$(:)` IS
    // .env. An edge-only trim left the opener inside the token and missed it.
    for (const command of [
      'cat .env$(:)',
      'cat .env$()',
      'cat .env`:`',
      'cat .env`echo `',
      'cat ".env"$(:)',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('splits words the way the shell does — ${IFS} splice and quoted assignment space', async () => {
    // `cat${IFS}.env` word-splits to `cat` + `.env`; `X="a b" cat .env` keeps
    // the quoted space inside the assignment word so cat resolves as head.
    for (const command of [
      'cat${IFS}.env',
      'cat${IFS:- }.env',
      'cat$IFS.env',
      'X="a b" cat .env',
      "X='a b' cat .env.local",
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  // R4.5 fix-round-3 regression (critical finding): a shell -c / eval operand
  // was only scanned when it carried literal whitespace or quote marks, so
  // compact inner commands (redirect / ${IFS} / escaped space) bypassed.
  it('denies compact command strings inside -c and eval operands', async () => {
    for (const command of [
      "bash -c 'cat<.env'",
      "sh -c 'cat<.env'",
      "bash -c 'cat${IFS}.env'",
      'bash -c cat\\ .env',
      "bash -c 'cat\\ .env'",
      "eval 'cat<.env'",
      "eval 'cat${IFS}.env'",
      'eval cat\\ .env',
      "eval 'cat\\ .env'",
      "su root -c 'cat<.env'",
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected block for: ${command}`).toBe(2);
    }
  });

  it('still allows benign quoting, parameter expansion and substitutions', async () => {
    for (const command of [
      'cat README.md',
      'echo ${EDITOR}',
      'echo $(date +%H)',
      'echo "$(pwd)"',
      "echo '$(cat .env)'",
      'for f in src/*.ts; do wc -l "$f"; done',
      'cat docs/.env.example',
    ]) {
      const result = await runHook(bashPayload(command), { projectRoot: tempRoot });
      expect(result.status, `expected allow for: ${command}`).toBe(0);
    }
  });
});

describe('sensitive-data-guard.sh — config and failure modes', () => {
  it('is fully disabled when security.sensitiveDataGate is false', async () => {
    const root = makeProjectRoot({ config: { security: { sensitiveDataGate: false } } });
    const result = await runHook(promptPayload(`key=${FAKE_OPENAI_KEY}`), { projectRoot: root });
    fs.rmSync(root, { recursive: true, force: true });
    expect(result.status).toBe(0);
  });

  it('defaults to enabled when no config file exists', async () => {
    const root = makeProjectRoot({});
    fs.rmSync(path.join(root, '.ukit', 'storage', 'config.json'), { force: true });
    const result = await runHook(promptPayload(`key=${FAKE_OPENAI_KEY}`), { projectRoot: root });
    expect(result.status).toBe(2);
  });

  it('fails open on malformed stdin (nothing to scan)', async () => {
    const result = await runHook('not-json', { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it('ignores events with no relevant channel', async () => {
    const result = await runHook(
      { hook_event_name: 'PreToolUse', tool_name: 'TodoWrite', tool_input: { todos: [] } },
      { projectRoot: tempRoot },
    );
    expect(result.status).toBe(0);
  });
});

// 2026-09-17 stall class: harness-injected notifications travel through
// UserPromptSubmit carrying fixture/log content (test tokens pasted into task
// bodies). Blocking them silently drops the notification and the pipeline
// stalls ("Waiting for N background agents"). The machine-envelope lane
// delivers with a redacted advisory; user-typed prompts stay fail-closed.
describe('sensitive-data-guard.sh — machine-generated envelope lane (UserPromptSubmit)', () => {
  const envelopeBody = `background agent finished; fixture value ${FAKE_AWS_KEY} present in task text`;

  it('delivers a task-notification envelope containing a secret-shaped fixture (exit 0 + redacted systemMessage)', async () => {
    const result = await runHook(promptPayload(`<task-notification>agent-1 done\n${envelopeBody}\n</task-notification>`), {
      projectRoot: tempRoot,
    });
    expect(result.status).toBe(0);
    const decision = JSON.parse(result.stdout.trim());
    expect(decision.systemMessage).toMatch(/machine-generated notification/i);
    expect(result.stdout).not.toContain(FAKE_AWS_KEY);
    expect(result.stderr).not.toContain(FAKE_AWS_KEY);
  });

  it('delivers system-reminder and cross-session-message envelopes the same way', async () => {
    for (const tag of ['system-reminder', 'cross-session-message']) {
      const result = await runHook(promptPayload(`<${tag}>\n${envelopeBody}\n</${tag}>`), { projectRoot: tempRoot });
      expect(result.status, `expected allow for <${tag}> envelope`).toBe(0);
    }
  });

  it('still blocks the same fixture in a user-typed prompt (fail-closed unchanged)', async () => {
    const result = await runHook(promptPayload(`configure aws with ${FAKE_AWS_KEY}`), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/i);
  });

  it('does not apply the machine-envelope lane to Bash commands', async () => {
    // There is no format-true secret here: this case only keeps the envelope
    // lane scoped to UserPromptSubmit rather than making Bash envelope-shaped.
    const result = await runHook(bashPayload('echo <task-notification> body'), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
  });

  it.each([
    ['an incomplete envelope', `<system-reminder>context ${FAKE_AWS_KEY}`],
    ['an envelope with a mismatched closing tag', `<system-reminder>context ${FAKE_AWS_KEY}</task-notification>`],
    [
      'a complete envelope followed by typed text',
      `<system-reminder>context ${FAKE_AWS_KEY}</system-reminder>\nPlease configure AWS with ${FAKE_AWS_KEY}`,
    ],
  ])('blocks %s (machine envelopes must be complete and cover the whole prompt)', async (_caseName, prompt) => {
    const result = await runHook(promptPayload(prompt), { projectRoot: tempRoot });
    expect(result.status).toBe(2);
  });
});

// TASK-039: the high-confidence secret-VALUE scan delegates to the shared
// runtime module template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs.
// File/path classification and Bash command shapes stay in the hook. These
// cases pin the extraction contract: no drifted pattern copy, identical
// verdicts through both lanes, fail-closed scanner posture, watchdog arming,
// manifest requires ordering, and dev-mirror byte parity.
describe('sensitive-data-guard.sh — shared scanner consumption (TASK-039)', () => {
  const HOOK_SRC = fs.readFileSync(HOOK, 'utf8');
  // TASK-002 (C40): the scan logic moved to the dual-mode module; pins now read
  // the .mjs — the .sh is staging + env + delegation only.
  const MODULE_SRC = fs.readFileSync(
    path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.mjs'),
    'utf8',
  );

  it('carries no independent copy of the token regexes (single implementation)', () => {
    expect(MODULE_SRC).toContain('sensitive-value-scanner.mjs');
    expect(MODULE_SRC).not.toContain('TOKEN_PATTERNS');
    expect(MODULE_SRC).not.toContain('sk-(?:proj-');
    expect(MODULE_SRC).not.toContain('AKIA|ASIA');
    expect(MODULE_SRC).not.toContain('github_pat_');
    expect(MODULE_SRC).not.toContain('PRIVATE KEY-----');
    expect(MODULE_SRC).toMatch(/\bscanText\b/);
    expect(MODULE_SRC).toMatch(/\bisSensitiveDataGateEnabled\b/);
    expect(MODULE_SRC).toMatch(/\bloadSensitiveAllowlist\b/);
  });

  it('yields verdicts identical to sensitive-value-scanner.mjs on a per-pattern corpus', async () => {
    const scanner = await import(SCANNER_MODULE);
    const corpus = [
      [`key=${FAKE_OPENAI_KEY}`, true],
      [`configure aws with ${FAKE_AWS_KEY}`, true],
      [`token ghp_${'a1B2c3'.repeat(6)}`, true],
      [`token github_pat_${'Ab_1'.repeat(10)}`, true],
      [`token glpat-${'aB-1'.repeat(6)}`, true],
      [`token xoxb-${'1234567890-abc'.repeat(2)}`, true],
      [`key AIza${'Bc9_'.repeat(10)}`, true],
      [`key sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`, true],
      [`jwt ${FAKE_JWT}`, true],
      ['blob AACdQQAKIAABCDEFGHIJKLMNOPWw== embedded', false],
      ['fix the login bug in src/auth/login.py', false],
      ['the test fixture uses token sk-test-123', false],
    ];
    for (const [text, want] of corpus) {
      const result = await runHook(promptPayload(text), { projectRoot: tempRoot });
      expect(result.status === 2, `hook verdict for: ${text}`).toBe(want);
      expect(scanner.scanText(text).hasSecret, `scanner verdict for: ${text}`).toBe(want);
    }
  });

  it('fails closed with no silent bypass when the scanner module is missing', () => {
    // Stage the hook where its ../ukit/runtime/ sibling does not exist.
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-noscan-'));
    const hooksDir = path.join(stage, 'hooks');
    const runtimeDir = path.join(stage, 'ukit', 'runtime');
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.mkdirSync(runtimeDir, { recursive: true });
    const stagedHook = path.join(hooksDir, 'sensitive-data-guard.sh');
    fs.copyFileSync(HOOK, stagedHook);
    // TASK-002: the wrapper delegates to the .mjs module beside it; stage the
    // module + the salvage helper it imports so the fail-closed lane tested is
    // the real delegation, not a missing-file node crash.
    fs.copyFileSync(
      path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.mjs'),
      path.join(hooksDir, 'sensitive-data-guard.mjs'),
    );
    fs.copyFileSync(
      path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-field-salvage.mjs'),
      path.join(runtimeDir, 'hook-field-salvage.mjs'),
    );
    fs.chmodSync(stagedHook, 0o755);
    try {
      for (const text of [`key=${FAKE_OPENAI_KEY}`, 'a perfectly normal prompt']) {
        let status = 0;
        try {
          hookExec(stagedHook, {
            input: JSON.stringify(promptPayload(text)),
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env, CLAUDE_PROJECT_DIR: tempRoot },
          });
        } catch (error) {
          status = Number(error.status ?? error.code ?? 1);
        }
        expect(status, `expected fail-closed for: ${text}`).toBe(2);
      }
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  });

  it('fails closed when the scanner module crashes on import', () => {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-crash-'));
    fs.mkdirSync(path.join(stage, 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(stage, 'ukit', 'runtime'), { recursive: true });
    const stagedHook = path.join(stage, 'hooks', 'sensitive-data-guard.sh');
    fs.copyFileSync(HOOK, stagedHook);
    fs.copyFileSync(
      path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.mjs'),
      path.join(stage, 'hooks', 'sensitive-data-guard.mjs'),
    );
    fs.copyFileSync(
      path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-field-salvage.mjs'),
      path.join(stage, 'ukit', 'runtime', 'hook-field-salvage.mjs'),
    );
    fs.chmodSync(stagedHook, 0o755);
    fs.writeFileSync(
      path.join(stage, 'ukit', 'runtime', 'sensitive-value-scanner.mjs'),
      'throw new Error("boom");\n',
    );
    try {
      let status = 0;
      try {
        hookExec(stagedHook, {
          input: JSON.stringify(promptPayload(`key=${FAKE_OPENAI_KEY}`)),
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, CLAUDE_PROJECT_DIR: tempRoot },
        });
      } catch (error) {
        status = Number(error.status ?? error.code ?? 1);
      }
      expect(status).toBe(2);
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  });

  it('keeps the dev mirror byte-identical to the template', () => {
    expect(fs.existsSync(LIVE_HOOK), 'live dev mirror .claude/hooks/sensitive-data-guard.sh must exist').toBe(true);
    expect(fs.readFileSync(LIVE_HOOK, 'utf8')).toBe(HOOK_SRC);
  });

  it('arms the scanner lane: node spawn passes UKIT_HOOK_DEADLINE_MS and the entry module carries the deadline arm', () => {
    // TASK-002 (C40): the .sh is now a thin wrapper — staging + salvage env +
    // `node sensitive-data-guard.mjs` (the scan lives in the dual-mode module).
    expect(HOOK_SRC).toMatch(/UKIT_HOOK_DEADLINE_MS=\S+(\s+\w+=\S+)*\s+node\s+"\$HOOK_DIR\/sensitive-data-guard\.mjs"/);
    const decl = /SCRIPT_PATH="\$HOOK_DIR\/\.\.\/(ukit\/[\w./-]+\.mjs)"/.exec(HOOK_SRC);
    expect(decl, 'hook must declare SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/sensitive-value-scanner.mjs"').not.toBeNull();
    const resolved = path.join(REPO_ROOT, 'template_project', '.claude', decl[1]);
    expect(resolved).toBe(SCANNER_MODULE);
    expect(fs.existsSync(resolved)).toBe(true);
    // The deadline arm lives in the ENTRY module (sensitive-data-guard.mjs),
    // not the scanner library — an import-time process.exit timer in a library
    // races the importer's §8 announce (BUG-C23-04 class).
    const entrySrc = fs.readFileSync(path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.mjs'), 'utf8');
    expect(entrySrc).toMatch(/HOOK_DEADLINE_MS = Number\.parseInt\(env\.UKIT_HOOK_DEADLINE_MS \|\| '', 10\)/);
    expect(entrySrc).toMatch(/setTimeout\(\(\) => \{[\s\S]*?process\.exit\(\d+\)[\s\S]*?\}, HOOK_DEADLINE_MS\)\.unref\(\)/);
  });

  it('declares hook-sensitive-data-guard requires ukit-runtime-scripts (module installed before the hook)', () => {
    const manifest = yaml.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifests', 'platform.full.yaml'), 'utf8'));
    const item = (manifest.items || []).find((entry) => entry.id === 'hook-sensitive-data-guard');
    expect(item, 'manifest item hook-sensitive-data-guard').toBeTruthy();
    expect(item.requires).toContain('ukit-runtime-scripts');
  });
});

// ---------------------------------------------------------------------------
// TASK-003: truncated payload salvage. The guard stages with `truncate` now so a
// cut payload can be salvaged: a COMPLETE recovered scanned field gets the real
// scan verdict; an unrecoverable one is refused fail-closed (exit 2 + §8
// systemMessage — never `ask`, which auto-approves under bypassPermissions).
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.sh — truncated payload salvage (TASK-003)', () => {
  const MIB = 1024 * 1024;
  const PAD = 'p'.repeat(3 * MIB);
  const truncatedInput = (prefix) => `${prefix},"pad":"${PAD}`;

  function runRaw(input) {
    try {
      const stdout = execFileSync('bash', [HOOK], {
        input,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, CLAUDE_PROJECT_DIR: tempRoot },
        timeout: 30000,
      });
      return { status: 0, stdout, stderr: '' };
    } catch (error) {
      return {
        status: Number(error.status ?? error.code ?? 1),
        stdout: error.stdout?.toString?.() ?? '',
        stderr: error.stderr?.toString?.() ?? '',
      };
    }
  }

  // In-process twin of runRaw: the same truncated bytes go through the hook entry's payloadText salvage lane.
  async function runRawInProc(input) {
    const verdict = await runGuardInProcess({ payloadText: input, projectRoot: tempRoot, env: { ...process.env, PROJECT_ROOT: tempRoot } });
    return { status: verdict.code, stdout: verdict.stdout || '', stderr: verdict.stderr || '' };
  }

  function stdoutJson(result) {
    const line = result.stdout.split('\n').find((l) => l.trim().startsWith('{'));
    try { return JSON.parse(line); } catch { return null; }
  }

  it('complete salvaged secret-dumping command (cat .env) -> blocked', () => {
    const input = truncatedInput(
      '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"cat .env"}',
    );
    const result = runRaw(input);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/BLOCKED/);
  });

  it('complete salvaged benign command -> clean pass, not a refusal', async () => {
    const input = truncatedInput(
      '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls -la"}',
    );
    const result = await runRawInProc(input);
    expect(result.status).toBe(0);
  });

  it('complete salvaged Read of a secret file -> blocked', async () => {
    const input = truncatedInput(
      '{"hook_event_name":"PreToolUse","tool_name":"Read","tool_input":{"file_path":"/app/.env"}',
    );
    const result = await runRawInProc(input);
    expect(result.status).toBe(2);
  });

  it('complete salvaged prompt containing a secret -> blocked', async () => {
    const input = truncatedInput(
      `{"hook_event_name":"UserPromptSubmit","prompt":"use this key ${FAKE_OPENAI_KEY}"}`,
    );
    const result = await runRawInProc(input);
    expect(result.status).toBe(2);
  });

  it('cut INSIDE the scanned field -> fail-closed refusal, never ask', () => {
    const input = truncatedInput(
      '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"cat .en',
    );
    const result = runRaw(input);
    expect(result.status).toBe(2);
    const msg = stdoutJson(result);
    expect(typeof msg?.systemMessage).toBe('string');
    // Never `ask`: bypassPermissions auto-approves ask; this gate stays closed.
    expect(msg?.hookSpecificOutput?.permissionDecision).not.toBe('ask');
  });

  it('unrecoverable tool_name on a truncated PreToolUse -> fail-closed refusal', async () => {
    const input = truncatedInput(
      '{"hook_event_name":"PreToolUse","tool_name":"Bas',
    );
    const result = await runRawInProc(input);
    expect(result.status).toBe(2);
  });
});
