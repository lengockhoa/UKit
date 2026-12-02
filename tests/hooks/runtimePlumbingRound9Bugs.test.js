import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(repoRoot, 'template_project/.claude/ukit/runtime');
const load = (f) => import(pathToFileURL(path.join(RT, f)).href);
const tmpDirs = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-')); tmpDirs.push(d); return d; };
afterEach(() => { while (tmpDirs.length) fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); });

describe('hook-input readHookInput: truncation never splits a code point', () => {
  const cut = async (str, maxBytes) => {
    const { readHookInput } = await load('hook-input.mjs');
    return readHookInput({ maxBytes, stdin: Readable.from([Buffer.from(str)]) });
  };
  it('3-byte char cut after 2 bytes: no U+FFFD', async () => {
    const r = await cut('ab€cd', 4);
    expect(r.truncated).toBe(true);
    expect(r.text).toBe('ab');
  });
  it('4-byte emoji cut after 3 bytes: no U+FFFD', async () => {
    const r = await cut('x\u{1F600}y', 4);
    expect(r.text).toBe('x');
  });
  it('re-encoded text never exceeds maxBytes', async () => {
    const r = await cut('€'.repeat(10), 7);
    expect(Buffer.byteLength(r.text)).toBeLessThanOrEqual(7);
    expect(r.text).not.toContain('�');
  });
  it('a cut on a code point boundary keeps everything', async () => {
    const r = await cut('ab€', 5);
    expect(r.text).toBe('ab€');
  });
});

describe('hook-process runHookProcess: overflow capture is valid UTF-8', () => {
  const run = async (script, maxBuffer) => {
    const { runHookProcess } = await load('hook-process.mjs');
    return runHookProcess({ command: process.execPath, args: ['-e', script], input: '', deadlineMs: 5000, maxBuffer });
  };
  it('stdout cut inside a 3-byte char has no replacement char', async () => {
    const r = await run('process.stdout.write("ab\\u20accd")', 4);
    expect(r.failureKind).toBe('overflow');
    expect(r.stdout).toBe('ab');
  });
  it('stderr cut inside a 4-byte char has no replacement char', async () => {
    const r = await run('process.stderr.write("x\\u{1F600}y")', 4);
    expect(r.failureKind).toBe('overflow');
    expect(r.stderr).toBe('x');
  });
  it('a non-overflowing multibyte capture is untouched', async () => {
    const r = await run('process.stdout.write("\\u20ac")', 64);
    expect(r.stdout).toBe('€');
  });
});

describe('hook-chain-runner: bad timing env values fall back to defaults', () => {
  function runChain(env, delayMs) {
    const root = mk();
    const hooks = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    const gate = path.join(hooks, 'block-dangerous.sh');
    fs.writeFileSync(gate, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [path.join(RT, 'hook-chain-runner.mjs'), '--emit-verdict', '-', gate], {
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_PROJECT_ROOT: root, ...env },
      });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', (code) => resolve({ code, out }));
      setTimeout(() => {
        child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }));
      }, delayMs);
    });
  }
  it('non-numeric UKIT_HOOK_STDIN_STAGE_MS does not cut stdin staging to zero', async () => {
    const r = await runChain({ UKIT_HOOK_STDIN_STAGE_MS: 'abc' }, 400);
    expect(r.out).not.toContain('could not fully read');
    expect(r.out).not.toContain('"permissionDecision":"deny"');
  }, 20000);
  it('negative UKIT_HOOK_STDIN_STAGE_MS does not cut stdin staging to zero', async () => {
    const r = await runChain({ UKIT_HOOK_STDIN_STAGE_MS: '-5' }, 400);
    expect(r.out).not.toContain('could not fully read');
  }, 20000);
  it('source: FLUSH_EXIT_MS uses the positive-only parser', () => {
    const src = fs.readFileSync(path.join(RT, 'hook-chain-runner.mjs'), 'utf8');
    expect(src).toMatch(/FLUSH_EXIT_MS = positiveEnvMs\(/);
  });
});

describe('context-budget-policy buildDecompositionPlan: no file is dropped past the subtask cap', () => {
  it('files in groups beyond the 4th are folded into a subtask, not discarded', async () => {
    const { buildDecompositionPlan } = await load('context-budget-policy.mjs');
    const files = ['a/b/x.js', 'c/d/x.js', 'e/f/x.js', 'g/h/x.js', 'i/j/x.js', 'k/l/x.js'];
    const plan = buildDecompositionPlan({
      contextTokens: 300000,
      primaryTargets: files,
      fileTokens: Object.fromEntries(files.map((f) => [f, 10000])),
    });
    expect(plan.decompose).toBe(true);
    const covered = plan.tasks.flatMap((t) => t.files);
    for (const f of files) expect(covered).toContain(f);
  });
  it('four or fewer groups are unchanged', async () => {
    const { buildDecompositionPlan } = await load('context-budget-policy.mjs');
    const files = ['a/b/x.js', 'c/d/x.js'];
    const plan = buildDecompositionPlan({ contextTokens: 300000, primaryTargets: files, fileTokens: { 'a/b/x.js': 90000, 'c/d/x.js': 90000 } });
    if (plan.decompose) expect(plan.tasks.filter((t) => t.files.length).length).toBe(2);
  });
});
