import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regression suite for the format-true-only sensitive-data-guard policy
// (owner directive after repeated false positives): a text match must itself
// BE a credential — vendor key, PEM block, JWT, or a credentials file.
// Encoded blobs, code, prose and keyword assignments must flow.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = [
  path.join(repoRoot, 'template_project', '.claude', 'hooks', 'sensitive-data-guard.sh'),
  path.join(repoRoot, '.claude', 'hooks', 'sensitive-data-guard.sh'),
];

const prompt = (text) => ({ hook_event_name: 'UserPromptSubmit', prompt: text });
const bash = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

// exit 0 = pass through, exit 2 = blocked.
const CASES = [
  {
    name: 'aws/google keys inside base64 blobs pass (round-17 class)',
    payload: prompt('<task-notification> output preview AACdQQAKIAABCDEFGHIJKLMNOPWw== end. second zASIAABCDEFGHIJKLMNOP9 blob. third zAIzaSyA0123456789abcdefghijklmnopqrstuv9 done</task-notification>'),
    want: 0,
  },
  {
    name: 'code references and keyword assignments pass',
    payload: prompt('const token = row?.getAttribute("data-token")\npassword: "Sup3rS3cret-Value9"\nAWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI0123456789\napi_key = "abcd1234efgh5678"'),
    want: 0,
  },
  {
    name: 'loose Bearer string passes (pattern removed)',
    payload: prompt('use Bearer abcdefghij0123456789 in the header for the local mock'),
    want: 0,
  },
  {
    name: 'standalone AWS + OpenAI keys block',
    payload: prompt('my creds AKIAABCDEFGHIJKLMNOP and sk-abcdefghij0123456789ABCDE'),
    want: 2,
  },
  {
    name: 'standalone JWT blocks',
    payload: prompt('token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c leaked'),
    want: 2,
  },
  {
    name: 'PEM private key block blocks',
    payload: prompt('-----BEGIN RSA PRIVATE KEY-----'),
    want: 2,
  },
  {
    name: 'gitlab + stripe live keys block via shared scanner',
    payload: prompt('tokens glpat-aB-1aB-1aB-1aB-1aB-1aB-1 and sk_live_4eC39HiyLyjWijnajMigCwTS'),
    want: 2,
  },
  {
    name: 'github fine-grained + slack tokens block via shared scanner',
    payload: prompt('leak github_pat_Ab_1Ab_1Ab_1Ab_1Ab_1Ab_1Ab_1Ab_1Ab_1Ab_1 and xoxb-1234567890-abcdef'),
    want: 2,
  },
  {
    name: 'bash cat .env blocks but docker uid:gid passes',
    payload: bash('cat .env && docker run --user 1000:1000 alpine echo hi'),
    want: 2,
  },
  {
    // G22 H016: a count-only read of a dotenv file prints no values and stays allowed (historically accepted).
    name: 'count-only grep -c on .env passes',
    payload: bash('grep -c API_KEY .env'),
    want: 0,
  },
  {
    name: 'ordinary bash command passes',
    payload: bash('go test ./internal/secretguard/ -count=1'),
    want: 0,
  },
];

// CLAUDE_PROJECT_DIR points at a neutral dir so the project-level
// config/allowlist state can never flip the gate under test.
const ENV = { ...process.env, CLAUDE_PROJECT_DIR: os.tmpdir() };

describe('sensitive-data-guard.sh — format-true-only policy', () => {
  for (const hookPath of HOOKS) {
    const label = hookPath.includes(`${path.sep}template_project${path.sep}`) ? 'template copy' : 'dev copy';
    describe(label, () => {
      for (const c of CASES) {
        it(c.name, () => {
          const r = spawnSync('bash', [hookPath], { input: JSON.stringify(c.payload), encoding: 'utf8', env: ENV });
          expect(r.status, r.stderr || r.error?.message).toBe(c.want);
        });
      }
    });
  }
});
