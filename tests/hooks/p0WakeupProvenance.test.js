import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { promptOriginFromBranch } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');
const SID = 'S1';
const OPERATIONAL = 'Deploy 1.2.20 to production via sync_server.sh, then run git push and npm publish for the release so that the new version reaches every consumer.';
const READONLY = 'Check whether new owner/host evidence resolves the existing create10/guidance Write permission boundary. Do not retry denied writes, invoke agents with isolation, change trust/permissions, or rerun acceptance without a supported authorized route. If unchanged, retain the blocked/unshipped state; do not turn this reminder into approval.';

const fire = (prompt, extra = {}) => ({ type: 'system', subtype: 'scheduled_task_fire', taskId: 'tsk1', cron: '*/20 * * * *', prompt, taskKind: 'loop', content: 'Claude resuming /loop wakeup', uuid: 'fire-1', sessionId: SID, ...extra });
const queue = (text) => [{ type: 'queue-operation', operation: 'enqueue', content: text, sessionId: SID }, { type: 'queue-operation', operation: 'dequeue', sessionId: SID }];
const meta = (text) => ({ type: 'user', isMeta: true, promptSource: 'system', turnOrigin: 'scheduled', scheduledTaskId: 'tsk1', scheduledFireId: 'fire-1', parentUuid: 'fire-1', message: { role: 'user', content: text }, sessionId: SID });
const assistant = { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, sessionId: SID };

// Returns { before, after } route state bytes plus parsed state; unchanged bytes => no fresh contract minted.
function run(entries, prompt, stateExtra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-wakeup-'));
  try {
    const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const state = { sessionId: SID, taskInstanceId: 'task-main', source: 'skill-router', routingContext: { lastExplicitUserPromptText: 'Fix src/auth.js', mutationOrder: true }, routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } }, ...stateExtra };
    const before = JSON.stringify(state);
    fs.writeFileSync(statePath, before);
    const transcript = path.join(root, 'transcript.jsonl');
    fs.writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const r = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: SID, prompt, transcript_path: transcript }), encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const after = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return { before: JSON.parse(before), after, unchanged: fs.readFileSync(statePath, 'utf8') === before };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const carried = (r) => r.after.taskInstanceId === 'task-main';
const minted = (r) => r.after.taskInstanceId !== 'task-main';

