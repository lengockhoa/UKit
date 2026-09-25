import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'path';
import { fileURLToPath } from 'node:url';

// TASK-001 (M06, FR-005): the shipped runtime mirror must resolve the same
// rollout verdicts as src/core/memory/memoryFlags.js — killSwitch, canary
// opt-in, malformed → 'off' — so all 3 engines suppress v2 lines identically.
import * as srcFlags from '../../src/core/memory/memoryFlags.js';
import * as mirrorFlags from '../../template_project/.claude/ukit/runtime/memory-flags.mjs';
import * as reinject from '../../template_project/.claude/ukit/runtime/reinject-context.mjs';
import * as routeTask from '../../template_project/.claude/ukit/index/route-task.mjs';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(
  PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'memory-flags.mjs',
);

const PLANES = ['eligibility', 'writer', 'index', 'decision'];

const FIXTURES = [
  { name: 'absent config', config: null },
  { name: 'empty config', config: {} },
  { name: 'non-object memoryV2', config: { memoryV2: 'nope' } },
  { name: 'defaults', config: { memoryV2: { eligibility: { stage: 'default' }, writer: { stage: 'default' }, index: { stage: 'default' }, decision: { stage: 'off' }, canaryProjects: [], killSwitch: false } } },
  { name: 'killSwitch', config: { memoryV2: { eligibility: { stage: 'default' }, writer: { stage: 'default' }, index: { stage: 'default' }, decision: { stage: 'default' }, killSwitch: true } } },
  { name: 'malformed stage', config: { memoryV2: { writer: { stage: 'turbo' } } } },
  { name: 'non-object plane', config: { memoryV2: { writer: 'shadow' } } },
  { name: 'shadow', config: { memoryV2: { eligibility: { stage: 'shadow' }, index: { stage: 'shadow' } } } },
  { name: 'canary listed', config: { memoryV2: { eligibility: { stage: 'canary' }, canaryProjects: ['p1'] } }, projectId: 'p1' },
  { name: 'canary unlisted', config: { memoryV2: { eligibility: { stage: 'canary' }, canaryProjects: ['p1'] } }, projectId: 'p2' },
  { name: 'canary empty list', config: { memoryV2: { eligibility: { stage: 'canary' }, canaryProjects: [] } }, projectId: 'p1' },
  { name: 'canary non-array list', config: { memoryV2: { eligibility: { stage: 'canary' }, canaryProjects: 'p1' } }, projectId: 'p1' },
  { name: 'killSwitch beats canary', config: { memoryV2: { eligibility: { stage: 'canary' }, canaryProjects: ['p1'], killSwitch: true } }, projectId: 'p1' },
];

describe('memory flags parity: src vs shipped mirror', () => {
  it('mirror exports the same resolver contract', () => {
    expect(typeof mirrorFlags.resolveMemoryStage).toBe('function');
    expect(typeof mirrorFlags.isMemoryPlaneLive).toBe('function');
  });

  for (const fixture of FIXTURES) {
    it(`resolveMemoryStage agrees — ${fixture.name}`, () => {
      for (const plane of PLANES) {
        const expected = srcFlags.resolveMemoryStage(fixture.config, plane, { projectId: fixture.projectId });
        const actual = mirrorFlags.resolveMemoryStage(fixture.config, plane, { projectId: fixture.projectId });
        expect(actual).toBe(expected);
      }
    });
  }

  it('isMemoryPlaneLive agrees on every stage label', () => {
    for (const stage of ['off', 'shadow', 'canary', 'default', 'bogus', null, undefined]) {
      expect(mirrorFlags.isMemoryPlaneLive(stage)).toBe(srcFlags.isMemoryPlaneLive(stage));
    }
  });

  it('mirror is self-contained — no src/ imports', async () => {
    const source = await fs.readFile(MIRROR_PATH, 'utf8');
    expect(source).not.toMatch(/from\s+['"][^'"]*src\//);
    expect(source).not.toMatch(/import\s*\([^)]*src\//);
  });
});

describe('mirror consumers suppress v2 memory lines', () => {
  let tmpDir;
  let recordsPath;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memflags-mirror-'));
    recordsPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    await fs.mkdir(path.dirname(recordsPath), { recursive: true });
    await fs.writeFile(recordsPath, JSON.stringify({
      schemaVersion: 2,
      generation: 1,
      tombstones: [],
      records: [{
        id: 'mem_abc123def456',
        type: 'project_rule',
        scope: 'repo',
        status: 'active',
        text: 'always run tests before commit',
        project_id: 'p1',
        created_at: 1,
        revision: 1,
      }],
    }));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const consumers = [
    ['reinject-context', reinject],
    ['route-task', routeTask],
  ];

  for (const [label, mod] of consumers) {
    it(`${label}: stage off omits v2 record items`, async () => {
      const items = await mod.listMemoryV2RecordItems(tmpDir, {
        config: { memoryV2: { eligibility: { stage: 'off' } } },
        projectId: 'p1',
      });
      expect(items).toEqual([]);
    });

    it(`${label}: killSwitch omits v2 record items`, async () => {
      const items = await mod.listMemoryV2RecordItems(tmpDir, {
        config: { memoryV2: { eligibility: { stage: 'default' }, killSwitch: true } },
        projectId: 'p1',
      });
      expect(items).toEqual([]);
    });

    it(`${label}: default stage keeps v2 record items`, async () => {
      const items = await mod.listMemoryV2RecordItems(tmpDir, {
        config: { memoryV2: { eligibility: { stage: 'default' } } },
        projectId: 'p1',
      });
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe('record:mem_abc123def456');
    });
  }
});
