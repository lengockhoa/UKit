// @test-size medium
// V5-11: the optional owner grant for a publish, through the real `ukit mission` commands in throwaway projects.
// Plan: 2 cases, one temporary project each, removed after each test.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cliAs, missionOf, mkRoot, writeJson } from '../b25/_e-helpers.js';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
afterEach(() => { cleanRoots(); process.exitCode = 0; });
const GATES = ['release-verify', 'review'];
async function project(releaseGates) {
  const root = mkRoot(); fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture-pkg', version: '1.0.0' }));
  const cli = cliAs(root, 's1'); const plan = async (gates) => expect((await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'publish', milestones: [{ id: 'M1', title: 'build' }], releaseGates: gates }))).code).toBe(0);
  await cli('capture', 'Implement the exporter in src/a.js, then publish the package to npm.'); await plan(releaseGates);
  await cli('plan', 'candidate', 'cand-a', '1.0.0');
  const qualify = async () => { await cli('plan', 'evidence', 'release-verify', 'run-1'); await cli('plan', 'evidence', 'review', 'receipt-1'); };
  return { root, cli, plan, qualify, publish: (...a) => cli('guard', 'npm', 'publish', ...a) };
}

describe('b49: owner publication authority', () => {
  it('[V5-11:174] one entry in the plan turns the grant on or off, for the publish alone, and one module decides it', async () => {
    const p = await project(GATES); await p.qualify();
    expect((await p.publish()).code).toBe(0); // not asked for: no grant is needed
    await p.plan([...GATES, 'release-grant']); const held = await p.publish();
    expect([held.code, /missing: ([^)]*)/.exec(held.out)?.[1]]).toEqual([1, 'release-grant']); // the other gates keep their proof
    for (const other of [['npm', 'test'], ['npm', 'pack'], ['git', 'commit', '-m', 'x']]) expect((await p.cli('guard', ...other)).code, other.join(' ')).toBe(0);
    await p.plan(GATES); expect((await p.publish()).code).toBe(0);
    // the rule has one owner; the CLI and the restored summary only ask it
    const runtime = path.join(REPO, 'template_project/.claude/ukit/runtime'); const files = fs.readdirSync(runtime, { recursive: true }).map((f) => String(f).replace(/\\/g, '/')).filter((f) => f.endsWith('.mjs'));
    expect(files.filter((f) => /kind: 'release-grant'/.test(fs.readFileSync(path.join(runtime, f), 'utf8')))).toEqual(['mission/plan.mjs']);
  });

  it('[V5-11:179] a grant that no longer holds names what is missing, and granting the present candidate is the exact way back', async () => {
    const p = await project([...GATES, 'release-grant']); await p.qualify(); await p.cli('plan', 'grant', '1.0.0', '--by', 'owner'); expect((await p.publish()).code).toBe(0);
    // withdrawn: refused on that gate alone, the verified work stays
    await p.cli('plan', 'evidence', 'release-grant', 'publish@1.0.0', '--fail'); const out = await p.publish();
    expect([out.code, /missing: ([^)]*)/.exec(out.out)?.[1]]).toEqual([1, 'release-grant']);
    await p.cli('plan', 'grant', '1.0.0', '--by', 'owner'); expect((await p.publish()).code).toBe(0);
    // another candidate: the old grant is kept as history and is not used; recovery is a new check and a new grant
    await p.cli('plan', 'candidate', 'cand-b', '1.0.0'); const moved = await p.publish(); expect(moved.code).toBe(1); expect(moved.out).toMatch(/release-grant/);
    await p.qualify(); expect(/missing: ([^)]*)/.exec((await p.publish()).out)?.[1]).toBe('release-grant');
    await p.cli('plan', 'grant', '1.0.0', '--by', 'owner'); expect((await p.publish()).code).toBe(0);
    const grants = readPlan(p.root, missionOf(p.root)).evidence.filter((e) => e.kind === 'release-grant'); expect(new Set(grants.map((g) => g.candidate))).toEqual(new Set(['cand-a', 'cand-b']));
  });
});
