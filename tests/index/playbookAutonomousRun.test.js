import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C87 TASK-C87-027 (BL-027): autonomous-run playbook end-to-end
// (PB-U15 adopt + PB-U21 merge — a phase is a checkpointed segment).
//  - a bounded goal ("finish this backlog", "bounded goal: drain the review
//    queue") routes playbookId autonomous-run on path direct; the file loads
//    from the real builtin dir — no `playbookLoad: missing` degrade;
//  - file contract: id/lanes frontmatter (ARCH row 14 verbatim:
//    [shared-edit, map-impact]), bound-goal → work → verify → re-check-finish
//    loop, escape hatch = Escalate + named blocker, `Reply:`/`Ask the human`
//    lines, ≤~800 words;
//  - machinery contract: the file names the resumable-run record + milestone
//    Progress-entry checkpoint format and `stop-coordinator.mjs` as the ONE
//    Stop authority — it must not instruct a second stop/finish gate;
//  - confusable pair 2: "làm tiếp"/"resume the run" WITH a resumable record
//    stays session-pickup — the `!s.hasResumableRecord` discriminator holds;
//  - boundary: an unbounded ask has no finish condition — the file's first
//    step demands a fixable bound before any looping;
//  - malformed frontmatter (no `lanes:`) → frontmatterValid: false, registry
//    skip, route degrades mode-only.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  writeResumableRun,
} from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const AUTONOMOUS_RUN_PLAYBOOK = path.join(BUILTIN_DIR, 'autonomous-run.md');

let tmpDir;
let homeDir;
let projectRoot;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

async function writeStageConfig(stage = 'default') {
  const configDir = path.join(projectRoot, '.ukit', 'storage');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ continuity: { resumableRun: { stage } } }),
    'utf8',
  );
}

async function seedResumableRecord({ taskId = 'run-42' } = {}) {
  const write = await writeResumableRun(projectRoot, {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId,
    taskBoundary: 'boundary-1',
    route: { routeVersion: 'rv1', mode: 'shared-edit', rigor: 'R1', contractVersion: 'cv1' },
    budget: { policyVersion: 'pv1', consumed: 100, remaining: 900 },
    workflow: {
      workflowId: 'wf-autonomous',
      workflowVersion: 'wv1',
      phase: 'segment-2',
      completedBlocks: ['bound-goal', 'segment-1'],
    },
    invariants: [],
    hypotheses: [],
    decisions: [],
    evidenceRefs: ['receipt:segment-1'],
    escalationHistory: [],
    unresolvedFailures: [],
    nextAction: 'run segment-2 and re-check the finish predicate',
    sourceSnapshot: { source: 'snap-1', index: 'snap-1', config: 'snap-1' },
  });
  expect(write.ok).toBe(true);
}

