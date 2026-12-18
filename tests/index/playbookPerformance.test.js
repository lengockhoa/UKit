import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C86 TASK-C86-022 (BL-022 / SPEC FR-004, §14): the performance playbook file
// ships and unmeasured slowness stops resolving `performance`. The contract:
// "X is slow" + a measurable symptom (number, baseline, harness) routes
// playbookId performance to a real builtin file whose sequence is
// baseline → trace → improve → re-measure on the same harness, ending in a
// measured delta. "X is slow" with no measurable signal routes investigation
// instead — measure before you optimize. Live/intermittent symptoms stay
// runtime-forensics (confusable pair 3). PB-U04 hillclimb stays deferred —
// not absorbed into this file.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILTIN_PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
const PLAYBOOK_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'performance.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-perf-'));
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

describe('performance — measured slowness resolves the shipped file', () => {
  it('case 1: "takes ~4s" → playbookId performance + real builtin file, playbookLoad clear', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs('the search endpoint takes ~4s, make it faster'),
    );
    expect(route.playbookId).toBe('performance');
    expect(route.workGroup).toBe('performance');
    expect(route.lane).toBe('local-build');
    expect(route.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId(
      routeArgs('the search endpoint takes ~4s, make it faster'),
    );
    expect(resolution.playbookId).toBe('performance');
    expect(resolution.file).toBe(PLAYBOOK_PATH);
    expect(resolution.source).toBe('builtin');
  });
});

describe('performance — playbook file contract', () => {
  it('case 2: frontmatter id/lanes, baseline→trace→improve→re-measure, measured-delta finish, redirect lines', async () => {
    const raw = await readShippedPlaybook();
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toMatch(/^id: performance$/m);
    expect(raw).toMatch(/^lanes: \[local-build, find-cause\]$/m);

    // baseline → trace → improve → re-measure sequence (verification-map
    // recipe PB: the same harness carries both measurements).
    expect(raw).toMatch(/baseline/i);
    expect(raw).toMatch(/trace|instrument|profile/i);
    expect(raw).toMatch(/improve|optimi[sz]e/i);
    expect(raw).toMatch(/re-measure|remeasure|same harness/i);

    // Finish predicate: measured delta ≥ stated margin — numbers, not vibes.
    expect(raw).toMatch(/measured delta|delta ≥|stated margin/i);

    // Boundary lines: unmeasured asks redirect to investigation; live/
    // intermittent symptoms redirect to runtime-forensics; PB-U04 hillclimb
    // is a follow-on run, not absorbed.
    expect(raw).toMatch(/investigation/i);
    expect(raw).toMatch(/runtime-forensics|forensics/i);

    // Reply: + Ask the human contract lines (shipped-format convention).
    expect(raw).toMatch(/^Reply:/m);
    expect(raw).toMatch(/^Ask the human only for:/m);

    // ≤ ~800 words (SPEC playbook size budget).
    const words = raw.trim().split(/\s+/).length;
    expect(words).toBeLessThanOrEqual(800);
  });
});

