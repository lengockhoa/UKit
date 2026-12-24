// The local registry that lets a not yet published package go through the real `ukit update` and first install.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { serve, withPacked, withoutRust } from '../../../scripts/e2e/packed-registry.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-packed-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const doc = { name: '@ngockhoale/ukit', 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': { version: '1.0.0', dist: { tarball: 'https://public/ukit-1.0.0.tgz' } } } };

describe('packed registry', () => {
  it('offers the packed file as latest and keeps the public address of the predecessor', async () => {
    fs.mkdirSync(path.join(dir, 'package')); fs.writeFileSync(path.join(dir, 'package/package.json'), '{"name":"@ngockhoale/ukit","version":"1.0.1"}');
    expect(spawnSync('tar', ['-czf', 'p.tgz', 'package'], { cwd: dir, timeout: 60_000 }).status).toBe(0);
    const reg = await serve(doc, path.join(dir, 'p.tgz'));
    try {
      const got = await (await fetch(`${reg.url}@ngockhoale%2fukit`)).json();
      expect(got['dist-tags'].latest).toBe('1.0.1'); expect(got.versions['1.0.0']).toEqual(doc.versions['1.0.0']);
      const file = Buffer.from(await (await fetch(got.versions['1.0.1'].dist.tarball)).arrayBuffer());
      expect(file.equals(fs.readFileSync(path.join(dir, 'p.tgz')))).toBe(true);
      expect((await fetch(`${reg.url}left-pad`)).status).toBe(404); expect(reg.log.filter((l) => l.endsWith('.tgz'))).toHaveLength(1);
    } finally { reg.server.close(); reg.server.closeAllConnections(); }
  });
  it('refuses a version that is already public', () => { expect(() => withPacked(doc, { version: '1.0.0' }, Buffer.from('x'), '')).toThrow('already published'); });
  it('takes folders with a Rust compiler off the search path', () => {
    const list = ['/a/bin', '/rust/bin', '/b/bin'].join(path.delimiter);
    expect(withoutRust(list, (f) => f === path.join('/rust/bin', 'rustc'))).toBe(['/a/bin', '/b/bin'].join(path.delimiter));
  });
});
