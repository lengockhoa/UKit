// @test-size small
// Lane P (batch 33, process-step proof records) — the committed closure evidence must carry real,
// resolving, per-row records for a row's process-step sentence before that ledger row may close.
//
// Mechanism: each family here drives a REAL entry point and asserts every clause of the exact master
// sentence (sentence identity by ledger textSha) — no source-only reads, no test-only stubs:
//   036 playbook-rule-action — the real playbook router (resolvePlaybookRoute in the installed mirror
//      template_project/.claude/ukit/index/playbook-registry.mjs) resolves EACH POOLED WORKSTREAM's
//      prompt family to a SHIPPED packaged playbook (template_user/playbooks/<id>.md, tracked asset —
//      not a stub) or to the honestly recorded no-route-match disposition, and each cited numbered rule
//      of the routed shipped text is mapped to the real action or proof obligation it governs, quoted
//      verbatim from the shipped text (block-scoped to the rule's own numbered block).
//   037 production-seam-slice — the FIRST integrated seam slice is PINNED (080f5542, 2026-12-06, the
//      earliest commit introducing UKIT_TEST_FAULT_AT in src/core/installJournal.js via `git log
//      --reverse -S` — the newest -S hit is NOT the first), bounded small across the WHOLE committed
//      slice (5 files / 304 changed lines, production-source portion 44), cited against the shipped
//      playbook instructions governing the small-first-correction action and its proof obligation, and
//      proven through the real pipeline entry point runInstallPipeline with the UKIT_TEST_FAULT_AT
//      injection in a disposable OS-temp consumer (fires + journals; without it the pipeline completes).
//      The per-workstream record content (basis037) pins the workstream id + the first-seam sha + date
//      so the record cannot re-resolve a drifting "first" object at close time.
//   029 expected-result-first — the real mission-plan runtime (template_project/.claude/ukit/runtime/
//      mission/plan.mjs setPlan) records the expected result of every important case as the milestone
//      `acceptance` while the milestone is still pending; the record is independently observable from
//      the recorded artifact alone (events.jsonl parsed directly, not through readPlan) and precedes
//      the implementation marker (milestone.update) in the raw event order. The RAW captured artifact
//      lines are pinned in RECORD_029_BASIS (helpers) and carried byte-for-byte into the committed
//      per-row closure record for the artifact-demand rows — durable, not a test-local tmpdir file.
//
// The per-row closure cases live in p-process-steps-rows-a.test.js and p-process-steps-rows-b.test.js
// (one literal it() per ACCEPTED row); rows this lane proposes keep-partial get no closure it() and are
// guarded (stay not-done) instead. The rows files read docs/release/evidence/v5-batch33-closures.json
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
import {
  ROOT, STEP_SENTENCES, CANDIDATES, sha16, ledgerRow, refResolves,
  WS_ROUTES, PLAYBOOK_CITATIONS, SEAM_SLICE_037, basis036, basis037,
  RECORD_029_BASIS, ARTIFACT_ROWS_029, ARTIFACT_029_MILESTONES, ARTIFACT_029_OBJECTIVE, ARTIFACT_029_MISSION_ID,
  KEEP_PARTIAL_ROWS,
} from './p-process-steps-helpers.mjs';

const dirs = [];
const tmp = (prefix) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); dirs.push(d); return d; };
afterEach(() => { delete process.env.UKIT_TEST_FAULT_AT; while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

// Isolation set BEFORE the app import: the router scans the repo's project tier too, so all real drives
// run against empty temp project/home roots — only the packaged template_user/playbooks tier registers,
// and nothing in the repo or the user home is touched. The resumable-run record (the runtime's own
// artifact shape: .ukit/storage/runs/<id>.json) lets the session-pickup discriminator evaluate honestly.
const ROUTE_INPUT = (proj, home) => ({
  executionMode: 'local-build',
  projectRoot: proj,
  homeDir: home,
  builtinDir: path.join(ROOT, 'template_user', 'playbooks'),
});
const withRunsFixture = (proj) => {
  fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'runs'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'runs', 'run-1.json'), JSON.stringify({ id: 'run-1' }));
};

