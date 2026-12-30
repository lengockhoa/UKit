// gatewayDecision.json holds UKIT_DECISION_API_KEY. The user-layer seed used to copy it with the
// default 0644 mode and every later writer kept that mode, so the key ended up readable by every
// local account. Writers keep it owner-only; the install/update fill tightens an older loose file.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ensureGatewayDecisionFile, runDecision } from '../../src/cli/commands/decision.js';

let home;
const file = () => path.join(home, '.ukit', 'storage', 'gatewayDecision.json');
const mode = async () => (await fs.stat(file())).mode & 0o777;
const KEY = ['synthetic', 'gateway', 'key'].join('-');
const quiet = async (fn) => { const l = console.log; const e = console.error; console.log = () => {}; console.error = () => {}; try { return await fn(); } finally { console.log = l; console.error = e; } };
const seedLoose = async (content) => {
  await fs.mkdir(path.dirname(file()), { recursive: true });
  await fs.writeFile(file(), content);
  await fs.chmod(file(), 0o644);
};

beforeEach(async () => { home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gwmode-')); process.exitCode = 0; });
afterEach(async () => { process.exitCode = 0; await fs.rm(home, { recursive: true, force: true }); });

describe.skipIf(process.platform === 'win32')('gatewayDecision.json file mode', () => {
  it('the install fill tightens a complete 0644 file without changing its bytes', async () => {
    await ensureGatewayDecisionFile({ homeDir: home });
    const body = await fs.readFile(file(), 'utf8');
    await fs.chmod(file(), 0o644);
    const r = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r.changed).toBe(false);
    expect(await mode()).toBe(0o600);
    expect(await fs.readFile(file(), 'utf8')).toBe(body);
  });

  it('the install fill that adds keys to a 0644 seed writes it 0600', async () => {
    await seedLoose(JSON.stringify({ UKIT_DECISION_API_KEY: '' }));
    const r = await ensureGatewayDecisionFile({ homeDir: home });
    expect(r.changed).toBe(true);
    expect(await mode()).toBe(0o600);
  });

  it('ukit decision --key on a 0644 file stores the key owner-only', async () => {
    await seedLoose(JSON.stringify({ UKIT_DECISION_API_KEY: '' }));
    await quiet(() => runDecision({ projectRoot: home, argv: ['--key', KEY], homeDir: home }));
    expect(JSON.parse(await fs.readFile(file(), 'utf8')).UKIT_DECISION_API_KEY).toBe(KEY);
    expect(await mode()).toBe(0o600);
  });

  it('a linked file is tightened at its target and stays a link', async () => {
    const real = path.join(home, 'dotfiles-gateway.json');
    await fs.writeFile(real, JSON.stringify({ UKIT_DECISION_API_KEY: KEY }));
    await fs.chmod(real, 0o644);
    await fs.mkdir(path.dirname(file()), { recursive: true });
    await fs.symlink(real, file());
    await ensureGatewayDecisionFile({ homeDir: home });
    await ensureGatewayDecisionFile({ homeDir: home });
    expect((await fs.lstat(file())).isSymbolicLink()).toBe(true);
    expect((await fs.stat(real)).mode & 0o777).toBe(0o600);
  });
});
