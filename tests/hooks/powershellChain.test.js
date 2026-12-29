import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rows = fs.readFileSync(path.join(ROOT, 'tests/fixtures/powershell-corpus.tsv'), 'utf8')
  .split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));

let base;
let env;
let proj;
let argv;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ps-'));
  proj = path.join(base, 'proj');
  const home = path.join(base, 'home');
  for (const dir of [proj, home]) fs.mkdirSync(dir);
  fs.cpSync(path.join(ROOT, 'template_project/.claude'), path.join(proj, '.claude'), { recursive: true });
  env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: proj };
  spawnSync('git', ['init', '-q'], { cwd: proj, env });
  const settings = JSON.parse(fs.readFileSync(path.join(proj, '.claude/settings.json'), 'utf8'));
  const command = settings.hooks.PreToolUse.find((g) => g.matcher === 'PowerShell').hooks[0].command;
  argv = [...command.slice('node '.length).replace(/; exit \$LastExitCode$/, '').matchAll(/"([^"]*)"(:\d+)?|(\S+)/g)]
    .map((m) => (m[3] ?? m[1] + (m[2] ?? '')).replaceAll('${CLAUDE_PROJECT_DIR}', proj));
});

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

// payload shape from the Claude Code documentation; not recorded from a live Windows run
function verdict(command, session) {
  const payload = { session_id: session, cwd: proj, hook_event_name: 'PreToolUse', tool_name: 'PowerShell', tool_input: { command } };
  const run = spawnSync(process.execPath, argv, { cwd: proj, env, input: JSON.stringify(payload), encoding: 'utf8', timeout: 30000 });
  let out = {};
  try { out = JSON.parse(run.stdout)?.hookSpecificOutput ?? {}; } catch { /* no decision */ }
  if (run.status === 0 && !['deny', 'ask'].includes(out.permissionDecision)) return 'allow';
  return /to a human/i.test(out.permissionDecisionReason ?? run.stderr) ? 'defer' : 'deny';
}

describe('registered PowerShell chain over the labelled corpus', () => {
  const groups = [...new Set(rows.map((r) => r[1]))];

  it.each(groups)('%s', (group) => {
    const wrong = rows.filter((r) => r[1] === group)
      .map(([want, , command], i) => ({ command, want, got: verdict(command, `${group}-${i}`) }))
      .filter((r) => r.got !== r.want);
    expect(wrong).toEqual([]);
  }, 180000);
});
