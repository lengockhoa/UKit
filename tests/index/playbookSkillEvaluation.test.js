import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// C86 TASK-C86-026 (BL-026): the skill-evaluation playbook end-to-end
// (CENSUS PB-U11 authoring half + PB-U12 measurement half — the program's
// measurement spine).
//  - authoring fixture: "make this a skill" (SPEC §4 verbatim) →
//    playbookId skill-evaluation + the real builtin file resolves (no
//    missing degrade); the file's contract is `yarn skill:audit
//    init/status/record` + RED→GREEN→REFACTOR + trigger-accuracy
//    discoverability;
//  - measurement fixture: "did this change help" → the same playbook; the
//    contract is named fixture set → control-vs-changed arms → scored
//    comparison → verdict recorded with fixture IDs + scores + arm
//    assignment (emitExperimentScorecard enforces the verdict enum);
//  - confusable pair 6: "verify the audit passes" (check an artifact) →
//    verification workGroup, never skill-evaluation;
//  - malformed frontmatter → frontmatterValid: false + registry skip +
//    playbook-missing degrade.
//
// Routing-note (fixed in the T-026 review round): the planner's embellished
// fixture "make this repeated fix flow a skill" now resolves
// skill-evaluation — the bug-fix row yields on a skill-ask signal and the
// skill-evaluation trigger was widened to cover the verbatim fixture.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import { emitExperimentScorecard } from '../../src/core/experiments/deliberation.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLAYBOOK_FILE = path.join(REPO_ROOT, 'template_user', 'playbooks', 'skill-evaluation.md');
const BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const AUDIT_SCRIPT = path.join(REPO_ROOT, 'scripts', 'skill', 'audit-skill.mjs');
const PACKAGE_JSON = path.join(REPO_ROOT, 'package.json');

let tmpDir;
let projectRoot;
let homeDir;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

