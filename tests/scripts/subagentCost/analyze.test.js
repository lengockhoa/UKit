import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTree } from '../../fixtures/subagent-cost/buildTree.js';

const rootDir = path.resolve(import.meta.dirname, '../../..');
const cli = path.join(rootDir, 'scripts/audit/subagent-cost/analyze.mjs');
const tempDirs = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subagent-cost-'));
  tempDirs.push(dir);
  return dir;
}
function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe('subagent-cost report CLI', () => {
  it('writes full report JSON and markdown for a synthetic corpus', () => {
    const root = buildTree(path.join(tempDir(), 'tree'));
    const json = path.join(tempDir(), 'report.json');
    const md = path.join(tempDir(), 'report.md');
    const result = run(['--root', root, '--json', json, '--md', md]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(fs.readFileSync(json, 'utf8'));
    expect(report.schema).toBe('subagent-cost/v1');
    expect(report.metrics.totals.sub.calls).toBe(3);
    expect(report.metrics.byDepth['1'].calls).toBe(3);
    expect(Object.keys(report.headline)).toEqual(['subShare', 'subUncachedShare', 'contextAmplification', 'duplicateContextRatio', 'avgCallsPerTask']);
    const markdown = fs.readFileSync(md, 'utf8');
    for (const heading of ['## Totals', '## By type', '## Top agents (20)', '## Top turns (20)', '## Token flow (5 costliest turns)']) expect(markdown).toContain(heading);
  });

  it('never emits prompt or description canaries in either output', () => {
    const root = buildTree(path.join(tempDir(), 'tree'));
    const transcript = path.join(root, `${path.basename(root)}.jsonl`);
    const rows = fs.readFileSync(transcript, 'utf8').replaceAll('synthetic delegated prompt', 'CANARY_SECRET_STRING');
    fs.writeFileSync(transcript, rows);
    const meta = path.join(root, path.basename(root), 'subagents', 'agent-plan.meta.json');
    fs.writeFileSync(meta, fs.readFileSync(meta, 'utf8').replace('synthetic planner', 'CANARY_SECRET_STRING'));
    const json = path.join(tempDir(), 'report.json');
    const md = path.join(tempDir(), 'report.md');
    const result = run(['--root', root, '--json', json, '--md', md]);
    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync(json, 'utf8')).not.toContain('CANARY_SECRET_STRING');
    expect(fs.readFileSync(md, 'utf8')).not.toContain('CANARY_SECRET_STRING');
  });

  it.each([[['--root', '/definitely/not/a/corpus'], 'root not found:'], [['--root', '/tmp', '--bogus'], 'bad flag:']])('rejects invalid CLI invocation %j with exit 2', (args, message) => {
    const result = run(args);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
  });

  it('returns null metrics and a complete missing list for empty and future-filtered corpora', async () => {
    const empty = tempDir();
    const json = path.join(tempDir(), 'empty.json');
    const md = path.join(tempDir(), 'empty.md');
    const result = run(['--root', empty, '--since', '2999-01-01T00:00:00.000Z', '--json', json, '--md', md]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(fs.readFileSync(json, 'utf8'));
    expect(report.headline.subShare).toBeNull();
    expect(report.headline.avgCallsPerTask).toBeNull();
    expect(report.missing.length).toBeGreaterThan(0);
  });

  it('lists every required missing-telemetry category', async () => {
    const root = buildTree(path.join(tempDir(), 'tree'));
    const { buildReport } = await import('../../../scripts/audit/subagent-cost/analyze.mjs');
    const report = await buildReport(root);
    const missing = report.missing.join(' ').toLowerCase();
    for (const term of ['provider', 'latency', 'retry', 'price', 'codex', 'omp', 'observability']) expect(missing).toContain(term);
  });
});
