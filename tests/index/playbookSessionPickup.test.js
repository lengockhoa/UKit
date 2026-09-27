import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import yaml from 'yaml';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// C86 TASK-C86-024 (BL-024): the session-pickup playbook end-to-end.
//  - resume half: seeded resumable record + "làm tiếp" → playbookId
//    session-pickup; `resumable-run.mjs read` emits the state-verify receipt
//    (record-vs-worktree fingerprint check) + the resume cursor;
//  - suspend half: `suspendResumableRun`/`suspend` writes a record the pickup
//    read consumes verbatim (PB-U20 merged contract);
//  - confusable pair 2: no record → never session-pickup; a fresh bounded goal
//    stays autonomous-run-eligible — continuity is never fabricated;
//  - Codex: instruction-mediated advisory coverage per the BL-008 contract —
//    `enforcement: advisory`, never a PROVEN LIVE claim.

import {
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  readResumableRun,
  resumableRunSourceFingerprint,
  suspendResumableRun,
  writeResumableRun,
} from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLAYBOOK_FILE = path.join(REPO_ROOT, 'template_user', 'playbooks', 'session-pickup.md');
const RESUMABLE_RUN_CLI = path.join(
  REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'resumable-run.mjs',
);
const CODEX_README = path.join(REPO_ROOT, 'template_project', '.codex', 'README.md');
const ENGINE_MANIFEST = path.join(REPO_ROOT, 'manifests', 'engineConformance.yaml');

let tmpDir;
let projectRoot;
let homeDir;

async function writeStageConfig(stage = 'default') {
  const configDir = path.join(projectRoot, '.ukit', 'storage');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ continuity: { resumableRun: { stage } } }),
    'utf8',
  );
}

function pickupRecord({ taskId = 'sess-42', phase = 'implement', next = 'verify the fix holds', snapshot = {} } = {}) {
  return {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId,
    taskBoundary: 'boundary-1',
    route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'R1', contractVersion: 'cv1' },
    budget: { policyVersion: 'pv1', consumed: 100, remaining: 900 },
    workflow: {
      workflowId: 'wf-pickup',
      workflowVersion: 'wv1',
      phase,
      completedBlocks: ['scope', 'plan'],
    },
    invariants: [],
    hypotheses: ['h1: lock timeout lost the receipt'],
    decisions: [],
    evidenceRefs: ['receipt:write:src/a.js'],
    escalationHistory: [],
    unresolvedFailures: [],
    nextAction: next,
    sourceSnapshot: { source: 'snap-1', index: 'snap-1', config: 'snap-1', ...snapshot },
  };
}

async function seedResumableRecord(overrides = {}) {
  const write = await writeResumableRun(projectRoot, pickupRecord(overrides));
  expect(write.ok).toBe(true);
}

