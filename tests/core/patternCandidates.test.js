import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  proposePatternCandidate,
  listPendingPatternCandidates,
  resolvePatternCandidate,
} from '../../src/core/memory/store.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-pattern-candidates-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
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