function route(promptText, executionMode = 'shared-edit') {
  return resolvePlaybookRoute({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir: BUILTIN_DIR,
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-autonomous-run-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(projectRoot, { recursive: true });
  await writeStageConfig('default');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('case 1 (happy): bounded-goal fixtures route autonomous-run end-to-end', () => {
  for (const promptText of [
    'finish this backlog',
    'bounded goal: drain the review queue',
  ]) {
    it(`"${promptText}" → playbookId autonomous-run, path direct, file resolves`, async () => {
      const result = await route(promptText);
      expect(result.playbookId).toBe('autonomous-run');
      expect(result.workGroup).toBe('autonomous-run');
      expect(result.path).toBe('direct');
      expect(result.playbookLoad).toBeNull();

      const resolution = await resolvePlaybookId({
        promptText,
        executionMode: 'shared-edit',
        escalationTriggers: [],
        projectRoot,
        homeDir,
        builtinDir: BUILTIN_DIR,
      });
      expect(resolution.playbookId).toBe('autonomous-run');
      expect(resolution.file).toBe(AUTONOMOUS_RUN_PLAYBOOK);
      await expect(fs.access(resolution.file)).resolves.toBeUndefined();
    });
  }
});

describe('case 2 (happy): playbook file contract', () => {
  it('ships frontmatter + the bound→work→verify→re-check loop, escape hatch, Reply/Ask lines', async () => {
    const raw = await fs.readFile(AUTONOMOUS_RUN_PLAYBOOK, 'utf8');
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: autonomous-run');
    expect(raw).toContain('lanes: [shared-edit, map-impact]');

    const flat = raw.replace(/\s+/g, ' ');
    // Ordered loop: bound the goal (step 1 demands a finish condition) →
    // work the loop → verify → re-check the finish predicate → Escalate
    // escape hatch → final verification/finish. Index against the full
    // step-2 phrase — the header's own "re-check-finish" must not count.
    const boundIdx = flat.indexOf('finish condition');
    const workIdx = flat.indexOf('Work the loop');
    const recheckIdx = flat.indexOf('re-check the finish predicate');
    const escapeIdx = flat.indexOf('Escalate');
    const finishIdx = flat.indexOf('On finish');
    for (const idx of [boundIdx, workIdx, recheckIdx, escapeIdx, finishIdx]) {
      expect(idx).toBeGreaterThanOrEqual(0);
    }
    expect(boundIdx).toBeLessThan(workIdx);
    expect(workIdx).toBeLessThan(recheckIdx);
    expect(recheckIdx).toBeLessThan(escapeIdx);
    expect(escapeIdx).toBeLessThan(finishIdx);

    // Escape hatch = Escalate + a named blocker; a phase is a checkpointed
    // segment of the same run loop (PB-U21 merge), never a second planner.
    expect(flat).toContain('named blocker');
    expect(flat).toMatch(/phase is a checkpointed segment/i);

    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    const stepLines = raw.split('\n').filter((line) => /^[1-5]\.\s/.test(line));
    expect(stepLines).toHaveLength(5);
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('registers as playbookId autonomous-run through loadRegistry', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'autonomous-run');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['shared-edit', 'map-impact']);
    expect(record.workGroup).toBe('autonomous-run');
    expect(record.source).toBe('builtin');
  });
});

describe('case 3 (happy): machinery contract — existing checkpoint machinery, ONE Stop authority', () => {
  it('names resumable-run + milestone Progress-entry checkpoints and no retired Stop authority', async () => {
    const raw = await fs.readFile(AUTONOMOUS_RUN_PLAYBOOK, 'utf8');
    const flat = raw.replace(/\s+/g, ' ');

    // Checkpoint machinery the playbook consumes, verbatim names.
    expect(flat).toContain('resumable-run.mjs suspend');
    expect(flat).toContain('resumable-run.mjs read');
    expect(flat).toMatch(/last-green:\s/);
    // stop-coordinator.mjs was retired in v4 (pruned by runInstallPipeline);
    // the playbook must not point agents at a runtime file that no longer ships.
    expect(flat).not.toContain('stop-coordinator.mjs');

    // The playbook must not instruct a second stop/finish gate — match only
    // imperative constructions (create/register/... a stop hook|gate|...),
    // never the file's own "no stop gate of its own" disclaimer.
    expect(flat).not.toMatch(
      /\b(add|register|create|install|declare|build)\s+(?:a\s+|an\s+|your\s+|its\s+)?(?:new\s+|second\s+|separate\s+|own\s+)?stop\s+(?:hook|gate|authority|decision|evaluator)\b/i,
    );
    expect(flat).not.toContain('task-watchdog');
    expect(flat).not.toContain('completion-gate');
  });
});

describe('case 4 (edge — confusable pair): resume ask WITH a resumable record stays session-pickup', () => {
  it('"làm tiếp"/"resume the run" with a record present never routes autonomous-run', async () => {
    await seedResumableRecord({});
    for (const promptText of ['làm tiếp', 'resume the run']) {
      const result = await route(promptText);
      expect(result.playbookId).toBe('session-pickup');
      expect(result.workGroup).toBe('session-pickup');
      expect(result.workGroup).not.toBe('autonomous-run');
      expect(result.playbookId).not.toBe('autonomous-run');
    }
  });

  it('the pair holds both ways — a fresh bounded goal never routes session-pickup', async () => {
    const fresh = await route('finish this backlog');
    expect(fresh.workGroup).toBe('autonomous-run');
    expect(fresh.playbookId).toBe('autonomous-run');

    // Even with a record on disk the bounded-goal row refuses
    // (!s.hasResumableRecord) rather than fabricating continuation.
    await seedResumableRecord({});
    const withRecord = await route('finish this backlog');
    expect(withRecord.workGroup).not.toBe('session-pickup');
    expect(withRecord.playbookId).not.toBe('session-pickup');
    expect(withRecord.playbookId).not.toBe('autonomous-run');
  });
});

describe('case 5 (edge — boundary): an unbounded ask has no finish condition', () => {
  it('the file demands an explicit finish condition before any looping — first step, verbatim', async () => {
    const raw = await fs.readFile(AUTONOMOUS_RUN_PLAYBOOK, 'utf8');
    const firstStep = raw.split('\n').find((line) => /^1\.\s/.test(line));
    expect(firstStep).toBeDefined();
    const stepOne = raw.slice(raw.indexOf(firstStep), raw.indexOf('\n2. '));
    expect(stepOne).toMatch(/finish condition|finish predicate/i);
    expect(stepOne).toMatch(/unbounded|not an autonomous run|bound/i);

    // "keep improving things" claims no row — a vague long ask must not be
    // looped without a bound the playbook's step 1 could check.
    const result = await route('keep improving things');
    expect(result.playbookId).not.toBe('autonomous-run');
    expect(result.workGroup).not.toBe('autonomous-run');
  });
});

describe('case 6 (edge — malformed): autonomous-run.md without lanes: degrades mode-only', () => {
  it('marks frontmatterValid false, registry skips the id, route degrades playbook-missing', async () => {
    const badBuiltin = path.join(tmpDir, 'bad-builtin');
    await writePlaybook(
      badBuiltin,
      'autonomous-run.md',
      '---\nid: autonomous-run\n---\nbody without lanes\n',
    );

    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: badBuiltin,
    });
    const malformed = records.find((r) => r.file.endsWith('autonomous-run.md'));
    expect(malformed).toBeTruthy();
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');
    expect(malformed.playbookId).toBeNull();
    expect(records.find((r) => r.playbookId === 'autonomous-run')).toBeUndefined();

    const resolution = await resolvePlaybookId({
      promptText: 'finish this backlog',
      executionMode: 'shared-edit',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir: badBuiltin,
    });
    // Mode-only degrade: the row resolves the group, no file, no playbookId.
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('autonomous-run');
    expect(resolution.reason).toBe('playbook-missing');
  });
});

