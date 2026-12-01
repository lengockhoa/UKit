import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { makeApp, makeFakeProvider, tmp } from './helpers.js';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'ukit');
const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

function ukit(cwd, home, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_NO_UPDATE_CHECK: '1' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const json = (s) => JSON.parse(s.slice(s.indexOf('{')));

describe('ukit rea CLI', () => {
  it('status with no provider: warn, exit 0, cause + fix', async () => {
    const r = ukit(await mk(), await mk(), ['rea', 'status', '--json']);
    expect(r.code).toBe(0); const j = json(r.out);
    expect(j.status).toBe('warn'); expect(JSON.stringify(j)).toContain('provider-missing');
  });
  it('analyze without provider: skipped, exit 0, never downloads', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'));
    const r = ukit(proj, home, ['rea', 'analyze', 'dist', '--json', '--force-static']);
    expect(r.code).toBe(0); const j = json(r.out);
    expect(j.status).toBe('skipped'); expect(j.code).toBe('provider-missing'); expect(j.fix).toBeTruthy();
    await expect(fs.access(path.join(home, '.ukit', 'providers', 'rea', 'active.json'))).rejects.toThrow();
  });
  it('--strict turns a skip into exit 3', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'));
    expect(ukit(proj, home, ['rea', 'analyze', 'dist', '--json', '--force-static', '--strict']).code).toBe(3);
  });
  it('analyze with a fake provider completes and prints evidence', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'));
    const { cannedScript } = await import('./helpers.js'); await makeFakeProvider(home, cannedScript());
    const r = ukit(proj, home, ['rea', 'analyze', 'dist', '--json', '--force-static']);
    expect(r.code).toBe(0); expect(json(r.out).status).toBe('completed');
  });
  it('analyze outside the project is denied, exit 0', async () => {
    const r = ukit(await mk(), await mk(), ['rea', 'analyze', '/etc', '--json']);
    expect(r.code).toBe(0); expect(json(r.out).code).toBe('denied:outside-allowed-roots');
  });
  it('disable then analyze reports disabled', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'));
    ukit(proj, home, ['rea', 'disable']);
    expect(json(ukit(proj, home, ['rea', 'analyze', 'dist', '--json']).out).code).toBe('disabled');
  });
  it('unknown subcommand does not crash with a stack trace', async () => {
    const r = ukit(await mk(), await mk(), ['rea', 'bogus']);
    expect(r.err).not.toMatch(/\n\s+at /);
  });
  it('allow refuses without a TTY / under agent env', async () => {
    const proj = await mk(), home = await mk();
    const r = ukit(proj, home, ['rea', 'allow', proj]);
    expect(r.code).not.toBe(0);
  });
});

describe('node floor', () => {
  it('warn-skips under unsupported Node (no auto-upgrade)', async () => {
    const { resolveRea } = await import('../../src/core/techIntel/provider.js');
    const r = await resolveRea({ homeDir: await mk(), nodeVersion: '20.18.3' });
    expect(r.ok).toBe(false); expect(r.code).toBe('node-unsupported');
  });
});
