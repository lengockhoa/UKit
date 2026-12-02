// /ukit:sol-review advisor contract (3.7.8): the main session owns the goal end to end; Sol is a direct read-only advisor
// that never gates source edits or completion. Integration-style (<= 20 cases) through the real entry points: runReview
// (the CLI's engine), the PreToolUse gate hook, and the Stop completion gate. A scripted fake `codex` answers call N
// with <dir>/r<N>.json (optionally after __delayMs); every temp dir is removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const RTDIR = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const sol = await import(pathToFileURL(path.join(RTDIR, 'sol-review.mjs')).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);
const ledgerMod = await import(pathToFileURL(path.join(RTDIR, 'execution-ledger.mjs')).href);
const journal = await import(pathToFileURL(path.join(RTDIR, 'mission/journal.mjs')).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === 'exec') {
  const dir = process.env.FAKE_DIR; const out = val('-o');
  const input = fs.readFileSync(0, 'utf8');
  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
  let bundle = ''; try { bundle = fs.readFileSync(path.join(val('-C'), 'bundle.md'), 'utf8'); } catch {}
  fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input + '\\n---BUNDLE---\\n' + bundle);
  let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
  const write = () => { const { __delayMs, ...v } = r; fs.writeFileSync(out, JSON.stringify(v)); process.exit(0); };
  if (r.__delayMs) { setTimeout(write, r.__delayMs); return; }
  write();
}
process.exit(0);
`;

let tmp; let fdir; let saved;
const SID = 'adv-sess';
const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length;
const prompt = (i) => fs.readFileSync(path.join(fdir, `call-${i}.txt`), 'utf8');
const script = (...rs) => rs.forEach((r, i) => fs.writeFileSync(path.join(fdir, `r${calls() + i + 1}.json`), JSON.stringify(r)));
const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'validation layer is missing', issue: 'input validation is absent in the handler', evidence: 'src/a.js:1', verify: 'call handler with an empty body and expect 400', new_evidence: '', ...o });
const V = (verdict, findings = []) => ({ verdict, grounds: ['g'], findings });
const task = () => sol.readSolState(tmp, SID).tasks.T1;
const plan = (txt, extra = {}) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: txt, ...extra });
const final = (extra = {}) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'final', ...extra });
const cn = (ids, decision = 'ACCEPTED', evidence = 'verified in src/a.js line by line') => ids.map((id) => ({ id, decision, evidence, action: 'act' }));
const setCfg = (c) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: c })); };
const routeDir = () => path.join(tmp, '.ukit/storage/cache/route-state');
const routeState = (obj) => fs.writeFileSync(path.join(routeDir(), `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1', ...obj }));
const edit = () => gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, session_id: SID } });
const solMissing = (g) => (g.missingEvidence || []).filter((m) => String(m).startsWith('sol-review'));
const codeState = (extra = {}) => ({ sessionId: SID, taskInstanceId: 'T1', requestKey: 'req-1', routingContext: { lastExplicitUserPromptText: 'fix it' },
  routeSummary: { executionMode: 'local-fix', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } }, ...extra });