describe('scheduled wakeup provenance from scheduled_task_fire', () => {
  it('a) race: fire + queue ops without meta entry carries the previous task', () => {
    const r = run([fire(OPERATIONAL), ...queue(OPERATIONAL)], OPERATIONAL);
    expect(carried(r)).toBe(true);
    expect(r.after.routeSummary?.executionContract?.taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('b) with meta user entry present', () => {
    const r = run([fire(OPERATIONAL), ...queue(OPERATIONAL), meta(OPERATIONAL)], OPERATIONAL);
    expect(carried(r)).toBe(true);
  });
  it('c) truncated /loop prompt', () => {
    const r = run([fire(OPERATIONAL.slice(0, 80) + '…'), ...queue(OPERATIONAL)], OPERATIONAL);
    expect(carried(r)).toBe(true);
  });
  it('d) read-only wakeup is a coordination turn (state untouched)', () => {
    const r = run([fire(READONLY), ...queue(READONLY)], READONLY);
    expect(r.unchanged).toBe(true);
  });
  it('e) human-typed identical prompt without fire stays an owner prompt', () => {
    const r = run([...queue(OPERATIONAL)], OPERATIONAL);
    expect(minted(r)).toBe(true);
  });
  it('f) foreign-session fire is not provenance', () => {
    const r = run([fire(OPERATIONAL, { sessionId: 'OTHER' }), ...queue(OPERATIONAL)], OPERATIONAL);
    expect(minted(r)).toBe(true);
  });
  it('g) stale fire before an assistant boundary is not provenance', () => {
    const r = run([fire(OPERATIONAL), ...queue(OPERATIONAL), assistant], OPERATIONAL);
    expect(minted(r)).toBe(true);
  });
  it('g2) a short truncated prefix (<40 chars) is not provenance', () => {
    const r = run([fire('Deploy 1.2.20 via…'), ...queue(OPERATIONAL)], OPERATIONAL);
    expect(minted(r)).toBe(true);
  });
  it('g3) an UNtruncated fire prompt plus an owner-appended order is an owner prompt', () => {
    const typed = `${OPERATIONAL} Also drop the staging database backup before the deploy.`;
    expect(minted(run([fire(OPERATIONAL), ...queue(typed)], typed))).toBe(true);
  });
  it('g4) a host-clipped fire (200 chars, no ellipsis) is still provenance', () => {
    const long = `${OPERATIONAL} After the deploy, verify the release notes list every fixed issue and the changelog entry links to the right tag for this version.`;
    expect(carried(run([fire(long.slice(0, 200)), ...queue(long)], long))).toBe(true);
  });
  // Real incident (2026-11-06): a /loop fire queued behind a busy turn was delivered 7 minutes later,
  // with 177KB of the busy turn's assistant/tool entries between the fire record and the prompt.
  const now = () => new Date().toISOString();
  const busyTurn = (n) => Array.from({ length: n }, (_, i) => ({ type: 'assistant', uuid: `a${i}`, message: { role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(2000) }] }, sessionId: SID }));
  it('i) delayed delivery: an UNCONSUMED fire behind a busy turn (>128KB) carries the previous task', () => {
    const r = run([fire(OPERATIONAL, { timestamp: now() }), ...queue(OPERATIONAL), ...busyTurn(100)], OPERATIONAL);
    expect(carried(r)).toBe(true);
    expect(r.after.routeSummary?.executionContract?.taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('i2) delayed read-only fire behind a busy turn is a coordination turn', () => {
    const r = run([fire(READONLY, { timestamp: now() }), ...queue(READONLY), ...busyTurn(100)], READONLY);
    expect(r.unchanged).toBe(true);
  });
  it('i3) a CONSUMED fire (meta entry carries its scheduledFireId) never re-attributes a later identical owner prompt', () => {
    const ownerTurn = { type: 'user', message: { role: 'user', content: 'Show me the release notes.' }, sessionId: SID };
    const r = run([fire(OPERATIONAL, { timestamp: now() }), ...queue(OPERATIONAL), meta(OPERATIONAL), ...busyTurn(3), ownerTurn, ...busyTurn(2)], OPERATIONAL);
    expect(minted(r)).toBe(true);
  });
  it('i4) an unconsumed fire older than the bound, foreign-session or without timestamp is not provenance', () => {
    const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    expect(minted(run([fire(OPERATIONAL, { timestamp: old }), ...busyTurn(3)], OPERATIONAL))).toBe(true);
    expect(minted(run([fire(OPERATIONAL, { timestamp: now(), sessionId: 'OTHER' }), ...busyTurn(3)], OPERATIONAL))).toBe(true);
    expect(minted(run([fire(OPERATIONAL), ...busyTurn(3)], OPERATIONAL))).toBe(true);
  });
  it('i5) an unconsumed fire for a DIFFERENT prompt does not exempt an owner prompt', () => {
    const owner = 'Fix the release script so that it pushes tags before creating the GitHub Release and publishes to npm.';
    expect(minted(run([fire(OPERATIONAL, { timestamp: now() }), ...busyTurn(3)], owner))).toBe(true);
  });
  it('h) a wakeup never lifts an owner STOP marker', () => {
    const stop = { ownerControl: { kind: 'stop', sessionId: SID } };
    const r = run([fire(OPERATIONAL), ...queue(OPERATIONAL)], OPERATIONAL, stop);
    expect(carried(r)).toBe(true);
    expect(r.after.ownerControl).toMatchObject({ kind: 'stop', sessionId: SID });
  });
});

describe('omp bridge prompt origin', () => {
  const ctx = (branch) => ({ sessionManager: { getBranch: () => branch } });
  it('system only for agent-attributed session-stop-continuation with matching text', () => {
    const b = [{ type: 'custom_message', customType: 'session-stop-continuation', attribution: 'agent', content: 'continue now' }];
    expect(promptOriginFromBranch('continue now', ctx(b))).toBe('system');
    expect(promptOriginFromBranch('something else', ctx(b))).toBe('user');
    expect(promptOriginFromBranch('continue now', ctx([{ ...b[0], attribution: 'user' }]))).toBe('user');
  });
  it('a user-typed message stays owner, even after a continuation entry', () => {
    const b = [{ type: 'custom_message', customType: 'session-stop-continuation', attribution: 'agent', content: 'continue now' },
      { type: 'message', message: { role: 'user', content: 'continue now' } }];
    expect(promptOriginFromBranch('continue now', ctx(b))).toBe('user');
    expect(promptOriginFromBranch('hi', ctx([]))).toBe('user');
  });
});
