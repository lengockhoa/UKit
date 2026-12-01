import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { REA_ENTRY, REA_VERSION, activePath, checkNode, missingEvidenceKeys, nodeSupported, providersRoot, readProfile, resolveRea, selfTestRea, setupRea, SELFTEST_FIXTURE } from '../../src/core/techIntel/provider.js';
import { CANNED, cannedScript, makeFakeProvider, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

describe('node engine range', () => {
  it.each([['22.22.1', true], ['22.19.0', true], ['22.18.9', false], ['20.18.3', false], ['24.11.0', true], ['24.10.9', false], ['25.0.0', false], ['26.0.0', true], ['garbage', false]])('%s -> %s', (v, ok) => expect(nodeSupported(v)).toBe(ok));
  it('reports node-unsupported', () => expect(checkNode('20.18.3').code).toBe('node-unsupported'));
});

describe('resolveRea', () => {
  it('provider-missing without active.json', async () => expect((await resolveRea({ homeDir: await mk() })).code).toBe('provider-missing'));
  it('node-unsupported before anything else', async () => expect((await resolveRea({ homeDir: await mk(), nodeVersion: '18.0.0' })).code).toBe('node-unsupported'));
  it('resolves a verified tree', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const r = await resolveRea({ homeDir: home });
    expect(r.ok).toBe(true); expect(r.version).toBe(REA_VERSION); expect(r.entry.endsWith(REA_ENTRY)).toBe(true);
  });
  it('corrupt active.json', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    await fs.writeFile(activePath(home), '{nope');
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('active.json without passing selftest is refused', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = JSON.parse(await fs.readFile(activePath(home), 'utf8')); a.selfTest = { ok: false };
    await fs.writeFile(activePath(home), JSON.stringify(a));
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('active.json dir traversal is refused', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = JSON.parse(await fs.readFile(activePath(home), 'utf8')); a.dir = '../../etc';
    await fs.writeFile(activePath(home), JSON.stringify(a));
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('profile mismatch is refused', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = JSON.parse(await fs.readFile(activePath(home), 'utf8')); a.profileId = 'deadbeef';
    await fs.writeFile(activePath(home), JSON.stringify(a));
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('tampered rea.mjs is detected by hash', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.appendFile(path.join(root, REA_ENTRY), '//x');
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('extra file is detected', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.writeFile(path.join(root, 'evil.js'), '1');
    expect((await resolveRea({ homeDir: home })).detail).toMatch(/extra or missing/);
  });
  it('missing file is detected', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.rm(path.join(root, 'node_modules', 'rea-agents', 'package.json'));
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-corrupt');
  });
  it('symlink inside the tree is detected', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.symlink('/etc/hosts', path.join(root, 'link'));
    expect((await resolveRea({ homeDir: home })).detail).toMatch(/symlink/);
  });
  it('manifest tampering is detected via receipt hash', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.writeFile(path.join(root, 'tree-manifest.json'), '{"files":[]}');
    expect((await resolveRea({ homeDir: home })).detail).toMatch(/manifest hash/);
  });
  it('missing active install dir', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    await fs.rm(root, { recursive: true });
    expect((await resolveRea({ homeDir: home })).code).toBe('provider-missing');
  });
});

describe('selfTestRea', () => {
  it('ships a tiny fixture', async () => expect((await fs.readdir(SELFTEST_FIXTURE)).sort()).toEqual(['index.js', 'lib.js', 'package.json']));
  it('passes against canned evidence', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, cannedScript());
    expect((await selfTestRea(root)).ok).toBe(true);
  });
  it('fails on missing evidence keys', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, 'process.stdout.write("{\\"evidence_id\\":\\"x\\"}")');
    const r = await selfTestRea(root); expect(r.ok).toBe(false); expect(r.reason).toMatch(/missing-keys/);
  });
  it('fails on bad json, non-zero exit and timeout', async () => {
    const home = await mk(); const { root } = await makeFakeProvider(home, 'process.stdout.write("nope")');
    expect((await selfTestRea(root)).reason).toBe('selftest-bad-json');
    const h2 = await mk(); const p2 = await makeFakeProvider(h2, 'process.exit(5)');
    expect((await selfTestRea(p2.root)).reason).toBe('selftest-exit-5');
    const h3 = await mk(); const p3 = await makeFakeProvider(h3, 'setTimeout(()=>{},60000)');
    expect((await selfTestRea(p3.root, { deadlineMs: 400 })).reason).toBe('selftest-timeout');
  });
  it('missingEvidenceKeys accepts the real sample', async () => expect(missingEvidenceKeys(JSON.parse(await CANNED()))).toEqual([]));
});

