import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// TASK-004 (M01-04): the shipped runtime mirror must be a byte-for-byte
// semantic twin of src/core/memory/policy.js — same POLICY_VERSION, same
// verdicts — so route-task/reinject hooks enforce the identical policy.
import * as srcPolicy from '../../src/core/memory/policy.js';
import * as mirrorPolicy from '../../template_project/.claude/ukit/runtime/memory-policy.mjs';

const NOW = 1_700_000_000_000;

function baseRecord(patch = {}) {
  return {
    id: 'mem_fixture',
    type: 'project_rule',
    scope: 'repo',
    status: 'active',
    project_id: 'prj_a',
    valid_until: null,
    provenance: 'manual',
    ...patch,
  };
}

// Every deny reason in policy.js is covered at least once.
const ELIGIBLE_MATRIX = [
  { name: 'ok repo-bound match', record: baseRecord(), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'status: stale', record: baseRecord({ status: 'stale' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'status: null record', record: null, ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'expired', record: baseRecord({ valid_until: NOW - 1 }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'expired boundary ok', record: baseRecord({ valid_until: NOW + 1 }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'unverified-provenance', record: baseRecord({ provenance: 'learning-candidate' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'user-scope-not-included', record: baseRecord({ scope: 'user', project_id: null }), ctx: { projectId: 'prj_a', includeUser: false, now: NOW }, policy: {} },
  { name: 'user scope included', record: baseRecord({ scope: 'user', project_id: null }), ctx: { projectId: 'prj_a', includeUser: true, now: NOW }, policy: {} },
  { name: 'no-project-binding', record: baseRecord(), ctx: { projectId: null, now: NOW }, policy: {} },
  { name: 'project-mismatch', record: baseRecord({ project_id: 'prj_b' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'null-project-id deny', record: baseRecord({ project_id: null }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'null-project-id compat', record: baseRecord({ project_id: null }), ctx: { projectId: 'prj_a', now: NOW }, policy: { legacyNullProjectId: 'compat' } },
  { name: 'session scope bound', record: baseRecord({ type: 'episode', scope: 'session' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'non-authority-trust-tier candidate', record: baseRecord({ trust_tier: 'candidate' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'non-authority-trust-tier observation', record: baseRecord({ trust_tier: 'observation' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'pending-approval legacy shape', record: baseRecord({ provenance: 'pattern-candidate', meta: { legacyStatus: 'pending' } }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
  { name: 'legacy-unverified admitted', record: baseRecord({ trust_tier: 'legacy-unverified' }), ctx: { projectId: 'prj_a', now: NOW }, policy: {} },
];

const SCOPE_MATRIX = [
  { name: 'user scope', host: { projectId: 'prj_a' }, requested: 'user' },
  { name: 'all keeps projectId', host: { projectId: 'prj_a' }, requested: 'all' },
  { name: 'all null projectId', host: { projectId: null }, requested: 'all' },
  { name: 'repo bound', host: { projectId: 'prj_a' }, requested: 'repo' },
  { name: 'repo null id denied', host: { projectId: null }, requested: 'repo' },
  { name: 'repo ambiguous denied', host: { projectId: 'prj_a', ambiguous: true }, requested: 'repo' },
  { name: 'task bound', host: { projectId: 'prj_a' }, requested: 'task' },
  { name: 'session null id denied', host: {}, requested: 'session' },
  { name: 'unknown scope → all', host: { projectId: 'prj_a' }, requested: 'bogus' },
  { name: 'default requested scope', host: { projectId: 'prj_a' }, requested: undefined },
];

describe('memory policy parity: src vs shipped mirror', () => {
  it('POLICY_VERSION is identical', () => {
    expect(mirrorPolicy.POLICY_VERSION).toBe(srcPolicy.POLICY_VERSION);
  });

  it.each(ELIGIBLE_MATRIX)('eligible verdict identical: $name', ({ record, ctx, policy }) => {
    const expected = srcPolicy.eligible(record, ctx, policy);
    const actual = mirrorPolicy.eligible(record, ctx, policy);
    expect(actual).toEqual(expected);
  });

  it.each(SCOPE_MATRIX)('resolveEffectiveScope identical: $name', ({ host, requested }) => {
    const expected = srcPolicy.resolveEffectiveScope(host, requested);
    const actual = mirrorPolicy.resolveEffectiveScope(host, requested);
    expect(actual).toEqual(expected);
  });

  it('mirror resolver on missing registry → unverified, writes nothing', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-home-'));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-root-'));
    try {
      const result = await mirrorPolicy.resolveProjectIdentityMirror(root, { homeDir: home });
      expect(result).toEqual({ projectId: null, source: 'unverified', ambiguous: false });
      // Read-only contract: no registry file or storage tree was created.
      const entries = await fs.readdir(home).catch(() => []);
      expect(entries).toEqual([]);
    } finally {
      await fs.rm(home, { recursive: true, force: true });
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('mirror resolver on corrupt registry → unverified, file bytes unchanged', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-home-'));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-root-'));
    const regPath = path.join(home, '.ukit', 'storage', 'projects', 'registry.json');
    try {
      await fs.mkdir(path.dirname(regPath), { recursive: true });
      await fs.writeFile(regPath, 'corrupt{{{');
      const result = await mirrorPolicy.resolveProjectIdentityMirror(root, { homeDir: home });
      expect(result.projectId).toBeNull();
      expect(result.source).toBe('unverified');
      expect(await fs.readFile(regPath, 'utf8')).toBe('corrupt{{{');
    } finally {
      await fs.rm(home, { recursive: true, force: true });
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('mirror resolver matches a registered realpath root', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-home-'));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-root-'));
    const regPath = path.join(home, '.ukit', 'storage', 'projects', 'registry.json');
    try {
      const realRoot = await fs.realpath(root);
      await fs.mkdir(path.dirname(regPath), { recursive: true });
      await fs.writeFile(regPath, JSON.stringify({
        schemaVersion: 1,
        projects: { prj_known: { roots: [realRoot], gitCommonDirs: [], aliases: [] } },
        aliasIndex: {},
      }));
      const result = await mirrorPolicy.resolveProjectIdentityMirror(root, { homeDir: home });
      expect(result).toEqual({ projectId: 'prj_known', source: 'registry', ambiguous: false, aliases: [] });
    } finally {
      await fs.rm(home, { recursive: true, force: true });
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