async function resolvePrompt(promptText, executionMode = 'local-build', builtinDir = BUILTIN_DIR) {
  return resolvePlaybookId({
    promptText,
    executionMode,
    projectRoot,
    homeDir,
    builtinDir,
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-eval-playbook-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('case 1 (happy): authoring fixture routes skill-evaluation and the file resolves', () => {
  it('"make this a skill" resolves playbookId + builtin file — no missing degrade', async () => {
    const resolution = await resolvePrompt('make this a skill');
    expect(resolution.playbookId).toBe('skill-evaluation');
    expect(resolution.workGroup).toBe('skill-evaluation');
    expect(resolution.lane).toBe('local-build');
    expect(resolution.reason ?? null).toBeNull();
    expect(resolution.file).toBe(PLAYBOOK_FILE);
    expect(resolution.source).toBe('builtin');

    const route = await resolvePlaybookRoute({
      promptText: 'make this a skill',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: BUILTIN_DIR,
    });
    expect(route.playbookId).toBe('skill-evaluation');
    expect(route.playbookLoad ?? null).toBeNull();
  });

  it('"make this repeated fix flow a skill" (planner fixture) resolves skill-evaluation — defect vocab must not steal it to bug-fix', async () => {
    const resolution = await resolvePrompt('make this repeated fix flow a skill');
    expect(resolution.playbookId).toBe('skill-evaluation');
    expect(resolution.workGroup).toBe('skill-evaluation');
    expect(resolution.reason ?? null).toBeNull();
  });
});

describe('case 2 (happy): measurement fixture routes the same playbook — not verification', () => {
  it('"did the new routing skill improve outcomes?" resolves skill-evaluation', async () => {
    const resolution = await resolvePrompt('did the new routing skill improve outcomes?');
    expect(resolution.playbookId).toBe('skill-evaluation');
    expect(resolution.workGroup).toBe('skill-evaluation');
    expect(resolution.file).toBe(PLAYBOOK_FILE);
    // Pair-6 discriminator: this is a measure-the-change ask, not a
    // check-an-artifact ask — the row it must NOT land on.
    expect(resolution.workGroup).not.toBe('verification');
  });
});

describe('case 3 (happy): playbook file contract', () => {
  it('ships frontmatter, authoring + measurement halves, and both finish predicates', async () => {
    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: skill-evaluation');
    expect(raw).toContain('lanes: [local-build, review-release]');

    // Authoring half (PB-U11): skill → yarn skill:audit clean → discoverable.
    expect(raw).toMatch(/authoring/i);
    expect(raw).toContain('yarn skill:audit');
    expect(raw).toContain('skill:audit init');
    expect(raw).toContain('skill:audit record');
    expect(raw).toContain('skill:audit status');
    expect(raw).toMatch(/open rationalizations/);
    expect(raw).toMatch(/discoverab/i);
    expect(raw).toMatch(/trigger-accuracy/);

    // Measurement half (PB-U12): named fixture set → arms → scored
    // comparison → verdict recorded.
    expect(raw).toMatch(/measurement/i);
    expect(raw).toMatch(/fixture/);
    expect(raw).toMatch(/arm/);
    expect(raw).toMatch(/scor/);
    expect(raw).toMatch(/verdict/);
    expect(raw).toMatch(/emitExperimentScorecard|scorecard/);

    // Playbook format contract.
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    const stepLines = raw.split('\n').filter((line) => /^[1-9]\.\s/.test(line));
    expect(stepLines.length).toBeGreaterThanOrEqual(5);
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('registers as playbookId skill-evaluation through loadRegistry', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'skill-evaluation');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['local-build', 'review-release']);
    expect(record.workGroup).toBe('skill-evaluation');
    expect(record.source).toBe('builtin');
  });
});

describe('case 4 (happy): audit surface — yarn skill:audit is the named validation command', () => {
  it('package.json resolves the script and the playbook names it verbatim', async () => {
    const pkg = JSON.parse(await fs.readFile(PACKAGE_JSON, 'utf8'));
    expect(pkg.scripts['skill:audit']).toBe('node ./scripts/skill/audit-skill.mjs');
    expect(fsSync.existsSync(AUDIT_SCRIPT)).toBe(true);

    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    expect(raw).toContain('yarn skill:audit');
  });

  it('the audit script resolves: usage without args, init → record → status round-trip', async () => {
    // No args → usage on stderr, nonzero exit (the script is real, not a stub).
    expect(() => execFileSync('node', [AUDIT_SCRIPT], { encoding: 'utf8' }))
      .toThrowError(/yarn skill:audit/);

    // init copies the skill-quality templates from <cwd>/template_project —
    // stage them under the throwaway root so the round-trip exercises the
    // real copy path without touching the repo.
    const templateSource = path.join(
      tmpDir, 'template_project', '.claude', 'skills', 'skill-quality',
    );
    await fs.mkdir(templateSource, { recursive: true });
    for (const fileName of [
      'pressure-scenario-template.md',
      'rationalization-table-template.md',
      'trigger-accuracy-template.md',
    ]) {
      await fs.writeFile(path.join(templateSource, fileName), `# ${fileName}\n`, 'utf8');
    }

    // The authoring half's audit loop is real machinery: init scaffolds the
    // audit dir, record appends phase entries, status reports them.
    const init = execFileSync('node', [AUDIT_SCRIPT, 'init', 'demo-skill'], {
      cwd: tmpDir,
      encoding: 'utf8',
    });
    expect(init).toContain('[skill:audit init] demo-skill');
    expect(init).toContain('copied: pressure-scenario-template.md');

    const entry = JSON.stringify({ phase: 'GREEN', note: 'compliant' });
    execFileSync('node', [AUDIT_SCRIPT, 'record', 'demo-skill'], {
      cwd: tmpDir,
      input: entry,
      encoding: 'utf8',
    });
    const status = execFileSync('node', [AUDIT_SCRIPT, 'status', 'demo-skill'], {
      cwd: tmpDir,
      encoding: 'utf8',
    });
    expect(status).toContain('entries: 1');
    expect(status).toContain('open rationalizations: 0');
  });
});

describe('case 5 (edge — confusable pair 6): check-an-artifact routes verification, not skill-evaluation', () => {
  it('"verify the audit passes" resolves the verification work group', async () => {
    const resolution = await resolvePrompt('verify the audit passes', 'local-fix');
    expect(resolution.workGroup).toBe('verification');
    expect(resolution.playbookId).not.toBe('skill-evaluation');
    expect(resolution.reason ?? null).not.toBe('ambiguous-route');
  });
});

describe('case 6 (edge — scoring honesty): a bare vibe verdict violates the finish predicate', () => {
  it('the playbook requires fixture IDs + scores + arm assignment; the scorecard machinery enforces the verdict enum', async () => {
    const raw = await fs.readFile(PLAYBOOK_FILE, 'utf8');
    const collapsed = raw.replace(/\s+/g, ' ');
    // Finish predicate: every measurement verdict carries fixture IDs,
    // per-arm scores, and the recorded arm assignment — verbatim.
    expect(collapsed).toMatch(/fixture IDs?/);
    expect(collapsed).toMatch(/arm assignment/);
    expect(collapsed).toMatch(/does not finish|not finish|invalid/i);

    // The machinery the playbook names is real: emitExperimentScorecard
    // rejects a vibe verdict outside the net-gain|neutral|negative enum and
    // only net-gain is promotion-eligible.
    expect(() => emitExperimentScorecard({ experimentId: 'exp-1', verdict: 'it-felt-better' }))
      .toThrow(TypeError);
    const scorecard = emitExperimentScorecard({
      experimentId: 'exp-1',
      taskClass: 'routing',
      baselineRef: 'fixtures.jsonl#control',
      deltas: { quality: 2, rework: -1, latency: 0, calls: 0 },
      verdict: 'net-gain',
    });
    expect(scorecard.promotionEligible).toBe(true);
    expect(scorecard.disposition).toBe('maintainer-review');
    const neutral = emitExperimentScorecard({ experimentId: 'exp-2', verdict: 'neutral' });
    expect(neutral.promotionEligible).toBe(false);
    expect(neutral.disposition).toBe('stay-disabled');
  });
});

describe('case 7 (edge — malformed): missing id: degrades to registry skip + mode-only', () => {
  it('skill-evaluation.md without id: is frontmatterValid: false and the route degrades playbook-missing', async () => {
    const badBuiltin = path.join(tmpDir, 'bad-builtin');
    await writePlaybook(badBuiltin, 'skill-evaluation.md',
      '---\nlanes: [local-build, review-release]\n---\nbody without an id field\n');

    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: badBuiltin,
    });
    const malformed = records.find((r) => r.file.endsWith('skill-evaluation.md'));
    expect(malformed).toBeTruthy();
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');
    expect(records.find((r) => r.playbookId === 'skill-evaluation')).toBeUndefined();

    const resolution = await resolvePrompt('make this a skill', 'local-build', badBuiltin);
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('skill-evaluation');
    expect(resolution.reason).toBe('playbook-missing');

    const route = await resolvePlaybookRoute({
      promptText: 'make this a skill',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: badBuiltin,
    });
    expect(route.playbookLoad).toBe('missing');
  });
});
