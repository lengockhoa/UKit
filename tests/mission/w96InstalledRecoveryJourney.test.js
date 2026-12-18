// @test-size medium
// Wave 9 (N=6): V5-08 end-to-end journey on a disposable installed consumer: ordinary install, the normal
// `ukit mission` CLI (the Codex/no-hook path; Claude Code and omp hooks call the same runtime), owner STOP with live
// work, a controlled interrupted `ukit update`, then restore from the same and from a new session.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const BIN = path.join(REPO, 'bin/ukit');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
let tmp; let project; let home; const O = {};
const pc = () => ({
  projectRoot: project, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(REPO, 'manifests/platform.user.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
async function install(version, fault = null) {
  const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {};
  if (fault) process.env.UKIT_TEST_FAULT_AT = fault;
  try { return await runInstallPipeline({ packageVersion: version, pathConfig: pc(), dryRun: false, homeDir: home }); } catch (e) { return { error: String(e.message) }; } finally {
    delete process.env.UKIT_TEST_FAULT_AT; console.log = l; console.warn = w;
  }
}
const env = () => ({ PATH: process.env.PATH, HOME: home, UKIT_UPDATE_CHECK: '0', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e.x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e.x' });
function ukit(...args) {
  const r = spawnSync(process.execPath, [BIN, 'mission', ...args], { cwd: project, env: env(), encoding: 'utf8', timeout: 30000 });
  return { out: `${r.stdout}${r.stderr}`, code: r.status };
}
const git = (...a) => spawnSync('git', a, { cwd: project, env: env(), encoding: 'utf8' }).stdout.trim();
const missionDir = () => { const a = JSON.parse(fss.readFileSync(path.join(project, '.ukit/storage/mission/active.json'), 'utf8')); return path.join(project, '.ukit/storage/mission', a.activeMissionId); };
const events = () => fss.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const dispatchStarts = () => events().filter((e) => /dispatch/i.test(e.kind ?? e.type ?? '') && /start/i.test(JSON.stringify(e))).length;

beforeAll(async () => {
  tmp = fss.realpathSync(await fs.mkdtemp(path.join(os.tmpdir(), 'w96-mission-')));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  O.i1 = await install('0.1.0-test');
  git('init', '-q', '-b', 'main'); await fs.writeFile(path.join(project, 'README.md'), 'demo\n');
  git('add', 'README.md'); git('commit', '-qm', 'base'); O.head1 = git('rev-parse', 'HEAD');
  O.capture = ukit('capture', 'Add the export button to the report page.');
  O.d1 = ukit('dispatch', 'start', 'd1', 'implement export button', '--background');
  O.j1 = ukit('job', 'start', 'j1', 'cargo test -p demo', '--pid', String(process.pid));
  O.ghost = ukit('plan', 'receipt', 'ghost', 'success', 'ref1');
  O.stop = ukit('capture', 'STOP');
  O.d2 = ukit('dispatch', 'start', 'd2', 'another worker');
  O.d9 = ukit('dispatch', 'start', 'd9', 'side worker', '--session', 'other');
  O.startsBeforeUpdate = dispatchStarts();
  O.eventsBeforeUpdate = events().length;
  O.missionBefore = path.basename(missionDir());
  // user-owned handoff content placed before the update
  await fs.mkdir(path.join(project, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  O.userTask = '# TASK-001\nowner notes: keep the export button grey\n';
  await fs.writeFile(path.join(project, 'docs/AI_HANDOFF/tasks/TASK-001.md'), O.userTask);
  // controlled interruption of the normal update, then the normal update again
  O.iFault = await install('0.2.0-test', 'apply');
  O.journalAfterFault = JSON.parse(await fs.readFile(path.join(project, '.claude/ukit/.ukit/install.journal.json'), 'utf8'));
  O.i2 = await install('0.2.0-test');
  O.eventsAfterUpdate = events().length;
  O.restore = ukit('restore');
  O.restoreAgain = ukit('restore');
  O.restoreNewSession = ukit('restore', '--session', 'resumed');
  O.startsAfterRestore = dispatchStarts();
  O.jobStatus = ukit('job', 'status');
  O.status = ukit('status');
  // a commit made outside the mission moves HEAD: the next restore must ask to reconcile first
  await fs.writeFile(path.join(project, 'README.md'), 'demo 2\n'); git('commit', '-qam', 'outside');
  O.restoreMoved = ukit('restore', '--session', 'moved');
  // the operator ends the stopped work; STOP still holds for new launches
  O.jEnd = ukit('job', 'end', 'j1', 'killed');
  O.dEnd = ukit('dispatch', 'end', 'd1', 'killed');
  O.restoreEnded = ukit('restore', '--session', 'after-end');
  O.d3 = ukit('dispatch', 'start', 'd3', 'relaunch');
}, 90000);
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-08 installed recovery journey through the normal ukit mission entry point', () => {
  // V5-08 #48 #248 #441
  it('capture, background dispatch and job start run through the installed CLI and bind to one goal', () => {
    expect(O.capture).toMatchObject({ code: 0 }); expect(O.capture.out).toContain('[UKit] mission: prompt captured.');
    expect(O.d1.code).toBe(0); expect(O.d1.out).toMatch(/dispatch d1 on goal (G-[0-9a-f]+) \(goal activated\), background job started/);
    const goal = O.d1.out.match(/goal (G-[0-9a-f]+)/)[1];
    expect(O.j1.out).toContain(`job j1 started on goal ${goal}`);
  });

  // V5-08 #313
  it('a receipt for a mutation that was never intended is refused through the installed path', () => {
    expect(O.ghost.code).toBe(1);
    expect(O.ghost.out).toContain('plan receipt ghost success failed (unknown-mutation)');
  });

  // V5-08 #174 #368
  it('owner STOP saves a checkpoint and names the still running dispatch and live job to stop', () => {
    expect(O.stop.code).toBe(0);
    expect(O.stop.out).toMatch(/\[owner STOP\] state saved \(checkpoint #1\)/);
    expect(O.stop.out).toContain('d1 (implement export button)');
    expect(O.stop.out).toContain(`job j1 pid ${process.pid}`);
  });

  // V5-08 #174 #336 #378
  it('after STOP new dispatches are refused from the same session and from a different session', () => {
    for (const r of [O.d2, O.d9]) {
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/REFUSED - Owner STOP is in effect/);
    }
  });

  // V5-08 #403 #249 #32
  it('a controlled interruption of the normal update is journaled and the next update reports and resumes it', () => {
    expect(O.iFault.error).toContain('UKIT_TEST_FAULT: interrupted at apply');
    expect(O.journalAfterFault).toMatchObject({ status: 'in-progress', phase: 'apply', version: '0.2.0-test' });
    expect(O.i2.interruptedRun).toMatchObject({ interrupted: true, phase: 'apply', version: '0.2.0-test' });
    expect(fss.existsSync(path.join(project, '.claude/ukit/.ukit/install.journal.json'))).toBe(false);
  });

  // V5-08 #201 #202 #252 #407
  it('the interrupted then completed update keeps the same mission, its events and the standing STOP', () => {
    expect(path.basename(missionDir())).toBe(O.missionBefore);
    expect(O.eventsAfterUpdate).toBe(O.eventsBeforeUpdate);
    expect(O.restore.out).toContain('owner STOP in P-2: wait for a new owner prompt');
    expect(O.restore.out).toContain('objective P-1: Add the export button to the report page.');
  });

  // V5-08 #185 #484
  it('user-owned handoff task content survives the interrupted and completed update byte for byte', async () => {
    expect(await fs.readFile(path.join(project, 'docs/AI_HANDOFF/tasks/TASK-001.md'), 'utf8')).toBe(O.userTask);
  });

  // V5-08 #371 #377 #206 #22
  it('restore after the update names the stopped task, the still alive job and the dispatch to confirm, without launching anything', () => {
    const t = O.restore.out;
    expect(O.restore.code).toBe(0);
    expect(t).toMatch(new RegExp(`repo main@${O.head1.slice(0, 7)}`));
    expect(t).toContain(`STILL ALIVE after owner STOP: job j1 pid ${process.pid}`);
    expect(t).toMatch(/d1 \[running, background\] T-1 r1: implement export button -> stop requested: confirm it ended/);
    expect(t).toContain('ACTIVE TASK T-1 [pending]: Add the export button to the report page');
    expect(O.startsAfterRestore).toBe(O.startsBeforeUpdate);
    expect(O.jobStatus.out).toMatch(/job j1 running pid=\d+ liveness=alive STILL ALIVE after owner STOP/);
  });

  // V5-08 #252 #491
  it('a new session after the update sees the predecessor goal and STOP, and an unchanged second restore is deduplicated', () => {
    expect(O.restoreNewSession.out).toContain('owner STOP in P-2');
    expect(O.restoreNewSession.out).toContain('STILL ALIVE after owner STOP: job j1');
    // the refused side session d9 was active later, yet it must not hide the predecessor goal with live work
    expect(O.restoreNewSession.out).toMatch(/d1 \[running, background\].*stop requested: confirm it ended/);
    expect(O.restoreNewSession.out).toContain('[from a previous session]');
    expect(O.restoreAgain.out).toMatch(/context unchanged since last restore \([0-9a-f]+\); owner STOP in P-2/);
  });

  // V5-08 #22 #348
  it('a commit made outside the mission makes restore demand reconciliation before any mutation', () => {
    expect(O.restoreMoved.out).toMatch(/^RECONCILE BEFORE MUTATING: HEAD moved since checkpoint/);
  });

  // V5-08 #441 #442
  it('ending the stopped work clears the alive warnings but the STOP still refuses a relaunch and the mission stays open', () => {
    expect(O.jEnd.out).toContain('job j1 killed.'); expect(O.dEnd.out).toContain('dispatch d1 killed.');
    expect(O.restoreEnded.out).not.toContain('STILL ALIVE');
    expect(O.restoreEnded.out).toMatch(/d1 \[killed, background\].*decide whether to relaunch/);
    expect(O.d3.code).toBe(1); expect(O.d3.out).toMatch(/REFUSED - Owner STOP/);
    expect(O.status.out).toContain('mission complete: no (unverified: R-1)');
  });

  // V5-08 #445 #444 #371
  it('the installed runtime is byte identical to the package source and is the copy the CLI actually loads', async () => {
    const rel = '.claude/ukit/runtime/mission/restore.mjs';
    const installed = path.join(project, rel);
    expect(sha(await fs.readFile(installed))).toBe(sha(await fs.readFile(path.join(REPO, 'template_project', rel))));
    const src = await fs.readFile(installed, 'utf8');
    await fs.writeFile(installed, src.replace("'OWNER STOP / BLOCKERS (context", "'OWNER STOP / BLOCKERS [installed-copy] (context"));
    expect(ukit('restore', '--session', 'probe').out).toContain('OWNER STOP / BLOCKERS [installed-copy]');
    await fs.writeFile(installed, src);
    expect(ukit('restore', '--session', 'probe2').out).not.toContain('[installed-copy]');
  });
});
