// TASK-002 (C40): sensitive-data-guard.mjs — dual-mode port of the .sh hook.
// Verdict parity is byte-for-byte: runHook(ctx) and the CLI mode must produce the
// same stdout/stderr/exit code the .sh wrapper produces today on a shared corpus.
// The shared salvage helper ukit/runtime/hook-field-salvage.mjs ports
// ukit_salvage_tool_field semantics (recover a provably-complete string field from
// truncated payload text; anything else is unrecoverable -> fail-closed).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK_SH = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh');
const HOOK_MJS = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.mjs');
const SALVAGE_MJS = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-field-salvage.mjs');
const SCANNER_MODULE = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'sensitive-value-scanner.mjs');
const LIVE_HOOK_MJS = path.join(REPO_ROOT, '.claude', 'hooks', 'sensitive-data-guard.mjs');
const LIVE_HOOK_SH = path.join(REPO_ROOT, '.claude', 'hooks', 'sensitive-data-guard.sh');
const LIVE_SALVAGE_MJS = path.join(REPO_ROOT, '.claude', 'ukit', 'runtime', 'hook-field-salvage.mjs');

let tempRoot;

function makeProjectRoot({ config } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-secgate-mod-'));
  if (config !== undefined) {
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  }
  return root;
}

function runSh(payload, { projectRoot } = {}) {
  const env = { ...process.env };
  if (projectRoot) env.CLAUDE_PROJECT_DIR = projectRoot;
  try {
    const stdout = execFileSync(HOOK_SH, [], {
      input: JSON.stringify(payload),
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

function runCli(payload, { projectRoot, extraEnv = {} } = {}) {
  const inputFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-secgate-in-')), 'in.json');
  fs.writeFileSync(inputFile, JSON.stringify(payload));
  const env = {
    ...process.env,
    INPUT_FILE: inputFile,
    PROJECT_ROOT: projectRoot || '',
    SCRIPT_PATH: SCANNER_MODULE,
    UKIT_HOOK_DEADLINE_MS: '3000',
    ...extraEnv,
  };
  const result = spawnSync('node', [HOOK_MJS], { encoding: 'utf8', env, timeout: 30000 });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

async function runModule(payload, { projectRoot, payloadText, env = {}, deadlineMs = 3000 } = {}) {
  const mod = await import(pathToFileURL(HOOK_MJS).href);
  return mod.runHook({
    payload,
    payloadText: payloadText !== undefined ? payloadText : JSON.stringify(payload),
    projectRoot: projectRoot || tempRoot,
    env: { SCRIPT_PATH: SCANNER_MODULE, ...env },
    deadlineMs,
    signal: new AbortController().signal,
  });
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

// ---------------------------------------------------------------------------
// Case 1: detection parity — runHook verdicts are byte-identical to the .sh on
// the same corpus (stdout, stderr, exit code).
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — runHook parity with .sh (shared corpus)', () => {
  const corpus = [
    ['prompt OpenAI key', promptPayload(`help me fix this call: key=${FAKE_OPENAI_KEY}`)],
    ['prompt AWS key', promptPayload(`configure aws with ${FAKE_AWS_KEY}`)],
    ['prompt JWT', promptPayload(`jwt ${FAKE_JWT}`)],
    ['clean prompt', promptPayload('fix the login bug in src/auth/login.py')],
    ['Read .env', readPayload('/secrets/.env')],
    ['Read benign file', readPayload('/repo/src/index.js')],
    ['Grep secret dir', grepPayload('/home/u/.aws/credentials', 'aws_secret')],
    ['Bash cat .env', bashPayload('cat .env')],
    ['Bash inline creds', bashPayload('curl -u admin:hunter2 https://example.com')],
    ['Bash URL creds', bashPayload('curl https://user:pass@example.com/x')],
    ['Bash bare env', bashPayload('env')],
    ['Bash benign', bashPayload('ls -la')],
    ['unknown event', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {} }],
  ];

  it('produces byte-identical verdicts (code, stdout, stderr) for every corpus entry', async () => {
    for (const [name, payload] of corpus) {
      const sh = runSh(payload, { projectRoot: tempRoot });
      const r = await runModule(payload, { projectRoot: tempRoot });
      expect(r.code, `${name}: code`).toBe(sh.status);
      expect(r.stdout, `${name}: stdout`).toBe(sh.stdout);
      expect(r.stderr, `${name}: stderr`).toBe(sh.stderr);
    }
  });

  it('exports the SPEC §8 contract surface', async () => {
    const mod = await import(pathToFileURL(HOOK_MJS).href);
    expect(mod.hookFailClosed).toBe(true);
    expect(typeof mod.runHook).toBe('function');
    expect(typeof mod.isDirectRun).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// Case 2: clean payload -> code 0, empty stdout/stderr.
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — clean payload', () => {
  it('returns code 0 with empty stdout/stderr for a benign prompt', async () => {
    const r = await runModule(promptPayload('please review src/app.js for bugs'), { projectRoot: tempRoot });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
  });
});

// ---------------------------------------------------------------------------
// Case 3: salvage — truncated payloadText with a provably-complete scanned field
// gets the real scan verdict; an incomplete field is refused fail-closed.
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — truncated payload salvage via salvageField', () => {
  it('complete salvaged tool_input.command (cat .env) -> real scan blocks', async () => {
    const truncated =
      '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"cat .env"},"pad":"' +
      'p'.repeat(4096);
    const r = await runModule(null, { projectRoot: tempRoot, payloadText: truncated });
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/BLOCKED \(sensitive data\)/);
    expect(r.stderr).toMatch(/cat reads dotenv\/secret env file|\.env/);
  });

  it('incomplete scanned field -> fail-closed refusal (§8 truncated/stalled message)', async () => {
    const truncated =
      '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"cat .e';
    const r = await runModule(null, { projectRoot: tempRoot, payloadText: truncated });
    expect(r.code).toBe(2);
    const msg = JSON.parse(r.stdout.trim());
    expect(msg.systemMessage).toMatch(/truncated or stalled during stdin staging/);
    expect(r.stderr).toMatch(/truncated\/stalled payload; scanned field unrecoverable/);
  });

  it('unrecoverable hook_event_name -> fail-closed refusal', async () => {
    const truncated = '{"hook_event_name":"PreToolU';
    const r = await runModule(null, { projectRoot: tempRoot, payloadText: truncated });
    expect(r.code).toBe(2);
    expect(r.stdout).toContain('never scanned');
  });
});

// ---------------------------------------------------------------------------
// Case 4: crash / timeout -> fail-closed refusal (BUG-C21-03 parity, no silent pass)
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — fail-closed on crash and deadline', () => {
  it('an internal crash returns the crashed-gate refusal (code 2)', async () => {
    const evil = { hook_event_name: 'PreToolUse', tool_name: 'Read' };
    Object.defineProperty(evil, 'toJSON', {
      value() {
        throw new Error('injected crash');
      },
    });
    const r = await runModule(evil, { projectRoot: tempRoot, payloadText: '' });
    expect(r.code).toBe(2);
    const msg = JSON.parse(r.stdout.trim());
    expect(msg.systemMessage).toMatch(/crashed before finishing its scan/);
    expect(r.stderr).toMatch(/fail-closed/);
  });

  it('a wedged scan past deadlineMs returns the timed-out refusal (code 2)', async () => {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-secgate-wedge-'));
    const wedged = path.join(stage, 'wedged-scanner.mjs');
    fs.writeFileSync(
      wedged,
      'setInterval(() => {}, 60000);\nawait new Promise(() => {});\nexport function scanText() { return { labels: [] }; }\n',
    );
    try {
      const r = await runModule(promptPayload('a perfectly normal prompt'), {
        projectRoot: tempRoot,
        env: { SCRIPT_PATH: wedged },
        deadlineMs: 150,
      });
      expect(r.code).toBe(2);
      const msg = JSON.parse(r.stdout.trim());
      expect(msg.systemMessage).toMatch(/timed out before finishing its scan/);
      expect(r.stderr).toMatch(/scan timed out/);
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  });

  it('missing scanner module -> scanner-unavailable refusal (code 2)', async () => {
    const r = await runModule(promptPayload(`key=${FAKE_OPENAI_KEY}`), {
      projectRoot: tempRoot,
      env: { SCRIPT_PATH: path.join(tempRoot, 'does-not-exist.mjs') },
    });
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/scanner module/);
    expect(JSON.parse(r.stdout.trim()).systemMessage).toMatch(/fail-closed/);
  });
});

