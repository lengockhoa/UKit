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

  // BL-019 (SPEC FR-001): the metrics run derives the per-(mode,tier)
  // reliability table from the joined corpus, writes the tier-map.json cache
  // artifact, and prints the tier-selection rollup (joined routes, agreement,
  // cheaper-share, promote/hold + reasons).
  describe('tier-selection rollup (BL-019)', () => {
    async function seedJoined(entries) {
      const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
      const ledgerDir = path.join(cacheDir, 'exec-ledger');
      await fs.mkdir(ledgerDir, { recursive: true });
      await fs.writeFile(path.join(cacheDir, 'route-audit.json'), JSON.stringify({ entries }));
      await Promise.all(entries.map((entry) => fs.writeFile(
        path.join(ledgerDir, `${entry.requestKey.replace(/[^a-z0-9-]/gi, '_')}.json`),
        JSON.stringify({
          requestKey: entry.requestKey,
          writeAttempted: true,
          writeSucceeded: entry.writeSucceeded !== false,
        }),
      )));
    }

    function auditRow(requestKey, executionMode, modelTier, writeSucceeded = true) {
      return { ts: 1, requestKey, executionMode, modelTier, taskType: 'bugfix', writeSucceeded };
    }

    it('seeds ≥50 joined → promote rollup + tier-map.json artifact', async () => {
      const entries = [];
      const modes = [
        ['tiny-fix', 'lite'], ['local-fix', 'code'], ['local-build', 'code'],
        ['find-cause', 'code'], ['shared-edit', 'code'],
        ['map-impact', 'code'], ['review-release', 'smart'],
      ];
      let key = 0;
      for (const [mode, tier] of modes) {
        for (let i = 0; i < 10; i += 1) entries.push(auditRow(`rk-${key += 1}`, mode, tier));
      }
      // local-fix runs on lite too (reliable) — the one cheaper disagreement.
      for (let i = 0; i < 10; i += 1) entries.push(auditRow(`rk-${key += 1}`, 'local-fix', 'lite'));
      await seedJoined(entries);

      const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
      expect(stdout).toMatch(/tier-selection/i);
      expect(stdout).toMatch(/joined.*80|80.*joined/i);
      expect(stdout).toMatch(/promote/i);

      const { stdout: jsonOut } = await execFileAsync('node', [binPath, 'metrics', '--json'], { cwd: tmpDir });
      const parsed = JSON.parse(jsonOut);
      expect(parsed.tierSelection).toBeDefined();
      expect(parsed.tierSelection.joinedRoutes).toBe(80);
      expect(parsed.tierSelection.decision).toBe('promote');
      expect(parsed.tierSelection.agreement).toBeCloseTo(6 / 7, 5);

      const artifact = JSON.parse(await fs.readFile(
        path.join(tmpDir, '.ukit', 'storage', 'cache', 'tier-map.json'), 'utf8'));
      expect(artifact.version).toBe(1);
      expect(artifact.decision).toBe('promote');
      expect(artifact.byMode['local-fix']).toBe('lite');
      for (const tier of Object.values(artifact.byMode)) {
        expect(['lite', 'code', 'smart']).toContain(tier);
      }
    });

    it('seeds <50 joined → hold rollup with reason, no promote', async () => {
      await seedJoined(
        Array.from({ length: 12 }, (_, i) => auditRow(`rk-${i}`, 'local-fix', 'code')),
      );

      const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
      expect(stdout).toMatch(/tier-selection/i);
      expect(stdout).toMatch(/hold/i);
      expect(stdout).toMatch(/joined<50|below.*50/i);

      const artifact = JSON.parse(await fs.readFile(
        path.join(tmpDir, '.ukit', 'storage', 'cache', 'tier-map.json'), 'utf8'));
      expect(artifact.decision).toBe('hold');
    });

    it('empty corpus → tier-selection n/a, no artifact, exit 0', async () => {
      const { stdout } = await execFileAsync('node', [binPath, 'metrics'], { cwd: tmpDir });
      expect(stdout).toMatch(/tier-selection/i);
      await expect(fs.readFile(
        path.join(tmpDir, '.ukit', 'storage', 'cache', 'tier-map.json'), 'utf8',
      )).rejects.toThrow();
    });
  });
});
