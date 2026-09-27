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
