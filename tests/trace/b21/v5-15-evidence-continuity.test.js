// b21 lane 5: original requirement + latest steering reachable; affected evidence re-run after integration, source change, steering.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); process.exitCode = 0; return out.join('\n'); };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
const write = (c, rel, body) => { const p = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return ok; }

const BASE = 'Build the billing portal.\n1. Add an invoice list screen to the portal.\n2. Add a CSV export for invoices.';
const STEER1 = 'Update the CSV export for invoices to use semicolons.';
const STEER2 = 'Actually, update the CSV export for invoices to use tabs instead of semicolons.';

describe('original requirement and latest steering stay reachable', () => {
  it('[V5-15:443][V5-14:443] restore names the original objective and the latest steering, and both prompts are recoverable byte-exact', async () => {
    const c = await setup();
    const hook = (prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 5000, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
    await hook(BASE); await hook(STEER1); await hook(STEER2);
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(r.text).toContain('objective P-1: Build the billing portal.');
    // the latest steering (P-3) is an active requirement in the restored evidence, next to the original ones from P-1.
    expect(r.text).toMatch(/- R-\d+ \(P-3\) \[[a-z]+\] Actually, update the CSV export for invoices to use tabs instead of semicolons/);
    expect(r.text).toMatch(/- R-\d+ \(P-1\) \[[a-z]+\] Add a CSV export for invoices/);
    expect(r.text).toContain('earliest prompt P-1 stays recoverable');
    // exact text of the original requirement and of the latest steering is reachable through the recall command.
    expect(await cli(c, 'raw', 'P-1')).toBe(BASE);
    expect(await cli(c, 'raw', 'P-3')).toBe(STEER2);
  });
});

describe('affected evidence is re-run after integration, source change or owner steering', () => {
  it('[V5-15:449] proof goes stale on an integrated commit, on a changed proved file and on material steering; only a fresh run closes again', async () => {
    const c = await setup('s1');
    git(c, 'init', '-q'); write(c, '.gitignore', '.ukit/\n'); write(c, 'src/totals.js', 'export const round = (x) => Math.round(x);\n'); git(c, 'add', 'src'); git(c, 'commit', '-qm', 'base');
    const send = (prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: 's1', ukit_harness: 'codex' } });
    await send('Fix the rounding bug in src/totals.js.');
    const acId = Object.keys((await loadGraph(c)).state.acs)[0];

    // (1) integration: proof bound to the candidate; a worker's change is integrated (new commit) -> candidate-changed.
    expect(await record(c, acId, { kind: 'test', ref: 'run-1', candidate: candidateOf(c.projectRoot) })).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/worker.js', 'export const w = 1;\n'); git(c, 'add', 'src'); git(c, 'commit', '-qm', 'integrate worker');
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale[0]).toMatchObject({ reason: 'candidate-changed' });
    expect(await record(c, acId, { kind: 'test', ref: 'run-2', candidate: candidateOf(c.projectRoot) })).toBe(true);
    expect((await check(c)).verdict).toBe('closable');

    // (2) source change: proof bound to the proved file's content; editing the file makes it stale.
    expect(await record(c, acId, { kind: 'test', ref: 'run-3', files: ['src/totals.js'] })).toBe(true);
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale[0].files).toEqual(['src/totals.js']);
    expect(await record(c, acId, { kind: 'test', ref: 'run-4', files: ['src/totals.js'] })).toBe(true);
    expect((await check(c)).verdict).toBe('closable');

    // (3) material owner steering changes the task revision: the earlier proof no longer counts.
    await send('Update the rounding fix in src/totals.js to round half away from zero.');
    r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements.satisfied).toBe(0);
    expect((await loadGraph(c)).state.acs[acId].status).toBe('stale');
    expect(r.unverified).toContainEqual({ id: 'R-1', reason: 'unverified-ac' });
  });
});
