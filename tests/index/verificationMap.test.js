import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C85 TASK-014 (BL-014): the verification-map reader is the single query
// surface for shell (verification-guard.sh via the .mjs twin) and node
// (stop-coordinator.mjs, ukit doctor) consumers. Cases from task §Test Cases:
//   1 happy:   3 artifact classes × 2 playbooks → right recipe + receipt class
//   4 edge:    recipe demands a harness absent from package.json → fallback
//              receipt spec + doctor warning row data, zero fabricated commands
//   5 edge:    artifact class not in the map → recipeForArtifact → null
//   6 edge:    malformed map → load fails closed to null + doctor mapAbsent
//   7 pair:    canonical exports identical recipe resolution to the mirror

import * as canonical from '../../src/index/verificationMap.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(root, 'template_project', '.claude', 'ukit', 'index', 'verification-map.mjs');
const SHIPPED_MAP_PATH = path.join(root, 'template_user', 'playbooks', 'verification-map.json');
const loadMirror = () => import(MIRROR_PATH);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vmap-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeProjectMap(mapContent) {
  const target = path.join(tmpDir, '.ukit', 'playbooks', 'verification-map.json');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, typeof mapContent === 'string' ? mapContent : JSON.stringify(mapContent), 'utf8');
  return target;
}

const FIXTURE_MAP = {
  version: 1,
  playbooks: {
    'small-feature': {
      launch: 'single-surface',
      doctor: 'harness exists?',
      drive: 'implement + wire + render/run',
      expected: 'slice works',
      evidence: ['render-observation or IO-case receipt'],
      cleanup: 'remove scaffolds',
    },
    'bug-fix': {
      launch: 'reproducible',
      doctor: 'repro reachable',
      drive: 'repro → fix → re-verify',
      expected: 'repro passes',
      evidence: ['repro pair'],
      cleanup: 'notes kept',
    },
  },
  artifactClasses: {
    ui: {
      check: 'render via test:ui',
      harness: { packageScript: 'test:ui' },
      fallback: 'receipt class `render-observation`',
      evidenceRequired: ['render-observation|io-case'],
    },
    cli: {
      check: 'run via test:cli',
      harness: { packageScript: 'test:cli' },
      fallback: 'receipt class `io-case`',
      evidenceRequired: ['io-case'],
    },
    docs: {
      check: 'skim rendered prose',
      fallback: 'receipt class `doc-render`',
      evidenceRequired: [],
    },
  },
};

