// v4 M6 consolidated JS path: auto-allow-bash.mjs runs in-proc inside hook-chain-runner and must produce the same
// status + stdout + resulting settings/usage bytes as the auto-allow-bash.sh wrapper (advisory, locked write; 9 cases).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-autoallow-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const SETTINGS = path.join(PROJ, '.claude/settings.local.json');
const USAGE = path.join(PROJ, '.claude/ukit/permission-usage.json');
const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:15`], { input, env, encoding: 'utf8' });
const mk = (cmd, tool = 'Bash') => JSON.stringify({ session_id: 's', tool_name: tool, tool_input: { command: cmd } });
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
// Usage `lastSeen` is a wall-clock second; normalise timestamps so a second boundary cannot flake the byte compare.
const norm = (s) => (s === null ? s : s.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/g, 'TS'));
const STEPS = ['auto-allow-bash.sh', 'auto-allow-bash.mjs'];
const reset = (seed) => {
  for (const p of [SETTINGS, USAGE, `${USAGE}.lock`, path.join(PROJ, '.claude/ukit/permission-audit.log'), path.join(PROJ, '.claude/ukit/permission-usage.json.dropped')]) fs.rmSync(p, { recursive: true, force: true });
  if (seed) seed();
};
const both = (input, seed) => STEPS.map((s) => {
  reset(seed);
  const r = run(s, input);
  return { status: r.status, stdout: r.stdout, settings: norm(read(SETTINGS)), usage: norm(read(USAGE)) };
});
const seedAllowed = () => {
  fs.mkdirSync(path.dirname(USAGE), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify({ permissions: { allow: ['Bash(yarn:*)'] }, other: 1 }, null, 2) + '\n');
};

describe('auto-allow-bash in-proc module step', () => {
  it.each([
    ['auto-allowed command is minted and written', mk('yarn test'), undefined, true],
    ['already-allowed command is not rewritten', mk('yarn test'), seedAllowed, true],
    ['dangerous command writes nothing', mk('rm -rf /tmp/x'), undefined, false],
    ['denylisted wrapper writes nothing', mk('timeout 5 ls'), undefined, false],
    ['malformed payload writes nothing', '{not json', undefined, false],
    ['non-Bash tool without command writes nothing', JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'x' } }), undefined, false],
  ])('%s — identical to the .sh wrapper', (_n, input, seed, settingsExists) => {
    const [sh, mjs] = both(input, seed);
    expect(mjs).toEqual(sh);
    if (!_n.startsWith('malformed')) expect(sh.status).toBe(0); // the runner itself rejects an unparseable payload (same for both)
    if (!_n.startsWith('malformed')) expect(sh.stdout).toBe('');
    expect(sh.settings !== null).toBe(settingsExists);
  });

  it('existing lock held by a live process: both skip the write fail-closed, identically', () => {
    const seed = () => {
      fs.mkdirSync(`${USAGE}.lock`, { recursive: true });
      fs.writeFileSync(path.join(`${USAGE}.lock`, 'owner'), `${JSON.stringify({ pid: process.pid, token: 't', ts: Date.now() })}\n`);
    };
    const [sh, mjs] = both(mk('yarn test'), seed);
    expect(mjs).toEqual(sh);
    expect(sh.settings).toBeNull();
    // neither writer removed the foreign lock
    expect(fs.existsSync(`${USAGE}.lock/owner`)).toBe(true);
  }, 30000);

  it('runHook never writes fd 1, writes under the shared lock, and leaves no lock behind', async () => {
    reset();
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/auto-allow-bash.mjs'));
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    let out;
    try { out = await runHook({ payload: JSON.parse(mk('yarn test')), projectRoot: PROJ, env: { CLAUDE_PROJECT_DIR: PROJ } }); } finally { fs.writeSync = orig; }
    expect(out).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(writes).toEqual([]);
    expect(JSON.parse(read(SETTINGS)).permissions.allow).toContain('Bash(yarn:*)');
    expect(fs.existsSync(`${USAGE}.lock`)).toBe(false);
  });

  it('missing core module: mjs outcome equals the .sh outcome with a missing runtime (silent, nothing written)', () => {
    const core = path.join(PROJ, '.claude/ukit/runtime/auto-allow-bash-core.mjs');
    const saved = fs.readFileSync(core);
    fs.rmSync(core);
    try {
      const [sh, mjs] = both(mk('yarn test'));
      expect(mjs).toEqual(sh);
      expect(sh.stdout).toBe('');
      expect(sh.settings).toBeNull();
    } finally { fs.writeFileSync(core, saved); }
  });
});