// ---------------------------------------------------------------------------
// Case 5: direct CLI mode — node sensitive-data-guard.mjs reproduces the heredoc
// contract byte-for-byte (INPUT_FILE/PROJECT_ROOT/SCRIPT_PATH/UKIT_SALVAGE_* env).
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — direct CLI mode', () => {
  it('matches the .sh verdict bytes on detection and pass', () => {
    for (const payload of [
      promptPayload(`help me fix this call: key=${FAKE_OPENAI_KEY}`),
      bashPayload('cat .env'),
      promptPayload('a perfectly normal prompt'),
      bashPayload('ls -la'),
    ]) {
      const sh = runSh(payload, { projectRoot: tempRoot });
      const cli = runCli(payload, { projectRoot: tempRoot });
      expect(cli.status, `status for ${JSON.stringify(payload).slice(0, 80)}`).toBe(sh.status);
      expect(cli.stdout).toBe(sh.stdout);
      expect(cli.stderr).toBe(sh.stderr);
    }
  });

  it('honors the UKIT_SALVAGE_* env contract like the heredoc did', () => {
    // Salvaged fields reconstruct the payload: cat .env -> detection block.
    const inputFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-secgate-in-')), 'in.json');
    fs.writeFileSync(inputFile, '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"cat .e');
    const cli = spawnSync('node', [HOOK_MJS], {
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        INPUT_FILE: inputFile,
        PROJECT_ROOT: tempRoot,
        SCRIPT_PATH: SCANNER_MODULE,
        UKIT_HOOK_DEADLINE_MS: '3000',
        UKIT_SALVAGE_ACTIVE: '1',
        UKIT_SALVAGED_EVENT: 'PreToolUse',
        UKIT_SALVAGED_TOOL_NAME: 'Bash',
        UKIT_SALVAGED_FIELD_NAME: 'command',
        UKIT_SALVAGED_FIELD_VALUE: 'cat .env',
      },
    });
    expect(cli.status).toBe(2);
    expect(cli.stderr).toMatch(/BLOCKED \(sensitive data\)/);
  });

  it('keeps the dev mirrors byte-identical to the templates', () => {
    expect(fs.readFileSync(LIVE_HOOK_MJS, 'utf8')).toBe(fs.readFileSync(HOOK_MJS, 'utf8'));
    expect(fs.readFileSync(LIVE_SALVAGE_MJS, 'utf8')).toBe(fs.readFileSync(SALVAGE_MJS, 'utf8'));
    expect(fs.readFileSync(LIVE_HOOK_SH, 'utf8')).toBe(fs.readFileSync(HOOK_SH, 'utf8'));
  });
});