describe('verification-map data file (task §Target Files)', () => {
  it('ships at template_user/playbooks/verification-map.json and validates', async () => {
    const raw = await fs.readFile(SHIPPED_MAP_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    expect(parsed.version).toBe(1);
    expect(canonical.validateVerificationMap(parsed).ok).toBe(true);
  });

  it('carries all 15 ARCH work-group rows verbatim + the 4 artifact classes', async () => {
    const parsed = JSON.parse(await fs.readFile(SHIPPED_MAP_PATH, 'utf8'));
    const expectedGroups = [
      'small-feature', 'feature-implementation', 'bug-fix', 'investigation',
      'refactor', 'performance', 'runtime-forensics', 'architecture-decision',
      'prototype', 'migration', 'verification', 'skill-evaluation',
      'session-pickup', 'autonomous-run', 'release',
    ];
    expect(Object.keys(parsed.playbooks).sort()).toEqual(expectedGroups.sort());
    for (const row of Object.values(parsed.playbooks)) {
      for (const key of ['launch', 'doctor', 'drive', 'expected', 'cleanup']) {
        expect(typeof row[key], `row key ${key}`).toBe('string');
        expect(row[key].trim().length).toBeGreaterThan(0);
      }
      expect(Array.isArray(row.evidence)).toBe(true);
      expect(row.evidence.length).toBeGreaterThan(0);
    }
    expect(Object.keys(parsed.artifactClasses).sort()).toEqual(['cli', 'config', 'docs', 'ui']);
  });
});

describe('recipeForArtifact — case 1: 3 artifact classes × 2 playbooks', () => {
  const PLAYBOOKS = ['small-feature', 'bug-fix'];
  const EXPECTED = {
    ui: { receiptClasses: ['render-observation', 'io-case'], check: 'render via test:ui' },
    cli: { receiptClasses: ['io-case'], check: 'run via test:cli' },
    docs: { receiptClasses: [], check: 'skim rendered prose' },
  };

  it.each(PLAYBOOKS.flatMap((playbookId) =>
    Object.entries(EXPECTED).map(([artifactClass, expected]) => ({ playbookId, artifactClass, expected })),
  ))(
    '$playbookId × $artifactClass resolves the class recipe + playbook row',
    async ({ playbookId, artifactClass, expected }) => {
      const recipe = await canonical.recipeForArtifact({
        playbookId,
        artifactClass,
        map: FIXTURE_MAP,
      });
      expect(recipe).not.toBeNull();
      expect(recipe.artifactClass).toBe(artifactClass);
      expect(recipe.playbookId).toBe(playbookId);
      expect(recipe.check).toBe(expected.check);
      expect(recipe.fallback).toBeTruthy();
      // Every required receipt class (incl. anyOf alternatives) is the expected set.
      const classes = recipe.evidenceRequired.flatMap((token) => token.split('|'));
      expect(classes.sort()).toEqual([...expected.receiptClasses].sort());
      // The routed playbook row rides along for observability.
      expect(recipe.playbook?.launch).toBe(FIXTURE_MAP.playbooks[playbookId].launch);
    },
  );
});

describe('recipeForArtifact — case 5: unknown/absent class', () => {
  it('unknown class → null (pre-map behavior)', async () => {
    expect(await canonical.recipeForArtifact({
      playbookId: 'small-feature', artifactClass: 'database', map: FIXTURE_MAP,
    })).toBeNull();
    expect(await canonical.recipeForArtifact({
      playbookId: 'small-feature', artifactClass: null, map: FIXTURE_MAP,
    })).toBeNull();
  });

  it('unknown playbookId still resolves the class recipe (playbook observability is null)', async () => {
    const recipe = await canonical.recipeForArtifact({
      playbookId: 'no-such-playbook', artifactClass: 'ui', map: FIXTURE_MAP,
    });
    expect(recipe).not.toBeNull();
    expect(recipe.playbook).toBeNull();
    expect(recipe.evidenceRequired).toEqual(['render-observation|io-case']);
  });
});

describe('receiptEvidenceSatisfied — anyOf + satisfied/failed semantics', () => {
  it('anyOf token satisfied by either attested class', () => {
    expect(canonical.receiptEvidenceSatisfied('render-observation|io-case', {
      receipts: [{ kind: 'verification', success: true, evidence: { class: 'io-case' } }],
    })).toBe(true);
    expect(canonical.receiptEvidenceSatisfied('render-observation|io-case', {
      receipts: [{ kind: 'verification', success: true, evidence: { class: 'render-observation' } }],
    })).toBe(true);
    expect(canonical.receiptEvidenceSatisfied('render-observation|io-case', {
      receipts: [{ kind: 'verification', success: true }],
    })).toBe(false);
  });

  it('a failed receipt and a missing finding never satisfy', () => {
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [{ kind: 'verification', success: false, evidence: { class: 'io-case' } }],
    })).toBe(false);
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' }],
    })).toBe(false);
  });

  it('a satisfied playbook-finding banks the class', () => {
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' }],
    })).toBe(true);
  });

  it('the latest finding governs — a missing finding revokes an earlier satisfied', () => {
    // C85-014 review (fix round): `.some` over receipt history kept a satisfied
    // finding satisfying forever — a later 'missing' observation could never
    // revoke it. Receipts fold by class; the LAST status wins.
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [
        { kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' },
        { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
      ],
    })).toBe(false);
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [
        { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
        { kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' },
      ],
    })).toBe(true);
  });

  it('the banked playbookFindings status is authoritative once its receipt evicts', () => {
    // The ledger banks latest-per-class statuses outside the evictable receipt
    // window — the bank must satisfy (and revoke) even with no matching
    // receipt left in the window.
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [],
      playbookFindings: { 'io-case': { status: 'satisfied' } },
    })).toBe(true);
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' }],
      playbookFindings: { 'io-case': { status: 'missing' } },
    })).toBe(false);
    // An attested evidence.class is direct proof — the guard would not have
    // banked 'missing' had it observed the attestation, so it still satisfies.
    expect(canonical.receiptEvidenceSatisfied('io-case', {
      receipts: [
        { kind: 'verification', success: true, evidence: { class: 'io-case' } },
        { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
      ],
      playbookFindings: { 'io-case': { status: 'missing' } },
    })).toBe(true);
  });
});

