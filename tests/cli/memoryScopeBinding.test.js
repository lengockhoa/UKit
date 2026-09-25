// TASK-005 (M01-05, SPEC §5 FR-007): `ukit memory search` must resolve the
// stable project identity (registry id, not package name) and pass it to
// retrieval so repo-bound records are scoped to THIS project. A null/absent
// identity must deny repo-bound records — never widen to cross-repo results.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runMemory } from '../../src/cli/commands/memory.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let tmpDir;
let homeDir;

function makeRecord({ id, projectId, text }) {
  return {
    id,
    type: 'project_rule',
    scope: 'repo',
    text,
    provenance: 'manual',
    source_fingerprint: null,
    confidence: 1,
    created_by: 'test',
    created_at: Date.now(),
    valid_until: null,
    status: 'active',
    project_id: projectId,
    meta: {},
  };
}

async function writeRecords(records) {
  const v2Dir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
  await fs.mkdir(v2Dir, { recursive: true });
  await fs.writeFile(
    path.join(v2Dir, 'records.json'),
    JSON.stringify({ schemaVersion: 2, records }, null, 2),
    'utf8',
  );
  // Marker prevents the lazy migration from touching the fixture.
  await fs.writeFile(
    path.join(v2Dir, 'migrated-from-v1.json'),
    JSON.stringify({ migratedAt: new Date().toISOString() }),
    'utf8',
  );
}

async function captureSearch(argv) {
  const output = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
    output.push(args.join(' '));
  });
  try {
    await runMemory({ projectRoot: tmpDir, homeDir, argv });
  } finally {
    logSpy.mockRestore();
  }
  return output.join('\n');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-scope-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-scope-home-'));
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({ name: 'demo-project' }, null, 2),
    'utf8',
  );
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('runMemory search — stable project scope binding', () => {
  it('passes the resolved registry id: own record present, foreign record absent', async () => {
    const identity = await resolveProjectIdentity(tmpDir, { homeDir });
    expect(identity.projectId).toMatch(/^prj_[0-9a-f]{16}$/);
    // The stable id must differ from the package name — otherwise this test
    // cannot detect a `.name` vs `.id` regression.
    expect(identity.projectId).not.toBe('demo-project');

    await writeRecords([
      makeRecord({ id: 'mem_aaaaaaaaaaaa', projectId: identity.projectId, text: 'Use PostgreSQL for persistence' }),
      makeRecord({ id: 'mem_bbbbbbbbbbbb', projectId: 'prj_ffffffffffffffff', text: 'Foreign project uses PostgreSQL too' }),
      // A record bound to the legacy package NAME is this project's migrated
      // v1 data — the registry alias list attests the name for this root.
      makeRecord({ id: 'mem_cccccccccccc', projectId: 'demo-project', text: 'Name-keyed PostgreSQL record' }),
    ]);

    const output = await captureSearch(['search', 'postgresql']);

    expect(output).toContain('mem_aaaaaaaaaaaa');
    expect(output).not.toContain('mem_bbbbbbbbbbbb');
    expect(output).toContain('mem_cccccccccccc');
  });

  it('projectId:null (no registry binding) denies repo-bound records — no cross-repo leak', async () => {
    // No registry write: identity resolves to unverified → projectId null.
    await writeRecords([
      makeRecord({ id: 'mem_aaaaaaaaaaaa', projectId: 'prj_1111111111111111', text: 'Use PostgreSQL for persistence' }),
      makeRecord({ id: 'mem_bbbbbbbbbbbb', projectId: null, text: 'Unbound PostgreSQL record' }),
    ]);

    const output = await captureSearch(['search', 'postgresql']);

    expect(output).not.toContain('mem_aaaaaaaaaaaa');
    expect(output).not.toContain('mem_bbbbbbbbbbbb');
    expect(output).toContain('No memory matches found');
  });
});
