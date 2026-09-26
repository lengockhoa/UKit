import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  proposePatternCandidate,
  listPendingPatternCandidates,
  resolvePatternCandidate,
} from '../../src/core/memory/store.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';

let tmpDir;
let tmpHome;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-pattern-candidates-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  // Lazy v1→v2 migration resolves legacy ids against the user-level project
  // registry (~/.ukit). Point HOME at a throwaway dir so a real-registry
  // alias named like a fixture id ('demo-project') can never collide-skip
  // the migration — and the suite can never mint into the user's registry.
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-home-'));
  vi.stubEnv('HOME', tmpHome);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(tmpHome, { recursive: true, force: true });
});

describe('proposePatternCandidate', () => {
  it('persists a new candidate as pending', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
      category: 'frontend',
      detectedFrom: 'src/components/RegisterForm.vue',
    });

    expect(candidate.status).toBe('pending');
    expect(candidate.text).toBe('Use ControlInput instead of raw <input>');
    expect(candidate.id).toBeTruthy();

    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(candidate.id);
  });

  it('does not create a second pending entry for a duplicate normalized text', async () => {
    await proposePatternCandidate(tmpDir, 'demo-project', { text: '  Use ControlInput  ' });
    await proposePatternCandidate(tmpDir, 'demo-project', { text: 'use controlinput' });

    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(1);
  });
});

describe('listPendingPatternCandidates', () => {
  it('returns an empty array when the project has no memory file yet', async () => {
    const pending = await listPendingPatternCandidates(tmpDir, 'unknown-project');
    expect(pending).toEqual([]);
  });
});

describe('scoped project ids', () => {
  it('sanitizes a slash-containing projectId (e.g. an npm scoped package name) into a flat file', async () => {
    await proposePatternCandidate(tmpDir, '@scope/pkg', { text: 'Use ControlInput' });

    const projectsDir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects');
    const entries = await fs.readdir(projectsDir, { withFileTypes: true });
    expect(entries.every((entry) => entry.isFile())).toBe(true);
    expect(entries.map((entry) => entry.name)).toContain('@scope-pkg.json');

    const pending = await listPendingPatternCandidates(tmpDir, '@scope/pkg');
    expect(pending).toHaveLength(1);
  });
});

describe('resolvePatternCandidate', () => {
  it('approving moves candidate text into conventions and flips status', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
    });

    const resolved = await resolvePatternCandidate(tmpDir, 'demo-project', candidate.id, 'approve');

    expect(resolved.status).toBe('approved');

    const projectPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json');
    const projectMemory = JSON.parse(await fs.readFile(projectPath, 'utf8'));
    expect(projectMemory.conventions).toContain('Use ControlInput instead of raw <input>');
    expect(projectMemory.patternCandidates.find((c) => c.id === candidate.id)?.status).toBe('approved');

    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(0);
  });

  it('rejecting flips status without touching conventions', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use snake_case for SQL columns',
    });

    const resolved = await resolvePatternCandidate(tmpDir, 'demo-project', candidate.id, 'reject');

    expect(resolved.status).toBe('rejected');

    const projectPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json');
    const projectMemory = JSON.parse(await fs.readFile(projectPath, 'utf8'));
    expect(projectMemory.conventions ?? []).not.toContain('Use snake_case for SQL columns');
    expect(projectMemory.patternCandidates.find((c) => c.id === candidate.id)?.status).toBe('rejected');
  });

  it('throws when the candidate id does not exist', async () => {
    await proposePatternCandidate(tmpDir, 'demo-project', { text: 'Something' });

    await expect(
      resolvePatternCandidate(tmpDir, 'demo-project', 'nonexistent-id', 'approve'),
    ).rejects.toThrow('Pattern candidate not found: nonexistent-id');
  });

  it('throws on an unknown decision value', async () => {
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', { text: 'Something' });

    await expect(
      resolvePatternCandidate(tmpDir, 'demo-project', candidate.id, 'maybe'),
    ).rejects.toThrow('Unknown decision: maybe');
  });
});

// Post-migration behavior (TASK-009): once v2/records.json exists (or lazy
// migration runs on first storeV2 read), pattern-candidate ops write
// derived_fact / project_rule records carrying meta.legacyStatus while still
// returning the legacy {id,text,status,...} shape.
describe('pattern candidates post-migration (v2 facade)', () => {
  async function seedLegacyProject() {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'demo-project',
        decisions: [],
        conventions: [],
        patternCandidates: [],
        sessions: [],
        updatedAt: 1713650000000,
      }, null, 2),
    );
  }

  it('propose writes a pending derived_fact record and stays deduped via v2', async () => {
    await seedLegacyProject();

    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use ControlInput instead of raw <input>',
      category: 'frontend',
    });
    await proposePatternCandidate(tmpDir, 'demo-project', { text: 'use controlinput instead of raw <input>' });

    expect(candidate.status).toBe('pending');

    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(candidate.id);

    const records = await queryRecords(tmpDir, { type: 'derived_fact', projectId: 'demo-project' });
    const record = records.find((r) => r.meta?.id === candidate.id);
    expect(record).toBeTruthy();
    expect(record.meta.legacyStatus).toBe('pending');
    expect(record.text).toBe('Use ControlInput instead of raw <input>');
  });

  it('approve flips the record to project_rule and keeps legacy file in sync', async () => {
    await seedLegacyProject();
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Use snake_case for SQL columns',
    });

    const resolved = await resolvePatternCandidate(tmpDir, 'demo-project', candidate.id, 'approve');
    expect(resolved.status).toBe('approved');

    const records = await queryRecords(tmpDir, { type: 'project_rule', projectId: 'demo-project' });
    const record = records.find((r) => r.meta?.id === candidate.id);
    expect(record).toBeTruthy();
    expect(record.meta.legacyStatus).toBe('approved');
    expect(record.provenance).toContain(`promoted-from:`);

    const projectMemory = JSON.parse(await fs.readFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'), 'utf8',
    ));
    expect(projectMemory.conventions).toContain('Use snake_case for SQL columns');
  });

  it('reject archives the derived_fact record (status=archived, legacyStatus=rejected)', async () => {
    await seedLegacyProject();
    const candidate = await proposePatternCandidate(tmpDir, 'demo-project', {
      text: 'Something to reject',
    });

    const resolved = await resolvePatternCandidate(tmpDir, 'demo-project', candidate.id, 'reject');
    expect(resolved.status).toBe('rejected');

    const records = await queryRecords(tmpDir, { projectId: 'demo-project' });
    const record = records.find((r) => r.meta?.id === candidate.id);
    expect(record).toBeTruthy();
    expect(record.status).toBe('archived');
    expect(record.meta.legacyStatus).toBe('rejected');

    const pending = await listPendingPatternCandidates(tmpDir, 'demo-project');
    expect(pending).toHaveLength(0);
  });
});
