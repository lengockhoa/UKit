import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-metrics-cli-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('ukit metrics', () => {
  it('exits 0 and prints zeroed table on an empty repo', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    expect(stdout).toMatch(/route-outcomes/i);
    expect(stdout).toMatch(/memory/i);
  });

  it('--json output parses with routeOutcomes/failurePatterns/memory keys', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics', '--json'], { cwd: tmpDir });
    const parsed = JSON.parse(stdout);
    expect(parsed).toHaveProperty('routeOutcomes');
    expect(parsed).toHaveProperty('failurePatterns');
    expect(parsed).toHaveProperty('memory');
  });

  it('unknown flag exits non-zero', async () => {
    await expect(
      execFileAsync('node', [binPath, 'metrics', '--bogus'], { cwd: tmpDir }),
    ).rejects.toMatchObject({ code: 1 });
  });

  it('prints skills/retriever-lanes/feedback sections from telemetry fixtures', async () => {
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    const ledgerDir = path.join(cacheDir, 'exec-ledger');
    await fs.mkdir(ledgerDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'route-audit.json'), JSON.stringify({
      entries: [{ ts: 1, requestKey: 'route-v3:k1', skillIds: ['x'], executionMode: 'local-fix' }],
    }));
    await fs.writeFile(path.join(ledgerDir, 'l1.json'),
      JSON.stringify({ requestKey: 'route-v3:k1', writeSucceeded: true }));
    await fs.writeFile(path.join(cacheDir, 'retriever-lanes.jsonl'),
      JSON.stringify({ ts: 1, query: 'ab'.repeat(32), mode: 'route', lanes: { exact: { hits: 1, weightUsed: 1 } }, mergedPaths: ['a.js'], merge: 'rrf' }) + '\n');
    await fs.writeFile(path.join(cacheDir, 'feedback-manual.jsonl'),
      JSON.stringify({ ts: 1, text: 'wrong lane' }) + '\n');

    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    expect(stdout).toMatch(/feedback/i);
    expect(stdout).toMatch(/skills/i);
    expect(stdout).toMatch(/retriever-lanes/i);
    expect(stdout).toMatch(/user-correction/);
    expect(stdout).toMatch(/\bx\b/);

    const { stdout: jsonOut } = await execFileAsync('node', [binPath, 'metrics', '--json'], { cwd: tmpDir });
    const parsed = JSON.parse(jsonOut);
    expect(parsed).toHaveProperty('feedback');
    expect(parsed).toHaveProperty('skillAccuracy');
    expect(parsed).toHaveProperty('laneStats');
    expect(parsed.skillAccuracy.skills.x.triggers).toBe(1);
    expect(parsed.laneStats.lanes.exact.retrievals).toBe(1);
  });

  it('degrades to n/a lines and exit 0 when artifacts are absent', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    expect(stdout).toMatch(/feedback/i);
    expect(stdout).toMatch(/skills/i);
    expect(stdout).toMatch(/retriever-lanes/i);
    expect(stdout).toMatch(/learning/i);
  });

  // TASK-232 case 7
  it('prints a learning section with pending suggestion count and targets', async () => {
    const learningDir = path.join(tmpDir, '.ukit', 'storage', 'learning');
    await fs.mkdir(learningDir, { recursive: true });
    await fs.writeFile(path.join(learningDir, 'suggestions.json'), JSON.stringify({
      generatedAt: new Date().toISOString(),
      applied: [],
      suggestions: [
        { target: 'codeIntel.retriever.weights.vector', current: 0.6, suggested: 0.5, evidence: {} },
        { target: 'orchestration.escalation.debugLoopThreshold', current: 2, suggested: 1, evidence: {} },
      ],
      skipped: [],
    }));

    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    expect(stdout).toMatch(/learning/i);
    expect(stdout).toMatch(/pending=2|pending: 2|2 pending/);
    expect(stdout).toMatch(/codeIntel\.retriever\.weights\.vector/);
    expect(stdout).toMatch(/orchestration\.escalation\.debugLoopThreshold/);

    const { stdout: jsonOut } = await execFileAsync('node', [binPath, 'metrics', '--json'], { cwd: tmpDir });
    const parsed = JSON.parse(jsonOut);
    expect(parsed).toHaveProperty('learning');
    expect(parsed.learning.pending).toBe(2);
  });

  it('prints learning n/a when the suggestions artifact is absent', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
    const learningBlock = stdout.split(/learning/i)[1] ?? '';
    expect(learningBlock).toMatch(/n\/a/);
  });
});