function cliRead(taskId, extraArgs = []) {
  const raw = execFileSync(process.execPath, [RESUMABLE_RUN_CLI, 'read', projectRoot, taskId, ...extraArgs], {
    encoding: 'utf8',
  });
  return JSON.parse(raw);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-session-pickup-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await writeStageConfig('default');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('case 1 (happy): interrupted → resumed fixture routes session-pickup with state-verify', () => {
  it('seeded record + "làm tiếp" resolves playbookId and the pickup read emits state-verify + cursor', async () => {
    // Fresh snapshot: the live fingerprint matches so the record-vs-worktree
    // check comes back clean.
    const fingerprint = await resumableRunSourceFingerprint(projectRoot);
    await seedResumableRecord({ snapshot: fingerprint });

    const resolution = await resolvePlaybookId({
      promptText: 'làm tiếp',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
      builtinDir: path.join(REPO_ROOT, 'template_user', 'playbooks'),
    });

    expect(resolution.playbookId).toBe('session-pickup');
    expect(resolution.workGroup).toBe('session-pickup');
    expect(resolution.reason ?? null).toBeNull();
    expect(resolution.file).toBe(PLAYBOOK_FILE);

    // The pickup path: `resumable-run.mjs read` is the state-verify receipt —
    // record-vs-worktree fingerprint check plus the cursor the playbook resumes at.
    const result = cliRead('sess-42');
    expect(result.status).toBe('fresh');
    expect(result.changed).toEqual([]);
    expect(result.stateVerify).toBeDefined();
    expect(result.stateVerify.result).toBe('pass');
    expect(result.stateVerify.changed).toEqual([]);
    expect(result.stateVerify.cursor).toEqual({
      phase: 'implement',
      completedBlocks: ['scope', 'plan'],
      nextAction: 'verify the fix holds',
    });
  });
});

describe('case 2 (happy): suspend → pickup round-trip', () => {
  it('a record written by the suspend half is consumed by the pickup read with all playbook fields', async () => {
    const suspended = await suspendResumableRun(projectRoot, {
      taskId: 'sess-suspend',
      taskBoundary: 'boundary-suspend',
      phase: 'implement',
      nextAction: 'run the verification suite',
      completedBlocks: ['scope', 'plan'],
    });
    expect(suspended.ok).toBe(true);
    expect(suspended.status).toBe('written');

    const resumed = await readResumableRun(projectRoot, {
      taskId: 'sess-suspend',
      taskBoundary: 'boundary-suspend',
      sourceFingerprint: await resumableRunSourceFingerprint(projectRoot),
    });
    expect(resumed.status).toBe('fresh');
    expect(resumed.changed).toEqual([]);
    expect(resumed.record.workflow.phase).toBe('implement');
    expect(resumed.record.workflow.completedBlocks).toEqual(['scope', 'plan']);
    expect(resumed.record.nextAction).toBe('run the verification suite');
    // Completed receipts survive the round-trip — resume never re-does steps.
    expect(resumed.record.taskId).toBe('sess-suspend');

    // The same record round-trips through the CLI verb the playbook names.
    const viaCli = cliRead('sess-suspend', ['--boundary', 'boundary-suspend']);
    expect(viaCli.status).toBe('fresh');
    expect(viaCli.stateVerify.cursor.phase).toBe('implement');
    expect(viaCli.stateVerify.cursor.nextAction).toBe('run the verification suite');
  });

  it('suspending over a route-written record merges checkpoints and carries completed blocks', async () => {
    const fingerprint = await resumableRunSourceFingerprint(projectRoot);
    await seedResumableRecord({
      taskId: 'sess-merge',
      phase: 'design',
      snapshot: fingerprint,
    });

    const second = await suspendResumableRun(projectRoot, {
      taskId: 'sess-merge',
      phase: 'implement',
      nextAction: 'verify the fix holds',
    });
    expect(second.ok).toBe(true);

    const resumed = await readResumableRun(projectRoot, { taskId: 'sess-merge' });
    expect(resumed.status).toBe('fresh');
    // Checkpoint merge: the just-completed phase lands in completedBlocks — the
    // suspend half is the write side of the same record lifecycle.
    expect(resumed.record.workflow.completedBlocks).toEqual(['scope', 'plan', 'design']);
    expect(resumed.record.workflow.phase).toBe('implement');
    expect(resumed.record.nextAction).toBe('verify the fix holds');
    expect(resumed.record.hypotheses).toEqual(['h1: lock timeout lost the receipt']);
  });
});

describe('case 3 (happy): playbook file contract', () => {
  it('ships frontmatter, resume + suspend halves, verify-vs-worktree and no-fabricated-continuity rules', async () => {
    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: session-pickup');
    expect(raw).toContain('lanes: [local-fix, local-build]');
    // Resume half: load via the CLI verb, verify vs the worktree, continue at
    // the confirmed cursor.
    expect(raw).toContain('resumable-run.mjs read <projectRoot> <taskId>');
    expect(raw).toContain('Verify the record against the actual worktree');
    expect(raw).toContain('confirmed cursor');
    // Suspend half: checkpoint + persist a consumable record.
    expect(raw).toContain('resumable-run.mjs suspend');
    expect(raw).toContain('sufficiency');
    // Never fabricate continuity: absent record → re-route, divergent record →
    // reconcile/report, never silently pick a side.
    expect(raw.replace(/\s+/g, ' ')).toContain('never fabricate continuity');
    expect(raw).toContain('re-route');
    // Playbook format contract.
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    const stepLines = raw.split('\n').filter((line) => /^[1-5]\.\s/.test(line));
    expect(stepLines).toHaveLength(5);
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('registers as playbookId session-pickup through loadRegistry', async () => {
    const { loadRegistry } = await import('../../src/index/playbookRegistry.js');
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: path.join(REPO_ROOT, 'template_user', 'playbooks'),
    });
    const record = records.find((r) => r.playbookId === 'session-pickup');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['local-fix', 'local-build']);
    expect(record.workGroup).toBe('session-pickup');
  });
});

