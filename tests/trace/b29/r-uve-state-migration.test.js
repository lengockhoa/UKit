// @test-size medium
// b29 lane R (UVE:444): versioned, idempotent migrations for PERSISTENT verification metadata —
// .ukit/storage/uve/env.json, not install.journal.json. A supported update (the REAL install
// pipeline run, which `ukit update` drives) migrates the legacy schema-0 state in place with its
// values preserved; a repeat update is a byte-level no-op (idempotence); a newer/unknown schema is
// never rewritten (fail closed); and the real plan consumer (buildPlan with lastEnv unset, i.e.
// reading the state file from disk) keeps migrated state usable — no environment invalidation —
// while an unknown schema forces a full run instead of silent reuse. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { makeProject, universeOf, nativeProvesAll } from '../../helpers/uveFixture.mjs';
import { buildPlan } from '../../../template_project/.claude/ukit/index/uve.mjs';

let ctx; let fx;
const statePath = (root) => path.join(root, '.ukit', 'storage', 'uve', 'env.json');
const liveEnv = () => ({
  node: process.version.split('.')[0],
  modules: process.versions.modules,
  platform: process.platform,
  arch: process.arch,
});
const bytes = (f) => fs.readFileSync(f, 'utf8');
const plan = (root, envOverride) => buildPlan({
  root,
  universe: universeOf(root),
  changed: [],
  index: fx.index(),
  impact: nativeProvesAll(universeOf(root)),
  ...(envOverride === undefined ? {} : { lastEnv: envOverride }),
});

beforeAll(async () => {
  ctx = openInstalledProject('ukit-b29r444-');
  // the project's persistent verification metadata, as an OLDER product left it: bare env fingerprint, no schema
  fs.mkdirSync(path.join(ctx.proj, '.ukit', 'storage', 'uve'), { recursive: true });
  fs.writeFileSync(statePath(ctx.proj), `${JSON.stringify(liveEnv())}\n`);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await ctx.install('9.9.0-b29r444a'); } finally { log.mockRestore(); warn.mockRestore(); }
}, 120000);
afterAll(() => { fx?.cleanup(); ctx?.close(); });

describe('b29 R: versioned, idempotent migration of persistent verification metadata (.ukit/storage/uve)', () => {
  it('[uve-444-migrate] a supported update migrates the legacy verification metadata in place: values preserved, explicit schema version, migration record', () => {
    const migrated = JSON.parse(bytes(statePath(ctx.proj)));
    expect(migrated.schema).toBe(1); // versioned, not the unversioned legacy shape
    expect(migrated.env).toEqual(liveEnv()); // the persisted values SURVIVED the update (a migration, not a reset)
    expect(migrated.migratedFrom).toBe(0);
    expect(typeof migrated.migratedAt).toBe('string');
    expect(Number.isNaN(Date.parse(migrated.migratedAt))).toBe(false);
  });

  it('[uve-444-idempotent] a repeat update is a byte-level no-op on the already-migrated metadata', async () => {
    const before = bytes(statePath(ctx.proj));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await ctx.install('9.9.0-b29r444b'); } finally { log.mockRestore(); warn.mockRestore(); }
    expect(bytes(statePath(ctx.proj))).toBe(before);
  });

  it('[uve-444-fail-closed] a newer/unknown schema is never rewritten or destroyed by the update', async () => {
    const unknown = { schema: 99, env: liveEnv() };
    fs.writeFileSync(statePath(ctx.proj), `${JSON.stringify(unknown)}\n`);
    const before = bytes(statePath(ctx.proj));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await ctx.install('9.9.0-b29r444c'); } finally { log.mockRestore(); warn.mockRestore(); }
    expect(bytes(statePath(ctx.proj))).toBe(before);
    expect(JSON.parse(bytes(statePath(ctx.proj))).schema).toBe(99);
  });

  it('[uve-444-consumer] the real plan consumer keeps migrated metadata usable (no environment invalidation) and fails closed on an unknown schema (full run, never silent reuse)', () => {
    fx = makeProject({
      'src/a.js': 'export const a = 1;\n',
      'tests/a.test.js': "import { a } from '../src/a.js';\n",
    });
    fs.mkdirSync(path.join(fx.root, '.ukit', 'storage', 'uve'), { recursive: true });
    // migrated (schema 1) state whose env equals the live environment: the plan stays targeted
    fs.writeFileSync(statePath(fx.root), `${JSON.stringify({ schema: 1, env: liveEnv(), migratedFrom: 0, migratedAt: new Date().toISOString() })}\n`);
    const kept = plan(fx.root); // lastEnv unset: buildPlan reads .ukit/storage/uve/env.json itself
    expect(kept.forcedAll).toBeNull();
    expect(kept.counts.required).toBeLessThan(kept.universe);
    expect(kept.files['tests/a.test.js'].status).toBe('unaffected');
    // unknown/newer schema: the same consumer forces a full run (fail closed) and leaves the file on disk
    fs.writeFileSync(statePath(fx.root), `${JSON.stringify({ schema: 99, env: liveEnv() })}\n`);
    const forced = plan(fx.root);
    expect(Array.isArray(forced.forcedAll)).toBe(true);
    expect(forced.forcedAll[0]).toContain('environment-changed');
    expect(JSON.parse(bytes(statePath(fx.root))).schema).toBe(99);
  });
});
