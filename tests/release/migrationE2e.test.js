import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serveRegistry } from '../../scripts/release/migration-e2e.mjs';

// Real v3 -> v4 migration harness. Needs the npm registry, so it is opt-in:
//   UKIT_MIGRATION_E2E=1 [UKIT_MIGRATION_VERSIONS=3.4.79,3.9.0,3.10.4] npx vitest run tests/release/migrationE2e.test.js
const enabled = process.env.UKIT_MIGRATION_E2E === '1';
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'release', 'migration-e2e.mjs');

describe.skipIf(!enabled)('v3 -> v4 migration e2e (real published versions)', () => {
  it('every cohort passes every assertion', () => {
    const args = [script];
    if (process.env.UKIT_MIGRATION_VERSIONS) args.push('--versions', process.env.UKIT_MIGRATION_VERSIONS);
    const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 1_700_000 });
    const result = JSON.parse(r.stdout);
    const failed = result.cohorts.flatMap((c) => Object.entries(c.assertions ?? {})
      .filter(([, a]) => !a.ok).map(([name, a]) => `${c.version}:${name} ${JSON.stringify(a.detail)}`));
    expect(failed).toEqual([]);
    expect(result.cohorts.every((c) => c.error === undefined)).toBe(true);
    expect(r.status).toBe(0);
  }, 1_800_000);
});

// Runs everywhere, without a network: the old CLI only ever meets the candidate through this local registry.
describe('the registry the old CLI is pointed at', () => {
  it('names the candidate as latest, hands out exactly its bytes and answers nothing else', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v3reg-')); const file = path.join(dir, 'ukit-9.9.9.tgz'); const bytes = Buffer.from('candidate bytes');
    fs.writeFileSync(file, bytes); let server;
    try {
      ({ server } = await serveRegistry({ file, version: '9.9.9' }));
      const base = `http://127.0.0.1:${server.address().port}`; const doc = await (await fetch(`${base}/@ngockhoale%2fukit`)).json();
      expect(doc['dist-tags']).toEqual({ latest: '9.9.9' }); expect(Object.keys(doc.versions)).toEqual(['9.9.9']); const { dist } = doc.versions['9.9.9'];
      const got = Buffer.from(await (await fetch(dist.tarball)).arrayBuffer()); expect(got.equals(bytes)).toBe(true); expect(new URL(dist.tarball).host).toBe(new URL(base).host);
      expect(dist.integrity).toBe(`sha512-${createHash('sha512').update(bytes).digest('base64')}`); expect((await fetch(`${base}/yaml`)).status).toBe(404);
    } finally { await new Promise((r) => (server ? server.close(r) : r())); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
