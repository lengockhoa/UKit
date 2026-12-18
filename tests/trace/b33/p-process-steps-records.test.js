// @test-size small
// Lane P (batch 33, process-step proof records) — the committed closure evidence must carry real,
// resolving, per-row records for a row's process-step sentence before that ledger row may close.
//
// Mechanism: each family here drives a REAL entry point and asserts every clause of the exact master
// sentence (sentence identity by ledger textSha) — no source-only reads, no test-only stubs:
//   036 playbook-rule-action — the real playbook router (resolvePlaybookRoute in the installed mirror
//      template_project/.claude/ukit/index/playbook-registry.mjs) resolves a natural-language prompt to
//      a SHIPPED packaged playbook (template_user/playbooks/<id>.md, tracked asset — not a stub), and
//      each numbered rule of that shipped text is mapped to the real action or proof obligation it
//      governs, quoted verbatim from the shipped text.
//   037 production-seam-slice — the committed-slice git history of src/core/installJournal.js carries
//      the small integrated correction (git log -S, bounded patch), and the production seam it governs
//      is PROVEN through the real pipeline entry point runInstallPipeline with the UKIT_TEST_FAULT_AT
//      injection in a disposable OS-temp consumer (fires + journals; without it the pipeline completes).
//   029 expected-result-first — the real mission-plan runtime (template_project/.claude/ukit/runtime/
//      mission/plan.mjs setPlan) records the expected result of every important case as the milestone
//      `acceptance` while the milestone is still pending; the record is independently observable from
//      the recorded artifact alone (events.jsonl parsed directly, not through readPlan) and precedes
//      the implementation marker (milestone.update) in the raw event order.
//
// The per-row closure cases live in p-process-steps-rows-a.test.js (27 rows) and
// p-process-steps-rows-b.test.js (27 rows); they read docs/release/evidence/v5-batch33-closures.json
// (committed by apply-b33) and stay RED on the missing-file error path until then — expected.
// Cases: 3 (one driving test per family).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePlaybookRoute, readPlaybookBody } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { setPlan, updateMilestone, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { ROOT, STEP_SENTENCES, CANDIDATES, sha16, ledgerRow, refResolves } from './p-process-steps-helpers.mjs';

