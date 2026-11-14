import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// TASK-C91-018 (W3-03): reset-auto-permissions ran an unlocked, non-atomic
// read-modify-write on settings.local.json + permission-usage.json. Two
// failure modes:
//  - a corrupt/JSONC settings.local.json parsed as `{}` and the reset wrote the
//    empty object back — wiping the user's ENTIRE allow list;
//  - an unlocked write racing the auto-allow hook's locked writer dropped rules
//    (lost update) or left Claude Code a torn JSON file.
// The fix reuses the hook's lock convention: withAsyncLock on the usage file
// (async-lock.mjs) + tmp+rename writes, fail-closed on corrupt state or a busy
// lock.

const PROJECT_ROOT = path.resolve(process.cwd());
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');
const ASYNC_LOCK_MODULE = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'async-lock.mjs');

let tmpDir;
let settingsPath;
let usagePath;

function runResetSync(args = []) {
  const result = spawnSync(process.execPath, [RESET_SCRIPT, ...args], {
    cwd: tmpDir,
    encoding: 'utf8',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function spawnReset(args = []) {
  const child = spawn(process.execPath, [RESET_SCRIPT, ...args], {
    cwd: tmpDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const done = new Promise((resolve) => {
    child.on('close', (status) => resolve({ status: status ?? 1, stdout, stderr }));
  });
  return { child, done };
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function seedPermissionState({ allow = [], managedRules = {} } = {}) {
  await fs.mkdir(path.dirname(usagePath), { recursive: true });
  await fs.writeFile(
    settingsPath,
    JSON.stringify({ permissions: { allow } }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    usagePath,
    JSON.stringify({ managedRules }, null, 2) + '\n',
    'utf8',
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91-reset-'));
  settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
  usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('reset-auto-permissions fail-closed guards (W3-03)', () => {
  it('case 1 (regression): corrupt settings.local.json aborts the reset — allow list preserved', async () => {
    const corrupt = '{invalid json, // jsonc comment\npermissions: { allow: [...] }\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, corrupt, 'utf8');
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      usagePath,
      JSON.stringify({ managedRules: { 'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' } } }) + '\n',
      'utf8',
    );

    const result = runResetSync();
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/settings\.local\.json/);

    // The corrupt file must be byte-identical — never rebuilt as `{}`.
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(corrupt);
    // Usage managedRules untouched too (no partial reset side-effects).
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();
  });

  it('corrupt permission-usage.json aborts instead of guessing managed rules', async () => {
    await seedPermissionState({ allow: ['Bash(yarn:*)', 'Bash(keep:*)'] });
    await fs.writeFile(usagePath, '{not json', 'utf8');

    const result = runResetSync();
    expect(result.status).not.toBe(0);
    expect(await fs.readFile(usagePath, 'utf8')).toBe('{not json');
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(yarn:*)', 'Bash(keep:*)']);
  });

  it('case 2 (concurrent): reset takes the usage-file lock — a held lock makes it wait, not write unlocked', async () => {
    await seedPermissionState({
      allow: ['Bash(yarn:*)', 'Bash(keep:*)'],
      managedRules: { 'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' } },
    });
    const { withAsyncLock } = await import(pathToFileURL(ASYNC_LOCK_MODULE).href);

    // Hold the hook's lock the whole time the reset runs. An unlocked reset
    // completes instantly; a locked one outlives its acquisition budget and
    // fails closed without touching either file.
    let result;
    await withAsyncLock(usagePath, {}, async () => {
      const { done } = spawnReset();
      result = await done;
    });

    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toMatch(/lock|busy/i);
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(yarn:*)', 'Bash(keep:*)']);
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();
  });

  it('case 2b (concurrent): reset serializes with a locked writer — no torn allow list', async () => {
    await seedPermissionState({
      allow: ['Bash(yarn:*)', 'Bash(keep:*)'],
      managedRules: { 'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' } },
    });
    const { withAsyncLock } = await import(pathToFileURL(ASYNC_LOCK_MODULE).href);

    // Locked writer (auto-allow semantics): add a managed rule while the reset
    // is spawned and contending. While the lock is still held, a reset that
    // wrote unlocked would already have rewritten settings — a locked reset
    // must still be waiting, so settings stay untouched mid-hold.
    let done;
    await withAsyncLock(usagePath, {}, async () => {
      const settings = await readJson(settingsPath);
      settings.permissions.allow.push('Bash(race:*)');
      await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2) + '\n', 'utf8');
      const usage = await readJson(usagePath);
      usage.managedRules['Bash(race:*)'] = { lastSeen: '2024-01-01T00:00:01Z' };
      await fs.writeFile(usagePath, JSON.stringify(usage, null, 2) + '\n', 'utf8');

      ({ done } = spawnReset());
      // Long enough for an unlocked reset to have spawned and written.
      await sleep(400);
      const midSettings = await readJson(settingsPath);
      expect(midSettings.permissions.allow).toContain('Bash(race:*)');
    });
    const result = await done;

    // After release the serialized reset ran: every managed rule (including
    // the one written mid-race) is gone, user rules intact, usage cleared.
    expect(result.status).toBe(0);
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);
    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});
    // No lock or temp debris left behind.
    const ukitEntries = await fs.readdir(path.dirname(usagePath));
    expect(ukitEntries.filter((name) => name.endsWith('.lock') || name.includes('.tmp-'))).toEqual([]);
  });
});


