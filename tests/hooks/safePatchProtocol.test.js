import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_ROOT = path.join(PROJECT_ROOT, 'template_project');
const ANCHOR_SEARCH = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'anchor-search.mjs');
const SAFE_PATCH = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'safe-patch.mjs');
const PRE_EDIT_BACKUP = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'pre-edit-backup.mjs');
const POST_EDIT_VERIFY = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
const STALE_SPEC_HOOK = path.join(TEMPLATE_ROOT, '.claude', 'hooks', 'stale-spec-guard.sh');
const POST_EDIT_HOOK = path.join(TEMPLATE_ROOT, '.claude', 'hooks', 'post-edit-verify.sh');

let tmpDir;

function runNode(script, args = [], { cwd = tmpDir, input = '' } = {}) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function normalizeExitStatus(error) {
  const status = Number(error?.status);
  return Number.isFinite(status) ? status : 1;
}

function runNodeResult(script, args = [], { cwd = tmpDir, input = '', env: extraEnv = {} } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, ...extraEnv },
    input,
    encoding: 'utf8',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runHookResult(script, { cwd = tmpDir, input = {}, env: extraEnv = {} } = {}) {
  const result = spawnSync(script, [], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, ...extraEnv },
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

async function copyTemplateFile(relativePath) {
  const from = path.join(TEMPLATE_ROOT, relativePath);
  const to = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.copyFile(from, to);
}

async function installSafePatchRuntime() {
  for (const rel of [
    '.claude/ukit/runtime/text-profile.mjs',
    '.claude/ukit/runtime/safe-patch-core.mjs',
    // TASK-001 (C44): stale-spec-check now imports the shared transient-fs
    // retry helper from async-lock.mjs — the fixture install must ship it too.
    '.claude/ukit/runtime/async-lock.mjs',
    '.claude/ukit/index/stale-spec-check.mjs',
    '.claude/ukit/index/anchor-search.mjs',
    '.claude/ukit/index/safe-patch.mjs',
    '.claude/ukit/index/pre-edit-backup.mjs',
    '.claude/ukit/index/post-edit-verify.mjs',
    '.claude/hooks/post-edit-verify.sh',
  ]) {
    await copyTemplateFile(rel);
  }
}

async function prepareBackedUpSharedRiskFile(relativePath, beforeText) {
  await installSafePatchRuntime();
  const target = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, beforeText, 'utf8');
  const payload = {
    tool_name: 'Edit',
    tool_input: {
      file_path: relativePath,
      old_string: beforeText,
      new_string: beforeText,
    },
  };
  runNode(PRE_EDIT_BACKUP, [], { input: JSON.stringify(payload) });
  return { target, payload };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-safe-patch-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('safe patch protocol helpers', () => {
  it('safe-patch preserves UTF-8 BOM, CRLF, Vietnamese, CJK, and emoji bytes profile', async () => {
    const filePath = path.join(tmpDir, 'notes.md');
    const beforeText = 'Title: Xin chào 世界 😀\r\nBody: giữ nguyên CRLF\r\n';
    await fs.writeFile(filePath, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(beforeText, 'utf8')]));

    const output = runNode(SAFE_PATCH, [
      '--file', 'notes.md',
      '--anchor', 'Title:',
      '--old', 'Xin chào 世界 😀',
      '--new', 'Xin chào Việt Nam 世界 😀',
      '--json',
    ]);

    const result = JSON.parse(output);
    expect(result.status).toBe('patched');
    expect(result.before.profile.hasBom).toBe(true);
    expect(result.before.profile.newline).toBe('CRLF');

    const after = await fs.readFile(filePath);
    expect([...after.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const afterText = after.slice(3).toString('utf8');
    expect(afterText).toContain('Xin chào Việt Nam 世界 😀');
    expect(afterText).toContain('\r\n');
    expect(afterText).not.toMatch(/[^\r]\n/);
  });

  it('safe-patch writes newString containing $-sequences verbatim (BUG-C90-01)', async () => {
    const filePath = path.join(tmpDir, 'snippet.js');
    const beforeText = 'const marker = "BEFORE";\nconst rest = 1;\n';
    await fs.writeFile(filePath, beforeText, 'utf8');

    // Every $-sequence String.replace treats specially: $& (match), $' (after),
    // $` (before), $1 (group — empty here), plus a bare ${x} template fragment.
    // The patch tool must write them all literally, not pattern-substitute.
    const literal = `const re = "$&$'$\`$1\${x}";`;
    runNode(SAFE_PATCH, [
      '--file', 'snippet.js',
      '--anchor', 'marker',
      '--old', '"BEFORE"',
      '--new', literal,
      '--json',
    ]);

    const after = await fs.readFile(filePath, 'utf8');
    expect(after).toContain(literal);
    expect(after).not.toContain('BEFORE');
    expect(after).toContain('const rest = 1;');
  });

  it('anchor-search reports unique, ambiguous, and missing anchors without trusting line numbers', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'app.js'),
      [
        'function first() { return 1; }',
        'const uniqueLogString = "only-here";',
        'function second() { return 2; }',
        'const repeated = true;',
        'const repeated = false;',
        '',
      ].join('\n'),
      'utf8',
    );

    const unique = JSON.parse(runNode(ANCHOR_SEARCH, ['--file', 'app.js', '--query', 'uniqueLogString', '--json']));
    expect(unique.status).toBe('unique');
    expect(unique.count).toBe(1);
    expect(unique.matches[0].line).toBe(2);
    expect(unique.window.text).toContain('uniqueLogString');

    const ambiguous = JSON.parse(runNode(ANCHOR_SEARCH, ['--file', 'app.js', '--query', 'const repeated', '--json']));
    expect(ambiguous.status).toBe('ambiguous');
    expect(ambiguous.count).toBe(2);
    expect(ambiguous.matches.map((match) => match.line)).toEqual([4, 5]);

    const missing = JSON.parse(runNode(ANCHOR_SEARCH, ['--file', 'app.js', '--query', 'notInCurrentFile', '--json']));
    expect(missing.status).toBe('not-found');
    expect(missing.count).toBe(0);
  });

  it('stale-spec guard blocks stale and ambiguous old_string edits in shared-risk files', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'route-task.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const repeated = 1;\nconst repeated = 2;\nconst unique = 3;\n', 'utf8');

    const stale = runHookResult(STALE_SPEC_HOOK, {
      input: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/route-task.mjs',
          old_string: 'const missing = 0;',
          new_string: 'const missing = 1;',
        },
      },
    });
    expect(stale.status).toBe(2);
    expect(stale.stderr).toContain('stale spec');

    const ambiguous = runHookResult(STALE_SPEC_HOOK, {
      input: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/route-task.mjs',
          old_string: 'const repeated',
          new_string: 'const changed',
        },
      },
    });
    expect(ambiguous.status).toBe(2);
    expect(ambiguous.stderr).toContain('ambiguous spec');

    const exact = runHookResult(STALE_SPEC_HOOK, {
      input: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/route-task.mjs',
          old_string: 'const unique = 3;',
          new_string: 'const unique = 4;',
        },
      },
    });
    expect(exact.status).toBe(0);
    expect(exact.stdout).toContain('spec=exact');
  });

  it('stale-spec guard blocks whole-file Write to existing shared-risk files', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, '.claude', 'hooks', 'skill-router.sh');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, '#!/bin/bash\necho existing\n', 'utf8');

    const result = runHookResult(STALE_SPEC_HOOK, {
      input: {
        tool_name: 'Write',
        tool_input: {
          file_path: '.claude/hooks/skill-router.sh',
          content: '#!/bin/bash\necho replacement\n',
        },
      },
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('whole-file Write');
    expect(result.stderr).toContain('safe-patch.mjs');
  });

  it('post-edit verifier records after hash and bounded one-hunk delta for backed-up risky edits', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const { target, payload } = await prepareBackedUpSharedRiskFile(
      relativePath,
      'export function demo() {\n  return 1;\n}\n',
    );

    await fs.writeFile(target, 'export function demo() {\n  return 2;\n}\n', 'utf8');

    const result = JSON.parse(runNode(POST_EDIT_VERIFY, ['--json'], { input: JSON.stringify(payload) }));
    expect(result.status).toBe('ok');
    expect(result.delta.hunkCount).toBe(1);
    expect(result.delta.changedLines).toBeGreaterThan(0);
    expect(result.delta.changedLines).toBeLessThanOrEqual(4);
    expect(result.afterHash).toMatch(/^[a-f0-9]{64}$/);

    const manifestPath = path.join(tmpDir, '.ukit', 'storage', 'backups', new Date().toISOString().slice(0, 10), 'manifest.jsonl');
    const manifestLines = (await fs.readFile(manifestPath, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    expect(manifestLines.some((entry) => entry.event === 'post-edit' && entry.file === relativePath && entry.afterHash === result.afterHash)).toBe(true);
  });

  it('post-edit hook runs the verifier through node on the real hook path', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const { target, payload } = await prepareBackedUpSharedRiskFile(
      relativePath,
      'export function demo() {\n  return 1;\n}\n',
    );

    await fs.writeFile(target, 'export function demo() {\n  return 2;\n}\n', 'utf8');

    const result = runHookResult(POST_EDIT_HOOK, { input: payload });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('delta changedLines=');
    expect(result.stdout).toContain(relativePath);
  });

  it('post-edit verifier blocks unexpected broad rewrites of shared-risk files', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const beforeText = Array.from({ length: 140 }, (_, index) => `const value${index} = ${index};`).join('\n') + '\n';
    const { target, payload } = await prepareBackedUpSharedRiskFile(relativePath, beforeText);

    const afterText = Array.from({ length: 140 }, (_, index) => `const replacement${index} = ${index + 1};`).join('\n') + '\n';
    await fs.writeFile(target, afterText, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, [], { input: JSON.stringify(payload) });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('delta budget');
    expect(result.stderr).toContain(relativePath);
  });

  it('post-edit verifier treats large AI handoff authoring edits as advisory', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { largeFileLineThreshold: 20, deltaMaxChangedLines: 20 } }),
      'utf8',
    );
    const relativePath = 'docs/AI_HANDOFF/ACTIVE.md';
    const beforeText = Array.from({ length: 40 }, (_, index) => `- old handoff task ${index}`).join('\n') + '\n';
    const { target, payload } = await prepareBackedUpSharedRiskFile(relativePath, beforeText);

    const afterText = Array.from({ length: 40 }, (_, index) => `- new handoff task ${index} — chi tiết`).join('\n') + '\n';
    await fs.writeFile(target, afterText, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, [], { input: JSON.stringify(payload) });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('ADVISORY');
    expect(result.stderr).toContain(relativePath);
  });

  it('post-edit verifier uses bounded fallback instead of LCS matrix for very large diffs', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { deltaMaxChangedLines: 20, deltaMaxDiffCells: 10 } }),
      'utf8',
    );
    const beforeText = Array.from({ length: 50 }, (_, index) => `const value${index} = ${index};`).join('\n') + '\n';
    const { target, payload } = await prepareBackedUpSharedRiskFile(relativePath, beforeText);

    const afterText = Array.from({ length: 50 }, (_, index) => `const replacement${index} = ${index + 1};`).join('\n') + '\n';
    await fs.writeFile(target, afterText, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, ['--json'], { input: JSON.stringify(payload) });
    expect(result.status).toBe(2);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.delta.algorithm).toBe('bounded-fallback');
    expect(parsed.delta.changedLines).toBeGreaterThan(50);
  });