describe('doctorRecipeCheck — case 4: absent harness → fallback receipt, never fabricated', () => {
  it('names the missing script + fallback receipt spec', () => {
    const result = canonical.doctorRecipeCheck({
      map: FIXTURE_MAP,
      packageJsonScripts: { test: 'vitest', 'test:cli': 'vitest tests/cli' },
    });
    expect(result.mapAbsent).toBe(false);
    expect(result.checked).toBe(2); // ui + cli declare harnesses
    expect(result.missing).toHaveLength(1);
    expect(result.missing[0].artifactClass).toBe('ui');
    expect(result.missing[0].script).toBe('test:ui');
    expect(result.missing[0].fallback).toContain('render-observation');
  });

  it('all harnesses present → zero missing', () => {
    const result = canonical.doctorRecipeCheck({
      map: FIXTURE_MAP,
      packageJsonScripts: { 'test:ui': 'x', 'test:cli': 'y' },
    });
    expect(result.missing).toEqual([]);
  });
});

describe('load fails closed — case 6: malformed/absent map', () => {
  it('bad JSON → map null + reason names invalid-json (builtin tier absent)', async () => {
    await writeProjectMap('{not json');
    const options = { projectRoot: tmpDir, homeDir: tmpDir, builtinPath: path.join(tmpDir, 'absent.json') };
    const report = await canonical.inspectVerificationMap(options);
    expect(report.map).toBeNull();
    expect(report.reason).toContain('invalid-json');
    expect(await canonical.loadVerificationMap(options)).toBeNull();
  });

  it('missing required keys → map null + validation reason', async () => {
    await writeProjectMap({ version: 1, playbooks: {}, artifactClasses: {} });
    const report = await canonical.inspectVerificationMap({ projectRoot: tmpDir, homeDir: tmpDir, builtinPath: path.join(tmpDir, 'absent.json') });
    expect(report.map).toBeNull();
    expect(report.reason).toContain('missing-playbooks');
  });

  it('absent everywhere → map null + doctor mapAbsent', async () => {
    const report = await canonical.inspectVerificationMap({ projectRoot: tmpDir, homeDir: tmpDir, builtinPath: path.join(tmpDir, 'absent.json') });
    expect(report.map).toBeNull();
    expect(report.reason).toBe('no-map');
    const doctor = canonical.doctorRecipeCheck({ map: report.map, packageJsonScripts: {} });
    expect(doctor.mapAbsent).toBe(true);
    expect(doctor.missing).toEqual([]);
  });

  it('malformed project tier cannot shadow a valid user tier', async () => {
    await writeProjectMap('{bad');
    const userDir = path.join(tmpDir, 'home');
    await fs.mkdir(path.join(userDir, '.ukit', 'playbooks'), { recursive: true });
    await fs.writeFile(path.join(userDir, '.ukit', 'playbooks', 'verification-map.json'), JSON.stringify(FIXTURE_MAP));
    const map = await canonical.loadVerificationMap({ projectRoot: tmpDir, homeDir: userDir });
    expect(map).not.toBeNull();
    expect(map.artifactClasses.ui).toBeDefined();
  });
});