describe('setupRea (fake npm, no network)', () => {
  const fakeNpm = (script, { fail = null } = {}) => async ({ cwd }) => {
    if (fail) return fail;
    const lock = JSON.parse(await fs.readFile(path.join(cwd, 'package-lock.json'), 'utf8'));
    for (const [key, v] of Object.entries(lock.packages)) {
      if (!key || v.optional) continue;
      await fs.mkdir(path.join(cwd, key), { recursive: true });
      await fs.writeFile(path.join(cwd, key, 'package.json'), JSON.stringify({ name: key.split('node_modules/').pop(), version: v.version }));
    }
    await fs.mkdir(path.join(cwd, 'node_modules', 'rea-agents', 'scripts'), { recursive: true });
    await fs.writeFile(path.join(cwd, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs'), script);
    return { status: 0, stdout: '', stderr: '' };
  };
  const good = cannedScript(`if (process.argv.includes('--version')) { console.log('${REA_VERSION}'); process.exit(0); }`);

  it('stages, verifies, selftests, renames and writes active.json last', async () => {
    const home = await mk();
    const r = await setupRea({ homeDir: home, npmRunner: fakeNpm(good) });
    expect(r.ok).toBe(true);
    const active = JSON.parse(await fs.readFile(activePath(home), 'utf8'));
    expect(active.dir).toBe(path.basename(r.dir)); expect(active.selfTest.ok).toBe(true);
    expect((await fs.readdir(providersRoot(home))).some((n) => n.startsWith('.staging-'))).toBe(false);
    expect((await resolveRea({ homeDir: home })).ok).toBe(true);
  });
  it('second setup is a no-op unless --repair', async () => {
    const home = await mk(); await setupRea({ homeDir: home, npmRunner: fakeNpm(good) });
    const again = await setupRea({ homeDir: home, npmRunner: async () => { throw new Error('should not run'); } });
    expect(again.alreadyInstalled).toBe(true);
    expect((await setupRea({ homeDir: home, repair: true, npmRunner: fakeNpm(good) })).ok).toBe(true);
  });
  it('wrong --version leaves no active.json and no staging', async () => {
    const home = await mk();
    const r = await setupRea({ homeDir: home, npmRunner: fakeNpm("console.log('9.9.9')") });
    expect(r.code).toBe('provider-corrupt');
    await expect(fs.access(activePath(home))).rejects.toBeTruthy();
    expect((await fs.readdir(providersRoot(home)))).toEqual([]);
  });
  it('failed selftest does not activate', async () => {
    const home = await mk();
    const r = await setupRea({ homeDir: home, npmRunner: fakeNpm(`if (process.argv.includes('--version')) console.log('${REA_VERSION}'); else console.log('{}')`) });
    expect(r.code).toBe('selftest-failed');
    await expect(fs.access(activePath(home))).rejects.toBeTruthy();
  });
  it.each([
    [{ status: 1, stderr: 'npm ERR! code ENOTFOUND registry' }, 'setup-network'],
    [{ status: 1, stderr: 'EACCES: permission denied' }, 'setup-permission'],
    [{ status: 1, stderr: 'ENOSPC no space' }, 'setup-disk'],
    [{ status: null, error: Object.assign(new Error('x'), { code: 'ENOENT' }) }, 'npm-missing'],
    [{ status: 1, stderr: 'boom' }, 'setup-failed'],
  ])('npm failure %j -> %s', async (fail, code) => {
    const home = await mk();
    expect((await setupRea({ homeDir: home, npmRunner: fakeNpm('', { fail }) })).code).toBe(code);
  });
  it('unsupported node is refused before any npm call', async () => {
    const r = await setupRea({ homeDir: await mk(), nodeVersion: '20.18.3', npmRunner: async () => { throw new Error('no'); } });
    expect(r.code).toBe('node-unsupported');
  });
  it('profile id is stable and lock pins rea-agents', async () => {
    const p = await readProfile();
    expect(p.profileId).toMatch(/^[0-9a-f]{64}$/);
    expect(p.lock.packages['node_modules/rea-agents'].version).toBe(REA_VERSION);
  });
});
