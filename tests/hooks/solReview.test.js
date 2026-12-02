import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs');
const GATE = path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs');
const sol = await import(pathToFileURL(RT).href);
const gate = await import(pathToFileURL(GATE).href);

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const mode = process.env.FAKE_CODEX_MODE || 'ok-agree';
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log(mode === 'old-cli' ? 'usage: codex exec' : '--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { if (mode === 'hang') { setTimeout(() => process.exit(0), 60000); return; } if (mode === 'not-logged-in') { console.error('Not logged in'); process.exit(1); } console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify(a) + '\\n');
  if (val('--model') !== (process.env.FAKE_ALIAS || 'unic-sol') || val('--sandbox') !== 'read-only') { console.error('bad argv'); process.exit(9); }
  if (mode === 'gateway-error') { console.error('401 Bearer sk-secret123 key=abcd'); process.exit(1); }
  const schema = val('--output-schema');
  if (!schema) { console.log('OK'); process.exit(0); }
  const out = val('-o');
  if (mode === 'fail-quota') { console.error('quota exceeded'); process.exit(1); }
  if (mode === 'sleep') { setTimeout(() => { fs.writeFileSync(out, JSON.stringify({verdict:'ĐỒNG Ý',grounds:[],findings:[]})); process.exit(0); }, 30000); return; }
  if (mode === 'malformed') { fs.writeFileSync(out, '{bad'); process.exit(0); }
  const plan = fs.readFileSync(schema, 'utf8').includes('PHẢN BIỆN');
  const ok = mode !== 'ok-reject';
  const f = ok ? [] : [{ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'missing validation layer', issue: 'validation absent', evidence: 'e', new_evidence: '' }];
  fs.writeFileSync(out, JSON.stringify({ verdict: ok ? (plan ? 'ĐỒNG Ý' : 'ĐẠT') : (plan ? 'PHẢN BIỆN' : 'CẦN SỬA'), grounds: ['g'], findings: f }));
  process.exit(0);
}
process.exit(1);
`;

let tmp; let saved;
const SID = 'sess-A';
const OPUS = { type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5-20260101' } };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sol-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  fs.mkdirSync(path.join(tmp, 'codexhome'));
  fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CODEX_HOME = path.join(tmp, 'codexhome');
  process.env.FAKE_CODEX_MODE = 'ok-agree';
  delete process.env.UKIT_HARNESS;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const transcript = (entries = [OPUS], name = 't.jsonl') => {
  const p = path.join(tmp, name); fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n'); return p;
};
const routeState = (obj, sid = SID) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${sid}.json`), JSON.stringify({ sessionId: sid, engine: 'claude', ...obj }));
};
const solDir = () => path.join(tmp, '.ukit/storage/sol-review');
const expand = (over = {}, envx = {}) => gate.runHook({
  projectRoot: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1', ...envx },
  payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: 'do X', session_id: SID, transcript_path: transcript(), ...over },
});
const activate = async (taskId = 'T1') => {
  const r = await expand(); expect(r.code).toBe(0);
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: taskId });
  routeState({ taskInstanceId: taskId });
};
const review = (phase, extra = {}, sid = SID) => sol.runReview({ projectRoot: tmp, sessionId: sid, phase, planText: 'plan v1', ...extra });
const edit = (sid = SID, file = path.join(tmp, 'src/a.js')) => gate.runHook({
  projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: file }, session_id: sid },
});