const stopGate = (ledger, state = codeState()) => ledgerMod.evaluateCompletion({ state, payload: { session_id: SID }, ledger: { taskInstanceId: 'T1', requestKey: 'req-1', ...ledger }, cwd: tmp });

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-soladvc-')));
  fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin')); fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'fake/\nbin/\n.ukit/\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  sol.writeActivation(tmp, { sessionId: SID, goal: 'build the CSV export', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(routeDir(), { recursive: true }); routeState({});
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

describe('Sol never gates edits or completion', () => {
  it('a rejected plan (PHẢN BIỆN) leaves source edits allowed and adds no completion obligation', async () => {
    script(V('PHẢN BIỆN', [F({ severity: 'critical' })]));
    const r = await plan('p1');
    expect(r).toMatchObject({ status: 'done', advisory: true, gate: 'none', verdict: 'PHẢN BIỆN' });
    expect(r.advisorNote).toMatch(/not a gate/);
    const e = await edit();
    expect(e.code).toBe(0);
    expect(String(e.stdout || '')).not.toMatch(/deny/);
    const o = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' });
    expect(o.missing).toEqual([]);
    expect(o.advisory).toHaveLength(1);
  });

  it('final review runs without any plan approval and its findings come back with content (issue/evidence/verify/raisedOn)', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('CẦN SỬA', [F()]));
    const r = await final();
    expect(r.status).toBe('done');
    expect(r.findings[0]).toMatchObject({ issue: 'input validation is absent in the handler', evidence: 'src/a.js:1', verify: expect.stringContaining('expect 400'), rootCause: 'validation layer is missing' });
    expect(r.findings[0].raisedOn).toMatch(/^diff [0-9a-f]{12}$/);
  });

  it('the Stop gate completes on independent evidence even while Sol says CẦN SỬA', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('CẦN SỬA', [F()]));
    await final();
    const g = stopGate({ sourceSucceeded: true, writeSucceeded: true, verificationSucceeded: true, verificationAttempted: true });
    expect(solMissing(g)).toEqual([]);
    expect(g.outcome).not.toBe('handback');
    expect(g.waitingOn ?? null).toBeNull();
    // A complete independent gate closes the Sol task, so later unrelated prompts are not continuations.
    if (g.complete === true) expect(task().completedAt).toBeGreaterThan(0);
    else expect(task().completedAt ?? null).toBeNull();
  });

  it('a required test that still fails keeps the independent gate in force; Sol ĐẠT cannot release it', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('ĐẠT'));
    expect((await final()).verdict).toBe('ĐẠT');
    const g = stopGate({ sourceSucceeded: true, writeSucceeded: true, verificationAttempted: true, verificationFailed: true, verificationSucceeded: false });
    expect(g.complete).not.toBe(true);
    expect(g.continue).toBe(true);
    expect(solMissing(g)).toEqual([]);
  });

  it('when the independent gate continues, open Sol points are appended with their content as information', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('CẦN SỬA', [F()]));
    await final();
    const g = stopGate({ sourceSucceeded: true, writeSucceeded: true, verificationAttempted: true, verificationFailed: true });
    expect(g.continue).toBe(true);
    expect(g.reason).toMatch(/Sol advisor \(information, not a gate\)/);
    expect(g.reason).toContain('input validation is absent in the handler');
  });

  it('an informational release (no contract kind) does not close the Sol task; a contract completion does', () => {
    const info = ledgerMod.evaluateCompletion({ state: { sessionId: SID, taskInstanceId: 'T1', routeSummary: { executionMode: 'informational' } }, payload: { session_id: SID }, ledger: {}, cwd: tmp });
    expect(info.complete).toBe(true);
    expect(task().completedAt ?? null).toBeNull();
    const g = stopGate({ sourceSucceeded: true, writeSucceeded: true, verificationSucceeded: true, verificationAttempted: true });
    if (g.complete === true) expect(task().completedAt).toBeGreaterThan(0);
  });
});

