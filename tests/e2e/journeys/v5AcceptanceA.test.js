// V5 acceptance A (5.2.2): V5-03/14 decision apply vs advisory + offline fallback, V5-04 subagent cap, V5-05 lane/effort,
// V5-06 playbook injection + reply-check. Real bin/ukit + INSTALLED hooks in a clone of one golden install.
// V5-11 (update + npm delivery) is not repeated here: it is covered by the consumer-install migration check
// (scripts/release/migration-check.mjs) and the post-publish proof.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, runInstalledHook, hookCommand, denied, TIMEOUT } from './_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'v5a-session';
const hook = (s, event, matcher, payload) => runInstalledHook(s, event, matcher, { session_id: SID, ...payload });
const agent = (s, id, input = {}) => hook(s, 'PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general-purpose', run_in_background: true, ...input } });
const events = (s) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/events.*\.jsonl$/.test(e.name)) out.push(...fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))); } };
  const root = path.join(s.project, '.ukit/storage/mission');
  if (fs.existsSync(root)) walk(root);
  return out;
};
const ofKind = (s, k) => events(s).filter((e) => e.kind === k);

// --- V5-03/14: decision accept through the installed UserPromptSubmit hook, gateway replaced by a stub CLI / unreachable.
const PROMPT = 'Fix this writeFileAtomic EACCES bug';
const answer = (extra = {}) => ({ status: 'accepted', contractVersion: 'decision-contract-1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'review', confidence: 0.95, validationStatus: 'valid', ...extra }] });
function routeWith(s, cliBody, env = {}) {
  const cfgFile = path.join(s.project, '.ukit/storage/config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  fs.writeFileSync(cfgFile, JSON.stringify({ ...cfg, decisionPlane: { stage: 'canary', accept: { enabled: true, hookInline: true } } }));
  const cli = path.join(s.base, 'decision-cli.mjs');
  fs.writeFileSync(cli, cliBody);
  const r = spawnSync('sh', ['-c', hookCommand(s, 'UserPromptSubmit', null)], {
    cwd: s.project,
    env: { ...s.env, CLAUDE_PROJECT_DIR: s.project, UKIT_DECISION_CLI_PATH: cli, UKIT_DECISION_BASE_URL: 'http://127.0.0.1:9', ...env },
    input: JSON.stringify({ session_id: SID, cwd: s.project, hook_event_name: 'UserPromptSubmit', prompt: PROMPT }), encoding: 'utf8', timeout: TIMEOUT,
  });
  expect(r.status).toBe(0);
  const state = JSON.parse(fs.readFileSync(path.join(s.project, '.claude/ukit/skill-router-state.json'), 'utf8'));
  return { summary: state.routeSummary, tsv: fs.existsSync(path.join(s.project, '.ukit/storage/decisions.tsv')) ? fs.readFileSync(path.join(s.project, '.ukit/storage/decisions.tsv'), 'utf8') : '' };
}
const stub = (payload) => `process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(JSON.stringify(payload))}));`;

describe('V5-03/V5-14 Auto Decision (installed hook)', () => {
  it('a confident answer on the apply key changes intent.kind the same turn and writes a decisions.tsv row', () => {
    const s = cloneSandbox(golden);
    const { summary, tsv } = routeWith(s, stub(answer()));
    expect(summary.intent.kind).toBe('review');
    expect(summary.decisionPlane.accept).toMatchObject({ applied: true, appliedValue: 'review', observedModel: 'gpt-6-luna' });
    expect(tsv).toMatch(/route-applied[\s\S]*accept-applied/);
  }, TIMEOUT * 2);

  it('equivalent top options are advisory: nothing applied, owner picks', () => {
    const s = cloneSandbox(golden);
    const { summary } = routeWith(s, stub(answer({ probabilities: { review: 0.5, investigation: 0.48, mutation: 0.02 } })));
    expect(summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(summary.intent.kind).not.toBe('review');
  }, TIMEOUT * 2);

  it('offline: gateway unreachable (stub CLI fails, no network) keeps the deterministic route deterministically', () => {
    const s = cloneSandbox(golden);
    const a = routeWith(s, 'process.exit(3);');
    expect(a.summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
    const kind = a.summary.intent.kind;
    const b = routeWith(cloneSandbox(golden), 'process.exit(3);');
    expect(b.summary.intent.kind).toBe(kind);
    expect(b.summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
  }, TIMEOUT * 3);
});

describe('V5-04 primary + 8 subagents (installed PreToolUse)', () => {
  it('the 9th concurrent dispatch is denied; ending one frees the slot', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: 'Build the export feature with parallel workers.' });
    for (let i = 0; i < 8; i++) expect(denied(agent(s, `t${i}`))).toBe(false);
    const ninth = agent(s, 't8');
    expect(denied(ninth)).toBe(true);
    expect(ninth.stdout + ninth.stderr).toMatch(/8 subagents already running/);
    hook(s, 'UserPromptSubmit', null, { prompt: '<task-notification><tool-use-id>t0</tool-use-id><status>completed</status></task-notification>' });
    expect(denied(agent(s, 't9'))).toBe(false);
  }, TIMEOUT * 8);
});

describe('V5-05 lane/effort per dispatch (installed PreToolUse)', () => {
  it('each dispatch record carries its own lane and effort', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: 'Coordinate two workers on the release.' });
    agent(s, 'a', { description: 'fix typo in README', prompt: 'fix typo in README' });
    agent(s, 'b', { description: 'review the release candidate', prompt: 'review the release candidate and verify release readiness' });
    const [a, b] = ofKind(s, 'dispatch').map((e) => e.data);
    expect(a.lane).toBeTruthy();
    expect(b).toMatchObject({ lane: 'review-release', effort: 'medium' });
    expect(a.lane).not.toBe(b.lane);
  }, TIMEOUT * 3);
});

describe('V5-06 playbooks drive work (installed hook + CLI)', () => {
  const BUG = 'The export crashes with TypeError when the report is empty, please fix this bug';
  it('a bug prompt injects the bug-fix playbook and records it on the mission', () => {
    const s = cloneSandbox(golden);
    const r = hook(s, 'UserPromptSubmit', null, { prompt: BUG });
    const ctx = r.json.hookSpecificOutput.additionalContext;
    expect(ctx).toContain('<ukit-playbook id="bug-fix">');
    expect(ctx).toMatch(/Reply: what was broken, root cause/);
    expect(ofKind(s, 'playbook.injected').some((e) => e.data?.playbookId === 'bug-fix')).toBe(true);
  }, TIMEOUT * 2);

  it('reply-check records evidence: a contract-free reply fails, a covered reply passes', () => {
    const s = cloneSandbox(golden);
    hook(s, 'UserPromptSubmit', null, { prompt: BUG });
    const bad = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', 'Done, all good.', '--session', SID]);
    expect(bad.status).toBe(1);
    expect(bad.out).toMatch(/reply lacks/);
    const good = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', 'Broken: crash. Root cause: cache. Fix: clear. Verified: the repro now passes.', '--session', SID]);
    expect(good.status).toBe(0);
    expect(good.out).toMatch(/Reply contract covered/);
  }, TIMEOUT * 3);
});
