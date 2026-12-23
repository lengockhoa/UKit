import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_ROOT = path.join(PROJECT_ROOT, 'template_project');
const ANCHOR_SEARCH = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'anchor-search.mjs');
const SAFE_PATCH = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'safe-patch.mjs');
const PRE_EDIT_BACKUP = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'pre-edit-backup.mjs');
const POST_EDIT_VERIFY = path.join(TEMPLATE_ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
const STALE_SPEC_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'stale-spec-guard.mjs');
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
  const result = spawnSync(script.endsWith('.mjs') ? process.execPath : script, script.endsWith('.mjs') ? [script] : [], {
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
    // V5-15 A25: safe-patch-core imports the worktree claim helpers.
    '.claude/ukit/runtime/mission/worktree-binding.mjs',
    '.claude/ukit/index/lib/kit.mjs', // the helpers these scripts share
    '.claude/ukit/index/stale-spec-check.mjs',
    '.claude/ukit/index/anchor-search.mjs',
    '.claude/ukit/index/safe-patch.mjs',
    '.claude/ukit/index/pre-edit-backup.mjs',
    '.claude/ukit/index/post-edit-verify.mjs',
    '.claude/hooks/post-edit-verify.sh',
    '.claude/hooks/stale-spec-guard.mjs',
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
    expect(result.stdout).not.toContain('delta changedLines='); // OK verdict is silent
  });

  it('post-edit OK verdict is silent on Claude Code and omp (no stdout)', async () => {
    const before = 'export function demo() {\n  return 1;\n}\n';
    const after = 'export function demo() {\n  return 2;\n}\n';
    const one = await prepareBackedUpSharedRiskFile('.claude/ukit/index/route-task.mjs', before);
    await fs.writeFile(one.target, after, 'utf8');
    const two = await prepareBackedUpSharedRiskFile('.claude/ukit/index/resolve-context.mjs', before);
    await fs.writeFile(two.target, after, 'utf8');

    expect(runNode(POST_EDIT_VERIFY, [], { input: JSON.stringify(one.payload) })).toBe('');
    expect(runNode(POST_EDIT_VERIFY, [], { input: JSON.stringify({ ...two.payload, ukit_harness: 'omp' }) })).toBe('');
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

  it('two small edits far apart in a large shared-risk file are counted exactly and never blocked as a broad rewrite', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const lines = Array.from({ length: 4000 }, (_, index) => `const value${index} = ${index};`);
    const { target, payload } = await prepareBackedUpSharedRiskFile(relativePath, `${lines.join('\n')}\n`);

    // both edits lie inside 300 lines; the 4000 x 4000 comparison of the whole file would be over the cell budget
    const after = lines.map((line, index) => (index === 1000 || index === 1300 ? `${line} // edited` : line));
    await fs.writeFile(target, `${after.join('\n')}\n`, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, ['--json'], { input: JSON.stringify(payload) });
    expect([result.status, result.stderr]).toEqual([0, '']);
    expect(JSON.parse(result.stdout).delta).toMatchObject({ changedLines: 4, hunkCount: 2, algorithm: 'lcs' });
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

// ── C92-D-03 · a consumed pre-edit backup must never be reused as baseline ──
describe('post-edit delta gate never diffs against a stale backup (C92-D-03)', () => {
  const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
  const makeLines = (count, label, offset = 0) =>
    Array.from({ length: count }, (_, index) => `${label} ${offset + index}`).join('\n') + '\n';
  const editPayload = (filePath) => ({
    tool_name: 'Edit',
    tool_input: { file_path: filePath, old_string: 'x', new_string: 'y' },
  });
  const runPreEdit = (filePath) =>
    runNode(PRE_EDIT_BACKUP, [], { input: JSON.stringify(editPayload(filePath)) });
  const runPostJson = (filePath) =>
    runNodeResult(POST_EDIT_VERIFY, ['--json'], { input: JSON.stringify(editPayload(filePath)) });
  const todaysManifestPath = () =>
    path.join(tmpDir, '.ukit', 'storage', 'backups', new Date().toISOString().slice(0, 10), 'manifest.jsonl');
  const readManifestRows = async (manifestPath = todaysManifestPath()) =>
    (await fs.readFile(manifestPath, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

  it('one backup, one edit: delta reports only the lines this edit changed', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, 'lib', 'big.js');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, makeLines(900, 'const v'), 'utf8');
    runPreEdit('lib/big.js');
    const afterText = makeLines(900, 'const v').replace('const v 0', 'const changed = 0;');
    await fs.writeFile(target, afterText, 'utf8');

    const result = runPostJson('lib/big.js');
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.status).toBe('ok');
    expect(parsed.delta.hunkCount).toBe(1);
    expect(parsed.delta.changedLines).toBe(2); // one line removed + one added
  });

  it('a consumed backup is never reused — the auditor 4-step repro (C92-D-03)', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, 'lib', 'big.js');
    await fs.mkdir(path.dirname(target), { recursive: true });
    const v1 = makeLines(900, 'line');
    await fs.writeFile(target, v1, 'utf8');

    // Step 1: strict (900 lines > 800) → backup taken; capture the blob path it prints.
    const backupOut = runPreEdit('lib/big.js');
    const staleBlob = backupOut.match(/backup=(\S+)/)?.[1];
    expect(staleBlob).toBeTruthy();

    // Step 2: edit 1 deletes the first 200 lines → 700 lines, real delta = 200.
    const v2 = makeLines(700, 'line', 200);
    await fs.writeFile(target, v2, 'utf8');
    const post1 = JSON.parse(runPostJson('lib/big.js').stdout);
    expect(post1.status).toBe('ok');
    expect(post1.delta.changedLines).toBe(200);

    // Step 3: pre-edit-backup for edit 2 correctly skips (700 lines is not strict).
    const skippedBackup = runPreEdit('lib/big.js');
    expect(skippedBackup).not.toContain('backup=');

    // Step 4: edit 2 appends 110 lines → 810 (large-file again). True delta = 110;
    // with no fresh baseline the gate must report "no baseline" — it must never
    // diff against the step-1 blob nor point the user at it.
    await fs.writeFile(target, v2 + makeLines(110, 'added', 0).trimEnd() + '\n', 'utf8');
    const post2 = runPostJson('lib/big.js');
    expect(post2.status).toBe(0);
    const parsed2 = JSON.parse(post2.stdout);
    if (parsed2.status === 'ok') {
      expect(parsed2.delta.changedLines).toBeLessThanOrEqual(120);
    } else {
      expect(parsed2.status).toBe('skipped');
    }
    expect(`${post2.stderr}\n${post2.stdout}`).not.toContain(staleBlob);
  });

  it('missing baseline is reported as no-backup, never as a stale diff or crash', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, 'lib', 'big.js');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, makeLines(810, 'line'), 'utf8');
    // Edit lands with an empty manifest for the path — the gate has nothing to
    // diff against and must not fabricate one.
    const result = runPostJson('lib/big.js');
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.status).toBe('skipped');
    expect(parsed.reason).toBe('no-backup');

    // A manifest row whose blob is gone is the same "no baseline" case, not a
    // crash (today fs.readFile ENOENT escapes as exit 1).
    const manifestPath = todaysManifestPath();
    await fs.mkdir(path.dirname(manifestPath), { recursive: true });
    await fs.writeFile(
      manifestPath,
      `${JSON.stringify({ file: 'lib/big.js', rollbackPath: '.ukit/storage/backups/files/gone-before' })}\n`,
      'utf8',
    );
    const missing = runPostJson('lib/big.js');
    expect(missing.status).toBe(0);
    expect(JSON.parse(missing.stdout).status).toBe('skipped');
  });

  it('a BLOCKED message names only the blob taken immediately before that edit', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const beforeText = Array.from({ length: 140 }, (_, index) => `const value${index} = ${index};`).join('\n') + '\n';
    const { payload } = await prepareBackedUpSharedRiskFile(relativePath, beforeText);

    const afterText = Array.from({ length: 140 }, (_, index) => `const replacement${index} = ${index + 1};`).join('\n') + '\n';
    await fs.writeFile(path.join(tmpDir, relativePath), afterText, 'utf8');

    const result = runNodeResult(POST_EDIT_VERIFY, [], { input: JSON.stringify(payload) });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('delta budget');
    const rollbackRef = result.stderr.match(/restore from (\S+)/)?.[1]?.replace(/\.$/, '');
    expect(rollbackRef).toBeTruthy();
    const blob = await fs.readFile(path.join(tmpDir, rollbackRef));
    expect(blob.equals(Buffer.from(beforeText, 'utf8'))).toBe(true);
    expect(sha256(blob)).toBe(sha256(Buffer.from(beforeText, 'utf8')));
  });

  it('two successive strict edits each consume their own backup baseline', async () => {
    const relativePath = '.claude/ukit/index/route-task.mjs';
    const beforeText = Array.from({ length: 140 }, (_, index) => `const value${index} = ${index};`).join('\n') + '\n';
    await prepareBackedUpSharedRiskFile(relativePath, beforeText);
    const payload = editPayload(relativePath);

    // Edit 1: full rewrite, over budget → blocked, but its audit row still lands.
    const after1 = Array.from({ length: 140 }, (_, index) => `const first${index} = ${index};`).join('\n') + '\n';
    await fs.writeFile(path.join(tmpDir, relativePath), after1, 'utf8');
    expect(runPostJson(relativePath).status).toBe(2);

    // Edit 2: pre-edit-backup snapshots the post-edit-1 content; post-edit must
    // diff against THAT state — distinct beforeHash, distinct audit row.
    runPreEdit(relativePath);
    const after2 = after1.replace('const first0 = 0;', 'const second0 = 0;');
    await fs.writeFile(path.join(tmpDir, relativePath), after2, 'utf8');
    const post2 = runPostJson(relativePath);
    expect(post2.status).toBe(0);
    const parsed2 = JSON.parse(post2.stdout);
    expect(parsed2.status).toBe('ok');
    expect(parsed2.delta.hunkCount).toBe(1);
    expect(parsed2.beforeHash).toBe(sha256(Buffer.from(after1, 'utf8')));

    const rows = await readManifestRows();
    const postRows = rows.filter((row) => row.event === 'post-edit' && row.file === relativePath);
    expect(postRows).toHaveLength(2);
    expect(postRows[0].beforeHash).toBe(sha256(Buffer.from(beforeText, 'utf8')));
    expect(postRows[1].beforeHash).toBe(sha256(Buffer.from(after1, 'utf8')));
  });

  it('a newer manifest date does not resurrect a consumed entry in an older manifest', async () => {
    await installSafePatchRuntime();
    const target = path.join(tmpDir, 'lib', 'big.js');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, makeLines(810, 'line'), 'utf8');
    const backupsRoot = path.join(tmpDir, '.ukit', 'storage', 'backups');

    // Day 1: the pre/post pair from an earlier edit (pre row already consumed).
    const day1 = path.join(backupsRoot, '2020-01-01');
    await fs.mkdir(path.join(day1, 'files'), { recursive: true });
    const day1Blob = path.join(day1, 'files', 'stale-before');
    await fs.writeFile(day1Blob, makeLines(850, 'ancient'), 'utf8');
    await fs.writeFile(
      path.join(day1, 'manifest.jsonl'),
      [
        { file: 'lib/big.js', beforeHash: sha256(await fs.readFile(day1Blob)), rollbackPath: '.ukit/storage/backups/2020-01-01/files/stale-before', timestamp: '2020-01-01T00:00:00.000Z' },
        { event: 'post-edit', file: 'lib/big.js', afterHash: 'x'.repeat(64), timestamp: '2020-01-01T00:00:01.000Z', status: 'ok' },
        '',
      ].map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n'),
      'utf8',
    );

    // Day 2 exists but holds only an unrelated path — the matcher must not fall
    // back across the day boundary to the consumed day-1 row.
    const day2 = path.join(backupsRoot, '2020-01-02');
    await fs.mkdir(day2, { recursive: true });
    await fs.writeFile(
      path.join(day2, 'manifest.jsonl'),
      `${JSON.stringify({ file: 'lib/other.js', rollbackPath: '.ukit/storage/backups/2020-01-02/files/other-before' })}\n`,
      'utf8',
    );

    const result = runPostJson('lib/big.js');
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.status).toBe('skipped');
  });

  it('two strict files edited in one turn keep per-path baselines with no cross-match', async () => {
    const fileA = '.claude/ukit/index/route-task.mjs';
    const fileB = '.claude/ukit/index/route-other.mjs';
    const textA = Array.from({ length: 140 }, (_, index) => `const a${index} = ${index};`).join('\n') + '\n';
    const textB = Array.from({ length: 140 }, (_, index) => `const b${index} = ${index};`).join('\n') + '\n';
    await prepareBackedUpSharedRiskFile(fileA, textA);
    const { payload } = await prepareBackedUpSharedRiskFile(fileB, textB);
    void payload;

    const afterA = textA.replace('const a0 = 0;', 'const a0x = 0;');
    const afterB = textB.replace('const b0 = 0;', 'const b0x = 0;');
    await fs.writeFile(path.join(tmpDir, fileA), afterA, 'utf8');
    await fs.writeFile(path.join(tmpDir, fileB), afterB, 'utf8');

    const postA = JSON.parse(runPostJson(fileA).stdout);
    expect(postA.status).toBe('ok');
    expect(postA.beforeHash).toBe(sha256(Buffer.from(textA, 'utf8')));
    expect(postA.delta.hunkCount).toBe(1);

    const postB = JSON.parse(runPostJson(fileB).stdout);
    expect(postB.status).toBe('ok');
    expect(postB.beforeHash).toBe(sha256(Buffer.from(textB, 'utf8')));
    expect(postB.delta.hunkCount).toBe(1);
  });
});