describe('direct advisor scenarios', () => {
  it('Sol reads the owner\'s verbatim prompt and catches a requirement Opus\'s plan summary dropped', async () => {
    journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text: 'Build a CSV export. Keep the header row exactly: id,name,email.', origin: 'user' });
    journal.recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text: 'Also: dates must be ISO-8601.', origin: 'user' });
    script(V('PHẢN BIỆN', [F({ issue: 'plan omits the ISO-8601 date requirement from the owner prompt P-2', root_cause: 'requirement dropped from summary', evidence: 'USER PROMPTS P-2 vs plan line 1' })]));
    const r = await plan('Plan: export users to CSV with header id,name,email.');
    const input = prompt(1);
    expect(input).toContain('dates must be ISO-8601');
    expect(input).toContain('Keep the header row exactly: id,name,email.');
    expect(input).toMatch(/ROLE: you are a read-only ADVISOR/);
    expect(r.findings[0].issue).toMatch(/ISO-8601/);
    // Opus adopts it: the revised plan carries the requirement and Sol closes the point.
    const [id] = task().review.plan.findings.map((f) => f.id);
    script(V('ĐỒNG Ý', [F({ ref: id, status: 'closed' })]));
    const r2 = await plan('Plan: export users to CSV with header id,name,email; dates ISO-8601.', { counter: cn([id]) });
    expect(r2.outcome).toBe('APPROVED');
    expect(task().review.plan.findings[0].status).toBe('VERIFIED');
  });

  it('a disagreement is settled by Opus\'s check: the decision is recorded, the work continues, an identical rerun costs no Sol call', async () => {
    script(V('PHẢN BIỆN', [F()]));
    await plan('p1');
    const [id] = task().review.plan.findings.map((f) => f.id);
    script(V('PHẢN BIỆN', [F({ ref: id, status: 'open' })]));
    await plan('p1', { counter: cn([id], 'REJECTED_WITH_EVIDENCE', 'ran: node -e "handler({})" -> 400; validation exists in src/a.js:1') });
    const f = task().review.plan.findings[0];
    expect(f.counter).toMatchObject({ decision: 'REJECTED_WITH_EVIDENCE' });
    expect(f.counter.evidence).toMatch(/-> 400/);
    expect((await edit()).code).toBe(0);
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).missing).toEqual([]);
    const before = calls();
    const again = await plan('p1', { counter: cn([id], 'REJECTED_WITH_EVIDENCE', 'ran: node -e "handler({})" -> 400; validation exists in src/a.js:1') });
    expect(calls()).toBe(before);
    expect(['no-material-change', 'decision-required', 'done']).toContain(again.status);
    expect(again.findings?.[0]?.issue || f.issue).toMatch(/validation/);
  });

  it('a real bug found by Sol is fixed by Opus, re-verified, and the re-review on the new diff closes it', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const div = (a, b) => a / b;\n');
    script(V('CẦN SỬA', [F({ issue: 'div by zero returns Infinity', root_cause: 'no zero guard', verify: 'div(1,0) should throw' })]));
    const r1 = await final();
    const [id] = task().review.final.findings.map((f) => f.id);
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const div = (a, b) => { if (b === 0) throw new Error("zero"); return a / b; };\n');
    script(V('ĐẠT', [F({ ref: id, status: 'closed', issue: 'div by zero returns Infinity', root_cause: 'no zero guard' })]));
    const r2 = await final({ counter: cn([id], 'ALREADY_RESOLVED', 'guard added in src/a.js; node check div(1,0) throws') });
    expect(r2.verdict).toBe('ĐẠT');
    expect(r2.candidate).not.toBe(r1.candidate);
    expect(task().review.final.findings[0].status).toBe('VERIFIED');
  });

  it('--question opens a new Sol round after the cap; without it the capped state never blocks', async () => {
    setCfg({ maxRounds: 1 });
    script(V('PHẢN BIỆN', [F({ severity: 'critical' })]));
    await plan('p1');
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).missing).toEqual([]);
    const before = calls();
    script(V('PHẢN BIỆN', [F({ ref: task().review.plan.findings[0].id, status: 'open' })]));
    const r = await plan('p1', { question: 'Is the empty-body case really reachable from the router?' });
    expect(calls()).toBe(before + 1);
    expect(prompt(before + 1)).toContain('Is the empty-body case really reachable from the router?');
    expect(r.status).toBe('done');
  });
});

describe('shared context — Sol works from the same ground truth as Opus', () => {
  it('the bundle carries project rules and the test evidence; the prompt asks Sol to cooperate and turn unverifiable gaps into checks', async () => {
    fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), '# Rules\n- Never ask for npm publish permission (by design).\n');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('ĐẠT'));
    const r = await final({ evidenceText: 'vitest: 42 passed, 0 failed' });
    expect(r.status).toBe('done');
    const sent = prompt(1);
    expect(sent).toMatch(/# PROJECT RULES/);
    expect(sent).toContain('Never ask for npm publish permission (by design).');
    expect(sent).toMatch(/# EVIDENCE[^\n]*\nvitest: 42 passed, 0 failed/);
    expect(sent).toMatch(/You work WITH it toward the owner/);
    expect(sent).toMatch(/do NOT treat the gap as a defect/);
    expect(sent).not.toMatch(/APPROVED PLAN/);
    // New evidence on an unchanged diff is a material change: Sol re-checks with it instead of a cached no-material-change.
    script(V('ĐẠT'));
    const again = await final({ evidenceText: 'vitest: 43 passed, 0 failed' });
    expect(again.status).toBe('done');
    expect(calls()).toBe(2);
  });

  it('evidence with a secret is withheld from Sol', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script(V('ĐẠT'));
    await final({ evidenceText: 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789AB leaked in log' });
    const sent = prompt(1);
    expect(sent).toMatch(/evidence withheld: sensitive content detected/);
    expect(sent).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789AB');
  });
});

