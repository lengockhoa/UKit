import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { uiuxStopReminder } from '../../template_project/.claude/ukit/uiux/stop-reminder.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });
function repo({ skill = true, git = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uiux-sr-'))); roots.push(root);
  const put = (f, c = 'x') => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); };
  put('README.txt');
  if (skill) put('.claude/skills/uiux/SKILL.md');
  if (git) { const g = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' }); g('init'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'add', 'README.txt'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-m', 'i'); }
  return { root, put };
}
const payload = { session_id: 's1' };

describe('uiux stop reminder', () => {
  it('fires once when a UI file changed and no evidence exists', async () => {
    const { root, put } = repo(); put('index.html'); put('styles/app.css'); put('js/assistant.js');
    const a = await uiuxStopReminder({ projectRoot: root, payload });
    expect(a).toMatch(/UI files changed \(.*index\.html.*\) but `uiux\.mjs verify` has not run/);
    expect(a).not.toContain('assistant.js'); // js alone is not a UI signal
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
  });
  it('fires again for a new task instance (marker keyed by taskInstanceId)', async () => {
    const { root, put } = repo(); put('index.html');
    const route = (id) => put('.ukit/storage/cache/route-state/s1.json', JSON.stringify({ sessionId: 's1', taskInstanceId: id, ts: 1 }));
    route('task-a'); expect(await uiuxStopReminder({ projectRoot: root, payload })).not.toBe('');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
    route('task-b'); expect(await uiuxStopReminder({ projectRoot: root, payload })).not.toBe('');
  });
  it('route state without ts: UI files dirty before the task started do not count', async () => {
    const { root, put } = repo(); put('index.html');
    const old = new Date(Date.now() - 60000); fs.utimesSync(path.join(root, 'index.html'), old, old);
    put('.ukit/storage/cache/route-state/s1.json', JSON.stringify({ sessionId: 's1', taskInstanceId: 'task-nots' }));
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
    put('styles/app.css'); // changed during the task
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toMatch(/app\.css/);
  });
  it('silent when verify evidence is newer than the UI change', async () => {
    const { root, put } = repo(); put('index.html');
    const old = new Date(Date.now() - 60000); fs.utimesSync(path.join(root, 'index.html'), old, old);
    put('.ukit/storage/uiux/evidence/run1/evidence.json', '{}');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
  });
  it('fires when evidence is older than the UI change', async () => {
    const { root, put } = repo(); put('.ukit/storage/uiux/evidence/run1/evidence.json', '{}');
    const old = new Date(Date.now() - 60000); fs.utimesSync(path.join(root, '.ukit/storage/uiux/evidence/run1/evidence.json'), old, old);
    put('index.html');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).not.toBe('');
  });
  it('silent for backend-only changes', async () => {
    const { root, put } = repo(); put('server.js'); put('src/api/users.js'); put('docs/memory/x.md');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
  });
  it('silent when the uiux skill is not installed', async () => {
    const { root, put } = repo({ skill: false }); put('index.html');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
  });
  it('fail-open in a non-git dir', async () => {
    const { root, put } = repo({ git: false }); put('index.html');
    expect(await uiuxStopReminder({ projectRoot: root, payload })).toBe('');
  });
  it('fail-open without a session id or project root', async () => {
    const { root, put } = repo(); put('index.html');
    expect(await uiuxStopReminder({ projectRoot: root, payload: {} })).toBe('');
    expect(await uiuxStopReminder({})).toBe('');
  });
});