describe('fixture: preflight failures block with no state written', () => {
  const expectBlocked = (r, re) => {
    expect(r.code).toBe(2);
    expect(JSON.parse(r.stdout).decision).toBe('block');
    expect(JSON.parse(r.stdout).reason).toMatch(re);
    expect(fs.existsSync(solDir())).toBe(false);
    expect(fs.existsSync(path.join(tmp, '.ukit/storage/cache/route-state'))).toBe(false);
  };
  it('codex CLI missing', async () => {
    fs.rmSync(path.join(tmp, 'bin/codex'));
    process.env.PATH = path.dirname(process.execPath);
    expectBlocked(await expand(), /Không tìm thấy Codex CLI/);
  });
  it('outdated CLI', async () => { process.env.FAKE_CODEX_MODE = 'old-cli'; expectBlocked(await expand(), /--output-schema/); });
  it('unauthenticated', async () => { process.env.FAKE_CODEX_MODE = 'not-logged-in'; expectBlocked(await expand(), /codex login/); });
  it('alias missing', async () => { fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), ''); expectBlocked(await expand(), /solReview\.reviewerModel/); });
  it('gateway error is redacted', async () => {
    process.env.FAKE_CODEX_MODE = 'gateway-error';
    const r = await expand(); expectBlocked(r, /thất bại/);
    expect(r.stdout).not.toMatch(/sk-secret123|abcd/);
  });
  it.each(['claude-sonnet-4', 'unic-opus', 'claude-haiku-5-5'])('never gates the owner-chosen main model (%s)', async (model) => {
    const r = await expand({ transcript_path: transcript([{ type: 'assistant', message: { model } }], 'w.jsonl') });
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/sol-review ACTIVE/);
    expect(r.stdout).toContain(model);
  });
  it('an unknown main model never blocks either', async () => {
    const r = await expand({ transcript_path: undefined });
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/sol-review ACTIVE/);
  });
  it('not claude code', async () => { expectBlocked(await expand({}, { UKIT_HARNESS: 'omp' }), /chỉ chạy trong Claude Code/); });
  it('empty args without live task or earlier request: asks for a plain message, never a retype', async () => {
    const r = await expand({ command_args: '' });
    expectBlocked(r, /chưa có mục tiêu/);
    expect(JSON.parse(r.stdout).reason).not.toMatch(/gõ lại|retype|\/ukit:sol-review </);
    expect(sol.readRetryIntent(tmp, SID)).toMatchObject({ needGoal: true });
  });
  it('empty args on the live bound task keeps its approved plan through the real gate (reattach)', async () => {
    await activate('T1');
    const f = sol.solStateFile(tmp, SID);
    const st = JSON.parse(fs.readFileSync(f, 'utf8')); st.tasks.T1.plan = { verdict: 'ĐỒNG Ý', hash: 'h' }; fs.writeFileSync(f, JSON.stringify(st));
    expect((await expand({ command_args: '' })).code).toBe(0);
    const after = sol.readSolState(tmp, SID);
    expect(after.activeTaskId).toBe('T1'); expect(after.tasks.pending).toBeUndefined();
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
  });
  it('empty args never reattach to an unstamped (pre-upgrade, possibly omp) route', async () => {
    const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, taskInstanceId: 'OMP-OLD' }));
    const r = await expand({ command_args: '' });
    expect(r.code).toBe(2); expect(JSON.parse(r.stdout).reason).toMatch(/chưa có mục tiêu/);
    expect(fs.existsSync(solDir())).toBe(false);
  });
  it('a hung CLI step is killed by its timer and blocks (never activates)', async () => {
    process.env.FAKE_CODEX_MODE = 'hang';
    const t0 = Date.now();
    const r = await sol.preflight({ projectRoot: tmp, payload: { session_id: SID, transcript_path: transcript() }, timeouts: { version: 5000, help: 5000, login: 400, probe: 5000 } });
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(r.ok).toBe(false); expect(r.code).toBe('gateway-error');
    expect(fs.existsSync(solDir())).toBe(false);
  });
  it('preflight budgets fit inside the gate 30s chain-step deadline', () => {
    const sum = Object.values(sol.PREFLIGHT_TIMEOUTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeLessThan(29000);
  });
  it('session-recorded model is the fallback', async () => {
    sol.recordSessionModel(tmp, SID, 'claude-opus-5.5');
    const r = await expand({ transcript_path: undefined }); expect(r.code).toBe(0);
  });
});

describe('fixture: prompt matching', () => {
  it('is anchored', () => {
    expect(sol.isSolReviewPrompt('/ukit:sol-review fix it')).toBe(true);
    expect(sol.isSolReviewPrompt('  /sol-review')).toBe(true);
    expect(sol.isSolReviewPrompt('please run /ukit:sol-review')).toBe(false);
    expect(sol.isSolReviewPrompt('"/ukit:sol-review x"')).toBe(false);
    expect(sol.isSolReviewPrompt('/ukit:sol-reviewer')).toBe(false);
  });
});