describe('case 4 (edge — missing record): a resume ask never fabricates continuity', () => {
  it('hasResumableRecord fails → no session-pickup route; playbook text forbids the fabrication', async () => {
    await expect(
      fs.readdir(path.join(projectRoot, '.ukit', 'storage', 'runs')),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    const resolution = await resolvePlaybookRoute({
      promptText: 'làm tiếp',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).not.toBe('session-pickup');

    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw.replace(/\s+/g, ' ')).toContain('never fabricate continuity');
    expect(raw).toMatch(/no record|nothing to resume|never fabricate/i);
  });
});

describe('case 5 (edge — capability): Codex path stays instruction-mediated + advisory', () => {
  it('README + conformance manifest document the manual resume lane and mark enforcement advisory', async () => {
    const readme = fsSync.readFileSync(CODEX_README, 'utf8');
    // Codex has no hook surface — the route + playbook file reach the model as
    // instructions, and the outcome is honestly marked advisory (BL-008).
    expect(readme).toMatch(/no hook surface/i);
    expect(readme).toContain('~/.ukit/playbooks/<id>.md');
    expect(readme).toContain('enforcement: advisory');
    expect(readme).not.toContain('PROVEN LIVE');

    const caps = yaml.parse(fsSync.readFileSync(ENGINE_MANIFEST, 'utf8'));
    const row = caps.classes['state-checked'].mechanisms['resumable-run-state'];
    expect(row.hosts.codex.support).toBe('degraded');
    expect(row.hosts.codex.note).toMatch(/advisory|manual|instruction/i);
    expect(row.hosts['claude-code'].support).toBe('enforced');
    expect(row.hosts.omp.support).toBe('enforced');

    // The shipped playbook names the machinery the Codex lane runs manually.
    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw).toContain('resumable-run.mjs');
    expect(raw).not.toContain('PROVEN LIVE');
  });
});

describe('case 6 (edge — stale record): worktree disagreement reconciles, never silently re-does steps', () => {
  it('read reports the record-vs-worktree mismatch and the playbook directs reconcile-or-report', async () => {
    // Seed with a stale snapshot: every live fingerprint key differs, so the
    // pickup path reports the divergence instead of trusting the cursor.
    await seedResumableRecord({ taskId: 'sess-stale' });

    const result = cliRead('sess-stale');
    expect(result.status).toBe('stale');
    expect(result.changed.length).toBeGreaterThan(0);
    expect(result.stateVerify.result).toBe('fail');
    expect(result.warnings.join(' ')).toMatch(/fingerprint changed|invalidated/);
    // Dependent plans invalidated; completed receipts survive (no silent re-do).
    expect(result.record.nextAction).toBeNull();
    expect(result.record.workflow.completedBlocks).toEqual(['scope', 'plan']);

    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw).toMatch(/reconcile|report the divergence/i);
    expect(raw).toContain('no re-done steps');
  });
});

describe('case 7 (regression): a fresh bounded goal stays autonomous-run-eligible', () => {
  it('with no record "finish the backlog" never routes session-pickup', async () => {
    const resolution = await resolvePlaybookRoute({
      promptText: 'finish the backlog',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
    });
    // The autonomous-run row resolves its workGroup; the file ships in a later
    // backlog row, so playbookLoad: missing is the honest degrade.
    expect(resolution.workGroup).toBe('autonomous-run');
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.playbookLoad).toBe('missing');
  });

  it('even with a record present, the bounded goal is never session-pickup', async () => {
    await seedResumableRecord({});
    const resolution = await resolvePlaybookRoute({
      promptText: 'finish the backlog',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
    });
    expect(resolution.workGroup).not.toBe('session-pickup');
    expect(resolution.playbookId).not.toBe('session-pickup');
  });
});
