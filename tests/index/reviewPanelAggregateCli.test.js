// TASK-001 / BL-002: review-panel-aggregate.mjs main-gate — symlinked
// invocation. Installed mirrors reach the CLI through a symlinked directory
// (.codex/ukit -> ../.claude/ukit): argv[1] carries the symlink path while
// import.meta.url is realpath'd. The gate must still run main() — a silent
// exit 0 with empty output is the regression this guards (same defect class
// fixed in review-verdict.mjs/sidecar-decision.mjs, C84 wave 1).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI_PATH = path.join(
  repoRoot,
  'template_project', '.claude', 'ukit', 'index', 'review-panel-aggregate.mjs',
);

let workRoot;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rpa-cli-'));
});

afterEach(async () => {
  await fs.rm(workRoot, { recursive: true, force: true });
});

const TASK_MD = [
  '# task',
  '## Reviewer Verdict',
  'MEMBER: reviewer-a',
  'VERDICT: APPROVED',
  '## Reviewer Verdict',
  'MEMBER: reviewer-b',
  'VERDICT: APPROVED',
  '## Tail',
  '',
].join('\n');

describe('review-panel-aggregate.mjs main-gate — symlinked invocation', () => {
  it('runs main() when invoked through a symlink: prints VERDICT, not silent exit 0', async () => {
    const taskFile = path.join(workRoot, 'TASK-probe.md');
    await fs.writeFile(taskFile, TASK_MD, 'utf8');
    // Directory-level symlink mirrors the installed .codex/ukit -> ../.claude/ukit
    // layout: argv[1] resolves through the link dir, like `node .codex/ukit/index/...`.
    const linkDir = path.join(workRoot, 'linked-index');
    await fs.mkdir(linkDir);
    const linkPath = path.join(linkDir, 'review-panel-aggregate.mjs');
    await fs.symlink(CLI_PATH, linkPath);

    const run = spawnSync(process.execPath, [linkPath, taskFile], {
      encoding: 'utf8',
      cwd: repoRoot,
      timeout: 15_000,
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('AGREEMENT_MAP:');
    expect(run.stdout).toContain('VERDICT: approved');
  });

  it('usage error path still exits 0 with usage text under symlinked invocation', async () => {
    const linkPath = path.join(workRoot, 'review-panel-aggregate.mjs');
    await fs.symlink(CLI_PATH, linkPath);
    const run = spawnSync(process.execPath, [linkPath], {
      encoding: 'utf8',
      cwd: repoRoot,
      timeout: 15_000,
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain('usage: review-panel-aggregate.mjs');
  });
});

// TASK-C91-017 (W3-AGG1/AGG2/AGG3): fail-closed aggregation — a lone
// CHANGES-REQUESTED blocks approval, zero parseable blocks can never read
// as approved_minor, and non-canonical finding indentation/formatting still
// classifies criticals.
describe('review-panel-aggregate.mjs — fail-closed quorum and parsing', () => {
  async function runWithTask(content) {
    const taskFile = path.join(workRoot, 'TASK-probe.md');
    await fs.writeFile(taskFile, content, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, taskFile], {
      encoding: 'utf8',
      cwd: repoRoot,
      timeout: 15_000,
    });
  }

  it('a single CHANGES-REQUESTED verdict blocks approval', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict',
      'MEMBER: solo-reviewer',
      'VERDICT: CHANGES-REQUESTED',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: changes_requested');
  });

  it('all blocks unparseable → changes_requested, never approved_minor', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict',
      'no fields here — garbage block',
      '## Reviewer Verdict',
      'more unparseable prose',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: changes_requested');
  });

  it('non-canonical finding formats still classify criticals', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict',
      'MEMBER: sloppy-reviewer',
      'VERDICT: APPROVED',
      'FINDINGS:',
      'Critical: auth bypass in src/session.js',
      '* IMPORTANT: missing rate limit on login',
      'minor:',
      '- naming nit in src/x.js',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: changes_requested');
  });

  it('three-member approve panel still yields approved (regression)', async () => {
    const block = (member) => `## Reviewer Verdict\nMEMBER: ${member}\nVERDICT: APPROVED\n`;
    const run = await runWithTask(`# task\n${block('a')}${block('b')}${block('c')}`);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: approved');
  });
});

// TASK-C91-017 fix round 1 (reviewer verdict): a task file re-reviewed after a
// fix round carries `## Reviewer Verdict (round N)` headings — superseded
// rounds must not vote, and a `- (none)` placeholder bullet under `critical:`
// must not fabricate a critical finding.
describe('review-panel-aggregate.mjs — verdict rounds and placeholder bullets', () => {
  async function runWithTask(content) {
    const taskFile = path.join(workRoot, 'TASK-rounds.md');
    await fs.writeFile(taskFile, content, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, taskFile], {
      encoding: 'utf8',
      cwd: repoRoot,
      timeout: 15_000,
    });
  }

  it('round-1 CHANGES-REQUESTED superseded by round-2 APPROVED is ignored', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict',
      'MEMBER: solo',
      'VERDICT: CHANGES-REQUESTED',
      '## Reviewer Verdict (round 2)',
      'MEMBER: solo',
      'VERDICT: APPROVED',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: approved_minor');
    expect(run.stdout).not.toContain('VERDICT: changes_requested');
  });

  it('sole round-2 block still counts — suffix must not make the verdict invisible', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict (round 2)',
      'MEMBER: solo',
      'VERDICT: APPROVED',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: approved_minor');
    expect(run.stdout).toContain('UNPARSED: (none)');
  });

  it('multi-member panel inside the latest round still aggregates', async () => {
    const block = (member) => `## Reviewer Verdict (round 2)\nMEMBER: ${member}\nVERDICT: APPROVED\n`;
    const run = await runWithTask(
      `# task\n## Reviewer Verdict\nMEMBER: solo\nVERDICT: CHANGES-REQUESTED\n${block('a')}${block('b')}`,
    );
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: approved');
  });

  it('- (none) under critical is a placeholder, not a critical finding', async () => {
    const run = await runWithTask([
      '# task',
      '## Reviewer Verdict',
      'MEMBER: solo',
      'VERDICT: APPROVED',
      'FINDINGS:',
      '  critical:',
      '    - (none)',
      '  minor:',
      '    - naming nit in src/x.js',
      '',
    ].join('\n'));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('VERDICT: approved_minor');
    expect(run.stdout).not.toContain('(none) →');
  });
});
