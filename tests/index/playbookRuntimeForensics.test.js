import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C86 TASK-C86-023 (BL-023 / SPEC FR-005, §10, §14): the runtime-forensics
// playbook file ships, so "app hangs after ~10 min" and dropped-artifact
// prompts resolve a real builtin file instead of the C85
// `playbookLoad: missing` degrade. The file carries two input branches
// (live process vs captured artifact) and ends on a named mechanism with
// instrumentation evidence. It is also the registered BL-018 fix-loop
// escalation destination — the registry scan fixLoopEscalation consumes
// flips to live the moment this file resolves. Reproducible defects still
// route bug-fix (confusable pair 3).

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import { applyFixLoopEscalation } from '../../src/index/fixLoopEscalation.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILTIN_PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
const PLAYBOOK_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'runtime-forensics.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-forensics-'));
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
    executionMode: 'find-cause',
    escalationTriggers: [],
    projectRoot,
    homeDir,
    ...extra,
  };
}

async function readShippedPlaybook() {
  return fs.readFile(PLAYBOOK_PATH, 'utf8');
}

describe('runtime-forensics — routing resolves the shipped file (degrade gone)', () => {
  it('case 1 (live symptom): "hangs after ~10 min" → playbookId + real file, playbookLoad clear', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs('the app hangs after about 10 minutes under load'),
    );
    expect(route.playbookId).toBe('runtime-forensics');
    expect(route.workGroup).toBe('runtime-forensics');
    expect(route.lane).toBe('find-cause');
    expect(route.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId(
      routeArgs('the app hangs after about 10 minutes under load'),
    );
    expect(resolution.playbookId).toBe('runtime-forensics');
    expect(resolution.file).toBe(PLAYBOOK_PATH);
    expect(resolution.source).toBe('builtin');
  });

  it('case 2 (captured artifact): dropped .cpuprofile → runtime-forensics + input-branch content', async () => {
    const route = await resolvePlaybookRoute(
      routeArgs("here's a .cpuprofile from the hang — analyze it"),
    );
    expect(route.playbookId).toBe('runtime-forensics');
    expect(route.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId(
      routeArgs("here's a .cpuprofile from the hang — analyze it"),
    );
    const body = await fs.readFile(resolution.file, 'utf8');
    // PB-U06 merge evidence: the captured-artifact input branch lives inside
    // the file — the resolver must not need a second playbook for artifacts.
    expect(body).toMatch(/live process/i);
    expect(body).toMatch(/captured artifact/i);
    expect(body).toMatch(/\.cpuprofile/i);
  });
});

describe('runtime-forensics — playbook file contract', () => {
  it('case 3: frontmatter id/lanes, both input branches, capture→isolate→mechanism, finish predicate', async () => {
    const raw = await readShippedPlaybook();
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toMatch(/^id: runtime-forensics$/m);
    expect(raw).toMatch(/^lanes: \[find-cause\]$/m);

    // Two input branches (PB-U05 adopt + PB-U06 merge).
    expect(raw).toMatch(/live process/i);
    expect(raw).toMatch(/captured artifact/i);

    // capture/observe → isolate → name mechanism sequence.
    expect(raw).toMatch(/capture the evidence|observe it/i);
    expect(raw).toMatch(/isolate the anomaly/i);
    expect(raw).toMatch(/name the mechanism/i);

    // Instrumentation evidence + finish predicate "anomaly → named mechanism".
    expect(raw).toMatch(/instrumentation|samples, heap|hot frames/i);
    expect(raw).toMatch(/named mechanism/i);

    // Captures stored under artifacts, processes released.
    expect(raw).toMatch(/artifacts/i);
    expect(raw).toMatch(/detach|release/i);

    // Reply: + Ask the human contract lines (shipped-format convention).
    expect(raw).toMatch(/^Reply:/m);
    expect(raw).toMatch(/^Ask the human only for:/m);

    // ≤ ~800 words (SPEC playbook size budget; the draft is ~190 words).
    const words = raw.trim().split(/\s+/).length;
    expect(words).toBeLessThanOrEqual(800);
  });

  it('case 4 (BL-018 destination): registry check flips live; escalation stamps playbookLoad null', async () => {
    // Mirrors route-task.mjs runtimeForensicsRegistered(): a frontmatter-valid
    // runtime-forensics record resolves through the registry — the escalation
    // destination is live, not a missing-file degrade.
    const records = await loadRegistry({ projectRoot, homeDir });
    const runtimeForensicsPresent = records.some(
      (record) => record.frontmatterValid && record.playbookId === 'runtime-forensics',
    );
    expect(runtimeForensicsPresent).toBe(true);
    const record = records.find((r) => r.playbookId === 'runtime-forensics');
    expect(record.file).toBe(PLAYBOOK_PATH);
    expect(record.workGroup).toBe('runtime-forensics');

    // End-to-end through the BL-018 transition: a live-symptom loop over the
    // threshold escalates to runtime-forensics with playbookLoad clear — the
    // C85 'missing' degrade on the deepen path is gone.
    const routeSummary = {
      executionMode: 'local-fix',
      historySignals: {
        priorAttemptCount: 2,
        fixLoopCount: 2,
        sameSymptomReask: true,
        correctionEvents: 0,
        degraded: false,
      },
    };
    const result = await applyFixLoopEscalation({
      routeSummary,
      routingContext: { promptText: 'the session hangs intermittently, no repro' },
      config: {
        routing: { escalation: { stage: 'default' } },
        decisionPlane: { enabled: true, stage: 'default', timeoutMs: 500 },
      },
      runtimeForensicsPresent,
    });
    expect(result.action).toBe('escalate');
    expect(routeSummary.playbookId).toBe('runtime-forensics');
    expect(routeSummary.workGroup).toBe('runtime-forensics');
    expect(routeSummary.playbookLoad).toBeNull();
    expect(routeSummary.playbookReason).toBe('fix-loop-escalation');
  });
});

