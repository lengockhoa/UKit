import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runProjectHygiene } from '../../src/core/memory/store.js';

const DAY_MS = 24 * 60 * 60 * 1000;

let tmpDir;
let projectsDir;

function oldSession(id, daysAgo) {
  return {
    id,
    projectId: 'demo-project',
    startedAt: Date.now() - daysAgo * DAY_MS,
    endedAt: Date.now() - daysAgo * DAY_MS,
    summary: `session ${id}`,
  };
}

async function seedProjectMemory(sessionIds) {
  const memory = {
    id: 'demo-project',
    name: 'Demo Project',
    decisions: [],
    sessions: sessionIds.map((id) => oldSession(id, 40)),
    updatedAt: Date.now(),
  };
  await fs.writeFile(path.join(projectsDir, 'demo-project.json'), JSON.stringify(memory, null, 2));
}

async function readArchive() {
  const raw = await fs.readFile(path.join(projectsDir, 'demo-project.archive.json'), 'utf8');
  return JSON.parse(raw);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-archive-bound-'));
  projectsDir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects');
  await fs.mkdir(projectsDir, { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ memory: { archiveAfterDays: 1, maxSessions: 1, maxArchivedSessions: 5 } }, null, 2),
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('session archive bound (BUG-C23-11)', () => {
  it('caps the archive at maxArchivedSessions and evicts the oldest entries', async () => {
    await seedProjectMemory(['a1', 'a2', 'a3']);
    await runProjectHygiene(tmpDir, 'demo-project');

    await seedProjectMemory(['b1', 'b2', 'b3']);
    await runProjectHygiene(tmpDir, 'demo-project');

    const archive = await readArchive();
    expect(archive.sessions.length).toBeLessThanOrEqual(5);
    // oldest entry evicted
    expect(archive.sessions.some((s) => s.id === 'a1')).toBe(false);
    // newest retained
    expect(archive.sessions.some((s) => s.id === 'b3')).toBe(true);
  });

  it('stays bounded across many hygiene runs', async () => {
    for (let round = 0; round < 6; round += 1) {
      await seedProjectMemory([`r${round}-1`, `r${round}-2`, `r${round}-3`]);
      await runProjectHygiene(tmpDir, 'demo-project');
    }

    const archive = await readArchive();
    expect(archive.sessions.length).toBeLessThanOrEqual(5);
    expect(archive.sessions.some((s) => s.id === 'r5-3')).toBe(true);
    expect(archive.sessions.some((s) => s.id === 'r0-1')).toBe(false);
  });
});
