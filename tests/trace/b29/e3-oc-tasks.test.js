// @test-size medium
// b29 lane E3 OC family (V5-05/07/08/09/10:005 + :006, one sentence per family): through the real mission runtime
// (mission.js capture/controller + store.ensureMission + journal.recordPrompt). Case 1 proves an unbound session's
// assignment JOINS the existing active task (recorded ownership in active.json + mission journal) and that control
// joins only when the claimed task/project matches the recorded ownership (foreign task/project refused before any
// lease write). Case 2 proves independently delegated work STARTS a scoped root task through the same normal runtime
// (new root mission with its recorded repoRoot/session/engine, scoped journal, own controller lease). Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, missionOf } from '../b25/_e-helpers.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readActive } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const INTEGRATION_WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const JOIN_WORK = 'continue the same assignment: wire the import dialog into the export view in src/import.js';

describe('b29 E3 OC: join the existing task / start a scoped root task through the normal runtime', () => {
  it('[e3-oc-join] an assignment of an unbound session joins the existing active task and its recorded ownership; control joins on a matching claim and refuses a foreign task or project', async () => {
    const root = mkRoot();
    const s1 = cliAs(root, 's1');
    expect((await s1('capture', INTEGRATION_WORK)).out).toContain('prompt captured');
    const mid = missionOf(root);
    expect(mid).toMatch(/^M-/);

    // the second session is unbound: its assignment (same work) JOINS the existing task
    const s2 = cliAs(root, 's2');
    expect((await s2('capture', JOIN_WORK)).out).toContain('prompt captured');
    expect(missionOf(root)).toBe(mid); // no second task was started
    // the joined prompt is recorded IN the existing task's journal with its own session + engine
    const prompts = listPrompts(root, mid);
    const joined = prompts.find((p) => p.sessionKey === 's2');
    expect(joined).toBeTruthy();
    expect(joined.engine).toBe('codex'); // the CLI capture path stamps its harness
    // the recorded ownership of the session now points at the existing task
    expect(readActive(root).sessions.s2.missionId).toBe(mid);

    // control joins the existing task only when the claimed ownership matches the record
    const ok = await s2('controller', 'acquire', '--task', mid, '--project', root);
    expect(ok.out).toContain('controller acquire ok (generation 1)');
    const lease = controllerStatus(root, mid);
    expect(lease).toMatchObject({ held: true, owner: 's2', generation: 1 });

    // a foreign task claim is refused before any lease write; the real lease still names s2
    const other = cliAs(root, 's3');
    const badTask = await other('controller', 'acquire', '--task', 'M-other');
    expect(badTask.code).toBe(1);
    expect(badTask.out).toContain('refused (identity-mismatch: task');
    const badProject = await other('controller', 'acquire', '--project', path.join(root, 'elsewhere'));
    expect(badProject.code).toBe(1);
    expect(badProject.out).toContain('refused (identity-mismatch: project');
    expect(controllerStatus(root, mid)).toMatchObject({ held: true, owner: 's2', generation: 1 });
    // the joined session itself is already bound to this task: a mismatched claim is refused for it too
    const boundBad = await s2('controller', 'acquire', '--task', 'M-other');
    expect(boundBad.code).toBe(1);
    expect(boundBad.out).toContain('refused (identity-mismatch: task');
  });

  it('[e3-oc-start] independently delegated work starts a scoped root task through the same normal runtime, with its own recorded repoRoot/session/engine and its own controller lease', async () => {
    // the owner delegates this work independently: a separate checkout, no active task
    const root = mkRoot();
    const cli = cliAs(root, 'w1');
    expect((await cli('capture', 'own assignment: build the CLI report command in src/report.js')).out).toContain('prompt captured');
    const mid = missionOf(root);
    expect(mid).toMatch(/^M-/);
    // the scoped root task records the real project identity and the delegating session/engine
    const act = readActive(root);
    expect(act.activeMissionId).toBe(mid);
    expect(act.repoRoot).toBe(fs.realpathSync(root));
    expect(act.sessions.w1.missionId).toBe(mid);
    const prompts = listPrompts(root, mid);
    expect(prompts).toHaveLength(1); // scoped to this delegation
    expect(prompts[0]).toMatchObject({ sessionKey: 'w1', engine: 'codex' });
    // the delegating session takes control of the root task it started
    expect((await cli('controller', 'acquire', '--task', mid)).out).toContain('controller acquire ok (generation 1)');
    expect(controllerStatus(root, mid)).toMatchObject({ held: true, owner: 'w1', generation: 1 });
    // a claim naming a task that is not this recorded root task is refused
    const other = await cli('controller', 'acquire', '--task', 'M-not-this-one');
    expect(other.code).toBe(1);
    expect(other.out).toContain('refused (identity-mismatch: task');
  });
});
