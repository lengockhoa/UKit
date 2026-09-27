import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C87 TASK-C87-033 (BL-033 / SPEC FR-005): the prototype playbook file ships, so
// "try a spike" prompts resolve a real builtin file instead of the degrade. The
// file's whole contract is the disposable spike: it answers a stated design
// question with observed evidence, then disposes or promotes the artifact — it
// never pretends to ship a feature. Confusable pairs: a fork needing a
// recorded decision stays architecture-decision (`!s.disposable`), and a spike
// ask that demands wiring/shipping is a feature ask (the wired-ship clause
// strips the disposable signal, and the prototype row itself requires it).

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILTIN_PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
const PLAYBOOK_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'prototype.md');
const VERIFICATION_MAP_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'verification-map.json');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prototype-'));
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
    executionMode: 'local-build',
    escalationTriggers: [],
    projectRoot,
    homeDir,
    ...extra,
  };
}

async function readShippedPlaybook() {
  return fs.readFile(PLAYBOOK_PATH, 'utf8');
}

describe('prototype — routing resolves the shipped file (degrade gone)', () => {
  it('case 1a (spike): "try a spike on the streaming parser" → playbookId + real file', async () => {
    const prompt = 'try a spike on the streaming parser';
    const route = await resolvePlaybookRoute(routeArgs(prompt));
    expect(route.playbookId).toBe('prototype');
    expect(route.workGroup).toBe('prototype');
    expect(route.path).toBe('direct');
    expect(route.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId(routeArgs(prompt));
    expect(resolution.playbookId).toBe('prototype');
    expect(resolution.file).toBe(PLAYBOOK_PATH);
    expect(resolution.source).toBe('builtin');
    expect(resolution.lane).toBe('local-build');
  });

  it('case 1b (fork settled by building): "cheapest way to pick between A and B: prototype it"', async () => {
    const prompt = 'cheapest way to pick between A and B: prototype it';
    const route = await resolvePlaybookRoute(routeArgs(prompt));
    expect(route.playbookId).toBe('prototype');
    expect(route.workGroup).toBe('prototype');
    expect(route.playbookLoad).toBeNull();
  });
});

describe('prototype — playbook file contract', () => {
  it('case 2: frontmatter + ordered disposable-spike sequence + Reply/Ask lines + word bound', async () => {
    const body = await readShippedPlaybook();
    expect(body).toMatch(/^---\n/);
    expect(body).toMatch(/^id: prototype$/m);
    expect(body).toMatch(/^lanes: \[local-build\]$/m);

    // Ordered steps: state the design question → cheapest experiment →
    // observed evidence → disposable/promoted verdict. Search sequentially so
    // preamble mentions can't satisfy the order.
    const questionIdx = body.search(/design question/i);
    expect(questionIdx).not.toBe(-1);
    const experimentIdx = body.slice(questionIdx).search(/cheapest/i) + questionIdx;
    const evidenceIdx = body.slice(experimentIdx).search(/observed|measure|output/i) + experimentIdx;
    const verdictIdx = body.slice(evidenceIdx).search(/verdict/i) + evidenceIdx;
    expect(experimentIdx).toBeGreaterThan(questionIdx);
    expect(evidenceIdx).toBeGreaterThan(experimentIdx);
    expect(verdictIdx).toBeGreaterThan(evidenceIdx);
    expect(body).toMatch(/disposable|throwaway/i);
    expect(body).toMatch(/promot/i);

    // The spike answers a question, it does not ship a feature — no
    // integration/ship ceremony may be demanded by the file.
    expect(body).toMatch(/does not ship|not ship|never ship/i);

    // Confusable-pair note vs architecture-decision is written into the file.
    expect(body).toMatch(/architecture-decision/i);

    expect(body).toMatch(/^Reply:/m);
    expect(body).toMatch(/^Ask the human/m);

    const wordCount = body.trim().split(/\s+/).length;
    expect(wordCount).toBeLessThanOrEqual(800);
  });
});

describe('prototype — verification-map row', () => {
  it('case 3: shipped verification-map carries the spike-receipts evidence row', async () => {
    const map = JSON.parse(await fs.readFile(VERIFICATION_MAP_PATH, 'utf8'));
    const row = map.playbooks['prototype'];
    expect(row).toBeTruthy();
    expect(row.evidence.join(' ')).toMatch(/experiment output/i);
    expect(row.evidence.join(' ')).toMatch(/verdict/i);
    expect(row.evidence.join(' ')).toMatch(/disposable/i);
    expect(row.expected).toMatch(/fork settled/i);
  });
});

describe('prototype — confusable-pair boundaries', () => {
  it('case 4a: "should we use A or B" (recorded-decision fork) routes architecture-decision, NOT prototype', async () => {
    const route = await resolvePlaybookRoute(routeArgs('should we use A or B'));
    expect(route.workGroup).toBe('architecture-decision');
    expect(route.playbookId).toBe('architecture-decision');
    expect(route.playbookId).not.toBe('prototype');
  });

  it('case 4b (reverse): "try a spike to pick between A and B" routes prototype — a spike settles the fork', async () => {
    const route = await resolvePlaybookRoute(routeArgs('try a spike to pick between A and B'));
    expect(route.workGroup).toBe('prototype');
    expect(route.playbookId).toBe('prototype');
    expect(route.playbookId).not.toBe('architecture-decision');
  });

  it('case 5: "prototype the onboarding flow and wire it into signup" routes feature-implementation, not prototype', async () => {
    // A spike ask that demands wiring is a feature ask: the wired-ship clause
    // removes the disposable signal, so the architecture-decision-style veto
    // no longer applies and the feature-implementation row claims the ask.
    const route = await resolvePlaybookRoute(routeArgs('prototype the onboarding flow and wire it into signup'));
    expect(route.workGroup).toBe('feature-implementation');
    expect(route.playbookId).toBe('feature-implementation');
    expect(route.playbookId).not.toBe('prototype');
  });
});

describe('prototype — malformed frontmatter degrades', () => {
  it('case 6: frontmatter missing lanes: → frontmatterValid false + mode-only route', async () => {
    const malformedBuiltinDir = path.join(tmpDir, 'builtin');
    await fs.mkdir(malformedBuiltinDir, { recursive: true });
    await fs.writeFile(
      path.join(malformedBuiltinDir, 'prototype.md'),
      '---\nid: prototype\n---\nbody without a lanes line\n',
      'utf8',
    );

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: malformedBuiltinDir });
    const malformed = records.find((r) => r.file.endsWith('prototype.md'));
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');

    const route = await resolvePlaybookRoute(
      routeArgs('try a spike on the streaming parser', { builtinDir: malformedBuiltinDir }),
    );
    expect(route.playbookId).toBeNull();
    expect(route.workGroup).toBe('prototype');
    expect(route.playbookLoad).toBe('missing');
    expect(route.lane).toBe('local-build');
  });
});
