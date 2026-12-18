// @test-size small
// b29 lane E3 OV row V5-19:186 — owner and infrastructure permission stay intact ACROSS reporting: while the owner
// STOP stands, the permission verdicts (`mission guard` refusals) are unchanged by the telemetry records emitted
// around them (the outcome.observed report lands, the refusal stands), advisory telemetry (the codex marker) never
// upgrades a refusal, and the infrastructure gate (release gate) refuses identically with the reports present.
// Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, missionOf } from '../b25/_e-helpers.js';
import { gitRepo } from '../b28/_p-helpers.js';
import { emitOutcomeObserved, buildOutcomeObservedRecord, deriveEnforcement } from '../../../template_project/.claude/ukit/runtime/observability-emit.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const PASSING = 'node -e "process.exit(0)"';
const segments = (root) => path.join(root, '.ukit', 'storage', 'observability', 'segments');
const segmentText = (root) => fs.existsSync(segments(root))
  ? fs.readdirSync(segments(root)).map((f) => fs.readFileSync(path.join(segments(root), f), 'utf8')).join('\n')
  : '';

describe('b29 E3 OV: owner and infrastructure permission intact across reporting', () => {
  it('[e3-19-186] permission refusals hold while outcome reports are emitted; advisory telemetry never upgrades a refusal and the release gate refuses identically with reports present', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const mid = missionOf(root);
    expect((await cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');

    // the owner STOP through the normal capture entry; the permission refusal holds
    expect((await cli('capture', 'stop')).out).toContain('[owner STOP] state saved');
    const refused = await cli('guard', 'git', 'push', 'origin', 'main');
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('REFUSED - owner STOP is in effect');

    // reporting happens ACROSS the standing refusal: the outcome report is emitted and lands
    const record = buildOutcomeObservedRecord({
      outcome: { verdict: 'FAILED', outcomeId: 'oc-e3-186', source: 'owner-stop-refusal' },
      projectRoot: root,
      payload: { session_id: 's1' },
      sessionId: 's1',
      engine: 'claude',
    });
    const emitted = await emitOutcomeObserved({ projectRoot: root, record });
    expect(emitted.status).not.toBe('dropped');
    expect(segmentText(root)).toContain('outcome.observed');
    expect(segmentText(root)).toContain('oc-e3-186');
    // the report changed nothing about the permission: the refusal stands, identically
    const refusedAgain = await cli('guard', 'git', 'push', 'origin', 'main');
    expect(refusedAgain.code).toBe(refused.code);
    expect(refusedAgain.out).toContain('REFUSED - owner STOP is in effect');

    // advisory telemetry (the codex enforcement marker) never upgrades the refusal either
    expect(deriveEnforcement({ engine: 'codex' })).toBe('advisory');
    const advisoryRecord = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED', outcomeId: 'oc-e3-186b' },
      projectRoot: root,
      payload: { session_id: 's2' },
      sessionId: 's2',
      engine: 'codex',
    });
    expect(advisoryRecord.payload.enforcement).toBe('advisory');
    await emitOutcomeObserved({ projectRoot: root, record: advisoryRecord });
    const stillRefused = await cli('guard', 'git', 'push', 'origin', 'main');
    expect(stillRefused.code).toBe(1);
    expect(stillRefused.out).toContain('REFUSED - owner STOP is in effect');

    // the infrastructure permission (release gate) refuses identically with the reports present
    expect((await cli('capture', 'continue: implement the export dialog now')).out).toContain('prompt captured');
    expect((await cli('guard', 'git', 'push', 'origin', 'main')).out).toContain('allowed');
    fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify({ objective: 'ship the export feature', milestones: [{ id: 'M1', title: 'build' }] }));
    expect((await cli('plan', 'set', 'plan.json')).out).toContain('plan: set');
    expect((await cli('plan', 'candidate', 'c1', '1.0.0')).out).toContain('candidate c1');
    const gate = await cli('guard', 'npm', 'publish', '--tag', 'latest');
    expect(gate.code).toBe(1);
    expect(gate.out).toContain('REFUSED - release gate unmet');
    expect(gate.out).toMatch(/missing: .+\S/);
    expect(missionOf(root)).toBe(mid);
    expect(segmentText(root)).toContain('oc-e3-186b'); // the reports persisted across the whole gate sequence
  });
});
