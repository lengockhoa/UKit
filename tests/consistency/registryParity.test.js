import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C84 TASK-007 (BL-009): canonical↔mirror divergence guard for the playbook
// registry, in the style of routeResolverParity.test.js. The mirror cannot
// import src/, so this test pins the mirrored export surface, the routing
// decision table literal, and behavioral parity of resolvePlaybookId/loadRegistry.

import * as canonical from '../../src/index/playbookRegistry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(root, 'template_project', '.claude', 'ukit', 'index', 'playbook-registry.mjs');
const loadMirror = () => import(MIRROR_PATH);

describe('playbook-registry.mjs export surface stays locked to the canonical registry', () => {
  const SHARED_EXPORTS = [
    'PLAYBOOK_ID_ALIASES',
    'PLAYBOOK_ROUTING_TABLE',
    'SUB_PLAYBOOK_WORKGROUP',
    'loadRegistry',
    'readPlaybookBody',
    'resolvePlaybookId',
    'resolvePlaybookRoute',
  ];

  it('exports every shared name the callers consume', async () => {
    const mirror = await loadMirror();
    for (const name of SHARED_EXPORTS) {
      expect(
        Object.hasOwn(mirror, name) || mirror[name] !== undefined,
        `missing mirror export ${name}`,
      ).toBe(true);
    }
  });
});

describe('playbook-registry.mjs routing decision table stays locked', () => {
  it('row count, work groups, lanes and triggers are identical', async () => {
    const mirror = await loadMirror();
    expect(mirror.PLAYBOOK_ROUTING_TABLE).toHaveLength(canonical.PLAYBOOK_ROUTING_TABLE.length);
    for (let i = 0; i < canonical.PLAYBOOK_ROUTING_TABLE.length; i += 1) {
      const canonRow = canonical.PLAYBOOK_ROUTING_TABLE[i];
      const mirrorRow = mirror.PLAYBOOK_ROUTING_TABLE[i];
      expect(mirrorRow.workGroup, `row ${i} workGroup`).toBe(canonRow.workGroup);
      expect(mirrorRow.playbookId, `row ${i} playbookId`).toBe(canonRow.playbookId);
      expect(mirrorRow.lanes, `row ${i} lanes`).toEqual(canonRow.lanes);
      expect(
        mirrorRow.triggers.map((re) => re.source),
        `row ${i} triggers`,
      ).toEqual(canonRow.triggers.map((re) => re.source));
      expect(mirrorRow.discriminator.toString(), `row ${i} discriminator`)
        .toBe(canonRow.discriminator.toString());
    }
    expect(mirror.PLAYBOOK_ID_ALIASES).toEqual(canonical.PLAYBOOK_ID_ALIASES);
    // C88 FR-009: the sub-playbook work-group map is parity-locked too.
    expect(mirror.SUB_PLAYBOOK_WORKGROUP).toEqual(canonical.SUB_PLAYBOOK_WORKGROUP);
  });
});

describe('playbook-registry.mjs resolves identically (behavioral parity)', () => {
  const PROMPTS = [
    'fix the Save button',
    'how does the router pick a lane',
    'why does Save fail',
    'implement OAuth login flow',
    'create a login form',
    'the app hangs sometimes after ~10 minutes',
    'summarize this repo',
    'push to git',
    // V5-06: negated release words are a work boundary, not a ship order (canonical drifted once).
    'fix the login crash, do not release anything',
    'add a CSV export button; no deploy needed',
    'update the parser to fix the crash',
  ];

  it('resolvePlaybookId is identical on every fixture prompt', async () => {
    const mirror = await loadMirror();
    const sandbox = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ukit-registry-parity-'));
    try {
      const args = {
        executionMode: 'find-cause',
        intentMode: null,
        escalationTriggers: [],
        projectRoot: path.join(sandbox, 'project'),
        homeDir: path.join(sandbox, 'home'),
        builtinDir: path.join(root, 'template_user', 'playbooks'),
      };
      for (const promptText of PROMPTS) {
        const canonResult = await canonical.resolvePlaybookId({ ...args, promptText });
        const mirrorResult = await mirror.resolvePlaybookId({ ...args, promptText });
        expect(mirrorResult, promptText).toEqual(canonResult);
      }
    } finally {
      await fs.promises.rm(sandbox, { recursive: true, force: true });
    }
  });
});