const dirs = [];
const tmp = (prefix) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); dirs.push(d); return d; };
afterEach(() => { delete process.env.UKIT_TEST_FAULT_AT; while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

// Isolation set BEFORE the app import: the router scans the repo's project tier too, so both real
// drives run against empty temp project/home roots — only the packaged template_user/playbooks tier
// registers, and nothing in the repo or the user home is touched.
const ROUTE_INPUT = (proj, home) => ({
  executionMode: 'local-build',
  projectRoot: proj,
  homeDir: home,
  builtinDir: path.join(ROOT, 'template_user', 'playbooks'),
});

describe('b33 process-step lane — real drives proving the process-step sentences', () => {
  it('process-step 036: the real playbook router identifies the shipped Playbook rules and each numbered rule states the real action or proof obligation it governs', async () => {
    // sentence identity: the exact master sentence, sha-verified against every pooled ledger row
    const fam = STEP_SENTENCES['036'];
    expect(sha16(fam.text), 'sha256(master sentence) prefix === the family textSha in the plan').toBe('1717594c7b354bf1');
    for (const w of CANDIDATES['036']) {
      expect(sha16(fam.text), `${w}:036 ledger textSha matches the exact master sentence`).toBe(ledgerRow(w, '036').textSha);
    }
    // real drive 1: a natural-language defect prompt routes to the shipped bug-fix playbook
    const proj = tmp('b33-p036-proj-');
    const home = tmp('b33-p036-home-');
    const route = await resolvePlaybookRoute({ promptText: 'fix the login crash when the session token expires', ...ROUTE_INPUT(proj, home) });
    expect(route.playbookId, 'the router identifies the relevant playbook from the prompt alone').toBe('bug-fix');
    const rel = path.relative(ROOT, route.file).split(path.sep).join('/');
    expect(rel, 'the identified playbook is the SHIPPED packaged asset (tracked, not a test-only stub)').toBe('template_user/playbooks/bug-fix.md');
    expect(refResolves(rel), 'the shipped playbook is a tracked repo path').toBe(true);
    const shipped = fs.readFileSync(route.file, 'utf8');
    const body = await readPlaybookBody(route.file);
    expect(body, 'the router can deliver the playbook body verbatim (the injected <ukit-playbook> payload)').toBeTruthy();
    const ruleStarts = [...body.matchAll(/^(\d+)\. /gm)].map((m) => m[1]);
    expect(ruleStarts, 'the shipped text carries numbered rules the turn must follow').toEqual(['1', '2', '3', '4', '5', '6']);
    // state which real action or proof obligation each rule governs — quoted verbatim from the SHIPPED text
    const governs = [
      ['1', 'Reproduce it yourself on the matching surface', 'action: reproduce on the matching surface'],
      ['2', 'confirm the surviving mechanism with runtime evidence', 'action: binary-search the cause, confirm with runtime evidence'],
      ['3', 'Make the smallest fix that kills the mechanism', 'action: the smallest mechanism-killing fix'],
      ['4', 'Verify on the same surface: the original repro now passes', 'proof obligation: same-surface verification'],
      ['5', 'search callers, sibling paths and the shared helper/contract', 'action: parallel read-only lead sweep'],
      ['6', 'Keep the rejected hypotheses', 'proof obligation: rejected hypotheses recorded'],
    ];
    // a rule's own block runs from its "N. " marker to the next rule marker or the Tests contract
    const ruleBlock = (text, n) => {
      const after = text.split(new RegExp(`^${n}\\. `, 'm'))[1] || '';
      const end = after.search(/^(?:[1-9]\d*\. |Tests:|Reply:)/m);
      return (end >= 0 ? after.slice(0, end) : after).replace(/\s+/g, ' ').trim();
    };
    for (const [n, quote, obligation] of governs) {
      expect(ruleBlock(shipped, n), `rule ${n} governs the ${obligation} (verbatim in the shipped text)`).toContain(quote);
    }
    expect(shipped, 'the shipped Tests contract governs the proof obligation of a regression test').toContain('Tests: the regression test joins a focused file');
    expect(shipped, 'the shipped Reply contract governs the proof obligation of verbatim repro evidence').toContain('paste failing-then-passing repro output verbatim');
    // real drive 2: a second natural-language prompt routes to a second shipped playbook whose rules
    // carry their own action + proof obligation — the mapping generalizes over the shipped set
    const route2 = await resolvePlaybookRoute({ promptText: 'migrate the sessions table to the new schema', ...ROUTE_INPUT(proj, home) });
    expect(route2.playbookId).toBe('migration');
    const shipped2 = fs.readFileSync(route2.file, 'utf8');
    const flat2 = shipped2.replace(/\s+/g, ' ');
    expect(flat2, 'migration rule 4 governs the proof obligation: verify the moved data on the target').toContain('Verify on the target: read and exercise the moved data/system through the new shape');
    expect(flat2, 'migration rule 5 governs the proof obligation: a demonstrated rollback').toContain('Demonstrate rollback on a safe surface');
  });

  it('process-step 037: a small first integrated correction in the committed slice history proves the production seam through the real install pipeline entry point', async () => {
    // sentence identity: the exact master sentence, sha-verified against every pooled ledger row
    const fam = STEP_SENTENCES['037'];
    expect(sha16(fam.text), 'sha256(master sentence) prefix === the family textSha in the plan').toBe('d3d7b8100609a745');
    for (const w of CANDIDATES['037']) {
      expect(sha16(fam.text), `${w}:037 ledger textSha matches the exact master sentence`).toBe(ledgerRow(w, '037').textSha);
    }
    // committed-slice history: the integrated correction that governs the production seam is IN git
    // (not a test-only claim), and the slice is small — a bounded patch to the seam file
    const commits = execFileSync('git', ['log', '-S', 'UKIT_TEST_FAULT_AT', '--format=%H|%s', '--', 'src/core/installJournal.js'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    expect(commits.length, 'committed slices touching the production seam exist').toBeGreaterThan(0);
    const [sha, subject] = commits[0].split('|');
    expect(subject, 'the newest committed slice is the seam correction itself').toContain('fault seam');
    const numstat = execFileSync('git', ['show', sha, '--numstat', '--format=', '--', 'src/core/installJournal.js'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const [ins, del] = numstat.split('\t').map(Number);
    expect(ins + del, 'the first integrated correction is small (bounded patch to the seam file)').toBeLessThanOrEqual(30);
    // integrated: the slice landed in the PRODUCTION source the real pipeline consumes, with its
    // committed driving test — not a test-only seam
    expect(refResolves('src/core/installJournal.js'), 'the seam lives in the tracked production source').toBe(true);
    expect(refResolves('tests/trace/b25/d-fault-seam-disposable.test.js'), 'the slice carries its committed driving test').toBe(true);
    // prove the production seam through the REAL entry point: runInstallPipeline drives the journal
    // seam; the injected interruption fires in a disposable OS-temp consumer and journals the run
    const base = tmp('b33-p037-');
    const project = path.join(base, 'project');
    const home = path.join(base, 'home');
    fs.mkdirSync(project, { recursive: true });
    fs.mkdirSync(home, { recursive: true });
    const pathConfig = {
      projectRoot: project, templatesRoot: path.join(ROOT, 'template_project'), manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
      userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
      installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
    };
    const quiet = () => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; return () => { console.log = l; console.warn = w; }; };
    const run = async () => {
      const restore = quiet();
      try { return { error: undefined, r: await runInstallPipeline({ packageVersion: '0.3.0-test', pathConfig, dryRun: false, homeDir: home }) }; }
      catch (e) { return { error: String(e.message) }; }
      finally { restore(); }
    };
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    const interrupted = await run();
    expect(interrupted.error, 'the seam fires through the real pipeline entry point').toContain('UKIT_TEST_FAULT: interrupted at apply');
    expect(fs.existsSync(path.join(project, '.claude/ukit/.ukit/install.journal.json')), 'the interrupted run journals its state (the seam is provable)').toBe(true);
    // the same seam without the injection is inert: the pipeline completes and leaves no journal
    delete process.env.UKIT_TEST_FAULT_AT;
    fs.rmSync(project, { recursive: true, force: true });
    fs.mkdirSync(project, { recursive: true });
    const complete = await run();
    expect(complete.error).toBeUndefined();
    expect(fs.existsSync(path.join(project, '.claude/ukit/.ukit/install.json')), 'the pipeline completes through the same entry point').toBe(true);
    expect(fs.existsSync(path.join(project, '.claude/ukit/.ukit/install.journal.json')), 'no journal for an uninterrupted run — the seam is injection-scoped').toBe(false);
  });

  it('process-step 029: the mission plan records an independently observable expected result for each important case before the implementation marker', async () => {
    // sentence identity: the exact master sentence, sha-verified against every pooled ledger row
    const fam = STEP_SENTENCES['029'];
    expect(sha16(fam.text), 'sha256(master sentence) prefix === the family textSha in the plan').toBe('23719e0a8250ad7d');
    for (const w of CANDIDATES['029']) {
      expect(sha16(fam.text), `${w}:029 ledger textSha matches the exact master sentence`).toBe(ledgerRow(w, '029').textSha);
    }
    // real drive: the mission-plan runtime records the expected result (milestone acceptance) of each
    // important case while the milestone is still pending — BEFORE any implementation marker
    const root = tmp('b33-p029-');
    const mid = 'm-b33-p029';
    const milestones = [
      { id: 'M1', title: 'seam proof', acceptance: 'runInstallPipeline with UKIT_TEST_FAULT_AT=apply exits with the interruption error and writes install.journal.json in the disposable consumer' },
      { id: 'M2', title: 'router rule map', acceptance: 'resolvePlaybookRoute returns playbookId bug-fix with a tracked file under template_user/playbooks for the defect prompt' },
      { id: 'M3', title: 'plan state', acceptance: 'readPlan shows every milestone status pending with a non-empty acceptance string in the folded state' },
    ];
    const set = await setPlan({ projectRoot: root, missionId: mid, objective: 'b33 lane P expected-result records', milestones });
    expect(set.ok, 'setPlan records the plan with its expected results').toBe(true);
    // independently observable from the recorded artifact ALONE: parse the events artifact directly
    // (raw JSONL on disk), never through readPlan or any in-process fold
    const eventsPath = path.join(missionDir(root, mid), 'events.jsonl');
    const events = fs.readFileSync(eventsPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const planSet = events.find((e) => e.kind === 'plan.set');
    expect(planSet, 'the plan.set event is in the artifact').toBeTruthy();
    for (const m of milestones) {
      const rec = planSet.data.milestones.find((x) => x.id === m.id);
      expect(rec, `${m.id}: the expected result is recorded in the artifact`).toBeTruthy();
      expect(rec.acceptance, `${m.id}: the recorded expected result equals the defined one`).toBe(m.acceptance);
      expect(rec.acceptance.length, `${m.id}: the expected result names an observable outcome, not a claim`).toBeGreaterThanOrEqual(40);
      expect(rec.status, `${m.id}: recorded while the milestone is still pending (before changing implementation)`).toBe('pending');
    }
    // before changing implementation: no implementation marker exists at this point
    expect(events.some((e) => e.kind === 'milestone.update' || e.kind === 'evidence.add'), 'no implementation marker precedes the expected results').toBe(false);
    // the implementation marker then lands AFTER the expected results, and the raw artifact order
    // proves the precedence without trusting any module
    const upd = await updateMilestone({ projectRoot: root, missionId: mid, id: 'M1', status: 'in_progress', note: 'driving the seam' });
    expect(upd.ok).toBe(true);
    const events2 = fs.readFileSync(eventsPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const setIdx = events2.findIndex((e) => e.kind === 'plan.set');
    const implIdx = events2.findIndex((e) => e.kind === 'milestone.update');
    expect(setIdx).toBeGreaterThanOrEqual(0);
    expect(implIdx, 'the implementation marker strictly follows the recorded expected results').toBeGreaterThan(setIdx);
    // the other important cases keep their recorded expected results untouched
    const st = readPlan(root, mid);
    for (const m of milestones.slice(1)) {
      const rec = st.milestones.find((x) => x.id === m.id);
      expect(rec.status, `${m.id}: still pending`).toBe('pending');
      expect(rec.acceptance, `${m.id}: expected result preserved`).toBe(m.acceptance);
    }
  });
});
