import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute, ROUTE_EXECUTION_MODES } from '../../src/index/taskRouting.js';
import { isSharedImpactFile } from '../../src/index/impactCatalog.js';
import { V3_ROUTE_CORPUS } from '../fixtures/v3RouteCorpus.js';

let tmpDir;

async function createRouteFixtureFile(relativePath, contents = 'export default true;\n') {
  const absolutePath = path.join(tmpDir, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

// Same seeded project shape as seedOrchestrationLadderFixtureProject in
// taskRouting.test.js (helpers are per-file here), plus the db/migrations tree
// the corpus' schema-change cases target.
async function seedV3RouteCorpusFixtureProject() {
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({
      packageManager: 'yarn@1.22.22',
      scripts: {
        test: 'vitest',
        lint: 'eslint .',
        typecheck: 'tsc --noEmit',
      },
    }, null, 2),
    'utf8',
  );

  await createRouteFixtureFile('src/core/fileOps.js', 'export function writeFileAtomic(input) { return input; }\n');
  await createRouteFixtureFile('src/core/applyPlan.js', 'export function applyPlan(plan) { return plan; }\n');
  await createRouteFixtureFile('src/pages/AdminHome.js', 'export function AdminHome() { return true; }\n');
  await createRouteFixtureFile('src/api/auth/login.js', 'export async function login() { return { ok: true }; }\n');
  await createRouteFixtureFile('src/db/migrations/001_init.sql', 'CREATE TABLE sessions (id text);\n');
  await createRouteFixtureFile('src/db/migrations/002_drop_sessions.sql', 'DROP TABLE sessions;\n');
  await createRouteFixtureFile('.claude/hooks/skill-router.sh', '#!/bin/bash\necho skill-router\n');
  await createRouteFixtureFile('templates/.claude/ukit/runtime/reinject-context.mjs', 'export function reinject() { return true; }\n');
  await createRouteFixtureFile('templates/.claude/ukit/index/route-task.mjs', 'export function routeTask() { return true; }\n');
  await createRouteFixtureFile('templates/ukit/storage/config.json', '{ "version": "1.4.2" }\n');

  await buildCodeIndex({ rootDir: tmpDir });
}

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-v3-route-corpus-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await seedV3RouteCorpusFixtureProject();
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// SPEC FR-003 detector table, mirrored literally so the corpus' declared
// expectedRiskFloor values are locked to the same semantics TASK-002 implements
// and TASK-007 asserts. Keep in fixed table order.
const FLOOR_RAISING_DETECTORS = [
  ['security-sensitive', (entry) => /\b(auth|security|token|permission|secret|credential|password|vulnerab|exploit|xss|injection)\b/i
    .test(`${entry.prompt}\n${entry.commandText ?? ''}`)],
  ['shared-impact', (entry) => isSharedImpactFile(entry.targetFile)
    || entry.expectedMode === 'shared-edit'
    || entry.expectedMode === 'map-impact'],
  ['public-contract', (entry) => (entry.targetFile != null
      && /(^|\/)(package\.json|manifests\/|.*\.d\.ts$|(^|\/)api\/|openapi|swagger)/i.test(entry.targetFile))
    || /\b(public api|breaking change|api contract|semver)\b/i.test(entry.prompt)],
  ['schema-change', (entry) => (entry.targetFile != null
      && /(^|\/)(migrations?|db|database|prisma|schema)/i.test(entry.targetFile))
    || /\b(migration|migrate|schema|alter table|add column|drop column)\b/i.test(entry.prompt)],
  ['destructive-action', (entry) => /\b(delete|drop|truncate|destroy|wipe|uninstall|rm -rf|purge)\b/i
    .test(`${entry.prompt}\n${entry.commandText ?? ''}`)],
  ['cross-engine', (entry) => {
    const text = String(entry.prompt ?? '').toLowerCase();
    const engineHits = ['claude code', 'codex', 'omp']
      .filter((engine) => new RegExp(`\\b${engine.replace(' ', '[- ]')}\\b`).test(text)).length;
    return engineHits >= 2
      || /\bcross[- ]engine\b/.test(text)
      || /\ball engines\b/.test(text)
      || (entry.targetFile != null && /^templates\/\.(claude|codex|omp)\//.test(entry.targetFile));
  }],
];

function computeFloorCodes(entry) {
  return FLOOR_RAISING_DETECTORS
    .filter(([, detector]) => detector(entry))
    .map(([code]) => code);
}

// A hidden-impact escalation case: the prompt reads like a local edit (no
// shared/impact wording) while the target file is on the shared-impact list.
function isHiddenImpactCase(entry) {
  return isSharedImpactFile(entry.targetFile)
    && !/\b(shared|impact|mirror|adapter|affected|across)\b/i.test(entry.prompt);
}

describe('V3_ROUTE_CORPUS', () => {
  it('has a valid shape on every entry', () => {
    expect(Array.isArray(V3_ROUTE_CORPUS)).toBe(true);
    expect(V3_ROUTE_CORPUS.length).toBeGreaterThanOrEqual(28);

    for (const entry of V3_ROUTE_CORPUS) {
      expect(typeof entry.name, entry.name).toBe('string');
      expect(entry.name.length, entry.name).toBeGreaterThan(0);
      expect(['en', 'vi'], entry.name).toContain(entry.lang);
      expect(typeof entry.prompt, entry.name).toBe('string');
      expect(entry.prompt.length, entry.name).toBeGreaterThan(0);
      expect(
        entry.targetFile === null || typeof entry.targetFile === 'string',
        entry.name,
      ).toBe(true);
      if (entry.commandText !== undefined) {
        expect(typeof entry.commandText, entry.name).toBe('string');
      }
      expect(ROUTE_EXECUTION_MODES, entry.name).toContain(entry.expectedMode);
      expect(['none', 'high-risk'], entry.name).toContain(entry.expectedRiskFloor);
      expect(typeof entry.expectedFastPathEligible, entry.name).toBe('boolean');
    }
  });

  it('meets the SPEC FR-007 coverage minimums', () => {
    const laneCounts = new Map();
    for (const entry of V3_ROUTE_CORPUS) {
      laneCounts.set(entry.expectedMode, (laneCounts.get(entry.expectedMode) ?? 0) + 1);
    }
    for (const mode of ROUTE_EXECUTION_MODES) {
      expect(laneCounts.get(mode) ?? 0, `lane ${mode}`).toBeGreaterThanOrEqual(2);
    }

    // ≥1 case per floor-raising reason code, computed through the mirrored
    // FR-003 detector table so coverage tracks the real semantics.
    for (const [code] of FLOOR_RAISING_DETECTORS) {
      const hits = V3_ROUTE_CORPUS.filter((entry) => computeFloorCodes(entry).includes(code));
      expect(hits.length, `reason code ${code}`).toBeGreaterThanOrEqual(1);
    }

    // Declared floors must match the mirrored detector semantics exactly.
    for (const entry of V3_ROUTE_CORPUS) {
      const floor = computeFloorCodes(entry).length > 0 ? 'high-risk' : 'none';
      expect(entry.expectedRiskFloor, entry.name).toBe(floor);
    }

    const viCases = V3_ROUTE_CORPUS.filter((entry) => entry.lang === 'vi');
    expect(viCases.length).toBeGreaterThanOrEqual(4);
    for (const floor of ['none', 'high-risk']) {
      expect(
        viCases.filter((entry) => entry.expectedRiskFloor === floor).length,
        `vi floor ${floor}`,
      ).toBeGreaterThanOrEqual(1);
    }

    expect(
      V3_ROUTE_CORPUS.filter((entry) => entry.expectedFastPathEligible).length,
    ).toBeGreaterThanOrEqual(3);

    expect(
      V3_ROUTE_CORPUS.filter(isHiddenImpactCase).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('classifies every case to its expectedMode through deriveTaskRoute', async () => {
    for (const entry of V3_ROUTE_CORPUS) {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: entry.prompt,
        commandText: entry.commandText ?? '',
        targetFile: entry.targetFile,
        commandNamespace: '.codex',
      });

      expect(route.routingContext.executionMode, entry.name).toBe(entry.expectedMode);
      expect(route.routeSummary.executionMode, entry.name).toBe(entry.expectedMode);
    }
  });

  it('locks expectedRiskFloor and expectedFastPathEligible against staged deriveTaskRoute', async () => {
    // TASK-007: both risk stages on so routeSummary carries riskFloor + fastPath.
    const runtimeConfig = {
      routing: {
        rigor: { stage: 'shadow' },
        fastPath: { stage: 'shadow' },
      },
    };
    for (const entry of V3_ROUTE_CORPUS) {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: entry.prompt,
        commandText: entry.commandText ?? '',
        targetFile: entry.targetFile,
        commandNamespace: '.codex',
        runtimeConfig,
      });

      expect(route.routeSummary.riskFloor?.floor, entry.name).toBe(entry.expectedRiskFloor);
      expect(route.routeSummary.fastPath?.eligible, entry.name).toBe(entry.expectedFastPathEligible);
    }
  });

  it('has no duplicate case names', () => {
    const names = V3_ROUTE_CORPUS.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps floor/eligibility self-consistent', () => {
    for (const entry of V3_ROUTE_CORPUS) {
      if (entry.expectedFastPathEligible) {
        expect(entry.expectedRiskFloor, entry.name).toBe('none');
        expect(['tiny-fix', 'local-fix'], entry.name).toContain(entry.expectedMode);
      }
    }
  });
});