// Folded from the retired orchestrate playbook: multi-workstream coordination.
describe('case 7 (multi-workstream, from orchestrate): coordinator paragraph', () => {
  it('names decompose -> assign -> fold/conflicts -> acceptance, with the file-based machinery and no live agents', async () => {
    const flat = (await fs.readFile(AUTONOMOUS_RUN_PLAYBOOK, 'utf8')).replace(/\s+/g, ' ');

    const decomposeIdx = flat.indexOf('Decompose into workstreams');
    const assignIdx = flat.indexOf('assign one executor');
    const foldIdx = flat.indexOf('fold its worktree in');
    const acceptIdx = flat.indexOf('program-level acceptance');
    for (const i of [decomposeIdx, assignIdx, foldIdx, acceptIdx]) expect(i).toBeGreaterThanOrEqual(0);
    expect(decomposeIdx).toBeLessThan(assignIdx);
    expect(assignIdx).toBeLessThan(foldIdx);
    expect(foldIdx).toBeLessThan(acceptIdx);

    expect(flat).toMatch(/conflicts/i);
    expect(flat).toMatch(/decision log/i);
    expect(flat).toMatch(/docs\/AI_HANDOFF\/tasks\//);
    expect(flat).toMatch(/INDEX\.md/);
    expect(flat).toMatch(/RUN\.md/);
    expect(flat).toMatch(/cross-stream\s+integration/i);
    expect(flat).toMatch(/File-based handoff/i);
    expect(flat).toMatch(/no background agents/i);
    expect(flat).toMatch(/cross-agent messaging/i);
    // A single bounded goal / one worktree wave stays a plain run.
    expect(flat).toMatch(/single bounded goal/i);
    expect(flat).toMatch(/one worktree wave/i);
    expect(flat).not.toMatch(/\borchestrate\b/);
  });
});
