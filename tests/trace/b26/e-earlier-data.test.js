// @test-size small
// Proves earlier data / stored settings / generated copies are detected and handled explicitly by today's behaviour for
// recommendation accept (V5-03:117), the Sol review finding model (V5-07:117) and plan task state/queue/owner (V5-14:178). 3 cases.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { applyRouteDecisionAccept, hasAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { ROUTE_CONTRACT_VERSION } from '../../../template_project/.claude/ukit/index/route-resolver.mjs';
import { loadRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { setPlan, updateMilestone, startJob, readPlan, nextStep, _planFoldFile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const sol = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/sol-review.mjs')).href);

const dirs = [];
const tmpDir = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
afterEach(() => { cleanRoots(); while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const writeJson = (file, v) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof v === 'string' ? v : JSON.stringify(v)); };

describe('earlier data is handled explicitly by the current behaviour', () => {
  it('[V5-03:117] earlier data for recommendation invocation and result validation is detected and handled explicitly by the current behaviour', async () => {
    const root = tmpDir('ukit-b26e-acc-');
    const home = tmpDir('ukit-b26e-home-');
    // Stored owner setting: accept enabled with a stricter threshold than the default.
    const cfgFile = path.join(root, '.ukit', 'storage', 'config.json');
    writeJson(cfgFile, { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, confidenceThreshold: 0.95 } } });
    const cfgBytes = fs.readFileSync(cfgFile, 'utf8');
    const config = await loadRuntimeConfig(root, { homeDir: home });
    expect(config.decisionPlane.accept.confidenceThreshold).toBe(0.95);
    // Earlier data: entries written by the first accept-cache release (null provenance, no receipt version).
    const cache = path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');
    const key = (p) => crypto.createHash('sha256').update(`${ROUTE_CONTRACT_VERSION}\n${p}`).digest('hex').slice(0, 32);
    const legacy = (value, confidence) => ({ status: 'accepted', contractVersion: null, observedModel: null, answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid' }] });
    writeJson(cache, { entries: { [key('old high')]: legacy('review', 0.97), [key('old mid')]: legacy('review', 0.93), [key('old off')]: legacy('removed-kind', 0.99) } });
    const apply = async (prompt) => {
      const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
      const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
      await outcome?.logged;
      return { rs, outcome };
    };
    const high = await apply('old high');
    expect(high.outcome.applied).toBe(true);
    expect(high.rs.intent.kind).toBe('review');
    expect(high.outcome.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN', threshold: 0.95 });
    // The legacy result is re-validated today: the stored threshold (0.95, not the default) refuses 0.93 ...
    const mid = await apply('old mid');
    expect(mid.outcome).toMatchObject({ applied: false, reason: 'low-confidence' });
    expect(mid.rs.intent.kind).toBe('mutation');
    // ... and a value no longer among today's candidates is refused.
    expect((await apply('old off')).outcome).toMatchObject({ applied: false, reason: 'off-candidate' });
    // Generated copy: a corrupt cache file reads as a miss and the deterministic route stands.
    fs.writeFileSync(cache, '{not json');
    expect(hasAcceptCachedResult(root, 'old high')).toBe(false);
    const after = await apply('old high');
    expect(after.outcome.applied).toBe(false);
    expect(after.rs.intent.kind).toBe('mutation');
    // The owner's stored setting is preserved byte for byte.
    expect(fs.readFileSync(cfgFile, 'utf8')).toBe(cfgBytes);
  });

  it('[V5-07:117] earlier data for actual review response and existing finding model is detected and handled explicitly by the current behaviour', async () => {
    // One scenario per stored setting: the same pre-ledger review state and the same actual reviewer response, run once with
    // the owner's stored solReview.maxRounds = 1 (non-default) and once with no stored setting (default 3) as the control.
    const scenario = async (stored) => {
      const tmp = tmpDir('ukit-b26e-sol-');
      const fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin'));
      // Fake reviewer CLI: counts calls, keeps the exact input it was sent (prompt-n) and answers with the scripted response.
      fs.writeFileSync(path.join(tmp, 'bin', 'codex'), [
        '#!/usr/bin/env node',
        "const fs = require('fs'); const path = require('path'); const a = process.argv.slice(2);",
        'const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };',
        "if (a[0] === 'exec') { const dir = process.env.FAKE_DIR; const out = val('-o'); const input = fs.readFileSync(0, 'utf8');",
        "  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1; fs.writeFileSync(path.join(dir, 'call-' + n), '');",
        "  fs.writeFileSync(path.join(dir, 'prompt-' + n), input);",
        "  let r; try { r = fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8'); } catch { r = '{\"verdict\":\"PENDING\"}'; }",
        '  fs.writeFileSync(out, r); }',
        'process.exit(0);',
      ].join('\n'), { mode: 0o755 });
      fs.writeFileSync(path.join(tmp, 'a.txt'), 'x\n');
      seedGitRepo(tmp);
      const saved = { ...process.env };
      try {
        process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
        process.env.FAKE_DIR = fdir;
        const SID = 'b26e-sess';
        sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
        sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
        writeJson(path.join(tmp, '.ukit', 'storage', 'cache', 'route-state', `${SID}.json`), { sessionId: SID, engine: 'claude', taskInstanceId: 'T1' });
        if (stored) writeJson(path.join(tmp, '.ukit', 'storage', 'config.json'), { solReview: stored });
        // Earlier data: a pre-ledger review state — the generated summary copy (plan.verdict / grounds strings after one
        // attempt) with no finding ledger behind it.
        const s = sol.readSolState(tmp, SID);
        s.tasks.T1.plan = { version: 1, hash: 'old', attempts: 1, verdict: 'PHẢN BIỆN', grounds: ['rollback path is undefined'], text: 'old', at: null };
        writeJson(path.join(tmp, '.ukit', 'storage', 'sol-review', `${SID}.json`), s);
        const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length;
        const run = (counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'new plan', counter });
        const first = await run();
        const imported = { status: first.status, calls: calls(), ids: first.ids, ph: structuredClone(sol.readSolState(tmp, SID).tasks.T1.review.plan) };
        // The actual reviewer response: it keeps the imported blocker open (no new evidence).
        fs.writeFileSync(path.join(fdir, 'r1.json'), JSON.stringify({ verdict: 'PHẢN BIỆN', grounds: ['rollback still undefined'], findings: [{ ref: first.ids[0], status: 'open', severity: 'major', blocking: true, root_cause: 'x', issue: 'rollback path is undefined', evidence: 'a.txt', new_evidence: '' }] }));
        const second = await run([{ id: first.ids[0], decision: 'ACCEPTED', evidence: 'rollback documented in a.txt line 1', action: 'add a rollback step to the plan' }]);
        const t = sol.readSolState(tmp, SID).tasks.T1;
        return { imported, second, calls: calls(), prompt: fs.readFileSync(path.join(fdir, 'prompt-1'), 'utf8'), plan: t.plan, ph: t.review.plan };
      } finally {
        process.env = saved;
      }
    };
    const owner = await scenario({ maxRounds: 1 });
    const control = await scenario(null);
    for (const r of [owner, control]) {
      // Earlier data detected: imported into today's finding model, the reviewer is not called before the owner counters it.
      expect(r.imported.status).toBe('counter-review-required');
      expect(r.imported.calls).toBe(0);
      expect(r.imported.ph.legacy).toBe(true);
      expect(r.imported.ph.findings).toEqual([expect.objectContaining({ id: r.imported.ids[0], severity: 'major', blocking: true, issue: 'rollback path is undefined', status: 'OPEN', history: [{ round: 1, note: 'imported-legacy' }] })]);
      // Generated copy 1: the reviewer's input ledger is generated from the imported finding (id, status, the owner's counter).
      expect(r.calls).toBe(1);
      // (status now carries the owner's counter; the legacy finding has no candidate of its own, so it is flagged for re-check)
      expect(r.prompt).toContain(`- ${r.imported.ids[0]} [major, blocking, ACCEPTED] (raised on an earlier version — RE-CHECK it on the current text before keeping it open) rollback path is undefined\n    primary counter-review: ACCEPTED — evidence: rollback documented in a.txt line 1 — action: add a rollback step to the plan`);
      // The actual reviewer response lands on that same finding id.
      expect(r.ph.findings).toHaveLength(1);
      expect(r.ph.findings[0].id).toBe(r.imported.ids[0]);
    }
    // Non-default stored setting honoured: the generated ledger states the owner's cap, the round runs in final mode, and
    // at the cap the primary agent's decision closes the round; the default control (cap 3) keeps asking for changes.
    expect(owner.prompt).toContain('ROUND 2 of at most 1. Round mode TARGETED-FINAL');
    expect(control.prompt).toContain('ROUND 2 of at most 3. Round mode RESOLUTION');
    expect(owner.second).toMatchObject({ status: 'done', outcome: 'PRIMARY_DECISION', verdict: 'ĐỒNG Ý', solVerdict: 'PHẢN BIỆN', primaryDecided: [owner.imported.ids[0]] });
    expect(control.second).toMatchObject({ status: 'done', outcome: 'CHANGES_REQUESTED', verdict: 'PHẢN BIỆN', solVerdict: 'PHẢN BIỆN' });
    // Generated copy 2: the stale legacy summary (verdict 'PHẢN BIỆN', old grounds) is rebuilt from the ledger outcome.
    expect(owner.plan).toMatchObject({ verdict: 'ĐỒNG Ý', solVerdict: 'PHẢN BIỆN', outcome: 'PRIMARY_DECISION', grounds: ['rollback still undefined'] });
    expect(control.plan).toMatchObject({ verdict: 'PHẢN BIỆN', solVerdict: 'PHẢN BIỆN', outcome: 'CHANGES_REQUESTED', grounds: ['rollback still undefined'] });
  });

  it('[V5-14:178] earlier data for task state, queue, and continuation owner is detected and handled explicitly by the current behaviour', async () => {
    const c = await setup();
    const lib = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...lib, objective: 'ship export', sessionKey: c.sessionKey, milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }] });
    await updateMilestone({ ...lib, id: 'A', status: 'done', sessionKey: c.sessionKey });
    expect((await startJob({ ...lib, jobId: 'job-1', kind: 'test', owner: c.sessionKey, sessionKey: c.sessionKey, now: Date.now() })).ok).toBe(true);
    const fresh = readPlan(c.projectRoot, c.missionId);
    const truth = { milestones: fresh.milestones.map((m) => [m.id, m.status]), jobs: fresh.jobs.map((j) => [j.jobId, j.status, j.owner]), next: nextStep(fresh) };
    expect(truth.milestones).toEqual([['A', 'done'], ['B', 'pending']]);
    expect(truth.jobs).toEqual([['job-1', 'running', c.sessionKey]]);
    const foldFile = _planFoldFile(c.projectRoot, c.missionId);
    expect(fs.existsSync(foldFile)).toBe(true);
    const view = (st) => ({ milestones: st.milestones.map((m) => [m.id, m.status]), jobs: st.jobs.map((j) => [j.jobId, j.status, j.owner]), next: nextStep(st) });
    // Generated copy from an older fold format claiming everything finished and no owner: not trusted, rebuilt from the log.
    writeJson(foldFile, { v: 0, seq: 999, anchorId: 'x', state: { milestones: [{ id: 'A', status: 'done' }, { id: 'B', status: 'done' }], jobs: [] } });
    expect(view(readPlan(c.projectRoot, c.missionId))).toEqual(truth);
    // Corrupt generated copy: read as missing and rebuilt; the rebuilt cache is a valid current-format snapshot again.
    fs.writeFileSync(foldFile, '{corrupt');
    expect(view(readPlan(c.projectRoot, c.missionId))).toEqual(truth);
    const healed = JSON.parse(fs.readFileSync(foldFile, 'utf8'));
    expect(healed.seq).toBeGreaterThan(0);
    expect(healed.state.jobs[0]).toMatchObject({ jobId: 'job-1', owner: c.sessionKey, by: { session: c.sessionKey } });
  });
});
