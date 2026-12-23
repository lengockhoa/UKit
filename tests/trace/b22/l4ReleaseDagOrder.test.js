// @test-serial: it compares measured times
// Batch 22 lane 4: the real release verifier runs its official phases as a dependency-aware DAG — concurrent where
// independent, but no phase starts before every phase it depends on has finished.
// Category: integration (spawns verify-release with fake yarn/npm on PATH, tmp git fixture, torn down). 1 case.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { buildEdges } from '../../../scripts/release/release-dag.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b22l4-dag-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = path.join(root, 'fake-bin');
  fs.mkdirSync(bin);
  const tool = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
  tool('yarn', `${fakeCoreLaneShell()}\nsleep 0.2; exit 0`);
  tool('npm', 'exit 0');
  return { root, bin };
}

describe.skipIf(process.platform === 'win32')('release verification DAG (b22 l4)', () => {
  // UVE-P2 L349
  it('verify-release overlaps independent phases yet starts every phase only after all of its dependency edges finished', () => {
    const { root, bin } = fixture();
    const r = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 90_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4' } });
    const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
    if (evidence) roots.push(evidence);
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    const span = run.phases.map((p) => [Date.parse(p.startedAt), Date.parse(p.finishedAt)]);
    const edges = buildEdges(releaseSteps);
    // Counterfactual guard: the edge set is non-trivial (some phases depend on others, some do not).
    expect(edges.some((d) => d.length > 0)).toBe(true);
    expect(edges.some((d) => d.length === 0)).toBe(true);
    // Dependency-aware: no phase started before any of its dependencies finished.
    edges.forEach((deps, i) => { for (const d of deps) expect(span[i][0], `${releaseSteps[i].label} started before ${releaseSteps[d].label} finished`).toBeGreaterThanOrEqual(span[d][1]); });
    // Not sequential: at least two phases ran at the same time.
    const overlap = span.some((x, i) => span.some((y, j) => i !== j && x[0] < y[1] && y[0] < x[1]));
    expect(overlap).toBe(true);
    // A strictly sequential schedule would take at least the sum of all phase durations.
    const sum = span.reduce((a, [s, f]) => a + (f - s), 0);
    const wall = Math.max(...span.map((s) => s[1])) - Math.min(...span.map((s) => s[0]));
    expect(wall).toBeLessThan(sum);
  }, 120_000);
});