describe('reset-auto-permissions unchanged flows', () => {
  it('case 6 (happy): removes managed rules, keeps user rules, clears usage metadata', async () => {
    await seedPermissionState({
      allow: ['Bash(yarn:*)', 'Bash(custom:*)', 'Bash(keep:*)'],
      managedRules: {
        'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' },
        'Bash(custom:*)': { lastSeen: '2024-01-01T00:00:00Z' },
      },
    });

    const result = runResetSync();
    expect(result.status).toBe(0);
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);
    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});
    expect(usage.lastResetAt).toBeTruthy();
    const auditRaw = await fs.readFile(
      path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'),
      'utf8',
    );
    expect(auditRaw).toContain('"event":"manual_reset"');
  });

  it('--dry-run reports but writes nothing', async () => {
    await seedPermissionState({
      allow: ['Bash(yarn:*)'],
      managedRules: { 'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' } },
    });

    const result = runResetSync(['--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Would remove');
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(yarn:*)']);
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();
  });

  it('missing settings.local.json still resets managed rules', async () => {
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      usagePath,
      JSON.stringify({ managedRules: { 'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' } } }) + '\n',
      'utf8',
    );

    const result = runResetSync();
    expect(result.status).toBe(0);
    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});
  });
});

describe('reset-auto-permissions strict argument parsing', () => {
  const auditPath = () => path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log');
  const seed = () => seedPermissionState({
    allow: ['Bash(yarn:*)', 'Bash(keep:*)'],
    managedRules: { 'Bash(yarn:*)': { added: true } },
  });
  const snapshot = async () => ({
    settings: await fs.readFile(settingsPath),
    usage: await fs.readFile(usagePath),
    audit: await fs.readFile(auditPath()).catch(() => null),
  });

  it.each([['--help'], ['-h'], ['--help', '--sanitize']])('%s prints usage, exits 0, touches nothing', async (...args) => {
    await seed();
    const before = await snapshot();
    const result = runResetSync(args);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Usage:');
    for (const flag of ['--dry-run', '--sanitize', '--quiet', '--help']) expect(result.stdout).toContain(flag);
    expect(await snapshot()).toEqual(before);
  });

  it.each([['--bogus'], ['--dry-runn'], ['--dry-run', '--sanitise'], ['stray']])('unknown argument %s errors non-zero, touches nothing', async (...args) => {
    await seed();
    const before = await snapshot();
    const result = runResetSync(args);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Unrecognised argument');
    expect(result.stderr).toContain('Usage:');
    expect(await snapshot()).toEqual(before);
  });

  it('--dry-run and --quiet still work and --dry-run writes nothing', async () => {
    await seed();
    const before = await snapshot();
    const result = runResetSync(['--dry-run', '--quiet']);
    expect(result.status).toBe(0);
    expect(await snapshot()).toEqual(before);
  });
});
