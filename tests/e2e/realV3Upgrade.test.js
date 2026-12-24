import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { startRegistry } from '../../scripts/e2e/real-v3-upgrade.mjs';

// Opt-in: needs npm registry reads. Run with UKIT_E2E_NETWORK=1.
const enabled = process.env.UKIT_E2E_NETWORK === '1';

describe.skipIf(!enabled)('real published v3 -> candidate via old CLI `ukit update`', () => {
  it('upgrades in place, preserves owner files, doctor clean, idempotent', async () => {
    const { runRealV3Upgrade } = await import('../../scripts/e2e/real-v3-upgrade.mjs');
    const lines = [];
    const result = await runRealV3Upgrade({ log: (l) => lines.push(l) });
    const failed = result.checks.filter((c) => !c.ok);
    expect(failed, lines.join('\n')).toEqual([]);
  }, 900000);
});

// Runs everywhere, without a network: the old CLI only ever meets the candidate through this local registry.
describe('the registry the old CLI is pointed at', () => {
  it('names the candidate as latest, hands out exactly its bytes and answers nothing else', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v3reg-')); const file = path.join(dir, 'ukit-9.9.9.tgz'); const bytes = Buffer.from('candidate bytes');
    fs.writeFileSync(file, bytes); let server;
    try {
      server = await startRegistry(file, '9.9.9', { name: '@ngockhoale/ukit', version: '9.9.9' });
      const base = `http://127.0.0.1:${server.address().port}`; const doc = await (await fetch(`${base}/@ngockhoale%2fukit`)).json();
      expect(doc['dist-tags']).toEqual({ latest: '9.9.9' }); expect(Object.keys(doc.versions)).toEqual(['9.9.9']); const { dist } = doc.versions['9.9.9'];
      const got = Buffer.from(await (await fetch(dist.tarball)).arrayBuffer()); expect(got.equals(bytes)).toBe(true); expect(new URL(dist.tarball).host).toBe(new URL(base).host);
      expect(dist.integrity).toBe(`sha512-${createHash('sha512').update(bytes).digest('base64')}`); expect((await fetch(`${base}/yaml`)).status).toBe(404);
    } finally { await new Promise((r) => (server ? server.close(r) : r())); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
