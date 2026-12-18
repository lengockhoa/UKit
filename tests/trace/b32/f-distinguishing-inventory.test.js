// @test-size small
// b32 distingo lane — ledger rows V5-01:030 .. V5-20:030, one shared master sentence:
//   "Identify existing tests and fixtures that already distinguish a material failure."
// (sha-verified offline against the untracked master capture docs/UKit-v5-ALL-PROMPTS.txt, section
// "BEGIN <W>" marker line + 030: lines 56/559/1062/1565/2068/2571/3074/3577/4080/4583/5086/5589/6092/
// 6595/7098/7601/8104/8607/9110/9613 all carry text-sha bca766c709743f1d — the sentence is identical
// in all 20 workstreams.)
//
// Mechanism: the ledger's distinguishing-test inventory resolves for a row when the row's evidence
// refs cite REAL tests that DISTINGUISH the row's material failure — the cited file exists with the
// cited it() title (exact or as the prefix of a longer/parameterized title), and the test asserts the
// positive AND a contrast case through the subject entry point, so its failure would falsify the
// claimed behaviour. This file resolves each closed row's inventory and then drives the cited tests'
// subject entry points itself (hook run, dispatchStart, runAdvise, runReview, plan mutations/jobs):
//   - V5-04:030 cites the cap and slot-race tests (dispatchCap, dispatchSlotRace): 8 admitted vs the
//     ninth denied with a short reason (chain runner exit 2); at cap-1 running exactly one racer is
//     admitted and the losers are over-cap records holding no slot.
//   - V5-07:030 cites the replay, stale-answer and unavailable-reviewer tests (solFindingLifecycle,
//     solReviewAdvisorContract, solReviewUnavailable): a replay keeps a resolved critical finding
//     resolved from cache; a late verdict on a changed diff is rejected as stale and records nothing;
//     quota is unavailable (never approval, gate passes, verdict unset) while malformed output blocks.
//   - V5-08:030 cites the intent-receipt, replayed-launch and resume-reconcile tests
//     (plan-boundaries, goalJobs, plan): intent without receipt is UNKNOWN and never replayed, a
//     succeeded mutation is refused, owner STOP blocks; a replayed launch and duplicate notification
//     are idempotent; resume reconciles actual state and never repeats publication.
// The remaining seventeen 030 rows cite docs only (or nothing) — their evidence names no distinguishing
// test, so the inventory the sentence demands does not resolve; they stay partial (lane map basis).
// Cases: 4 (sentence identity + one literal it() per closed row).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, intendMutation, confirmMutation, readPlan, nextStep, reconcile,
  publishDecision, recordRelease, startJob,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { cleanRoots, setup, feed } from '../../mission/_wp3-helpers.js';
import { seedGitRepo } from '../../helpers/gitSeed.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