// ---------------------------------------------------------------------------
// W2-D03 (TASK-C91-003): quote-splice / substitution / loop-indirection
// evasions. The .mjs owns the scan (the .sh is staging + exec), so the
// regression corpus is pinned here through runHook AND the CLI lane.
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — W2-D03 bash evasion regression', () => {
  const evasions = [
    'cat ".e"nv',
    "cat .e''nv",
    'cat ".env.local"',
    'echo $(cat .env)',
    'echo `cat .env`',
    'cat $(echo .env)',
    'for f in .env; do cat "$f"; done',
    'while read line < .env; do echo "$line"; done',
    // R4.5 fix round 1: quoted Windows path keeps its backslashes; mid-word
    // substitution/backtick splices; ${IFS} word-split and quoted assignment.
    "cat 'C:\\secrets\\.env'",
    'cat "C:\\secrets\\.env"',
    'cat .env$(:)',
    'cat .env$()',
    'cat .env`:`',
    'cat${IFS}.env',
    'cat$IFS.env',
    'X="a b" cat .env',
    // R4.5 fix round 3: compact -c/eval command strings — no literal
    // whitespace or quote marks inside the operand, so the old gate skipped
    // the inner scan entirely while the shell still read the file.
    "bash -c 'cat<.env'",
    "bash -c 'cat${IFS}.env'",
    'bash -c cat\\ .env',
    "eval 'cat<.env'",
    "eval 'cat${IFS}.env'",
    'eval cat\\ .env',
  ];

  it('runHook denies every evasion shape with code 2', async () => {
    for (const command of evasions) {
      const r = await runModule(bashPayload(command), { projectRoot: tempRoot });
      expect(r.code, `expected deny for: ${command}`).toBe(2);
    }
  });

  it('CLI mode denies the same shapes (exit 2)', () => {
    for (const command of evasions) {
      const r = runCli(bashPayload(command), { projectRoot: tempRoot });
      expect(r.status, `expected deny for: ${command}`).toBe(2);
    }
  });

  it('still allows benign quoting, parameter expansion and substitutions', async () => {
    for (const command of [
      'cat README.md',
      'echo ${EDITOR}',
      'echo $(date +%H)',
      "echo '$(cat .env)'",
      'for f in src/*.ts; do wc -l "$f"; done',
      'cat docs/.env.example',
      'cat -n src/index.js',
      "cat 'file with space.txt'",
    ]) {
      const r = await runModule(bashPayload(command), { projectRoot: tempRoot });
      expect(r.code, `expected allow for: ${command}`).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Field-telemetry #4 (2026-11-20): false positives seen in consumer projects.
// The segment split ignored quotes (`grep -E "a|history"` -> bare `history`),
// grep/rg patterns were classified as files (`grep "process\.env"`), and
// quoted heredoc bodies were scanned as commands.
// ---------------------------------------------------------------------------
describe('sensitive-data-guard.mjs — field-telemetry #4 false positives', () => {
  const allowed = [
    'curl -s https://x.io | grep -nE "process\\.env|x" | head',
    'ls scripts | grep -E "release|history"',
    "cat > /tmp/a.md <<'EOF'\ncopy .env.local from $(ls .env.local)\nEOF",
    'ls -a | grep -v "^./\\.env"',
    'grep -rn process.env src',
    'rg -n -g "*.ts" "\\.env" src',
    'grep -A 3 "history|env" notes.txt',
    'npx vitest run tests 2>&1 | tail -5',
    "printf 'a;b|history'",
  ];
  const denied = [
    'cat .env',
    'grep KEY .env',
    'rg -e foo .env',
    'grep -e KEY .env',
    'grep -f .env x.txt',
    'grep --file=.env x.txt',
    'history',
    'history | tail',
    'ls; env',
    'cat <<EOF\n$(cat .env)\nEOF',
    'cat <<EOF && cat .env\nhello\nEOF',
    "cat <<'EOF'\nliteral\nEOF\ncat .env",
    'echo "$(cat .env)"',
    'grep -rn KEY src .env.local',
  ];

  it('allows pattern operands, quoted separators and quoted heredoc bodies', async () => {
    for (const command of allowed) {
      const r = await runModule(bashPayload(command), { projectRoot: tempRoot });
      expect(r.code, `expected allow for: ${command}`).toBe(0);
    }
  });

  it('still denies real secret reads (runHook + CLI)', async () => {
    for (const command of denied) {
      const r = await runModule(bashPayload(command), { projectRoot: tempRoot });
      expect(r.code, `expected deny for: ${command}`).toBe(2);
      const cli = runCli(bashPayload(command), { projectRoot: tempRoot });
      expect(cli.status, `expected CLI deny for: ${command}`).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// Case 6: salvageField unit matrix — complete string, escaped quotes, missing
// field, truncated mid-string, closed quote without boundary proof.
// ---------------------------------------------------------------------------
describe('hook-field-salvage.mjs — salvageField unit matrix', () => {
  async function salvage(text, dotPath) {
    const mod = await import(pathToFileURL(SALVAGE_MJS).href);
    return mod.salvageField(text, dotPath);
  }

  it('recovers a complete string field followed by a boundary', async () => {
    const r = await salvage('{"tool_input":{"command":"cat .env"},"pad":"ppp', 'tool_input.command');
    expect(r).toEqual({ complete: true, value: 'cat .env' });
  });

  it('decodes escaped quotes and newlines inside the value', async () => {
    const r = await salvage('{"prompt":"say \\"hi\\"\\nbye"},', 'prompt');
    expect(r).toEqual({ complete: true, value: 'say "hi"\nbye' });
  });

  it('returns incomplete when the field is missing', async () => {
    const r = await salvage('{"tool_input":{"other":"x"},"pad":"p', 'tool_input.command');
    expect(r.complete).toBe(false);
    expect(r.value).toBeNull();
  });

  it('returns incomplete when the value string is cut mid-string', async () => {
    const r = await salvage('{"tool_input":{"command":"cat .e', 'tool_input.command');
    expect(r.complete).toBe(false);
  });

  it('returns incomplete when the closing quote has no boundary proof', async () => {
    const r = await salvage('{"command":"cat .env"', 'command');
    expect(r.complete).toBe(false);
  });

  it('returns incomplete for non-string leaf values', async () => {
    const r = await salvage('{"command":123,"x":"y"', 'command');
    expect(r.complete).toBe(false);
  });

  it('recovers a leaf inside an unclosed parent object', async () => {
    const r = await salvage('{"tool_input":{"command":"cat .env","x":"y","z":"w"', 'tool_input.command');
    expect(r).toEqual({ complete: true, value: 'cat .env' });
  });
});

// ---------------------------------------------------------------------------
// field-telemetry #4b: residual false positives (count/list-only shapes, jq
// path label, placeholder fixture keys) — docs/plans/2026-11-20-field-telemetry-fix-program.md
// ---------------------------------------------------------------------------
describe('field-telemetry #4b', () => {
  const sk = (body) => ['sk', body].join('-');
  const ghp = (body) => ['ghp', body].join('_');
  const allowed = [
    'grep -c "" .env',
    'env | grep -c X',
    'ls -a | grep -E "^\\.env"',
    'F=$(ls -a | grep -E "^\\.env"); echo "$F"',
    'ls ~/.ssh | grep -x id_rsa',
    "K=$(ls .ssh | grep -x 'id_rsa'); echo $K",
    'yarn -s vitest run tests/foo.test.js',
    `cat > t.py <<'E'\nSECRET = "${sk('claude-secret-123456')}"\nE`,
    `cat > t.ts <<'EOF'\nconst canary = '${sk('CANARY-1234567890-abcdef')}';\nEOF`,
    `node x.mjs memory propose "token ${ghp('abcdefghijklmnopqrstuvwxyz1234567890ab')}"`,
  ];
  for (const command of allowed) {
    it(`allows ${JSON.stringify(command.slice(0, 40))}`, async () => {
      const r = await runModule(bashPayload(command));
      expect(r.code).toBe(0);
    });
  }

  const blocked = [
    "grep -oE '^KEY_' .env",
    'env | grep -i NAME',
    'cat .env',
    // review 3.5.14: a flag-looking -e/-A operand is not a count-only flag
    'grep -e -c -e . .env',
    'grep -e -l -e . .env',
    'grep -m1 -e -c .env',
    'grep -A -c x .env',
    'grep -c -o KEY .env',
    'grep -cn KEY .env',
    'grep -l --only-matching KEY .env',
    // review 3.5.14: the env|grep -c exemption is per segment, not per command
    // review 3.5.14: a placeholder word must dominate the body; sk-ant- never exempt
    `echo ${sk('ant-example-Zx9Qw3Lm8Vb2Nc7Rt5Yh1Kd4')}`,
    `echo ${sk('Zx9Qw3Lm8Vb2secretNc7Rt5Yh1Kd4Pf6Gs0Ja8Mn3')}`,
    'env | grep -c X; printenv',
    'env | grep -c X; env',
    'env | grep -c X && env',
    'printenv; env | grep -q X',
    'T=$(jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json); echo "${#T}"',
    `echo ${sk('proj-Zx9Qw3Lm8Vb2Nc7Rt5Yh1Kd4')}`,
    `echo ${ghp('Zx9Qw3Lm8Vb2Nc7Rt5Yh1Kd4Pf6Gs0Ja8')}`,
  ];
  for (const command of blocked) {
    it(`still blocks ${JSON.stringify(command.slice(0, 40))}`, async () => {
      const r = await runModule(bashPayload(command));
      expect(r.code).toBe(2);
    });
  }

  it('jq path label does not claim a dotenv file', async () => {
    const r = await runModule(bashPayload('T=$(jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json); echo "${#T}"'));
    expect(r.code).toBe(2);
    expect(r.stderr).not.toMatch(/dotenv/);
  });
});

// ---------------------------------------------------------------------------
// field-telemetry round 5: key-name-only pipelines, digest/metadata verbs and
// ssh identity operands inside command substitution.
// ---------------------------------------------------------------------------
describe('field-telemetry round 5', () => {
  const allowed = [
    "grep -oi 'KEY=' .env",
    "grep -o 'DATABASE_URL=' .env",
    "grep -oE '^SMOKE_TOKEN=' .env.local",
    "grep -o 'KEY=' .env -E",
    'ssh -i .ssh/id_rsa host uptime',
  ];
  for (const command of allowed) {
    it(`allows ${JSON.stringify(command.slice(0, 50))}`, async () => {
      const r = await runModule(bashPayload(command));
      expect(r.code).toBe(0);
    });
  }

  const blocked = [
    'cat .env',
    'X=$(cat .env)',
    'grep KEY .env',
    "grep KEY .env | sed 's/foo/bar/'",
    "grep KEY .env | sed 's/=.*/&/'",
    "grep KEY .env | sed 's/=.*/\\1/'",
    "grep KEY .env | sed 's/=/:/'",
    "grep KEY .env | tee out | sed 's/=.*//'",
    "grep KEY .env | cut -d= -f2",
    "grep -oE '^[A-Z_]*.*=' .env",
    "grep -oE '^[A-Z_]*[^x]*=' .env",
    "grep -oE '^KEY=.*' .env",
    "grep -oE '^KEY|[A-Z]*' .env",
    "grep -oE 'KEY' .env",
    'env | grep -i NAME',
    "env | tee out | grep -i x | sed 's/=.*//'",
    'cat ~/.ssh/id_rsa',
    'x=$(cat ~/.ssh/id_rsa)',
    'base64 .env',
    'cat $(echo .env)',
    'cat $(printf %s .env.local)',
    'L=$(echo .env); cat $L',
    'X=$(base64 .env)',
    "R=$(ssh -i .ssh/id_rsa h 'cat /d/.env')",
    'X=$(sha256sum .env | base64 .env)',
    // reviewer 3.5.19: non-suppressing strippers pass `=`-less lines (multi-line values, PEM bodies)
    "grep KEY .env | sed 's/=.*//'",
    'grep KEY .env | cut -d= -f1',
    'env | grep -i telem | sed s/=.*//',
    "grep KEY .env | sed -n 's/=.*//'",
    "grep KEY .env | sed -n 's/=.*//gx'",
    'grep . ~/.ssh/id_rsa | cut -s -d= -f1',
    'grep -i token credentials.json | cut -s -d= -f1',
    'grep -r . .aws/credentials | cut -s -d= -f1',
    'grep . ~/.ssh/id_rsa | cut -d= -f1',
    // reviewer 3.5.19: options after the pattern add patterns / pattern files
    "grep -o 'KEY=' .env -e '.*'",
    "grep -o 'KEY=' .env --regexp='.*'",
    "grep -o 'KEY=' .env -f /tmp/p",
    "grep -o 'KEY=' .env -P",
    // reviewer 3.5.19 #2: unanchored -o classes match the tail of base64 values (`…UA=`)
    "grep -oE '[A-Za-z0-9+/]+=' .env",
    "grep -oE '[A-Za-z0-9_]+=' .env",
    "grep -o '[A-Za-z0-9]*=' .env",
    "grep -oE '[A-Z]+=' .env",
    "grep -oE 'a*=' .env",
    "grep -oE '[A-z]+=' .env",
    "grep -oE '^A|B=' .env",
    "grep -oE '^(A|B=' .env",
    "grep -oE '^A$B=' .env",
    // reviewer 3.5.19 #3: multi-line values carry `=` padding, so no stripper / class form is safe
    "grep -E '^(PUBLIC|SITE)_URL|DOMAIN' .env | sed -n 's/=.*/=.../p'",
    'grep -rn "admin.*password" WebApp/Backend/.env 2>/dev/null | sed -n \'s/=.*/=<redacted>/p\' | head -3',
    "grep -oE '^[A-Z_]*(SMOKE|TEST)[A-Z_]*=' .env",
    'grep KEY .env | cut -s -d= -f1',
    'grep KEY .env | cut -d= -f1 -s',
    'env | grep -i telem | sed -n s/=.*//p',
    "ssh host 'env | grep -i telem | sed -n s/=.*//p'",
    "grep -oE '^[A-Za-z0-9_]+=' .env",
    'grep . .env.pem | cut -s -d= -f1',
    'grep . .env.json | cut -s -d= -f1',
    "grep KEY .env.keys | sed -n 's/=.*/X/p'",
    "env | grep -i key | sed -n 's/=.*/X/p'",
    "grep -o 'KEY=' id_rsa",
    "grep -o 'KEY=' .env id_rsa",
    'echo $(wc --files0-from .env)',
    'echo $(wc --files0-from=.env)',
    // reviewer 3.5.19 #4: digest/metadata heads echo the filename into an outer reader
    'L=$(shasum -a 256 .env | cut -c1-64); echo "$L"',
    'M=$(stat -f %m .env); echo $M',
    'N=$(wc -l < .env); echo $N',
    'cat $(wc -l .env)',
    'cat $(stat -f %N .env)',
    'cat $(stat -c %n .env)',
    'cat $(shasum .env)',
    'cat `sha256sum .env`',
    'cat $(md5 .env)',
    'cat $(wc -l id_rsa)',
    'L=$(stat -c %n .env); cat $L',
    // reviewer 3.5.19 #5: `ssh -v -i KEY … 2>&1` echoes the identity filename into an outer reader
    'R=$(ssh -i .ssh/id_rsa -o StrictHostKeyChecking=no host \'uptime\'); echo "$R"',
    "R=$(ssh -i .ssh/id_rsa h 'sha256sum /d/.env | cut -c1-64; stat -c %y /d/.env' 2>/dev/null); echo \"$R\"",
    'cat $(ssh -v -i .env host 2>&1)',
    'cat $(ssh -i ~/.ssh/id_rsa host 2>&1)',
    'L=$(ssh -i .env host ls); cat $L',
    "cat $(ssh host '.env  ')",
  ];
  for (const command of blocked) {
    it(`still blocks ${JSON.stringify(command.slice(0, 50))}`, async () => {
      const r = await runModule(bashPayload(command));
      expect(r.code).toBe(2);
    });
  }
});