describe('fixture: activation and review flow', () => {
  it('success activates under pending and binds to task', async () => {
    const r = await expand(); expect(r.code).toBe(0);
    expect(r.stdout).toContain('unic-sol'); expect(r.stdout).not.toContain('hookSpecificOutput');
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe('pending');
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    expect(sol.activeFor(tmp, SID, 'T1')).toBeTruthy();
    expect(sol.readSolState(tmp, SID).tasks.pending).toBeUndefined();
  });

  it('plan rejected: not approved but edit still allowed (advisor-only); agreed: approved', async () => {
    await activate();
    process.env.FAKE_CODEX_MODE = 'ok-reject';
    const r = await review('plan'); expect(r.verdict).toBe('PHẢN BIỆN');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    const d = await edit(); expect(d.code).toBe(0); expect(d.stdout).not.toContain('permissionDecision');
    process.env.FAKE_CODEX_MODE = 'ok-agree';
    const ids = sol.readSolState(tmp, SID).tasks.T1.review.plan.findings.map((f) => f.id);
    await review('plan', { planText: 'plan v2', counter: ids.map((id) => ({ id, decision: 'ACCEPTED', evidence: '', action: 'revised' })) });
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
    expect((await edit()).code).toBe(0);
    expect((await edit(SID, path.join(tmp, 'README.md'))).code).toBe(0);
    expect(sol.readSolState(tmp, SID).tasks.T1.plan.version).toBe(2);
  }, 30000);

  it('a changed plan clears the prior approval', async () => {
    await activate();
    await review('plan');
    process.env.FAKE_CODEX_MODE = 'sleep';
    sol.readSolState(tmp, SID);
    const p = review('plan', { planText: 'plan changed' });
    await new Promise((r) => setTimeout(r, 700));
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
    sol.cancelSession(tmp, SID, 'test');
    await p;
  }, 30000);

  it('malformed output is rejected, never approval', async () => {
    await activate(); process.env.FAKE_CODEX_MODE = 'malformed';
    const r = await review('plan');
    expect(r).toMatchObject({ status: 'rejected', reason: 'malformed' });
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(false);
  });

  it('final no longer requires an approved plan (advisor-only)', async () => {
    await activate();
    expect((await review('final')).status).toBe('done');
  });

  it('final CẦN SỬA keeps obligation; ĐẠT satisfies it; diff change reopens it', async () => {
    await activate(); await review('plan');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2;\n');
    process.env.FAKE_CODEX_MODE = 'ok-reject';
    let fp = await sol.currentFingerprint(tmp);
    expect((await review('final', { fingerprint: fp })).verdict).toBe('CẦN SỬA');
    const ob1 = sol.solObligations(tmp, SID, 'T1', { fingerprint: fp });
    expect(ob1.missing).toEqual([]); expect(ob1.wouldMiss).toContain('sol-review-final-approval');
    process.env.FAKE_CODEX_MODE = 'ok-agree';
    const ids = sol.readSolState(tmp, SID).tasks.T1.review.final.findings.map((f) => f.id);
    // an ACCEPTED finding is only closed by an approving verdict after a material change (a real fix), not on an identical diff
    expect((await review('final', { fingerprint: fp, counter: ids.map((id) => ({ id, decision: 'ACCEPTED', evidence: '', action: 'fixed' })) })).verdict).toBe('CẦN SỬA');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 3;\n');
    fp = await sol.currentFingerprint(tmp);
    expect((await review('final', { fingerprint: fp, counter: ids.map((id) => ({ id, decision: 'ACCEPTED', evidence: '', action: 'fixed' })) })).verdict).toBe('ĐẠT');
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: fp })).toMatchObject({ active: true, missing: [] });
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'fp-2' }).wouldMiss).toContain('sol-review-final-approval');
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: null }).wouldMiss).toContain('sol-review-final-approval');
  }, 30000);

  it('final is rejected as stale when the working tree changes while it runs', async () => {
    await activate(); await review('plan');
    process.env.FAKE_CODEX_MODE = 'sleep';
    const p = review('final');
    await new Promise((r) => setTimeout(r, 800));
    sol.cancelSession(tmp, SID, 'x'); // kills child; result must not be approval
    const r = await p;
    expect(['cancelled', 'rejected', 'failed']).toContain(r.status);
    expect(sol.solObligations(tmp, SID, 'T1', { fingerprint: 'x' }).active).toBe(false);
  }, 30000);

  it('quota error mid-task is unavailable (degraded pass), never approval', async () => {
    await activate(); process.env.FAKE_CODEX_MODE = 'fail-quota';
    const r = await review('plan');
    expect(r.status).toBe('unavailable');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true); expect(sol.readSolState(tmp, SID).tasks.T1.plan.verdict).not.toBe('ĐỒNG Ý');
  });

  it('owner STOP cancels a sleeping job; other session untouched', async () => {
    await activate();
    sol.writeActivation(tmp, { sessionId: 'sess-B', goal: 'b', details: {} });
    sol.bindActivation(tmp, { sessionId: 'sess-B', taskInstanceId: 'TB' });
    const bBefore = fs.readFileSync(sol.solStateFile(tmp, 'sess-B'), 'utf8');
    process.env.FAKE_CODEX_MODE = 'sleep';
    const p = review('plan');
    await new Promise((r) => setTimeout(r, 500));
    routeState({ taskInstanceId: 'T1', ownerControl: { kind: 'stop', sessionId: SID } });
    const r = await p;
    expect(r.status).toBe('cancelled');
    const t = sol.readSolState(tmp, SID).tasks.T1;
    expect(t.jobs[0].status).toBe('cancelled');
    expect(t.plan.verdict).toBeNull();
    expect(fs.readFileSync(sol.solStateFile(tmp, 'sess-B'), 'utf8')).toBe(bBefore);
  }, 30000);

  it('sessions are independent and state survives a new process', async () => {
    await activate();
    sol.writeActivation(tmp, { sessionId: 'sess-B', goal: 'b', details: {} });
    sol.bindActivation(tmp, { sessionId: 'sess-B', taskInstanceId: 'TB' });
    await review('plan');
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
    expect(sol.planApprovedFor(tmp, 'sess-B', 'TB')).toBe(false);
    const out = execFileSync('node', [RT, 'status', '--session', SID, '--root', tmp], { encoding: 'utf8', env: { ...process.env, CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '' } });
    expect(JSON.parse(out).tasks.T1.plan.verdict).toBe('ĐỒNG Ý');
  }, 30000);

  it('argv is read-only, schema-bound and never overrides provider settings', async () => {
    await activate();
    process.env.FAKE_CODEX_LOG = path.join(tmp, 'argv.log');
    await review('plan');
    const argv = JSON.parse(fs.readFileSync(process.env.FAKE_CODEX_LOG, 'utf8').trim().split('\n').pop());
    expect(argv).toEqual(expect.arrayContaining(['--sandbox', 'read-only', '--output-schema', '--ephemeral', 'mcp_servers={}', 'approval_policy="never"']));
    expect(argv).not.toContain('-p');
    expect(argv).not.toContain('--ignore-user-config');
  });

  it('sensitive files are skipped from the final bundle input (no secrets in state)', async () => {
    await activate(); await review('plan');
    fs.writeFileSync(path.join(tmp, '.env'), 'SECRET=1\n');
    fs.writeFileSync(path.join(tmp, 'src/new.js'), 'export {}\n');
    expect((await review('final')).status).toBe('done');
    expect(fs.readFileSync(sol.solStateFile(tmp, SID), 'utf8')).not.toContain('SECRET=1');
  }, 30000);
  it('tracked sensitive files are withheld from the diff', () => {
    const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
    fs.writeFileSync(path.join(tmp, '.env'), 'A=1\n'); g('add', '.env'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'env');
    fs.appendFileSync(path.join(tmp, '.env'), 'TOPSECRETVALUE=2\n');
    fs.appendFileSync(path.join(tmp, 'src/a.js'), 'export const b = 2;\n');
    const dir = sol._buildBundleForTest({ projectRoot: tmp, phase: 'final', approvedPlan: 'p' });
    const text = fs.readFileSync(path.join(dir, 'bundle.md'), 'utf8');
    fs.rmSync(dir, { recursive: true, force: true });
    expect(text).not.toContain('TOPSECRETVALUE');
    expect(text).toContain('export const b = 2');
    expect(text).toMatch(/SKIPPED[\s\S]*\.env/);
  });
});

describe('fixture: codex-rescue and SessionStart', () => {
  const rescue = (tp) => gate.runHook({
    projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
    payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'codex:codex-rescue' }, session_id: SID, transcript_path: tp },
  });
  it('denied by default, allowed after /codex:rescue, other agents untouched', async () => {
    const plain = transcript([{ type: 'user', message: { content: 'fix the bug' } }]);
    const r = await rescue(plain); expect(r.code).toBe(2); expect(r.stdout).toContain('/codex:rescue');
    const native = transcript([{ type: 'user', message: { content: '<command-name>/codex:rescue</command-name>' } }], 'n.jsonl');
    expect((await rescue(native)).code).toBe(0);
    const other = await gate.runHook({ projectRoot: tmp, env: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'Explore' }, session_id: SID } });
    expect(other.code).toBe(0);
  });
  it('SessionStart records the model', async () => {
    await gate.runHook({ projectRoot: tmp, env: {}, payload: { hook_event_name: 'SessionStart', session_id: SID, model: 'claude-opus-5-5' } });
    expect(JSON.parse(fs.readFileSync(path.join(solDir(), 'models', `${SID}.json`), 'utf8')).model).toBe('claude-opus-5-5');
  });
});
