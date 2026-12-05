// v4 M6 consolidated JS path: context-hardcap-gate.mjs runs in-proc inside hook-chain-runner and must
// produce the same status+stdout as the context-hardcap-gate.sh wrapper (fail-closed gate; 9 cases, unit).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hardcap-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
fs.mkdirSync(path.join(PROJ, '.ukit/storage/cache'), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const PRESSURE = path.join(PROJ, '.ukit/storage/cache/compact-pressure.json');
const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:8`], { input, env, encoding: 'utf8' });
const mk = (tool, extra = {}) => JSON.stringify({ session_id: 's', tool_name: tool, tool_input: { command: 'ls', ...extra } });
const setTokens = (n) => fs.writeFileSync(PRESSURE, JSON.stringify({ estimatedTotalTokens: n }));
const STEPS = ['context-hardcap-gate.sh', 'context-hardcap-gate.mjs'];
const both = (tokens, input) => STEPS.map((s) => { setTokens(tokens); fs.rmSync(path.join(PROJ, '.ukit/storage/cache/hardcap-grace.s.json'), { force: true }); return run(s, input); });

describe('context-hardcap-gate in-proc module step', () => {
  it.each([
    ['below threshold allows', 1000, mk('Bash'), 0],
    ['orange advisory', 160_000, mk('Bash'), 0],
    ['over the hard cap denies Bash', 300_000, mk('Bash'), 2],
    ['over the hard cap denies Edit outside persist paths', 300_000, mk('Edit', { file_path: 'src/a.js' }), 2],
    ['persist-to-disk write is exempt at the cap', 300_000, mk('Write', { file_path: 'docs/STATUS.md' }), 0],
    ['ungated tool passes at the cap', 300_000, mk('Read', { file_path: 'x' }), 0],
    ['malformed payload passes', 300_000, '{not json', 0],
  ])('%s — identical to the .sh wrapper', (_n, tokens, input, status) => {
    const [sh, mjs] = both(tokens, input);
    expect(mjs.status).toBe(sh.status);
    expect(mjs.stdout).toBe(sh.stdout);
    expect(sh.status).toBe(status);
  });

  it('runHook never writes fd 1 and returns the deny', async () => {
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/context-hardcap-gate.mjs'));
    setTokens(300_000);
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    let out;
    try { out = await runHook({ payload: JSON.parse(mk('Bash')), projectRoot: PROJ, env: {} }); } finally { fs.writeSync = orig; }
    expect(out.code).toBe(2);
    expect(writes).toEqual([]);
  });

  it('missing core module: mjs outcome equals the .sh outcome (announced, never silent) via the runner', () => {
    const core = path.join(PROJ, '.claude/ukit/runtime/context-hardcap-core.mjs');
    const saved = fs.readFileSync(core);
    fs.rmSync(core);
    try {
      const [sh, mjs] = both(300_000, mk('Bash'));
      expect(mjs.status).toBe(sh.status);
      expect(mjs.stdout).toBe(sh.stdout);
      expect(mjs.stdout).toMatch(/hard-cap gate: evaluation crashed/);
    } finally { fs.writeFileSync(core, saved); }
  });
});
