import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { admitTarget, isSensitiveName } from '../../src/core/techIntel/admission.js';
import { makeApp, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

describe('admission', () => {
  it('admits a clean dir with a stable digest, independent of path', async () => {
    const a = await makeApp(path.join(await mk(), 'one')); const b = await makeApp(path.join(await mk(), 'two'));
    const ra = await admitTarget(a); const rb = await admitTarget(b);
    expect(ra.ok).toBe(true); expect(ra.digest).toBe(rb.digest); expect(ra.kind).toBe('directory');
  });
  it('digest changes with content', async () => {
    const a = await makeApp(path.join(await mk(), 'app'));
    const d1 = (await admitTarget(a)).digest;
    await fs.writeFile(path.join(a, 'index.js'), 'changed');
    expect((await admitTarget(a)).digest).not.toBe(d1);
  });
  it.each(['.env', '.env.local', 'server.pem', 'id_rsa', 'id_ed25519', '.npmrc'])('sensitive name %s', (n) => expect(isSensitiveName(n)).toBe(true));
  it.each(['index.js', 'id_rsa.pub', 'environment.js'])('non-sensitive name %s', (n) => expect(isSensitiveName(n)).toBe(false));
  it('a single sensitive file denies the target', async () => {
    const a = await makeApp(path.join(await mk(), 'app'), { 'index.js': '1', '.env': 'K=v' });
    const r = await admitTarget(a);
    expect(r.code).toBe('denied:sensitive-file');
  });
  it('symlink escaping the root is denied', async () => {
    const root = await mk(); const outside = await mk();
    await makeApp(path.join(root, 'app')); await fs.writeFile(path.join(outside, 'secret.txt'), 's');
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(root, 'app', 'link.txt'));
    expect((await admitTarget(path.join(root, 'app'))).code).toBe('denied:symlink-escape');
  });
  it('dangling symlink is denied', async () => {
    const root = await mk(); await makeApp(path.join(root, 'app'));
    await fs.symlink('/nonexistent-ukit-x', path.join(root, 'app', 'dead'));
    expect((await admitTarget(path.join(root, 'app'))).code).toBe('denied:symlink-escape');
  });
  it('in-root symlink is allowed', async () => {
    const root = await mk(); await makeApp(path.join(root, 'app'));
    await fs.symlink(path.join(root, 'app', 'index.js'), path.join(root, 'app', 'alias.js'));
    expect((await admitTarget(path.join(root, 'app'))).ok).toBe(true);
  });
  it('file budget is enforced', async () => {
    const a = await makeApp(path.join(await mk(), 'app'), { a: '1', b: '2', c: '3' });
    expect((await admitTarget(a, { limits: { maxFiles: 2 } })).code).toBe('budget-exceeded');
  });
  it('byte budget is enforced', async () => {
    const a = await makeApp(path.join(await mk(), 'app'), { a: 'x'.repeat(100) });
    expect((await admitTarget(a, { limits: { maxBytes: 10 } })).code).toBe('budget-exceeded');
  });
  it('walk deadline is enforced', async () => {
    const a = await makeApp(path.join(await mk(), 'app'), { a: '1', b: '2' });
    let t = 0;
    expect((await admitTarget(a, { limits: { walkDeadlineMs: 5 }, now: () => (t += 10) })).code).toBe('budget-exceeded');
  });
  it('asar checks the .asar.unpacked sibling', async () => {
    const root = await mk();
    await fs.writeFile(path.join(root, 'app.asar'), 'asar-bytes');
    await makeApp(path.join(root, 'app.asar.unpacked'), { 'n.node': '1', '.env': 'K=v' });
    expect((await admitTarget(path.join(root, 'app.asar'))).code).toBe('denied:sensitive-file');
  });
  it('asar kind is reported and unpacked symlink escape is denied', async () => {
    const root = await mk(); const outside = await mk();
    await fs.writeFile(path.join(root, 'app.asar'), 'asar-bytes');
    expect((await admitTarget(path.join(root, 'app.asar'))).kind).toBe('asar');
    await makeApp(path.join(root, 'app.asar.unpacked'), { a: '1' });
    await fs.writeFile(path.join(outside, 'x'), '1');
    await fs.symlink(path.join(outside, 'x'), path.join(root, 'app.asar.unpacked', 'l'));
    expect((await admitTarget(path.join(root, 'app.asar'))).code).toBe('denied:symlink-escape');
  });
  it('missing target is not-found', async () => expect((await admitTarget('/nonexistent-ukit-target')).code).toBe('denied:not-found'));
});
