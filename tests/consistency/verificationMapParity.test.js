import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C85 TASK-014 (BL-014), task §Test Cases case 7: canonical↔mirror parity for
// the verification-map reader, in the style of registryParity.test.js. The
// mirror (template_project/.claude/ukit/index/verification-map.mjs) cannot
// import src/, so this test pins the mirrored export surface and behavioral
// parity of load/validate/resolve/satisfy/classify/doctor-check.

import * as canonical from '../../src/index/verificationMap.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(root, 'template_project', '.claude', 'ukit', 'index', 'verification-map.mjs');
const loadMirror = () => import(MIRROR_PATH);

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

describe('verification-map.mjs export surface stays locked to the canonical reader', () => {
  it('exports every shared name the consumers rely on', async () => {
    const mirror = await loadMirror();
    for (const name of SHARED_EXPORTS) {
      expect(
        Object.hasOwn(mirror, name) || mirror[name] !== undefined,
        `missing mirror export ${name}`,
      ).toBe(true);
    }
    expect(mirror.ARTIFACT_CLASSES).toEqual(canonical.ARTIFACT_CLASSES);
  });
});

describe('verification-map.mjs resolves identically (behavioral parity)', () => {
  const MAP = {
    version: 1,
    playbooks: {
      'small-feature': {
        launch: 'l', doctor: 'd', drive: 'dr', expected: 'e',
        evidence: ['ev'], cleanup: 'c',
      },
    },
    artifactClasses: {
      ui: { check: 'ui check', harness: { packageScript: 'test:ui' }, fallback: 'ui fb', evidenceRequired: ['render-observation|io-case'] },
      cli: { check: 'cli check', harness: { packageScript: 'test:cli' }, fallback: 'cli fb', evidenceRequired: ['io-case'] },
      docs: { check: 'docs check', fallback: 'docs fb', evidenceRequired: [] },
      config: { check: 'cfg check', fallback: 'cfg fb', evidenceRequired: [] },
    },
  };

  it('recipeForArtifact identical on every class × playbook pair', async () => {
    const mirror = await loadMirror();
    for (const artifactClass of ['ui', 'cli', 'docs', 'config', 'unknown-class', null]) {
      for (const playbookId of ['small-feature', 'missing-playbook', null]) {
        const canonResult = await canonical.recipeForArtifact({ playbookId, artifactClass, map: MAP });
        const mirrorResult = await mirror.recipeForArtifact({ playbookId, artifactClass, map: MAP });
        expect(mirrorResult, `${playbookId}×${artifactClass}`).toEqual(canonResult);
      }
    }
  });

  it('classify + validate + doctor + satisfy identical', async () => {
    const mirror = await loadMirror();
    const diffs = [
      ['src/components/A.jsx'], ['bin/tool', 'x.js'], ['docs/A.md', 'README.md'],
      ['a.json', 'b.yaml'], ['src/x.js'], ['yarn.lock'], [], null,
    ];
    for (const changedPaths of diffs) {
      expect(mirror.classifyArtifactClass(changedPaths), JSON.stringify(changedPaths))
        .toBe(canonical.classifyArtifactClass(changedPaths));
    }
    for (const candidate of [MAP, {}, { version: 2 }, null, { version: 1, playbooks: { x: {} }, artifactClasses: {} }]) {
      expect(mirror.validateVerificationMap(candidate), JSON.stringify(candidate)?.slice(0, 60))
        .toEqual(canonical.validateVerificationMap(candidate));
    }
    const scripts = { 'test:cli': 't' };
    expect(mirror.doctorRecipeCheck({ map: MAP, packageJsonScripts: scripts }))
      .toEqual(canonical.doctorRecipeCheck({ map: MAP, packageJsonScripts: scripts }));
    expect(mirror.doctorRecipeCheck({ map: null, packageJsonScripts: scripts }))
      .toEqual(canonical.doctorRecipeCheck({ map: null, packageJsonScripts: scripts }));
    const ledger = {
      receipts: [
        { kind: 'verification', success: true, evidence: { class: 'io-case' } },
        { kind: 'playbook-finding', success: true, class: 'render-observation', status: 'satisfied' },
      ],
    };
    for (const token of ['io-case', 'render-observation|io-case', 'doc-render', '']) {
      expect(mirror.receiptEvidenceSatisfied(token, ledger), token)
        .toBe(canonical.receiptEvidenceSatisfied(token, ledger));
    }
  });

  it('loadVerificationMap resolves the same map from the same tier tree', async () => {
    const mirror = await loadMirror();
    const sandbox = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ukit-vmap-parity-'));
    try {
      const projectRoot = path.join(sandbox, 'project');
      const mapDir = path.join(projectRoot, '.ukit', 'playbooks');
      await fs.promises.mkdir(mapDir, { recursive: true });
      await fs.promises.writeFile(path.join(mapDir, 'verification-map.json'), JSON.stringify(MAP));
      const options = { projectRoot, homeDir: path.join(sandbox, 'home'), builtinPath: path.join(sandbox, 'none.json') };
      const [a, b] = await Promise.all([
        canonical.loadVerificationMap(options),
        mirror.loadVerificationMap(options),
      ]);
      expect(b).toEqual(a);
      expect(a.artifactClasses.ui.check).toBe('ui check');
    } finally {
      await fs.promises.rm(sandbox, { recursive: true, force: true });
    }
  });
});
