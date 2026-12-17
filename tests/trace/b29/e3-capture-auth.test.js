// @test-size small
// b29 lane E3 CP row V5-09:377 — capture of an eligible effect (a plan mutation intent) uses AUTHENTIC matching owner
// authorization and records a DIRECT reference to the actual observed operation: a standing owner STOP refuses the
// intent capture (no authorization -> no captured effect); after a real owner work order the intent is captured, the
// intended-vs-observed counts stay distinguishable (reconcile reports the unreconciled intent), the receipt only
// settles against a recorded intent naming a real produced ref (the actual git commit sha), and a receipt without an
// intent or a conflicting repeat is refused. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, events, missionOf } from '../b25/_e-helpers.js';
import { gitRepo } from '../b28/_p-helpers.js';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

describe('b29 E3 CP: owner-authorization capture references the actual observed operation', () => {
  it('[e3-09-377] a STOP-standing capture refuses the effect; a real work order authorizes it; the receipt settles only on the recorded intent with the real operation ref', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const mid = missionOf(root);
    const planFile = path.join(root, 'plan.json');
    fs.writeFileSync(planFile, JSON.stringify({ objective: 'ship the export feature', milestones: [{ id: 'M1', title: 'build' }] }));
    expect((await cli('plan', 'set', 'plan.json')).out).toContain('plan: set');

    // no authentic owner authorization (owner STOP stands): the eligible effect is NOT captured
    expect((await cli('capture', 'stop')).out).toContain('[owner STOP] state saved');
    const stopped = await cli('plan', 'intent', 'm1', 'commit the export fix', 'src/export.js');
    expect(stopped.code).toBe(1);
    expect(stopped.out).toContain('owner STOP is in effect');
    expect(readPlan(root, mid).mutations).toHaveLength(0);

    // a real owner work order lifts the STOP: now the intent is captured with the head it was made on
    expect((await cli('capture', 'continue: implement the export dialog now')).out).toContain('prompt captured');
    expect((await cli('plan', 'intent', 'm1', 'commit the export fix', 'src/export.js')).out).toContain('intent m1 recorded');
    const st = readPlan(root, mid).mutations.find((m) => m.id === 'm1');
    expect(st).toMatchObject({ id: 'm1', action: 'commit the export fix', target: 'src/export.js', status: 'unknown', attempt: 1 });
    expect(st.head).toBe(git(root, 'rev-parse', 'HEAD'));

    // intended (1) vs observed (0): the reconcile of the plan reports the unreconciled intent, never a silent success
    const rec = await cli('plan', 'reconcile', '--head', st.head);
    expect(rec.out).toContain('mutation m1 (commit the export fix) has an intent but no receipt');

    // the actual observed operation: a real commit whose sha becomes the direct reference
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'export.js'), 'export const exportDialog = true;\n');
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'export fix');
    const sha = git(root, 'rev-parse', 'HEAD');
    expect((await cli('plan', 'receipt', 'm1', 'success', sha)).out).toContain('receipt m1 success');
    const settled = readPlan(root, mid).mutations.find((m) => m.id === 'm1');
    expect(settled).toMatchObject({ id: 'm1', status: 'success', ref: sha, attempt: 1 });
    expect(events(root, 'mutation.receipt')[0].data).toMatchObject({ id: 'm1', outcome: 'success', ref: sha });

    // a receipt with no recorded intent is an explicit refusal (no fabricated observed effect);
    // a conflicting repeat on the settled intent is refused too
    const ghost = await cli('plan', 'receipt', 'm-ghost', 'success', sha);
    expect(ghost.code).toBe(1);
    const conflict = await cli('plan', 'receipt', 'm1', 'failure', sha);
    expect(conflict.code).toBe(1);
    expect(readPlan(root, mid).mutations.find((m) => m.id === 'm1').status).toBe('success');
  });
});