// The shared master sentence of all 20 rows, and the sha prefix the ledger records per row.
const SENTENCE = 'Identify existing tests and fixtures that already distinguish a material failure.';
const sentenceSha = () => createHash('sha256').update(SENTENCE.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
const ROWS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

const row30 = (row) => {
  const d = JSON.parse(read(`docs/release/v5-trace/${row}.json`));
  const q = d.requirements.find((r) => r.id === '030');
  return { q, refText: (k) => d.refs[k] };
};
const rowTextSha = (row) => row30(row).q?.textSha ?? null;

// The inventory the row cites: its evidence keys resolve to ref strings, and every ref that names a
// test must resolve to a real file carrying the cited it() title (exact, or prefix of a longer or
// parameterized title — backtick templates included).
const CITED = {
  'V5-04': ['test:tests/mission/dispatchCap.test.js#eight run freely; the ninth is denied with a short reason',
    'test:tests/mission/dispatchSlotRace.test.js#racers at cap-1 running admit exactly'],
  'V5-07': ['test:tests/hooks/solFindingLifecycle.test.js#replay of an unchanged state keeps a resolved critical finding resolved',
    'test:tests/hooks/solReviewAdvisorContract.test.js#Sol answers late on an old diff',
    'test:tests/hooks/solReviewUnavailable.test.js#quota failure: unavailable result'],
  'V5-08': ['test:tests/mission/plan-boundaries.test.js#a mutation with intent but no receipt is UNKNOWN',
    'test:tests/mission/goalJobs.test.js#replayed launch and duplicate notification are idempotent',
    'test:tests/mission/plan.test.js#resume reconciles actual state and never repeats publication'],
};
const expectInventory = (row) => {
  const { q, refText } = row30(row);
  const refs = (q.evidence ?? []).map(refText);
  expect(refs.length, `${row}:030 cites evidence`).toBeGreaterThan(0);
  expect(refs, `${row}:030 evidence refs cite the distinguishing tests`).toEqual(expect.arrayContaining(CITED[row]));
  for (const ref of refs) {
    const m = String(ref).match(/^test:([^#]+)#(.+)$/);
    if (!m) continue; // doc/commit refs are not the distinguishing-test inventory this row closes on
    const [, file, name] = m;
    const titles = [...read(file).matchAll(/\bit\((['"`])((?:\\.|(?!\1).)*?)\1/gs)].map((x) => x[2].replace(/\\(['"`])/g, '$1'));
    expect(titles.some((t) => t.includes(name)), `${file} carries the cited it() title (${name})`).toBe(true);
  }
  return refs;
};

afterEach(cleanRoots);
// Durability (fsync after every journal/event append) is not what these tests assert; the writes still
// happen. Restored in afterAll (same tradeoff the cited dispatch tests make).
beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

// ---- mission hook helpers (the cited tests' entry points) ----
const hook = (c, payload, env) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}, env) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } }, env);
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', subagent_type: 'g' } });
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const plannedCtx = async () => {
  const ctx = await setup();
  expect((await setPlan({ ...ctx, objective: 'parent objective', milestones: [{ id: 'A', title: 'first' }, { id: 'B', title: 'second' }] })).ok).toBe(true);
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
  return ctx;
};

// ---- Sol harness (the cited sol tests' harness: scripted fake `codex` on PATH over a temp git repo) ----
const solUrl = (f) => pathToFileURL(path.join(REPO, 'template_project/.claude/ukit/runtime', f)).href;
const adv = await import(solUrl('sol-advisor.mjs'));
const sol = await import(solUrl('sol-review.mjs'));
const gate = await import(pathToFileURL(path.join(REPO, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);
const SID = 'b32-distingo';
// One fake serves both callers: the review engine's `codex exec` (review schemas carry `verdict`,
// scripted per call via r<N>.json) and the advisor's `codex exec --output-schema` (the advisor schema
// carries `assessment` — that call is served from FAKE_ADVICE and logged to FAKE_CODEX_LOG).
const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
const advisorCall = (() => { try { return fs.readFileSync(val('--output-schema'), 'utf8').includes('assessment'); } catch { return false; } })();
if (a[0] === 'exec' && !advisorCall) {
  const dir = process.env.FAKE_DIR; const out = val('-o');
  const input = fs.readFileSync(0, 'utf8');
  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
  fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input);
  let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
  const emit = () => { const { __delayMs, __exit, __msg, __raw, ...v } = r; fs.writeFileSync(out, __raw !== undefined ? __raw : JSON.stringify(v)); process.exit(0); };
  if (r.__delayMs) { setTimeout(emit, r.__delayMs); return; }
  if (r.__exit) { console.error(r.__msg || 'quota exceeded'); process.exit(1); }
  emit();
}
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ input }) + '\\n');
  if (process.env.FAKE_ADVISOR_QUOTA === '1') { console.error('429 rate limit: quota exceeded'); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE);
});
`;
const item = (kind, title) => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
const advice = (items, assessment = 'adjust') => JSON.stringify({ assessment, summary: 's', items });
const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'validation layer is missing', issue: 'input validation is absent in the handler', evidence: 'src/a.js:1', verify: 'call handler with an empty body and expect 400', new_evidence: '', ...o });
const V = (verdict, findings = []) => ({ verdict, grounds: ['g'], findings });
const unavail = (msg = 'quota exceeded') => ({ __exit: 1, __msg: msg });

// Condition-based wait (b27 pattern): poll a predicate every 10 ms with a bounded timeout —
// never a blind real sleep.
const waitFor = async (pred, what) => { const end = Date.now() + 15000; while (!pred()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 10)); } };

const withSolRoot = async (fn, { routeState = false } = {}) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b32distingo-')));
  const fdir = path.join(tmp, 'fake');
  const log = path.join(os.tmpdir(), `ukit-b32distingo-log-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin')); fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'fake/\nbin/\n.ukit/\n');
  seedGitRepo(tmp);
  const saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  process.env.FAKE_CODEX_LOG = log;
  delete process.env.UKIT_SOL_ADVISOR;
  try {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    // No route-state by default: the advisor ledger then keys findings under 'session' (the cited
    // lifecycle harness); the review-engine roots bind the committed route so E1 resolves to T1.
    if (routeState) {
      fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true });
      fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
    }
    const edit = () => gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
      payload: { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, session_id: SID } });
    await fn({
      tmp, edit,
      calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
      ccount: () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length,
      script: (...rs) => rs.forEach((r, i) => fs.writeFileSync(path.join(fdir, `r${fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length + i + 1}.json`), JSON.stringify(r))),
      task: () => sol.readSolState(tmp, SID).tasks.T1,
      findings: () => adv.readAdvisorLedger(tmp, SID, 'session').findings,
      ask: (over = {}) => adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false, ...over }),
      plan: (txt, extra = {}) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: txt, ...extra }),
      final: (extra = {}) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', ...extra }),
    });
  } finally {
    process.env = saved;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(log, { force: true });
  }
};