it('stale-spec guard switches to advisory (exit 0) when safePatch.advisoryOnly=true', async () => {
    await installSafePatchRuntime();
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { advisoryOnly: true } }),
      'utf8',
    );
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'route-task.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const unique = 3;\n', 'utf8');

    const stale = runHookResult(STALE_SPEC_HOOK, {
      input: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/route-task.mjs',
          old_string: 'const missing = 0;',
          new_string: 'const missing = 1;',
        },
      },
    });
    expect(stale.status).toBe(0);
    expect(stale.stderr).toContain('ADVISORY');
    expect(stale.stderr).toContain('stale spec');
    expect(stale.stderr).toContain('advisoryOnly=true');
  });

  it('post-edit verifier switches to advisory (exit 0) when env UKIT_SAFE_PATCH_ADVISORY=1', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const beforeText = Array.from({ length: 140 }, (_, index) => `const value${index} = ${index};`).join('\n') + '\n';
    const { target, payload } = await prepareBackedUpSharedRiskFile(relativePath, beforeText);

    const afterText = Array.from({ length: 140 }, (_, index) => `const replacement${index} = ${index + 1};`).join('\n') + '\n';
    await fs.writeFile(target, afterText, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, [], {
      input: JSON.stringify(payload),
      env: { UKIT_SAFE_PATCH_ADVISORY: '1' },
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('ADVISORY');
    expect(result.stderr).toContain('delta budget');
    expect(result.stderr).toContain('advisoryOnly=true');
  });

  it('pre-edit backup prunes old dated backup folders but keeps current and non-date folders', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'route-task.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'export const value = 1;\n', 'utf8');
    const backupsRoot = path.join(tmpDir, '.ukit', 'storage', 'backups');
    await fs.mkdir(path.join(backupsRoot, '2000-01-01', 'files'), { recursive: true });
    await fs.writeFile(path.join(backupsRoot, '2000-01-01', 'manifest.jsonl'), '{}\n', 'utf8');
    await fs.mkdir(path.join(backupsRoot, 'not-a-date', 'files'), { recursive: true });

    runNode(PRE_EDIT_BACKUP, [], {
      input: JSON.stringify({
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/route-task.mjs',
          old_string: 'export const value = 1;',
          new_string: 'export const value = 2;',
        },
      }),
    });

    const today = new Date().toISOString().slice(0, 10);
    await expect(fs.access(path.join(backupsRoot, '2000-01-01'))).rejects.toThrow();
    await expect(fs.access(path.join(backupsRoot, 'not-a-date'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(backupsRoot, today, 'manifest.jsonl'))).resolves.toBeUndefined();
  });
});
