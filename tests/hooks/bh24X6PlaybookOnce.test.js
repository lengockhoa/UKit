// @test-size medium
// bh24 x6-text C1: the playbook text is given in full once per context epoch of a session; later prompts get one line
// naming it and its file. Full again after compaction, /clear or a new session, when the file changed, or when the
// state cannot be read. Resume keeps the epoch. Cases: 7
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { BUG, body, pb, useInstalledProject, write } from '../index/w97PlaybookCallersHarness.js';

const p = useInstalledProject();
const SHORT = /Playbook: bug-fix — its full text is already in this context: apply it again from step 1/;
// Each owner prompt differs: the same words twice in a row are one prompt seen twice by the host (route reuse).
let k = 0;
const ask = (sid) => p.hook(`${BUG} in screen ${(k += 1)}`, sid);
const givenFile = (sid) => path.join(p.root, '.ukit/storage/cache/given', `${sid}.json`);
const sessionEvent = (sid, event, source) => spawnSync(process.execPath, [path.join(p.root, '.claude/ukit/runtime/reinject-context.mjs')], {
  cwd: p.root, encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, HOME: p.home, USERPROFILE: p.home, CLAUDE_PROJECT_DIR: p.root },
  input: JSON.stringify({ hook_event_name: event, session_id: sid, cwd: p.root, ...(source ? { source } : {}) }),
});

describe('C1 playbook text once per context epoch', () => {
  it('the second prompt of a session gets one line naming the playbook and its file, not the text', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    const first = await ask('once-a');
    expect(body(first.stdout)).toBe('1. USER-STEP');
    const second = await ask('once-a');
    expect(body(second.stdout)).toBe(null);
    expect(second.stdout).toMatch(SHORT);
    expect(second.stdout).toContain(`Read ${p.userFile()}`);
    expect(second.stdout.length).toBeLessThan(first.stdout.length);
  });

  it('another session gets the full text', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    await ask('once-b');
    expect(body((await ask('once-c')).stdout)).toBe('1. USER-STEP');
  });

  it('a changed playbook file is given in full again', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    await ask('once-d');
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP\n2. NEW-STEP'));
    expect(body((await ask('once-d')).stdout)).toBe('1. USER-STEP\n2. NEW-STEP');
  });

  it('compaction and clear start a new epoch: the full text comes back', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    for (const [event, source] of [['PreCompact', null], ['SessionStart', 'compact'], ['SessionStart', 'clear']]) {
      const sid = `once-e-${event}-${source}`;
      await ask(sid);
      expect(body((await ask(sid)).stdout), `${event} ${source}`).toBe(null);
      expect(sessionEvent(sid, event, source).status).toBe(0);
      expect(body((await ask(sid)).stdout), `${event} ${source}`).toBe('1. USER-STEP');
    }
  }, 120_000);

  it('resume keeps the epoch: the transcript still holds the text', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    await ask('once-f');
    expect(sessionEvent('once-f', 'SessionStart', 'resume').status).toBe(0);
    expect((await ask('once-f')).stdout).toMatch(SHORT);
  }, 60_000);

  it('unreadable state gives the full text', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    await ask('once-g');
    fs.writeFileSync(givenFile('once-g'), '{not json');
    expect(body((await ask('once-g')).stdout)).toBe('1. USER-STEP');
  });

  it('a prompt without a session id always gets the full text', async () => {
    write(p.home, '.ukit/playbooks/bug-fix.md', pb('bug-fix', '1. USER-STEP'));
    const { routeInProcess } = await import('../helpers/routerInProcess.js');
    for (let i = 0; i < 2; i += 1) {
      const r = await routeInProcess({ hook_event_name: 'UserPromptSubmit', cwd: p.root, prompt: `${BUG} in screen ${(k += 1)}` }, { root: p.root, home: p.home });
      expect(body(r.stdout)).toBe('1. USER-STEP');
    }
  });
});
