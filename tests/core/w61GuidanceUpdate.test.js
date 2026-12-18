// Wave 6 (N=1): V5-06 managed guidance through the real install/update pipeline: skill inventory, repeat update, STOP state, journal recovery.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
let tmp; let project; let home; let r1; let r2; let routeA; let routeB; let stopBefore; let stopAfter; let metaAfter; let interrupted; let journalAfter;
const pc = () => ({
  projectRoot: project, templatesRoot: path.join(root, 'template_project'), manifestPath: path.join(root, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(root, 'manifests/platform.user.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = () => runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc(), dryRun: false, homeDir: home });
const BUG = 'Fix the login crash when the password is empty';

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'w61-guid-'));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  r1 = await run();
  routeA = await resolvePlaybookId({ promptText: BUG, homeDir: home, builtinDir: null, executionMode: 'local-fix' });
  // active task + owner STOP before the next update
  const sessionKey = 's-guid';
  const { missionId } = ensureMission({ projectRoot: project, sessionKey });
  await dispatchStep({ projectRoot: project, config: { orchestration: {} }, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'g1', session_id: sessionKey, tool_input: { description: 'impl', prompt: 'Implement the change in app.js and add a unit test', run_in_background: true } } });
  await stopGoal({ projectRoot: project, missionId, sessionKey });
  stopBefore = goalStatus(project, missionId, sessionKey);
  // simulate an interrupted previous run, then update
  const jp = path.join(project, '.claude/ukit/.ukit/install.journal.json');
  const jf = 'install.journal.json';
  await fs.writeFile(jp, JSON.stringify({ schemaVersion: 1, status: 'in-progress', phase: 'apply', version: '0.0.9', planned: [], pruned: [] }));
  interrupted = true;
  r2 = await run();
  routeB = await resolvePlaybookId({ promptText: BUG, homeDir: home, builtinDir: null, executionMode: 'local-fix' });
  stopAfter = goalStatus(project, missionId, sessionKey);
  metaAfter = JSON.parse(await fs.readFile(pc().installMetaPath, 'utf8'));
  journalAfter = await fs.readFile(jp, 'utf8').then((t) => JSON.parse(t), () => null);
});
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-06 managed guidance in a normal installed consumer', () => {
  // V5-06 #242
  it('the core managed Skills from the package are present with their SKILL.md in the installed consumer', async () => {
    for (const n of ['code-review', 'debugging-toolkit', 'testing-quality', 'docs-quality', 'next-step']) {
      await expect(fs.access(path.join(root, 'template_project/.claude/skills', n, 'SKILL.md')), `src ${n}`).resolves.toBeUndefined();
      await expect(fs.access(path.join(project, '.claude/skills', n, 'SKILL.md')), n).resolves.toBeUndefined();
    }
  });
  // V5-06 #243
  it('an installed managed Skill is byte-identical to its canonical packaged source and recorded in install metadata', async () => {
    const rel = '.claude/skills/code-review/SKILL.md';
    const srcText = await fs.readFile(path.join(root, 'template_project', rel), 'utf8');
    expect(sha(await fs.readFile(path.join(project, rel), 'utf8'))).toBe(sha(srcText));
    const entry = metaAfter.files.find((f) => f.p === rel);
    expect(entry.h).toBe(sha(srcText));
  });
  // V5-06 #365
  it('a repeated update changes nothing and the effective playbook activation is identical', () => {
    expect(r1.summary.create).toBeGreaterThan(0);
    expect(r2.summary.create).toBe(0);
    expect(r2.summary.update).toBe(0);
    expect(routeA.playbookId).toBe('bug-fix');
    expect(routeA.source).toBe('user');
    expect(routeB).toMatchObject({ playbookId: routeA.playbookId, source: routeA.source, file: routeA.file });
  });
  // V5-06 #167
  it('an active goal and its owner STOP state survive a shared update unchanged', () => {
    expect(stopBefore.stopped).toBeTruthy();
    expect(stopAfter.goalId).toBe(stopBefore.goalId);
    expect(stopAfter.stopped).toBeTruthy();
    expect(stopAfter.dispatches.map((d) => [d.toolUseId, d.stopRequested])).toEqual(stopBefore.dispatches.map((d) => [d.toolUseId, d.stopRequested]));
  });
  // V5-06 #166
  it('an interrupted journal left before an update is reported with its phase and the journal ends complete', () => {
    expect(interrupted).toBe(true);
    expect(r2.interruptedRun).toMatchObject({ interrupted: true, phase: 'apply' });
    expect(r1.interruptedRun ?? null).toBeNull();
    expect(journalAfter === null || journalAfter.status === 'complete').toBe(true);
  });
});
