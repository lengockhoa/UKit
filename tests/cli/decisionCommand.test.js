import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runDecision } from '../../src/cli/commands/decision.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

let tmpDir;
const lanePath = () => path.join(tmpDir, '.ukit', 'storage', 'gatewayDecision.json');
const run = (args) =>
  execFileAsync('node', [binPath, 'decision', ...args], {
    cwd: tmpDir,
    env: { ...process.env, HOME: tmpDir, USERPROFILE: tmpDir },
  });
const readLane = async () => JSON.parse(await fs.readFile(lanePath(), 'utf8'));

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-decision-cli-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('ukit decision', () => {
  it('--status reports the UNIC default and shared token fallback with no file', async () => {
    const { stdout } = await run(['--status']);
    const status = JSON.parse(stdout);
    expect(status.baseUrl).toBe('https://openai.unicjsc.com');
    expect(status.baseUrlSource).toBe('default');
    expect(status.overrideFile).toBe(lanePath());
  });

  it('--base-url/--key writes a full-key lane file that the resolver reads', async () => {
    const { stdout } = await run([
      '--base-url', 'https://decision.example.test',
      '--key', 'sk-dec-0123456789',
      '--scheme', 'api-key',
    ]);
    const status = JSON.parse(stdout);
    expect(status.baseUrl).toBe('https://decision.example.test');
    expect(status.baseUrlSource).toBe('gatewayDecision-json');
    expect(status.apiKey).not.toContain('sk-dec-0123456789'); // redacted
    expect(status.scheme).toBe('api-key');

    const lane = await readLane();
    expect(lane.UKIT_DECISION_BASE_URL).toBe('https://decision.example.test');
    expect(lane.UKIT_DECISION_API_KEY).toBe('sk-dec-0123456789');
    expect(lane.UKIT_DECISION_SCHEME).toBe('api-key');
    // The file keeps its full scaffolded key set so the user only fills values.
    expect(typeof lane._help).toBe('string');
  });

  it('--key alone keeps the stored baseUrl', async () => {
    await run(['--base-url', 'https://keep.test', '--key', 'first-key-000']);
    await run(['--key', 'second-key-111']);
    const lane = await readLane();
    expect(lane.UKIT_DECISION_BASE_URL).toBe('https://keep.test');
    expect(lane.UKIT_DECISION_API_KEY).toBe('second-key-111');
  });

  it('--clear resets to template defaults with all keys present', async () => {
    await run(['--base-url', 'https://x.test', '--key', 'k-000000']);
    await run(['--clear']);
    const lane = await readLane();
    expect(lane).toMatchObject({ UKIT_DECISION_BASE_URL: '', UKIT_DECISION_API_KEY: '', UKIT_DECISION_SCHEME: 'auth-token' });
    expect(typeof lane._help).toBe('string');
  });

  it('rejects an unknown scheme', async () => {
    await expect(run(['--key', 'k', '--scheme', 'bearer'])).rejects.toMatchObject({ code: 1 });
  });
});

describe('ukit decision — flag values + tmp write (TASK-C91-011)', () => {
  it('--key --status errors instead of storing the flag as the key', async () => {
    // Seed a lane file; a flag-eating parser would overwrite the key with
    // the literal string '--status'.
    await run(['--key', 'real-key-0123']);
    const before = await fs.readFile(lanePath(), 'utf8');

    await expect(run(['--key', '--status'])).rejects.toMatchObject({ code: 1 });
    expect(await fs.readFile(lanePath(), 'utf8')).toBe(before);
  });

  it('--base-url --status errors instead of storing the flag as the URL', async () => {
    await expect(run(['--base-url', '--status'])).rejects.toMatchObject({ code: 1 });
    await expect(fs.stat(lanePath())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('a trailing value-flag with no value errors instead of silently ignoring it', async () => {
    await expect(run(['--key'])).rejects.toMatchObject({ code: 1 });
    await expect(fs.stat(lanePath())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('concurrent writes in the same process never collide on the tmp name', async () => {
    const calls = await Promise.allSettled([
      runDecision({ projectRoot: tmpDir, homeDir: tmpDir, argv: ['--key', 'k1-000000'] }),
      runDecision({ projectRoot: tmpDir, homeDir: tmpDir, argv: ['--key', 'k2-000000'] }),
    ]);
    const failures = calls.filter((c) => c.status === 'rejected');
    expect(failures).toHaveLength(0);
    // Whichever write landed last, the lane file is a well-formed gateway file.
    const lane = await readLane();
    expect(['k1-000000', 'k2-000000']).toContain(lane.UKIT_DECISION_API_KEY);
  });
});
