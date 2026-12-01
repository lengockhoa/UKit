import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildReaArgs, checkOperation, checkTargetArg } from '../../src/core/techIntel/policy.js';
import { allowRoot, authorizeTarget, isAgentEnv } from '../../src/core/techIntel/authorize.js';
import { makeApp, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

describe('policy allowlist', () => {
  it.each(['js-app', 'artifact', 'compare'])('allows %s', (op) => expect(checkOperation(op).ok).toBe(true));
  it.each(['runtime', 'frida', 'adb', 'setup', 'mcp', 'constructor', '__proto__', ''])('denies %j', (op) => expect(checkOperation(op).code).toBe('denied:operation'));
  it('refuses deep depth', () => expect(checkOperation('js-app', 'deep').code).toBe('denied:unsupported-depth'));
  it.each(['-rf', '--format', '', 'a\0b'])('rejects arg %j', (a) => expect(checkTargetArg(a).ok).toBe(false));
  it('builds js-app argv with heap and timeout', () => {
    const r = buildReaArgs('js-app', '/x/app', { maxHeapMb: 512, timeoutMs: 60000 });
    expect(r.args).toEqual(['analyze-javascript-application', '/x/app', '--format', 'json', '--max-heap-mb', '512', '--analysis-timeout-ms', '55000']);
  });
  it('builds artifact argv without js-app flags', () => {
    expect(buildReaArgs('artifact', '/x/f.bin').args).toEqual(['inspect-artifact', '/x/f.bin', '--format', 'json']);
  });
  it('compare never builds a single argv', () => expect(buildReaArgs('compare', '/x').ok).toBe(false));
});

describe('authorize', () => {
  it('allows inside project, denies outside', async () => {
    const proj = await mk(); const other = await mk(); const home = await mk();
    await makeApp(path.join(proj, 'dist')); await makeApp(path.join(other, 'app'));
    expect((await authorizeTarget({ projectRoot: proj, target: 'dist', homeDir: home })).ok).toBe(true);
    expect((await authorizeTarget({ projectRoot: proj, target: path.join(other, 'app'), homeDir: home })).code).toBe('denied:outside-allowed-roots');
  });
  it('denies a symlink that leaves the project', async () => {
    const proj = await mk(); const other = await mk(); const home = await mk();
    await makeApp(path.join(other, 'app'));
    await fs.symlink(path.join(other, 'app'), path.join(proj, 'link'));
    expect((await authorizeTarget({ projectRoot: proj, target: 'link', homeDir: home })).code).toBe('denied:outside-allowed-roots');
  });
  it('user-level allowedRoots widens, project config cannot', async () => {
    const proj = await mk(); const other = await mk(); const home = await mk();
    await makeApp(path.join(other, 'app'));
    await fs.mkdir(path.join(proj, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(proj, '.ukit', 'storage', 'config.json'), JSON.stringify({ techIntel: { allowedRoots: [other] } }));
    expect((await authorizeTarget({ projectRoot: proj, target: path.join(other, 'app'), homeDir: home })).ok).toBe(false);
    await fs.mkdir(path.join(home, '.ukit'), { recursive: true });
    await fs.writeFile(path.join(home, '.ukit', 'config.json'), JSON.stringify({ techIntel: { allowedRoots: [other] } }));
    expect((await authorizeTarget({ projectRoot: proj, target: path.join(other, 'app'), homeDir: home })).ok).toBe(true);
  });
  it('rejects option-like and missing targets', async () => {
    const proj = await mk();
    expect((await authorizeTarget({ projectRoot: proj, target: '--x' })).code).toBe('denied:bad-argument');
    expect((await authorizeTarget({ projectRoot: proj, target: 'nope' })).code).toBe('denied:not-found');
  });
  it('allow is refused under agent env and non-TTY', async () => {
    const home = await mk(); const d = await mk();
    expect(isAgentEnv({ CLAUDECODE: '1' })).toBe(true);
    expect(isAgentEnv({ CODEX_HOME: 'x' })).toBe(true);
    expect(isAgentEnv({ PATH: 'x' })).toBe(false);
    expect((await allowRoot(d, { homeDir: home, env: { CLAUDECODE: '1' }, isTTY: true })).code).toBe('denied:agent-env');
    expect((await allowRoot(d, { homeDir: home, env: {}, isTTY: false })).code).toBe('denied:not-tty');
  });
  it('allow persists a root for a human TTY and refuses home', async () => {
    const home = await mk(); const d = await mk();
    expect((await allowRoot(d, { homeDir: home, env: {}, isTTY: true })).ok).toBe(true);
    const doc = JSON.parse(await fs.readFile(path.join(home, '.ukit', 'config.json'), 'utf8'));
    expect(doc.techIntel.allowedRoots).toContain(d);
    expect((await allowRoot(home, { homeDir: home, env: {}, isTTY: true })).code).toBe('denied:too-broad');
  });
});
