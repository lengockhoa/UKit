import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { makeApp, tmp } from './helpers.js';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'ukit');
const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

function ukit(cwd, home, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_NO_UPDATE_CHECK: '1' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const json = (s) => JSON.parse(s.slice(s.indexOf('{')));
const APP = { 'index.js': "ipcMain.handle('app:open', () => 1);\n", 'package.json': '{"name":"x","main":"index.js"}' };

describe('ukit intel CLI', () => {
  it('status is ok with no setup, zero install', async () => {
    const r = ukit(await mk(), await mk(), ['intel', 'status', '--json']);
    expect(r.code).toBe(0); const j = json(r.out);
    expect(j.status).toBe('ok'); expect(j.provider).toBe('lean'); expect(j.tools).toBeTypeOf('object');
  });
  it('recon completes and prints bannered evidence', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'), APP);
    const r = ukit(proj, home, ['intel', 'recon', 'dist', '--force-static', '--find', 'app:open']);
    expect(r.code).toBe(0); expect(r.out).toContain('UNTRUSTED'); expect(r.out).toContain('app:open');
  });
  it('recon --json returns completed with evidence id', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'), APP);
    const j = json(ukit(proj, home, ['intel', 'recon', 'dist', '--json', '--force-static']).out);
    expect(j.status).toBe('completed'); expect(j.evidenceId).toMatch(/^ev_/);
  });
  it('decide returns source-first for plain source and recon for bundles', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'lib'), APP); await makeApp(path.join(proj, 'dist'), APP);
    expect(json(ukit(proj, home, ['intel', 'decide', 'lib', '--gap', 'g', '--json']).out).action).toBe('source-first');
    expect(json(ukit(proj, home, ['intel', 'decide', 'dist', '--gap', 'g', '--json']).out).action).toBe('recon');
  });
  it('compare + evidence + brief round trip', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'a'), APP); await makeApp(path.join(proj, 'b'), { ...APP, 'extra.js': 'x' });
    const j = json(ukit(proj, home, ['intel', 'compare', 'a', 'b', '--json', '--force-static']).out);
    expect(j.status).toBe('completed');
    expect(ukit(proj, home, ['intel', 'evidence', j.evidenceId]).out).toContain('diff added');
    expect((await fs.readFile(ukit(proj, home, ['intel', 'brief', j.evidenceId]).out.trim(), 'utf8'))).toContain('UNTRUSTED');
  });
  it('--strict turns a skip into exit 3', async () => {
    expect(ukit(await mk(), await mk(), ['intel', 'recon', '/etc', '--json', '--strict']).code).toBe(3);
  });
  it('outside project is denied, exit 0', async () => {
    const r = ukit(await mk(), await mk(), ['intel', 'recon', '/etc', '--json']);
    expect(r.code).toBe(0); expect(json(r.out).code).toBe('denied:outside-allowed-roots');
  });
  it('disable then recon reports disabled; enable restores', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'), APP);
    ukit(proj, home, ['intel', 'disable']);
    expect(json(ukit(proj, home, ['intel', 'recon', 'dist', '--json']).out).code).toBe('disabled');
    ukit(proj, home, ['intel', 'enable']);
    expect(json(ukit(proj, home, ['intel', 'recon', 'dist', '--json', '--force-static']).out).status).toBe('completed');
  });
  it('unknown subcommand does not crash with a stack trace; rea is gone', async () => {
    expect(ukit(await mk(), await mk(), ['intel', 'bogus']).err).not.toMatch(/\n\s+at /);
    expect(ukit(await mk(), await mk(), ['rea', 'status']).out).not.toContain('lean');
  });
  it('allow refuses without a TTY / under agent env', async () => {
    const proj = await mk(); expect(ukit(proj, await mk(), ['intel', 'allow', proj]).code).not.toBe(0);
  });
  it('cache status reports entries', async () => {
    const proj = await mk(), home = await mk(); await makeApp(path.join(proj, 'dist'), APP);
    ukit(proj, home, ['intel', 'recon', 'dist', '--force-static']);
    expect(json(ukit(proj, home, ['intel', 'cache']).out).entries).toBe(1);
  });
});
