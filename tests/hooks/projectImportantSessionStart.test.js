// SessionStart without bash: the owner rules still arrive (in-proc step) and the user is told once what is off.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const TEMPLATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template_project', '.claude');
const MARK = 'Owner rule: keep the first run deterministic.';

let root;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-session-'));
  fs.cpSync(path.join(TEMPLATE, 'ukit', 'runtime'), path.join(root, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE, 'hooks', 'project-important.mjs'), path.join(root, '.claude', 'hooks', 'project-important.mjs'));
  fs.writeFileSync(path.join(root, '.claude', 'hooks', 'later.sh'), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), `  ${MARK}\n`, 'utf8');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

// The bash resolver is told it is on win32 and finds no bash: an empty PATH and no Git directories.
function sessionStart(sessionId, { noBash = true, limit = 8 } = {}) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
  if (noBash) Object.assign(env, { UKIT_HOOK_SHELL_PLATFORM: 'win32', PATH: '', Path: '', LOCALAPPDATA: '', UKIT_BASH_BIN: '', CLAUDE_CODE_GIT_BASH_PATH: '' });
  return spawnSync(process.execPath, [
    path.join(root, '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs'), '--emit-verdict', '-',
    `${path.join(root, '.claude', 'hooks', 'project-important.mjs')}:${limit}`,
    `${path.join(root, '.claude', 'hooks', 'later.sh')}:8`,
  ], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: sessionId, cwd: root }),
    env, encoding: 'utf8', timeout: 20_000,
  });
}

describe('SessionStart without bash', () => {
  // A real bash in a default Git directory would be found, so a Windows machine with Git cannot play this.
  it.skipIf(process.platform === 'win32')('says once per session what is off and keeps the owner rules as context', () => {
    const first = sessionStart('s1');
    expect(first.status, first.stderr).toBe(0);
    const doc = JSON.parse(first.stdout);
    expect(doc.systemMessage).toContain('bash was not found');
    expect(doc.systemMessage).toContain('UKIT_BASH_BIN');
    expect(doc.hookSpecificOutput.hookEventName).toBe('SessionStart');
    expect(doc.hookSpecificOutput.additionalContext).toContain(`\n  ${MARK}\n`);

    const again = sessionStart('s1');
    expect(again.stdout).toContain(MARK);
    expect(again.stdout).not.toContain('systemMessage');
    expect(sessionStart('s2').stdout).toContain('bash was not found');
  });

  it.skipIf(process.platform === 'win32')('keeps an owner line that looks like a hook message inside the rules', () => {
    const line = '{"systemMessage":"written by the owner"}';
    fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), `${line}\n${MARK}\n`, 'utf8');
    const doc = JSON.parse(sessionStart('s1').stdout);
    expect(doc.hookSpecificOutput.additionalContext).toContain(`\n${line}\n${MARK}\n`);
    expect(doc.systemMessage).not.toContain('written by the owner');
  });

  // The runner kills a step that runs past its limit and drops its output, so the warning proves it answered first.
  it('answers with the warning before its limit when the renderer is slow', () => {
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'runtime', 'project-important.mjs'),
      `import net from 'node:net';\nexport async function renderProjectImportantForProject() {\n  await new Promise(() => net.createServer().listen(0, '127.0.0.1'));\n  return { rendered: '${MARK}' };\n}\n`, 'utf8');
    const run = sessionStart('s1', { noBash: false, limit: 3 });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('PROJECT_IMPORTANT.md was not injected');
    expect(run.stdout).not.toContain(MARK);
  });

  it('says once per session that the rules step is missing', () => {
    fs.rmSync(path.join(root, '.claude', 'hooks', 'project-important.mjs'));
    const first = sessionStart('s1', { noBash: false });
    expect(first.status, first.stderr).toBe(0);
    expect(JSON.parse(first.stdout).systemMessage).toContain('project-important.mjs is missing');
    expect(sessionStart('s1', { noBash: false }).stdout).not.toContain('systemMessage');

    fs.rmSync(path.join(root, 'PROJECT_IMPORTANT.md'));
    expect(sessionStart('s2', { noBash: false }).stdout).not.toContain('is missing, so PROJECT_IMPORTANT.md');
  });

  it('with bash the output is the plain rules and nothing else', () => {
    const run = sessionStart('s1', { noBash: false });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain(MARK);
    expect(run.stdout.startsWith('<ukit_project_important')).toBe(true);
    expect(run.stdout).not.toContain('systemMessage');
  });
});