describe('runtime-forensics — boundaries', () => {
  it('case 5 (confusable pair): deterministic repro → bug-fix, never runtime-forensics', async () => {
    // The task's literal label carries no imperative/defect verb, so the
    // resolver honestly reports no-route-match — asserted separately below.
    // The reproducible-defect ask it describes routes bug-fix (discriminator:
    // no forensicsSignal on a stated repro surface).
    const bugFix = await resolvePlaybookRoute(
      routeArgs('fix the Save button — it does nothing on click'),
    );
    expect(bugFix.playbookId).toBe('bug-fix');
    expect(bugFix.workGroup).toBe('bug-fix');

    const literalLabel = await resolvePlaybookRoute(
      routeArgs('Save button click does nothing — repro: click it'),
    );
    expect(literalLabel.playbookId).not.toBe('runtime-forensics');
    expect(literalLabel.workGroup).not.toBe('runtime-forensics');
  });

  it('case 6 (boundary): flaky test-harness prompt → forensics row excluded by test-harness discriminator', async () => {
    // Intermittent + harness: `s.testHarness` kills the runtime-forensics row,
    // and the declarative "the suite is" shape carries no change order so
    // bug-fix's !questionAsk discriminator excludes it too — the honest
    // boundary resolution is no-route-match, never a forensics steal and
    // never a crash.
    const route = await resolvePlaybookRoute(
      routeArgs('the test suite is flaky — 1 in 5 runs fails'),
    );
    expect(route.playbookId).toBeNull();
    expect(route.workGroup).toBeNull();
    expect(route.reason).toBe('no-route-match');

    // Same symptom stated as a fix order: the defect surface stays bug-fix —
    // forensics must never claim a named test-harness failure (repro).
    const order = await resolvePlaybookRoute(
      routeArgs('fix the flaky test suite — 1 in 5 runs fails'),
    );
    expect(order.playbookId).toBe('bug-fix');
  });

  it('case 7 (malformed): runtime-forensics.md missing id: → registry skip + missing degrade', async () => {
    const malformedDir = path.join(tmpDir, 'builtin-malformed');
    await fs.mkdir(malformedDir, { recursive: true });
    await fs.writeFile(
      path.join(malformedDir, 'runtime-forensics.md'),
      '---\nlanes: [find-cause]\n---\nbody without an id\n',
      'utf8',
    );

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: malformedDir });
    const malformed = records.find((r) => r.file.endsWith('runtime-forensics.md'));
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.playbookId).toBeNull();
    expect(malformed.reason).toBe('malformed-frontmatter');

    const route = await resolvePlaybookRoute({
      promptText: 'the app hangs after about 10 minutes under load',
      executionMode: 'find-cause',
      projectRoot,
      homeDir,
      builtinDir: malformedDir,
    });
    expect(route.playbookId).toBeNull();
    expect(route.workGroup).toBe('runtime-forensics');
    expect(route.playbookLoad).toBe('missing');
  });
});
