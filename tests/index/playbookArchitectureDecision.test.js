import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C87 TASK-C87-028 (BL-028 / SPEC FR-002): the architecture-decision playbook
// file ships, so "should we use A or B" prompts resolve a real builtin file
// instead of the degrade. The file records a decision with the alternatives
// considered and a falsifiable rationale — a fork that needs a recorded
// decision is never settled by building a spike (confusable pair vs
// `prototype`, the `!s.disposable` discriminator), and an explanation ask
// ("how does the router pick a lane") stays investigation (`!s.explanationAsk`).

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILTIN_PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
const PLAYBOOK_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'architecture-decision.md');
const VERIFICATION_MAP_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'verification-map.json');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-archdecision-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// Real builtin dir (template_user/playbooks) + empty project/user tiers so the
// fixture sees exactly the shipped files.
function routeArgs(promptText, extra = {}) {
  return {
    promptText,
    executionMode: 'map-impact',
    escalationTriggers: [],
    projectRoot,
    homeDir,
    ...extra,
  };
}

async function readShippedPlaybook() {
  return fs.readFile(PLAYBOOK_PATH, 'utf8');
}

describe('architecture-decision — routing resolves the shipped file (degrade gone)', () => {
  it('case 1 (tool fork): "should we use vitest or node:test" → playbookId + real file', async () => {
    const prompt = 'should we use vitest or node:test for the new suites';
    const route = await resolvePlaybookRoute(routeArgs(prompt));
    expect(route.playbookId).toBe('architecture-decision');
    expect(route.workGroup).toBe('architecture-decision');
    expect(route.path).toBe('direct');
    expect(route.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId(routeArgs(prompt));
    expect(resolution.playbookId).toBe('architecture-decision');
    expect(resolution.file).toBe(PLAYBOOK_PATH);
    expect(resolution.source).toBe('builtin');
  });

  it('case 1b (integration fork): "choose between REST and events" → architecture-decision', async () => {
    const route = await resolvePlaybookRoute(routeArgs('choose between REST and events for the billing pipeline'));
    expect(route.playbookId).toBe('architecture-decision');
    expect(route.playbookLoad).toBeNull();
  });
});

describe('architecture-decision — playbook file contract', () => {
  it('case 2: frontmatter + ordered decision sequence + Reply/Ask lines + word bound', async () => {
    const body = await readShippedPlaybook();
    expect(body).toMatch(/^---\n/);
    expect(body).toMatch(/^id: architecture-decision$/m);
    expect(body).toMatch(/^lanes: \[map-impact, shared-edit\]$/m);

    // Ordered steps: gather constraints → compare alternatives → record the
    // decision with alternatives + falsifiable rationale. Search sequentially
    // so preamble mentions can't satisfy the order.
    const constraintsIdx = body.search(/gather constraints/i);
    expect(constraintsIdx).not.toBe(-1);
    const compareIdx = body.slice(constraintsIdx).search(/compare/i) + constraintsIdx;
    const recordIdx = body.slice(compareIdx).search(/record the decision/i) + compareIdx;
    expect(compareIdx).toBeGreaterThan(constraintsIdx);
    expect(recordIdx).toBeGreaterThan(compareIdx);
    expect(body).toMatch(/alternatives/i);
    expect(body).toMatch(/falsifiable/i);

    // Confusable pair vs prototype is written into the file, not only the row.
    expect(body).toMatch(/spike|prototype/i);

    expect(body).toMatch(/^Reply:/m);
    expect(body).toMatch(/^Ask the human/m);

    const wordCount = body.trim().split(/\s+/).length;
    expect(wordCount).toBeLessThanOrEqual(800);
  });
});

describe('architecture-decision — verification-map row', () => {
  it('case 3: shipped verification-map carries a decision-record evidence row', async () => {
    const map = JSON.parse(await fs.readFile(VERIFICATION_MAP_PATH, 'utf8'));
    const row = map.playbooks['architecture-decision'];
    expect(row).toBeTruthy();
    expect(row.evidence.join(' ')).toMatch(/decision record/i);
    expect(row.evidence.join(' ')).toMatch(/alternatives/i);
    expect(row.expected).toMatch(/falsifiable/i);
  });
});

describe('architecture-decision — confusable-pair boundaries', () => {
  it('case 4a: "try a spike to pick between A and B" routes prototype — a spike settles the fork', async () => {
    const route = await resolvePlaybookRoute(routeArgs('try a spike to pick between A and B'));
    expect(route.workGroup).toBe('prototype');
    expect(route.playbookId).not.toBe('architecture-decision');
  });

  it('case 4b (reverse): "should we use A or B" does NOT route prototype', async () => {
    const route = await resolvePlaybookRoute(routeArgs('should we use A or B'));
    expect(route.workGroup).toBe('architecture-decision');
    expect(route.playbookId).toBe('architecture-decision');
  });

  it('case 5: "how does the router pick a lane" is an explanation ask — investigation, not a fork', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs('how does the router pick a lane', { executionMode: 'find-cause' }),
    );
    expect(route.playbookId).toBe('investigation');
    expect(route.workGroup).toBe('investigation');
  });
});

describe('architecture-decision — malformed frontmatter degrades', () => {
  it('case 6: frontmatter missing id: → frontmatterValid false + mode-only route', async () => {
    const malformedBuiltinDir = path.join(tmpDir, 'builtin');
    await fs.mkdir(malformedBuiltinDir, { recursive: true });
    await fs.writeFile(
      path.join(malformedBuiltinDir, 'architecture-decision.md'),
      '---\nlanes: [map-impact, shared-edit]\n---\nbody without an id line\n',
      'utf8',
    );

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: malformedBuiltinDir });
    const malformed = records.find((r) => r.file.endsWith('architecture-decision.md'));
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');

    const route = await resolvePlaybookRoute(
      routeArgs('should we use vitest or node:test', { builtinDir: malformedBuiltinDir }),
    );
    expect(route.playbookId).toBeNull();
    expect(route.workGroup).toBe('architecture-decision');
    expect(route.playbookLoad).toBe('missing');
    expect(route.lane).toBe('map-impact');
  });
});
