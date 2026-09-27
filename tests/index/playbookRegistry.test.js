import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// C84 TASK-007 (BL-009): the playbook registry scans project .ukit/playbooks >
// ~/.ukit/playbooks > packaged builtin dir, parses `id:` + `lanes:` frontmatter,
// and resolves playbookId through the ARCH §Routing Decision Table.
// Unknown/malformed/missing degrade to playbookId: null with a logged reason —
// routing never blocks on playbook resolution.

import {
  loadRegistry,
  resolvePlaybookId,
  PLAYBOOK_ROUTING_TABLE,
  PLAYBOOK_ID_ALIASES,
} from '../../src/index/playbookRegistry.js';

let tmpDir;
let homeDir;
let projectRoot;
let builtinDir;
let userPlaybooksDir;
let projectPlaybooksDir;
let builtinPlaybooksDir;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

const VALID_FRONTMATTER = (id, lanes) => `---\nid: ${id}\nlanes: ${lanes}\n---\n`;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-registry-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  builtinDir = path.join(tmpDir, 'builtin');
  userPlaybooksDir = path.join(homeDir, '.ukit', 'playbooks');
  projectPlaybooksDir = path.join(projectRoot, '.ukit', 'playbooks');
  builtinPlaybooksDir = builtinDir;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('routing decision table', () => {
  it('ships all 16 ARCH rows (15 work groups + the handoff-cycle escape row)', () => {
    expect(PLAYBOOK_ROUTING_TABLE).toHaveLength(16);
    const groups = PLAYBOOK_ROUTING_TABLE.map((row) => row.workGroup);
    for (const expected of [
      'small-feature', 'feature-implementation', 'bug-fix', 'investigation',
      'runtime-forensics', 'refactor', 'performance', 'architecture-decision',
      'prototype', 'migration', 'verification', 'skill-evaluation',
      'session-pickup', 'autonomous-run', 'release', 'handoff-cycle',
    ]) {
      expect(groups).toContain(expected);
    }
  });

  it('aliases canonical id feature-implementation to issue-implementation.md', () => {
    expect(PLAYBOOK_ID_ALIASES['feature-implementation']).toBe('issue-implementation');
  });
});

describe('loadRegistry', () => {
  it('resolve order: project > user > builtin on playbookId collisions', async () => {
    await writePlaybook(builtinPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}builtin body\n`);
    await writePlaybook(userPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}user body\n`);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const bugFix = records.find((r) => r.playbookId === 'bug-fix');
    expect(bugFix.source).toBe('user');
    expect(bugFix.frontmatterValid).toBe(true);
    expect(bugFix.lanes).toEqual(['find-cause']);

    await writePlaybook(projectPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}project body\n`);
    const records2 = await loadRegistry({ projectRoot, homeDir, builtinDir });
    expect(records2.find((r) => r.playbookId === 'bug-fix').source).toBe('project');
  });

  it('malformed files are skipped with a reason, valid siblings still load', async () => {
    await writePlaybook(userPlaybooksDir, 'unterminated.md', '---\nid: x\nno closing fence\n');
    await writePlaybook(userPlaybooksDir, 'no-id.md', `${VALID_FRONTMATTER('', '[]')}body\n`);
    await writePlaybook(userPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}ok body\n`);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const invalid = records.filter((r) => r.frontmatterValid === false);
    expect(invalid.length).toBe(2);
    expect(invalid.every((r) => typeof r.reason === 'string' && r.reason.length > 0)).toBe(true);
    expect(invalid.map((r) => path.basename(r.file)).sort()).toEqual(['no-id.md', 'unterminated.md']);
    expect(records.find((r) => r.playbookId === 'bug-fix').frontmatterValid).toBe(true);
  });

  it('missing dirs yield an empty registry without throwing', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: path.join(tmpDir, 'no-builtin'),
    });
    expect(records).toEqual([]);
  });
});

