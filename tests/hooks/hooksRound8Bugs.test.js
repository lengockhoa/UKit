import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const HOOK = path.join(process.cwd(), 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh');
let root;

function writeAllowlist(value) {
  const dir = path.join(root, '.ukit', 'storage', 'security');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'allowlist.json'), JSON.stringify(value));
}

function run(payload) {
  const r = spawnSync('bash', [HOOK], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });
  return { status: r.status, stderr: r.stderr };
}
const bash = (command) => run({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8-'));
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('sensitive-data-guard round 8', () => {
  it('honours an uppercase sha256 in allowlist.values for bash command shapes', () => {
    const cmd = 'curl https://user:hunter2pass@example.com/x';
    writeAllowlist({});
    expect(bash(cmd).status).toBe(2);
    writeAllowlist({ values: [createHash('sha256').update(cmd).digest('hex').toUpperCase()] });
    expect(bash(cmd).status).toBe(0);
  });

  it.each(['nl', 'tac', 'sort', 'cut -d= -f2', 'rev', 'uniq', 'fold', 'paste', 'column'])(
    '%s of .env is treated as a secret dump',
    (verb) => {
      writeAllowlist({});
      expect(bash(`${verb} .env`).status).toBe(2);
    },
  );

  it('diff of .env is blocked', () => {
    writeAllowlist({});
    expect(bash('diff .env other.txt').status).toBe(2);
  });

  it('benign sort/cut/diff of ordinary files still pass', () => {
    writeAllowlist({});
    expect(bash('sort -u names.txt | cut -d, -f1').status).toBe(0);
    expect(bash('diff a.txt b.txt').status).toBe(0);
    expect(bash('sort .env.example').status).toBe(0);
  });

  it.each(['.git-credentials', '.pgpass'])('cat %s is blocked as a credentials file', (name) => {
    writeAllowlist({});
    expect(bash(`cat ${name}`).status).toBe(2);
    expect(run({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `/home/u/${name}` } }).status).toBe(2);
  });

  it.each(['.env', '.env*', '**/.env.*', '*.pem', 'id_rsa*'])('Grep glob %s selecting secret files is blocked', (glob) => {
    writeAllowlist({});
    const r = run({ hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'KEY', path: '/p', glob } });
    expect(r.status).toBe(2);
  });

  it.each(['*.ts', 'src/**/*.js', '*.{ts,js}', '.env.example'])('Grep glob %s for ordinary files passes', (glob) => {
    writeAllowlist({});
    const r = run({ hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'x', path: '/p', glob } });
    expect(r.status).toBe(0);
  });

  it.each(['env -0', 'printenv -0', 'env FOO=1', 'export', 'declare -x', 'declare -p', 'cat /proc/self/environ', 'cat /proc/1/environ'])('env dump variant %s is blocked', (cmd) => {
    writeAllowlist({});
    expect(bash(cmd).status).toBe(2);
  });

  it.each(['printenv PATH', 'env FOO=1 node x.js', 'env -i node x', 'export FOO=1', 'declare -a arr', 'env | grep -c X', 'cat /proc/cpuinfo'])('benign env usage %s passes', (cmd) => {
    writeAllowlist({});
    expect(bash(cmd).status).toBe(0);
  });
});