describe('late, stale, timeout, STOP and legacy (BAGuide) behaviour', () => {
  it('Sol answers late on an old diff while Opus kept editing: the result is rejected as stale and changes nothing', async () => {
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    script({ ...V('CẦN SỬA', [F()]), __delayMs: 1500 });
    const p = final();
    await new Promise((r) => setTimeout(r, 400));
    expect((await edit()).code).toBe(0); // Opus keeps working while Sol thinks
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    const r = await p;
    expect(r).toMatchObject({ status: 'rejected', reason: 'stale' });
    expect(task().review.final.findings).toHaveLength(0);
    expect(task().final?.verdict ?? null).toBeNull();
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).missing).toEqual([]);
  }, 20000);

  it('Sol timeout is "unavailable — not an approval and not a block"', async () => {
    setCfg({ timeoutMs: 400 });
    script({ ...V('ĐỒNG Ý'), __delayMs: 5000 });
    const r = await plan('p1');
    expect(r.status).toBe('unavailable');
    expect(r.note).toMatch(/not an approval and not a block/);
    expect(task().plan.verdict ?? null).not.toBe('ĐỒNG Ý');
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).missing).toEqual([]);
    expect((await edit()).code).toBe(0);
  }, 20000);

  it('Owner STOP cancels the running review, a late verdict is ignored, and the Stop gate does not restart the task', async () => {
    script({ ...V('PHẢN BIỆN', [F()]), __delayMs: 1500 });
    const p = plan('p1');
    await new Promise((r) => setTimeout(r, 400));
    routeState({ ownerControl: { kind: 'stop', sessionId: SID } });
    const r = await p;
    expect(['cancelled', 'rejected']).toContain(r.status);
    expect(task().review.plan.findings).toHaveLength(0);
    expect(task().plan.verdict ?? null).toBeNull();
    const g = ledgerMod.evaluateCompletion({ state: codeState({ ownerControl: { kind: 'stop', sessionId: SID } }), payload: { session_id: SID }, ledger: {}, cwd: tmp });
    expect(g).toMatchObject({ continue: false, outcome: 'owner-stopped' });
  }, 20000);

  it('BAGuide regression: plan v4, 3 rounds used, 17 open points mostly raised on v1, legacy BLOCKED_WITH_EVIDENCE — work proceeds, history kept, stale points re-checked', async () => {
    setCfg({ maxRounds: 3 });
    script(V('PHẢN BIỆN', Array.from({ length: 17 }, (_, i) => F({ issue: `point ${i} on v1 — section ${i} missing`, root_cause: `cause ${i} distinct ${'abcdefghijklmnopq'[i]}` }))));
    await plan('BAGuide Connect plan v1');
    // Reproduce the stuck on-disk state of an older UKit: three rounds spent, legacy pending outcome, v1-era evidence.
    const file = sol.solStateFile(tmp, SID);
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ph = s.tasks.T1.review.plan;
    ph.rounds = 3; ph.outcome = 'BLOCKED_WITH_EVIDENCE';
    ph.findings.forEach((f, i) => { if (i < 12) delete f.raisedOn; else f.raisedOn = 'plan v1'; });
    s.tasks.T1.plan.verdict = 'PHẢN BIỆN';
    fs.writeFileSync(file, JSON.stringify(s));
    const historyBefore = ph.findings.map((f) => f.id);

    // Resume: nothing waits on Sol any more.
    expect((await edit()).code).toBe(0);
    const o = sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' });
    expect(o.missing).toEqual([]);
    expect(o.advisory).toHaveLength(17);
    expect(solMissing(stopGate({ sourceSucceeded: true, writeSucceeded: true, verificationSucceeded: true, verificationAttempted: true }))).toEqual([]);
    expect(task().review.plan.findings.map((f) => f.id)).toEqual(historyBefore);

    // Opus asks one concrete question on the current v4 plan: Sol must re-check stale points on the current text.
    const keep = historyBefore[14];
    script(V('PHẢN BIỆN', [F({ ref: keep, status: 'open', issue: 'point 14 still missing in v4', evidence: 'plan v4 §14' }),
      ...historyBefore.filter((x) => x !== keep).map((x) => F({ ref: x, status: 'closed' }))]));
    const before = calls();
    const r = await plan('BAGuide Connect plan v4', { question: 'Which of the open points still apply to plan v4?' });
    expect(calls()).toBe(before + 1);
    const sent = prompt(before + 1);
    expect(sent).toMatch(/RE-CHECK it on the current text/);
    expect(sent).toContain('Which of the open points still apply to plan v4?');
    expect(r.status).toBe('done');
    const kept = task().review.plan.findings.find((f) => f.id === keep);
    expect(kept.raisedOn).not.toBe('plan v1');
    expect(kept.raisedOn).toMatch(/^plan v\d+$/);
    expect(kept.history.some((h) => /re-checked on plan v\d+ \(raised on plan v1\)/.test(h.note || ''))).toBe(true);
    expect(task().review.plan.findings).toHaveLength(17);
    expect((await edit()).code).toBe(0);
  }, 20000);
});