describe('b32 distingo: the ledger inventory cites real tests that distinguish the material failure (V5-xx:030)', () => {
  it('[distingo sentence identity] sha256(master sentence) prefix equals the ledger textSha recorded for every V5-01:030..V5-20:030 row', () => {
    expect(sentenceSha()).toMatch(/^[0-9a-f]{16}$/);
    for (const row of ROWS) expect(sentenceSha(), `${row}:030 textSha`).toBe(rowTextSha(row));
  });

  it('[V5-04:030] the inventory resolves: the cited cap and slot-race tests exist, and both entry points distinguish admission from denial (8 admitted vs the ninth denied; exactly one racer admitted at the last slot)', async () => {
    expectInventory('V5-04');
    // dispatchCap.test.js subject entry point (PreToolUse Agent hook): the positive case admits 8,
    // the contrast case denies the ninth with a short reason — and a chain run turns the deny into exit 2.
    const c = await setup();
    for (let i = 0; i < 8; i++) expect((await pre(c, `t${i}`, { run_in_background: true })).stdout).toBe('');
    const r = await pre(c, 't8', { run_in_background: true });
    const d = JSON.parse(r.stdout).hookSpecificOutput;
    expect(d).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' });
    expect(d.permissionDecisionReason).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
    expect(r.code).toBe(0);
    expect((await pre(c, 't9', {}, { UKIT_HOOK_CHAIN_RUNNER: '1' })).code).toBe(2);
    // dispatchSlotRace.test.js subject entry point (dispatchStart): with cap-1 running, concurrent racers
    // admit exactly one more; the losers are over-cap records that hold no slot.
    const c2 = await setup();
    const base = { projectRoot: c2.projectRoot, missionId: c2.missionId, sessionKey: c2.sessionKey, cap: 3 };
    for (let i = 0; i < 2; i++) await dispatchStart({ ...base, toolUseId: `pre${i}` });
    const rs = await Promise.all(['a', 'b', 'c', 'd'].map((id) => dispatchStart({ ...base, toolUseId: id })));
    expect(rs.every((x) => x.ok)).toBe(true);
    expect(rs.filter((x) => !x.overCap)).toHaveLength(1);
    expect(rs.filter((x) => x.overCap)).toHaveLength(3);
    const ended = new Set(kinds(c2, 'dispatch.end').filter((e) => e.sessionKey === c2.sessionKey).map((e) => e.data.toolUseId));
    expect(kinds(c2, 'dispatch').filter((e) => e.sessionKey === c2.sessionKey).map((e) => e.data.toolUseId).filter((i) => !ended.has(i))).toHaveLength(3);
    expect(kinds(c2, 'dispatch.end').filter((e) => e.data.reason === 'over-cap')).toHaveLength(3);
  });

  it('[V5-07:030] the inventory resolves: the cited replay, stale-answer and unavailable-reviewer tests exist, and the advisor entry points distinguish them (resolved stays resolved from cache; a late verdict on a changed diff is rejected as stale; quota is never approval while malformed blocks)', async () => {
    expectInventory('V5-07');
    // solFindingLifecycle.test.js subject entry point (runAdvise): the replay keeps a resolved critical
    // finding resolved — the contrast is that it is not re-raised and no third reviewer call happens.
    await withSolRoot(async (h) => {
      process.env.FAKE_ADVICE = advice([item('critical', 'Race in the writer')]);
      const r1 = await h.ask();
      const id = r1.items[0].id;
      const rev1 = h.findings()[0].binding.rev;
      const r2 = await h.ask({ resolve: [id] });
      expect(r2.items).toEqual([]);
      expect(h.findings()[0]).toMatchObject({ id, status: 'resolved' });
      expect(h.calls()).toHaveLength(2);
      const r3 = await h.ask({});
      expect(r3.cached).toBe(true);
      expect(h.calls()).toHaveLength(2);
      expect(h.findings()[0]).toMatchObject({ id, status: 'resolved' });
      expect(h.findings()[0].binding.rev).toBe(rev1);
    });
    // solReviewAdvisorContract.test.js subject entry point (runReview final + the edit gate): a late
    // verdict on a changed diff is rejected as stale and changes nothing — no findings, no verdict,
    // no new obligation — while the edit itself was never gated.
    await withSolRoot(async (h) => {
      fs.writeFileSync(path.join(h.tmp, 'src/a.js'), 'export const a = 2;\n');
      h.script({ ...V('CẦN SỬA', [F()]), __delayMs: 1500 });
      const p = h.final();
      // condition/event-based wait: the fake codex writes call-<n>.txt at spawn, before its 1500 ms
      // verdict delay — the edit is asserted while the reviewer is demonstrably still in flight,
      // never on a blind sleep
      await waitFor(() => h.ccount() >= 1, 'delayed reviewer call started');
      expect((await h.edit()).code).toBe(0); // Opus keeps working while Sol thinks
      fs.writeFileSync(path.join(h.tmp, 'src/a.js'), 'export const a = 3;\n');
      const r = await p;
      expect(r).toMatchObject({ status: 'rejected', reason: 'stale' });
      expect(h.task().review.final.findings).toHaveLength(0);
      expect(h.task().final?.verdict ?? null).toBeNull();
      expect(sol.solObligations(h.tmp, SID, 'T1', { fingerprint: 'x' }).missing).toEqual([]);
    }, { routeState: true });
    // solReviewUnavailable.test.js subject entry point (runReview plan): quota failure is unavailable —
    // marker set, gate passes, verdict unset (never approval).
    await withSolRoot(async (h) => {
      h.script(unavail());
      const r = await h.plan('p1');
      expect(r.status).toBe('unavailable');
      expect(r.note).toMatch(/not an approval/);
      expect(h.task().plan.reviewerUnavailable.reason).toMatch(/quota/);
      expect(h.task().plan.verdict).toBeNull();
      expect(sol.planApprovedFor(h.tmp, SID, 'T1')).toBe(true);
    }, { routeState: true });
    // the same cited file's contrast (fresh root): malformed output is NOT availability — it is a plain
    // failure and the gate stays closed, so "unavailable" cannot be faked into a pass.
    await withSolRoot(async (h) => {
      h.script({ __raw: 'not json' });
      const r = await h.plan('p1');
      expect(r.status).toBe('rejected');
      expect(h.task().plan.reviewerUnavailable).toBeUndefined();
      expect(sol.planApprovedFor(h.tmp, SID, 'T1')).toBe(false);
    }, { routeState: true });
  });

  it('[V5-08:030] the inventory resolves: the cited intent-receipt, replayed-launch and resume-reconcile tests exist, and the plan entry points distinguish them (intent without receipt is UNKNOWN and never replayed; replayed launch and duplicate notification are idempotent; resume never repeats publication)', async () => {
    expectInventory('V5-08');
    // plan-boundaries.test.js subject entry points (intendMutation/confirmMutation/nextStep/reconcile):
    // intent without receipt is UNKNOWN — reconcile, never replay; a succeeded one is refused; owner STOP blocks.
    const ctxA = await plannedCtx();
    expect((await intendMutation({ ...ctxA, id: 'publish-1.0.0', action: 'npm publish', target: 'npm:pkg@1.0.0' })).ok).toBe(true);
    let st = readPlan(ctxA.projectRoot, ctxA.missionId);
    expect(nextStep(st).kind).toBe('reconcile-mutation');
    expect(reconcile(st, {}).actions.join(' ')).toMatch(/never replay/);
    expect((await intendMutation({ ...ctxA, id: 'publish-1.0.0', action: 'npm publish' })).reason).toBe('unreconciled-intent');
    await confirmMutation({ ...ctxA, id: 'publish-1.0.0', outcome: 'success', ref: 'npm view' });
    expect((await intendMutation({ ...ctxA, id: 'publish-1.0.0', action: 'npm publish' })).reason).toBe('already-done');
    await feed(ctxA, 'STOP', { ownerStop: true });
    expect((await intendMutation({ ...ctxA, id: 'tag', action: 'git tag' })).reason).toBe('owner-stop');
    // goalJobs.test.js subject entry point (the capture hook): a replayed background launch records one
    // job and a duplicate notification (even with a different status) changes nothing — completed stays completed.
    const c = await setup();
    await prompt(c, 'Run the full test suite and fix failures.');
    await agent(c, 'toolu_a');
    const bg = (id, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
    await bg('tb1', 'bq7'); await bg('tb1', 'bq7');
    const notify = (taskId, status) => prompt(c, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
    await notify('bq7', 'completed'); await notify('bq7', 'failed');
    expect(kinds(c, 'goal.job')).toHaveLength(1);
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('completed');
    // plan.test.js subject entry points (startJob/reconcile/publishDecision/recordRelease): resume
    // reconciles actual state (registry already serves, job not live) and never repeats publication.
    const ctxB = await plannedCtx();
    await startJob({ ...ctxB, jobId: 'gate', kind: 'release-verify' });
    st = readPlan(ctxB.projectRoot, ctxB.missionId);
    const r = reconcile(st, { candidate: 'cand-1', version: '1.0.0', registryVersion: '1.0.0', liveJobIds: [] });
    expect(r.mismatches.join(' ')).toMatch(/registry already serves 1\.0\.0/);
    expect(r.mismatches.join(' ')).toMatch(/job gate .* not live/);
    expect(publishDecision(st, { version: '1.0.0', registryVersion: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...ctxB, version: '1.0.0', gitHead: 'abc', verifiedRef: 'post-publish.json' });
    expect((await recordRelease({ ...ctxB, version: '1.0.0', gitHead: 'abc' })).duplicate).toBe(true);
    st = readPlan(ctxB.projectRoot, ctxB.missionId);
    expect(st.releases).toHaveLength(1);
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('already-published');
    expect(reconcile(st, { candidate: 'cand-9' }).mismatches[0]).toMatch(/candidate changed/);
  });
});
