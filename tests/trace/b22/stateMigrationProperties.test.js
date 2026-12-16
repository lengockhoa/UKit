// @test-size medium
// Batch 22 lane 5 (UVE-P2 §20 "Migrations must be: validated, crash-safe, idempotent, recoverable"):
// the persisted marker-store migration (`ukit marker-store migrate`) driven through its real code on a temp project.
// 4 cases, temp fs only; crash points are injected through the migration's own step hooks.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { migrateMarkerStore, STORE_REL } from '../../../src/core/markerStoreMigration.js';

const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
let root; let store;
const seed = (kind, i, body = { v: 2, p: 'old', k: i }) => {
  const name = `${h(`k${i}`)}.${h(`s${i}`)}.${kind}`;
  fs.writeFileSync(path.join(store, name), JSON.stringify(body));
  return name;
};
const dump = (dir) => Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
const APPLY = { apply: true, attestWritersStopped: true };
const run = (opts = APPLY) => migrateMarkerStore({ projectRoot: root, observeMs: 30, ...opts });
const crashAt = (point) => run({ ...APPLY, hooks: { step: (n) => { if (n === point) throw new Error(`crash@${point}`); } } });
// Every original marker must still exist byte-for-byte somewhere (store or quarantine) — nothing lost.
const allBytes = () => {
  const dirs = fs.readdirSync(path.dirname(store)).map((n) => path.join(path.dirname(store), n)).filter((p) => p.startsWith(store) && fs.statSync(p).isDirectory());
  return Object.assign({}, ...dirs.map((d) => dump(d)));
};

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b22-mig-')));
  store = path.join(root, STORE_REL);
  fs.mkdirSync(store, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('persisted-state migration properties', () => {
  // UVE-P2 L438
  it('validated: malformed entries are counted and never converted, and a corrupt journal is refused with nothing changed', async () => {
    const blk = seed('block', 1);
    fs.writeFileSync(path.join(store, `${h('x')}.${h('y')}.block`), '{ not json');
    fs.writeFileSync(path.join(store, 'stray.txt'), 'owner note');
    const original = dump(store);
    expect(await run({})).toMatchObject({ ok: true, status: 'plan', blocks: 1, invalid: 2 });
    const r = await run();
    expect(r).toMatchObject({ ok: true, status: 'migrated', blocks: 1, invalid: 2 });
    expect(Object.keys(dump(store))).toEqual([blk.replace(/block$/, 'release')]); // only the validated entry is converted
    expect(dump(r.quarantine)).toEqual(original); // malformed input kept, not destroyed
    // corrupt journal: refused before any change
    seed('block', 9);
    fs.writeFileSync(`${store}.migration.json`, '{ broken');
    const before = dump(store);
    expect(await run()).toMatchObject({ ok: false, reason: expect.stringContaining('journal is unreadable or corrupt') });
    expect(dump(store)).toEqual(before);
  });

  // UVE-P2 L439
  it('crash-safe: a crash after each durable step loses no marker, and the rerun completes the same migration', async () => {
    for (const point of ['journaled', 'quarantined', 'fenced']) {
      fs.rmSync(path.dirname(store), { recursive: true, force: true });
      fs.mkdirSync(store, { recursive: true });
      const rel = seed('release', 1, { v: 2, p: 'keep', k: 7 }); seed('block', 2);
      const original = dump(store);
      await expect(crashAt(point)).rejects.toThrow(`crash@${point}`);
      expect(allBytes(), point).toMatchObject(original); // nothing deleted at the crash point
      const r = await run();
      expect(r, point).toMatchObject({ ok: true, status: 'migrated' });
      expect(dump(r.quarantine), point).toEqual(original);
      expect(dump(store)[rel], point).toBe(original[rel]);
      expect(Object.keys(dump(store)).every((n) => n.endsWith('.release')), point).toBe(true);
      expect(fs.existsSync(`${store}.migration.json`), point).toBe(false);
    }
  });

  // UVE-P2 L440
  it('idempotent: a second apply reports already-migrated and leaves the migrated store byte-identical', async () => {
    seed('release', 1); seed('block', 2); seed('block', 3);
    const first = await run();
    expect(first).toMatchObject({ ok: true, status: 'migrated', blocks: 2, releases: 1 });
    const after = dump(store);
    const quarantines = fs.readdirSync(path.dirname(store)).filter((n) => n.includes('.migrated-'));
    expect(await run()).toMatchObject({ ok: true, status: 'already-migrated', blocks: 0, releases: 3 });
    expect(await run()).toMatchObject({ ok: true, status: 'already-migrated' });
    expect(dump(store)).toEqual(after);
    expect(fs.readdirSync(path.dirname(store)).filter((n) => n.includes('.migrated-'))).toEqual(quarantines); // no second quarantine
  });

  // UVE-P2 L441
  it('recoverable: the pre-migration store is kept byte-exact in a quarantine and restoring it brings back the original state', async () => {
    seed('release', 1); seed('block', 2);
    const original = dump(store);
    const r = await run();
    expect(r.status).toBe('migrated');
    expect(dump(store)).not.toEqual(original); // counterfactual: the migration did change the live store
    expect(fs.existsSync(r.quarantine)).toBe(true);
    // roll back: put the quarantined original back in place
    fs.rmSync(store, { recursive: true, force: true });
    fs.renameSync(r.quarantine, store);
    expect(dump(store)).toEqual(original);
    expect(await run({})).toMatchObject({ ok: true, status: 'plan', blocks: 1 }); // the restored store is migratable again
  });
});
