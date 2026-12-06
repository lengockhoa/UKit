// V5-06: router records the playbook on the mission; the next prompt checks the previous reply (advisory evidence).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { playbookStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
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

describe('readPlaybookBody truncation keeps the Reply contract', () => {
  it('appends the Reply paragraph when it falls past the cut', async () => {
    const body = await readPlaybookBody(path.resolve('template_user/playbooks/shipping.md'));
    expect(body).toContain('Reply: the PR URL');
    expect(body).toContain('BLOCKED with the named cause');
  });
});