describe('classifyArtifactClass — diff → class', () => {
  it('UI surface wins on any UI path; explicit CLI surfaces classify cli', () => {
    expect(canonical.classifyArtifactClass(['src/components/SearchList.jsx'])).toBe('ui');
    expect(canonical.classifyArtifactClass(['src/pages/Home.tsx', 'README.md'])).toBe('ui');
    expect(canonical.classifyArtifactClass(['bin/ukit', 'src/cli/commands/doctor.js'])).toBe('cli');
    expect(canonical.classifyArtifactClass(['scripts/deploy.sh'])).toBe('cli');
  });

  it('docs-only and config-only diffs classify by whole-set; plain code → null', () => {
    expect(canonical.classifyArtifactClass(['docs/PROJECT.md', 'README.md'])).toBe('docs');
    expect(canonical.classifyArtifactClass(['.claude/settings.json', 'config/app.yaml'])).toBe('config');
    expect(canonical.classifyArtifactClass(['src/index/taskRouting.js'])).toBeNull();
    expect(canonical.classifyArtifactClass([])).toBeNull();
    expect(canonical.classifyArtifactClass(null)).toBeNull();
  });

  it('C-quoted porcelain entries classify on the unquoted path', () => {
    // C85-014 review (fix round): `git status --porcelain` C-quotes paths with
    // spaces/non-ASCII — the trailing quote must be stripped before the class
    // regexes run or the path silently misclassifies to null (recipe skipped).
    expect(canonical.classifyArtifactClass(['"src/My Widget.jsx"'])).toBe('ui');
    expect(canonical.classifyArtifactClass(['"app config.yaml"'])).toBe('config');
    // Quoted rename: "old.jsx" -> "src/New Widget.jsx" — destination wins.
    expect(canonical.classifyArtifactClass(['"old.jsx" -> "src/New Widget.jsx"'])).toBe('ui');
  });
});

describe('canonical ↔ mirror parity (case 7 reader behavior)', () => {
  const SHARED_EXPORTS = [
    'ARTIFACT_CLASSES',
    'verificationMapCandidatePaths',
    'validateVerificationMap',
    'inspectVerificationMap',
    'loadVerificationMap',
    'recipeForArtifact',
    'receiptEvidenceSatisfied',
    'doctorRecipeCheck',
    'classifyArtifactClass',
    'loadVerificationMapSync',
  ];

  it('mirror exports the identical surface', async () => {
    const mirror = await loadMirror();
    for (const name of SHARED_EXPORTS) {
      expect(typeof mirror[name], `missing mirror export ${name}`).not.toBe('undefined');
    }
  });

  it('identical recipe resolution + classification + doctor check', async () => {
    const mirror = await loadMirror();
    for (const artifactClass of ['ui', 'cli', 'docs', 'config', 'database']) {
      for (const playbookId of ['small-feature', 'no-such-playbook']) {
        const a = await canonical.recipeForArtifact({ playbookId, artifactClass, map: FIXTURE_MAP });
        const b = await mirror.recipeForArtifact({ playbookId, artifactClass, map: FIXTURE_MAP });
        expect(b, `${playbookId}×${artifactClass}`).toEqual(a);
      }
    }
    const diffs = [
      ['src/components/A.jsx'], ['bin/tool'], ['docs/X.md'], ['a.json'], ['src/x.js'], [],
    ];
    for (const changedPaths of diffs) {
      expect(mirror.classifyArtifactClass(changedPaths), JSON.stringify(changedPaths))
        .toBe(canonical.classifyArtifactClass(changedPaths));
    }
    expect(
      mirror.doctorRecipeCheck({ map: FIXTURE_MAP, packageJsonScripts: {} }),
    ).toEqual(canonical.doctorRecipeCheck({ map: FIXTURE_MAP, packageJsonScripts: {} }));
    expect(
      mirror.validateVerificationMap(FIXTURE_MAP),
    ).toEqual(canonical.validateVerificationMap(FIXTURE_MAP));
  });
});