describe('resolvePlaybookId — degrade paths', () => {
  it('non-playbook prompts resolve playbookId: null with a logged reason', async () => {
    for (const promptText of ['summarize this repo', 'push to git']) {
      const resolution = await resolvePlaybookId({
        promptText,
        executionMode: 'informational',
        escalationTriggers: [],
        projectRoot,
        homeDir,
        builtinDir,
      });
      expect(resolution.playbookId, promptText).toBeNull();
      expect(resolution.reason, promptText).toBe('no-route-match');
    }
  });

  it('routed id whose playbook file was never registered degrades to null', async () => {
    // runtime-forensics ships no playbook file this cycle — the table row
    // matches, the registry misses, and the route degrades (ARCH §Failure
    // Modes: degrade + reason, never block).
    const resolution = await resolvePlaybookId({
      promptText: 'the app hangs sometimes after ~10 minutes',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('runtime-forensics');
    expect(resolution.reason).toBe('playbook-missing');
  });

  it('routed id whose file was deleted after registration degrades — never throws', async () => {
    await writePlaybook(builtinPlaybooksDir, 'investigation.md',
      `${VALID_FRONTMATTER('investigation', '[find-cause, map-impact]')}body\n`);
    const first = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(first.playbookId).toBe('investigation');

    await fs.rm(path.join(builtinPlaybooksDir, 'investigation.md'));
    const second = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(second.playbookId).toBeNull();
    expect(second.workGroup).toBe('investigation');
    expect(second.reason).toBe('playbook-missing');
  });

  it('project-tier malformed file is skipped — route falls back to mode-only', async () => {
    await writePlaybook(projectPlaybooksDir, 'investigation.md',
      '---\nid: investigation\nunterminated frontmatter never closes\n');
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    expect(records.some((r) => r.file.endsWith('investigation.md') && r.frontmatterValid === false))
      .toBe(true);

    const resolution = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('playbook-missing');
  });

  it('an unresolved tie degrades to null + reason instead of guessing', async () => {
    // Create-verb trigger plus a data-move discriminator ⇒ small-feature and
    // migration both match; the resolver refuses to guess.
    const resolution = await resolvePlaybookId({
      promptText: 'create a table migration',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('ambiguous-route');
  });
});

describe('resolvePlaybookId — registered groups', () => {
  beforeEach(async () => {
    await writePlaybook(builtinPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}bug body\n`);
    await writePlaybook(builtinPlaybooksDir, 'issue-implementation.md',
      `${VALID_FRONTMATTER('issue-implementation', '[local-build, shared-edit, map-impact]')}impl body\n`);
    await writePlaybook(builtinPlaybooksDir, 'investigation.md',
      `${VALID_FRONTMATTER('investigation', '[find-cause, map-impact]')}inv body\n`);
    await writePlaybook(userPlaybooksDir, 'small-feature.md',
      `${VALID_FRONTMATTER('small-feature', '[local-fix, local-build]')}sf body\n`);
  });

  it('confusable pair 4: "why does Save fail" → investigation, "fix Save" → bug-fix', async () => {
    const investigation = await resolvePlaybookId({
      promptText: 'why does Save fail',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(investigation.playbookId).toBe('investigation');
    expect(investigation.workGroup).toBe('investigation');
    expect(investigation.lane).toBe('find-cause');

    const bugFix = await resolvePlaybookId({
      promptText: 'fix the Save button',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(bugFix.playbookId).toBe('bug-fix');
    expect(bugFix.workGroup).toBe('bug-fix');
    expect(bugFix.lane).toBe('find-cause');
  });

  it('confusable pair 1: "create a login form" → small-feature, OAuth contract → feature-implementation', async () => {
    const small = await resolvePlaybookId({
      promptText: 'create a login form',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(small.playbookId).toBe('small-feature');
    expect(small.workGroup).toBe('small-feature');

    const feature = await resolvePlaybookId({
      promptText: 'implement OAuth login flow',
      executionMode: 'local-build',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(feature.playbookId).toBe('feature-implementation');
    expect(feature.workGroup).toBe('feature-implementation');
  });

  it('feature-implementation emits the canonical id via the issue-implementation alias', async () => {
    const resolution = await resolvePlaybookId({
      promptText: 'add a reset-all-user-data button to settings',
      executionMode: 'local-build',
      escalationTriggers: ['destructive-action'],
      projectRoot, homeDir, builtinDir,
    });
    expect(resolution.playbookId).toBe('feature-implementation');
    expect(resolution.workGroup).toBe('feature-implementation');
  });

  it('the handoff-cycle row resolves a workGroup, never a playbookId', async () => {
    const resolution = await resolvePlaybookId({
      promptText: 'execute the handoff pipeline for this multi-task cycle',
      executionMode: 'shared-edit',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('handoff-cycle');
  });
});