describe('performance — unmeasured slowness + confusable boundaries', () => {
  it('case 3 (boundary): "the app feels slow" — no measurable signal → investigation, NOT performance', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs('the app feels slow'),
    );
    expect(route.playbookId).toBe('investigation');
    expect(route.workGroup).toBe('investigation');

    const resolution = await resolvePlaybookId(
      routeArgs('the app feels slow'),
    );
    expect(resolution.playbookId).toBe('investigation');
  });

  it('case 4 (confusable pair): live/intermittent symptom → runtime-forensics, not performance', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs('the app freezes sometimes for ~10 min'),
    );
    expect(route.playbookId).toBe('runtime-forensics');
    expect(route.workGroup).toBe('runtime-forensics');
  });

  it('case 5 (boundary): measurable but a defect — defect ask stays bug-fix; unmeasured defect stays investigation', async () => {
    // An ordered fix with a repro surface is bug-fix/perf split on the defect
    // side: the repro claims bug-fix regardless of slowness vocabulary.
    const defect = await resolvePlaybookRoute(
      routeArgs('fix the endpoint — it returns wrong results and is slow'),
    );
    expect(defect.playbookId).toBe('bug-fix');

    // Same symptom without a change verb and without measurement: the
    // unmeasured-slowness discriminator still routes investigation, so the
    // defect is characterized before anyone optimizes.
    const unmeasured = await resolvePlaybookRoute(
      routeArgs('the endpoint returns wrong results and is slow'),
    );
    expect(unmeasured.playbookId).toBe('investigation');

    // Measurable defect symptom with no fix order still hits the performance
    // row — the discriminator only requires s.measurable, not a clean perf ask.
    const measured = await resolvePlaybookRoute(
      routeArgs('the endpoint returns wrong results and takes 4s'),
    );
    expect(measured.playbookId).toBe('performance');
  });

  it('case 6 (malformed): performance.md missing id: → registry skip + missing degrade', async () => {
    const malformedDir = path.join(tmpDir, 'builtin-malformed');
    await fs.mkdir(malformedDir, { recursive: true });
    await fs.writeFile(
      path.join(malformedDir, 'performance.md'),
      '---\nlanes: [local-build, find-cause]\n---\nbody without an id\n',
      'utf8',
    );

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: malformedDir });
    const malformed = records.find((r) => r.file.endsWith('performance.md'));
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.playbookId).toBeNull();
    expect(malformed.reason).toBe('malformed-frontmatter');

    const route = await resolvePlaybookRoute({
      promptText: 'the search endpoint takes ~4s, make it faster',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: malformedDir,
    });
    expect(route.playbookId).toBeNull();
    expect(route.workGroup).toBe('performance');
    expect(route.playbookLoad).toBe('missing');
  });

  it('case 7 (regression pair): measurable resolves performance; unmeasured resolves investigation', async () => {
    // The BL-022 split in one place: identical slowness vocabulary, different
    // measurement signal — the discriminator column decides, not trigger text.
    const measured = await resolvePlaybookRoute(
      routeArgs('the dashboard takes 8 seconds to load'),
    );
    expect(measured.playbookId).toBe('performance');

    const unmeasured = await resolvePlaybookRoute(
      routeArgs('the app feels slow'),
    );
    expect(unmeasured.playbookId).toBe('investigation');
  });

  // G22: an ORDER to make something faster is performance work before a number is stated — the playbook's step 1
  // builds the baseline. Before G22 these fell to bug-fix (lane fallback), small-feature or no match, so the speedup
  // was never measured/applied ("Hãy research cách giảm thời gian test … và apply" ended as recommendations).
  it.each([
    ['Hãy research cách giảm thời gian test. Cải tiến lại giảm thời gian test cho tôi, và apply'],
    ['làm test chạy nhanh hơn'],
    ['giảm thời gian chạy test xuống dưới 10 phút'],
    ['tăng tốc bộ test giúp tôi'],
    ['make the build faster'],
    ['speed up the test suite'],
    ['reduce the test run time'],
    ['add caching to speed up the build'], // the create verb serves the speed order
  ])('case 8 (G22): unmeasured improvement order %j → performance', async (prompt) => {
    const route = await resolvePlaybookRoute(routeArgs(prompt));
    expect(route.playbookId).toBe('performance');
  });

  it.each([
    ['the app feels slow', 'investigation'], // a complaint with no order still measures first
    ['tại sao test chạy chậm vậy?', 'investigation'], // a question is not an order
    ['fix the endpoint, it is slow and returns wrong results — make it faster', 'bug-fix'], // a defect verb keeps bug-fix
    ['build a CSV export', 'small-feature'], // control: no speed vocabulary
    // review/Sol controls: "faster" that describes a deliverable, docs about speed, config times stay off performance
    ['add a faster CSV export', 'small-feature'],
    ['Add a short note to the README about the faster build', 'small-feature'],
    ['Viết ghi chú vào README về việc build nhanh hơn', 'small-feature'],
    ['implement a faster login flow with SSO', 'feature-implementation'],
    ['migrate to vite for faster builds', 'feature-implementation'],
    ['refactor the parser to be faster', 'refactor'],
    ['reduce the token expiry time to 1h', null],
    ['add a speed up button', 'small-feature'],
    ['thêm tính năng tăng tốc video', 'small-feature'],
  ])('case 9 (G22 controls): %j → %s', async (prompt, expected) => {
    const route = await resolvePlaybookRoute(routeArgs(prompt));
    expect(route.playbookId).toBe(expected);
  });
});