// a rule's own block runs from its "N. " marker to the next rule marker or the Tests/Reply contract
const ruleBlock = (text, n) => {
  const after = text.split(new RegExp('^' + n + '\\. ', 'm'))[1] || '';
  const end = after.search(/^(?:[1-9]\d*\. |Tests:|Reply:)/m);
  return (end >= 0 ? after.slice(0, end) : after).replace(/\s+/g, ' ').trim();
};
const shippedPath = (id) => path.join(ROOT, 'template_user', 'playbooks', id + '.md');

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
    withRunsFixture(proj);
    const route = await resolvePlaybookRoute({ promptText: 'fix the login crash when the session token expires', ...ROUTE_INPUT(proj, home) });
    expect(route.playbookId, 'the router identifies the relevant playbook from the prompt alone').toBe('bug-fix');
    const rel = path.relative(ROOT, route.file).split(path.sep).join('/');
    expect(rel, 'the identified playbook is the SHIPPED packaged asset (tracked, not a test-only stub)').toBe('template_user/playbooks/bug-fix.md');
    expect(refResolves(rel), 'the shipped playbook is a tracked repo path').toBe(true);
    const shipped = fs.readFileSync(route.file, 'utf8');
    const body = await readPlaybookBody(route.file);
    expect(body, 'the router can deliver the playbook body verbatim (the injected <ukit-playbook> payload)').toBeTruthy();
    const ruleStarts = [...body.matchAll(/^(\d+)\. /gm)].map((m) => m[1]);
    expect(ruleStarts, 'the shipped text carries numbered rules the turn must follow').toEqual(['1', '2', '3', '4', '5', '6', '7']);
    // state which real action or proof obligation each rule governs — quoted verbatim from the SHIPPED text
    const governs = PLAYBOOK_CITATIONS['bug-fix'].map((c) => [c.n, c.quote, c.governs]);
    expect(governs.length, 'the bug-fix mapping covers an action and a proof obligation').toBeGreaterThanOrEqual(2);
    for (const [n, quote, obligation] of governs) {
      expect(ruleBlock(shipped, String(n)), 'rule ' + n + ' governs the ' + obligation + ' (verbatim inside its own numbered rule block)').toContain(quote);
    }
    expect(shipped, 'the shipped Tests contract governs the proof obligation of a regression test').toContain('Tests: the regression test joins a focused file');
    expect(shipped, 'the shipped Reply contract governs the proof obligation of repro evidence (quoted when there is one)').toContain('quote the repro result when you have one');
    // real drive 2: a second natural-language prompt routes to a second shipped playbook whose rules
    // carry their own action + proof obligation — the mapping generalizes over the shipped set
    const route2 = await resolvePlaybookRoute({ promptText: 'migrate the sessions table to the new schema', ...ROUTE_INPUT(proj, home) });
    expect(route2.playbookId).toBe('migration');
    const shipped2 = fs.readFileSync(route2.file, 'utf8');
    for (const c of PLAYBOOK_CITATIONS['migration']) {
      expect(ruleBlock(shipped2, String(c.n)), 'migration rule ' + c.n + ' governs the ' + c.governs + ' (verbatim inside its own numbered rule block)').toContain(c.quote);
    }
    // real drive 3: EACH pooled workstream's prompt family is routed through the REAL router against
    // the shipped tier — every accepted 036 workstream resolves to its recorded shipped playbook (or
    // the honestly recorded no-route-match disposition), and every routed shipped playbook's cited
    // rules are mapped verbatim inside their own numbered rule blocks
    const accepted036Ws = CANDIDATES['036'].filter((w) => !KEEP_PARTIAL_ROWS.includes(w + ':036') && WS_ROUTES.some((r) => r.ws === w));
    const routedWs = new Set(WS_ROUTES.map((r) => r.ws));
    for (const w of accepted036Ws) {
      expect(routedWs.has(w), w + ': the accepted 036 workstream has a routed prompt family').toBe(true);
    }
    const seen = new Set();
    for (const r of WS_ROUTES) {
      const got = await resolvePlaybookRoute({ promptText: r.prompt, ...ROUTE_INPUT(proj, home) });
      if (r.playbook) {
        expect(got.playbookId, r.ws + ': the router resolves the prompt family to its recorded shipped playbook').toBe(r.playbook);
        const gotRel = path.relative(ROOT, got.file).split(path.sep).join('/');
        expect(gotRel, r.ws + ': the resolved playbook is the shipped packaged asset').toBe('template_user/playbooks/' + r.playbook + '.md');
        if (!seen.has(r.playbook)) {
          seen.add(r.playbook);
          const text = fs.readFileSync(got.file, 'utf8');
          for (const c of PLAYBOOK_CITATIONS[r.playbook]) {
            expect(ruleBlock(text, String(c.n)), r.playbook + ' rule ' + c.n + ' governs the ' + c.governs + ' (verbatim inside its own numbered rule block)').toContain(c.quote);
          }
        }
      } else {
        expect(got.playbookId, r.ws + ': the router honestly resolves no shipped playbook for this surface').toBeNull();
        expect(got.reason, r.ws + ': the no-route disposition is the router\'s own verdict').toBe('no-route-match');
      }
      // the per-workstream record content (pinned; the map/evidence carries it verbatim)
      const rec = basis036(r.ws);
      expect(rec.includes(r.ws), r.ws + ': the dated record carries the workstream id').toBe(true);
      expect(rec.includes('2026-12-18'), r.ws + ': the record is dated').toBe(true);
      expect(rec.includes(r.playbook ? 'shipped playbook ' + r.playbook : 'no-route-match'), r.ws + ': the record names the real routed playbook or the recorded disposition').toBe(true);
    }
    expect(seen.size, 'the per-workstream routing spans several distinct shipped playbooks (the mapping is not a single-prompt demo)').toBeGreaterThanOrEqual(6);
  }, 30_000);

  it('process-step 037: the FIRST seam slice is pinned to the earliest commit introducing the fault seam, bounded small across the whole committed slice, cited against the shipped playbook instructions, and proven through the real install pipeline entry point', async () => {
    // sentence identity: the exact master sentence, sha-verified against every pooled ledger row
    const fam = STEP_SENTENCES['037'];
    expect(sha16(fam.text), 'sha256(master sentence) prefix === the family textSha in the plan').toBe('d3d7b8100609a745');
    for (const w of CANDIDATES['037']) {
      expect(sha16(fam.text), `${w}:037 ledger textSha matches the exact master sentence`).toBe(ledgerRow(w, '037').textSha);
    }
    // FIRST, not newest: the seam-introducing commit is pinned by `git log --reverse -S` — the EARLIEST
    // commit that introduces UKIT_TEST_FAULT_AT in the production seam file. The newest -S hit
    // (0e3a2fda, a later disposable-consumer adjustment) must NOT be mistaken for the first.
    const seamLog = execFileSync('git', ['log', '--reverse', '-S', 'UKIT_TEST_FAULT_AT', '--format=%H|%ad|%s', '--date=short', '--', 'src/core/installJournal.js'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    expect(seamLog.length, 'committed slices introducing the production seam exist').toBeGreaterThan(0);
    const [firstSha, firstDate, firstSubject] = seamLog[0].split('|');
    expect(firstSha, 'the FIRST seam commit is the pinned slice (earliest, by --reverse — not commits[0] of a plain -S walk)').toBe(SEAM_SLICE_037.sha);
    expect(firstDate, 'the first-seam record is dated (the record carries this date)').toBe(SEAM_SLICE_037.date);
    expect(firstSubject, 'the pinned first-seam subject matches the committed slice').toBe(SEAM_SLICE_037.subject);
    expect(seamLog[seamLog.length - 1].split('|')[0], 'a LATER seam-touching commit exists and is not the first').not.toBe(SEAM_SLICE_037.sha);
    expect(seamLog[seamLog.length - 1].split('|')[0].startsWith('0e3a2fda'), 'the newest -S hit is the later disposable-consumer commit, not the first slice').toBe(true);
    // SMALL, bounded on the WHOLE committed slice (all files of the introducing commit), not one file:
    // 5 files / 304 changed lines total (asserted <= 310), production-source portion 44 lines (<= 50);
    // the two new integration tests are the slice's committed driving tests.
    const numstat = execFileSync('git', ['show', SEAM_SLICE_037.sha, '--numstat', '--format='], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    const slice = numstat.map((l) => { const [ins, del, f] = l.split('\t'); return { file: f, lines: Number(ins) + Number(del) }; });
    expect(slice.length, 'the first integrated slice spans exactly the pinned file set').toBe(SEAM_SLICE_037.files);
    const total = slice.reduce((s, x) => s + x.lines, 0);
    expect(total, 'the whole committed slice changes exactly the pinned line count').toBe(SEAM_SLICE_037.changedLines);
    expect(total, 'the WHOLE committed slice is small (bounded, asserted)').toBeLessThanOrEqual(SEAM_SLICE_037.sliceCap);
    const production = slice.filter((x) => x.file.startsWith('src/core/')).reduce((s, x) => s + x.lines, 0);
    expect(production, 'the production-source correction itself is small (bounded, asserted)').toBe(SEAM_SLICE_037.productionLines);
    expect(production, 'the production-source correction is bounded').toBeLessThanOrEqual(SEAM_SLICE_037.productionCap);
    for (const x of slice) {
      expect(refResolves(x.file), 'the slice file ' + x.file + ' is tracked production/repo content').toBe(true);
    }
    for (const t of SEAM_SLICE_037.addedTests) {
      expect(slice.some((x) => x.file === t), 'the committed driving test ' + t + ' is part of the first slice').toBe(true);
      expect(refResolves(t), 'the committed driving test is tracked').toBe(true);
    }
    // integrated: the slice landed in the PRODUCTION source the real pipeline consumes — not a test-only seam
    expect(refResolves('src/core/installJournal.js'), 'the seam lives in the tracked production source').toBe(true);
    // INTEGRATED + cited: each pooled workstream's prompt family routes through the REAL router, and the
    // routed shipped playbook's instruction governing the small-first-correction action + its proof
    // obligation is quoted verbatim from the packaged asset
    const proj = tmp('b33-p037-proj-');
    const home = tmp('b33-p037-home-');
    withRunsFixture(proj);
    const accepted037Ws = CANDIDATES['037'].filter((w) => !KEEP_PARTIAL_ROWS.includes(w + ':037') && WS_ROUTES.some((r) => r.ws === w));
    for (const r of WS_ROUTES) {
      const got = await resolvePlaybookRoute({ promptText: r.prompt, ...ROUTE_INPUT(proj, home) });
      if (r.playbook) {
        expect(got.playbookId, r.ws + ':037 the router resolves the workstream prompt family to its recorded shipped playbook').toBe(r.playbook);
        const text = fs.readFileSync(shippedPath(r.playbook), 'utf8');
        for (const c of PLAYBOOK_CITATIONS[r.playbook]) {
          expect(ruleBlock(text, String(c.n)), r.ws + ':037 ' + r.playbook + ' rule ' + c.n + ' governs the ' + c.seamRole + ' (verbatim inside its own numbered rule block)').toContain(c.quote);
        }
      } else {
        expect(got.playbookId, r.ws + ':037 no shipped playbook governs this prompt family (honest recorded disposition)').toBeNull();
        expect(got.reason, r.ws + ':037 the disposition is the router\'s own verdict').toBe('no-route-match');
      }
    }
    // the dated per-workstream record content is pinned (the map/evidence carries it verbatim; the
    // slice facts above are asserted against git, so the record cannot drift at close time)
    for (const w of accepted037Ws) {
      const rec = basis037(w);
      expect(rec.includes(w), w + ':037 the dated record carries the workstream id').toBe(true);
      expect(rec.includes(SEAM_SLICE_037.sha), w + ':037 the dated record pins the FIRST seam commit sha').toBe(true);
      expect(rec.includes(SEAM_SLICE_037.date), w + ':037 the dated record carries the first-seam commit date').toBe(true);
      expect(rec.includes(String(SEAM_SLICE_037.changedLines)), w + ':037 the record carries the whole-slice bound').toBe(true);
    }
    expect(new Set(accepted037Ws.map(basis037)).size, 'the record is per-workstream (16 distinct dated records)').toBe(accepted037Ws.length);
    // prove the production seam through the REAL entry point: runInstallPipeline drives the journal
    // seam; the injected interruption fires in a disposable OS-temp consumer and journals the run
    const base = tmp('b33-p037-');
    const project = path.join(base, 'project');
    const h = path.join(base, 'home');
    fs.mkdirSync(project, { recursive: true });
    fs.mkdirSync(h, { recursive: true });
    const pathConfig = {
      projectRoot: project, templatesRoot: path.join(ROOT, 'template_project'), manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
      userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
      installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
    };
    const quiet = () => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; return () => { console.log = l; console.warn = w; }; };
    const run = async () => {
      const restore = quiet();
      try { return { error: undefined, r: await runInstallPipeline({ packageVersion: '0.3.0-test', pathConfig, dryRun: false, homeDir: h }) }; }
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
  }, 30_000);

  it('process-step 029: the mission plan records an independently observable expected result for each important case before the implementation marker', async () => {
    // sentence identity: the exact master sentence, sha-verified against every pooled ledger row
    const fam = STEP_SENTENCES['029'];
    expect(sha16(fam.text), 'sha256(master sentence) prefix === the family textSha in the plan').toBe('23719e0a8250ad7d');
    for (const w of CANDIDATES['029']) {
      expect(sha16(fam.text), `${w}:029 ledger textSha matches the exact master sentence`).toBe(ledgerRow(w, '029').textSha);
    }
    // real drive: the mission-plan runtime records the expected result (milestone acceptance) of each
    // important case — one per artifact-demand workstream (V5-04, V5-08, V5-09, V5-16) — while the
    // milestone is still pending, BEFORE any implementation marker
    const root = tmp('b33-p029-');
    const mid = ARTIFACT_029_MISSION_ID;
    const set = await setPlan({ projectRoot: root, missionId: mid, objective: ARTIFACT_029_OBJECTIVE, milestones: ARTIFACT_029_MILESTONES });
    expect(set.ok, 'setPlan records the plan with its expected results').toBe(true);
    // independently observable from the recorded artifact ALONE: parse the events artifact directly
    // (raw JSONL on disk), never through readPlan or any in-process fold
    const eventsPath = path.join(missionDir(root, mid), 'events.jsonl');
    const raw = fs.readFileSync(eventsPath, 'utf8').trim().split('\n');
    const events = raw.map((l) => JSON.parse(l));
    const planSet = events.find((e) => e.kind === 'plan.set');
    expect(planSet, 'the plan.set event is in the artifact').toBeTruthy();
    for (const m of ARTIFACT_029_MILESTONES) {
      const recM = planSet.data.milestones.find((x) => x.id === m.id);
      expect(recM, m.id + ': the expected result is recorded in the artifact').toBeTruthy();
      expect(recM.acceptance, m.id + ': the recorded expected result equals the defined one').toBe(m.acceptance);
      expect(recM.acceptance.length, m.id + ': the expected result names an observable outcome, not a claim').toBeGreaterThanOrEqual(40);
      expect(recM.status, m.id + ': recorded while the milestone is still pending (before changing implementation)').toBe('pending');
    }
    // before changing implementation: no implementation marker exists at this point
    expect(events.some((e) => e.kind === 'milestone.update' || e.kind === 'evidence.add'), 'no implementation marker precedes the expected results').toBe(false);
    // the implementation marker then lands AFTER the expected results, and the raw artifact order
    // proves the precedence without trusting any module
    const upd = await updateMilestone({ projectRoot: root, missionId: mid, id: 'V5-08', status: 'in_progress', note: 'driving the interrupted-resume proof after the expected results were recorded' });
    expect(upd.ok).toBe(true);
    const raw2 = fs.readFileSync(eventsPath, 'utf8').trim().split('\n');
    const events2 = raw2.map((l) => JSON.parse(l));
    const setIdx = events2.findIndex((e) => e.kind === 'plan.set');
    const implIdx = events2.findIndex((e) => e.kind === 'milestone.update');
    expect(setIdx).toBeGreaterThanOrEqual(0);
    expect(implIdx, 'the implementation marker strictly follows the recorded expected results').toBeGreaterThan(setIdx);
    // the other important cases keep their recorded expected results untouched
    const st = readPlan(root, mid);
    for (const m of ARTIFACT_029_MILESTONES.filter((x) => x.id !== 'V5-08')) {
      const recM = st.milestones.find((x) => x.id === m.id);
      expect(recM.status, m.id + ': still pending').toBe('pending');
      expect(recM.acceptance, m.id + ': expected result preserved').toBe(m.acceptance);
    }
    // DURABLE, not test-local: the RAW captured artifact lines (unmodified) are pinned in
    // RECORD_029_BASIS and carried byte-for-byte into the committed per-row closure record for the
    // artifact-demand rows (closeRow clause 5). Assert the pin against THIS fresh real capture:
    const recordLines = RECORD_029_BASIS.split('\n');
    expect(recordLines.length, 'the pinned artifact carries the raw captured lines').toBe(2);
    const recordEvents = recordLines.map((l) => JSON.parse(l));
    expect(recordEvents.map((e) => e.kind), 'the pinned artifact order shows plan.set before milestone.update').toEqual(['plan.set', 'milestone.update']);
    const recordPlanSet = recordEvents[0];
    for (const m of ARTIFACT_029_MILESTONES) {
      const recM = recordPlanSet.data.milestones.find((x) => x.id === m.id);
      expect(recM, m.id + ': the pinned artifact records the workstream important case').toBeTruthy();
      expect(recM.status, m.id + ': the pinned expected result was recorded while pending').toBe('pending');
      // byte-recorded: the acceptance fragment of the RAW line is byte-present in the pinned artifact
      const fragment = '"acceptance":"' + m.acceptance + '"';
      expect(RECORD_029_BASIS.includes(fragment), m.id + ': the raw acceptance fragment is byte-recorded in the pinned artifact').toBe(true);
      expect(raw2.join('\n').includes(fragment), m.id + ': the same fragment is byte-present in the fresh real capture').toBe(true);
    }
    // the pinned artifact's data payload equals a fresh real capture's data payload (same expected
    // results, recorded by the same real runtime) — the pin cannot silently drift from the runtime
    const freshPlanSet = events2.find((e) => e.kind === 'plan.set');
    expect(JSON.stringify(freshPlanSet.data), 'the pinned artifact data payload equals the fresh real runtime capture').toBe(JSON.stringify(recordPlanSet.data));
    expect(recordPlanSet.data.objective, 'the pinned artifact is the pre-registered expected-result record').toBe(ARTIFACT_029_OBJECTIVE);
    // the pinned rows are exactly the artifact-demand workstreams, one important case each
    expect(ARTIFACT_ROWS_029.map((i) => i.split(':')[0]), 'the artifact rows are the pre-registered workstreams').toEqual(ARTIFACT_029_MILESTONES.map((m) => m.id));
  }, 30_000);
});
