// V5-06: router records the playbook on the mission; the next prompt checks the previous reply (advisory evidence).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { playbookStep, replyCheckStep, sessionEndPlaybookStep, sessionRestoreStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlaybookBody } from '../../src/index/playbookRegistry.js';

afterEach(cleanRoots);
const PB = path.resolve('template_user/playbooks/bug-fix.md');
const transcript = (c, text) => {
  const f = path.join(c.projectRoot, 't.jsonl');
  fs.writeFileSync(f, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`);
  return f;
};
const evidenceOf = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'evidence.add' && e.data.kind === 'playbook-reply').map((e) => e.data);
const payload = (c, extra = {}) => ({ hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, ...extra });

describe('playbookStep', () => {
  it('the compaction restore names the active playbook, and drops it once a prompt routes to none', async () => {
    const c = await setup();
    const restore = () => sessionRestoreStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SessionStart', source: 'compact', session_id: c.sessionKey } });
    expect(await restore()).not.toMatch(/ACTIVE PLAYBOOK/);
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const text = await restore();
    expect(text).toMatch(/ACTIVE PLAYBOOK bug-fix: keep its numbered steps as todos .*Reply contract/);
    expect(text).toContain(PB);
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: null });
    expect(await restore()).not.toMatch(/ACTIVE PLAYBOOK/);
  });
  it('records the injected playbook id as a mission event', async () => {
    const c = await setup();
    expect(await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB })).toBe('');
    expect(readEvents(c.projectRoot, c.missionId).some((e) => e.kind === 'playbook.injected' && e.data.playbookId === 'bug-fix')).toBe(true);
  });
  it('notes missing Reply sections on the next prompt and stores evidence', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const note = await playbookStep({ projectRoot: c.projectRoot, payload: payload(c, { transcript_path: transcript(c, 'Done, all good.') }), playbookId: null });
    expect(note).toMatch(/^\[playbook\] bug-fix Reply contract: last reply lacked/);
    const ev = evidenceOf(c)[0];
    expect(ev).toMatchObject({ ref: 'bug-fix', ok: false });
    expect(ev.summary).toMatch(/root cause/);
  });
  it('records ok evidence and no note when the reply covers the contract', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const t = transcript(c, 'Broken: crash. Root cause: cache. Fix: clear. Verified: the repro now passes.');
    expect(await playbookStep({ projectRoot: c.projectRoot, payload: payload(c, { transcript_path: t }) })).toBe('');
    expect(evidenceOf(c)[0].ok).toBe(true);
  });
  it('checks once only and never throws on a missing transcript', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const p = payload(c, { transcript_path: transcript(c, 'nothing') });
    expect(await playbookStep({ projectRoot: c.projectRoot, payload: p, playbookId: 'bug-fix', playbookFile: PB })).not.toBe('');
    expect(await playbookStep({ projectRoot: c.projectRoot, payload: payload(c, { transcript_path: '/nope' }) })).toBe('');
  });
  it('a continuation turn (id without file) keeps the recorded playbook', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: null });
    const note = await playbookStep({ projectRoot: c.projectRoot, payload: payload(c, { transcript_path: transcript(c, 'x') }) });
    expect(note).toMatch(/bug-fix/);
  });
  it('mission-capture surfaces the note when the router did not', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: payload(c, { prompt: 'Now also add a CSV export to the reports page.', transcript_path: transcript(c, 'ok') }) });
    expect(r.stdout).toContain('[playbook] bug-fix Reply contract');
  });
});

describe('V5-06: the session\'s last reply is checked at session end', () => {
  it('SessionEnd through mission-capture records evidence once; the next prompt does not re-check', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { hook_event_name: 'SessionEnd', session_id: c.sessionKey, transcript_path: transcript(c, 'Done.') } });
    expect(r.stdout).toBe('');
    expect(evidenceOf(c)).toHaveLength(1);
    expect(evidenceOf(c)[0]).toMatchObject({ ref: 'bug-fix', ok: false });
    expect(await playbookStep({ projectRoot: c.projectRoot, payload: payload(c, { transcript_path: transcript(c, 'Done.') }) })).toBe('');
    expect(evidenceOf(c)).toHaveLength(1);
  });
  it('omp session_stop payload (Stop, omp transcript shape) is checked too', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const f = path.join(c.projectRoot, 'omp.jsonl');
    fs.writeFileSync(f, `${JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'Broken: crash. Root cause: cache. Fix: clear. Verified: repro passes.' }] } })}\n`);
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { hook_event_name: 'Stop', ukit_harness: 'omp', session_id: c.sessionKey, transcript_path: f } });
    expect(evidenceOf(c)[0]).toMatchObject({ ref: 'bug-fix', ok: true });
  });
  it('an omp subagent stop does not consume the parent\'s pending check', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: payload(c), playbookId: 'bug-fix', playbookFile: PB });
    const child = await sessionEndPlaybookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'Stop', ukit_harness: 'omp', ukit_subagent_session: true, session_id: 'child-xyz', transcript_path: transcript(c, 'child output') } });
    expect(child).toEqual({ checked: false });
    expect(evidenceOf(c)).toHaveLength(0);
    await sessionEndPlaybookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'Stop', session_id: c.sessionKey, transcript_path: transcript(c, 'Done.') } });
    expect(evidenceOf(c)).toHaveLength(1);
  });
  it('session end with no mission creates none and never throws', async () => {
    const c = await setup();
    expect(await sessionEndPlaybookStep({ projectRoot: c.projectRoot, payload: { session_id: 'other-session' } })).toMatchObject({ checked: expect.any(Boolean) });
    expect(await sessionEndPlaybookStep({ projectRoot: '/nonexistent/root', payload: {} })).toEqual({ checked: false });
  });
  it('replyCheckStep (Codex CLI path) checks an explicit playbook and records evidence', async () => {
    const c = await setup();
    const bad = await replyCheckStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey }, replyText: 'Done.', playbookId: 'bug-fix', playbookFile: PB });
    expect(bad).toMatchObject({ playbook: 'bug-fix', checked: true, ok: false });
    expect(bad.missing.join(' ')).toMatch(/root cause/);
    const good = await replyCheckStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey }, replyText: 'Broken: crash. Root cause: cache. Fix: clear. Verified: repro passes.', playbookId: 'bug-fix', playbookFile: PB });
    expect(good.ok).toBe(true);
    expect(evidenceOf(c).map((e) => e.ok)).toEqual([false, true]);
  });
  it('replyCheckStep with no active or named playbook reports none', async () => {
    const c = await setup();
    expect(await replyCheckStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey }, replyText: 'x' })).toEqual({ playbook: null });
  });
});

describe('readPlaybookBody truncation keeps the Reply contract', () => {
  it('appends the Reply paragraph when it falls past the cut', async () => {
    const body = await readPlaybookBody(path.resolve('template_user/playbooks/shipping.md'));
    expect(body).toContain('Reply: the PR URL');
    expect(body).toContain('BLOCKED with the named cause');
  });
});
