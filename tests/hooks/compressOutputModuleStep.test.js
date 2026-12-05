// v4 M6 consolidated JS path: compress-output.mjs runs in-proc inside hook-chain-runner and must
// produce byte-identical hook output to the legacy compress-output.sh wrapper (6 cases, unit).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-compress-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:12`], { input, env, encoding: 'utf8' });
const mk = (cmd, stdout, extra = {}) => JSON.stringify({ session_id: 's', tool_name: 'Bash', tool_input: { command: cmd }, tool_response: { stdout, stderr: '' }, ...extra });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
const norm = (t) => t.replace(/[0-9a-f]{12,}/g, 'H').replace(/\d{10,}/g, 'T');

describe('compress-output in-proc module step', () => {
  it.each([
    ['small output passes through', mk('ls', 'a\n')],
    ['failing test run is replaced with a recoverable summary', mk('npx vitest run', many(3000, (i) => (i % 50 ? `ok ${i}` : `FAIL t${i}`)))],
    ['verbatim content read passes through', mk('cat big.txt', many(3000, (i) => `line ${i}`))],
    ['omp harness gets plain text', mk('yarn test', many(3000, (i) => `pass ${i}`), { ukit_harness: 'omp' })],
  ])('%s — identical to the .sh wrapper', (_name, input) => {
    const sh = run('compress-output.sh', input);
    const mjs = run('compress-output.mjs', input);
    expect(mjs.status).toBe(sh.status);
    expect(norm(mjs.stdout)).toBe(norm(sh.stdout));
  });

  it('runtime messages go into the returned stdout, never fd 1 of the runner', async () => {
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/compress-output.mjs'));
    const mod = await import(path.join(PROJ, '.claude/ukit/runtime/output-compression.mjs'));
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    try {
      const out = await runHook({ payload: JSON.parse(mk('ls', 'x\n')), projectRoot: PROJ, env: {} });
      expect(out).toEqual({ code: 0, stdout: '', stderr: '' });
      mod.setCompressionMessageEmitter((l) => writes.push(`sink:${l}`));
      mod.noteSweepFailure(new Error('EACCES'));
      mod.setCompressionMessageEmitter(null);
    } finally { fs.writeSync = orig; }
    expect(writes.every((w) => String(w).startsWith('sink:'))).toBe(true);
  });

  it('a deadline-late return announces itself and the abandoned compression never reaches fd 1', async () => {
    const LATE_PROJ = path.join(TMP, 'late');
    fs.mkdirSync(path.join(LATE_PROJ, '.claude/hooks'), { recursive: true });
    fs.mkdirSync(path.join(LATE_PROJ, '.claude/ukit/runtime'), { recursive: true });
    fs.copyFileSync(path.join(PROJ, '.claude/hooks/compress-output.mjs'), path.join(LATE_PROJ, '.claude/hooks/compress-output.mjs'));
    fs.writeFileSync(path.join(LATE_PROJ, '.claude/ukit/runtime/output-compression.mjs'), [
      "import fs from 'node:fs';",
      'let sink = null;',
      'export function setCompressionMessageEmitter(fn) { sink = typeof fn === "function" ? fn : null; }',
      'export function compressHookPayload() { return new Promise((r) => setTimeout(() => {',
      '  if (sink) sink("late-msg\\n"); else fs.writeSync(1, "LEAK\\n"); r(""); }, 60)); }',
    ].join('\n'));
    const { runHook } = await import(path.join(LATE_PROJ, '.claude/hooks/compress-output.mjs'));
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) { writes.push(rest[0]); return 0; } return orig(fd, ...rest); };
    try {
      const out = await runHook({ payload: JSON.parse(mk('ls', 'x\n')), projectRoot: LATE_PROJ, env: {}, deadlineMs: 10 });
      expect(out.code).toBe(0);
      expect(out.stdout).toMatch(/exceeded its 10ms deadline/);
      await new Promise((r) => setTimeout(r, 120));
    } finally { fs.writeSync = orig; }
    expect(writes).toEqual([]);
  });
});
