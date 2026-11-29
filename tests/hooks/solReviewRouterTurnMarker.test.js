// skill-router consumes the sol-review gate's one-shot turn marker (plain-words activation / automatic retry):
// activate = route the goal and bind the pending activation; continue = keep the live task, route nothing new.
// The router runs as the real hook subprocess; own mkdtemp per test, removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
let tmp; let SID; let seq = 0;

beforeEach(() => {
  SID = `sol-turn-${process.pid}-${++seq}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solturn-')));
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(tmp, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/index'), path.join(tmp, '.claude/ukit/index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = () => ({ ...process.env, UKIT_HARNESS: '', CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_DEADLINE_MS: '20000', HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h') });
const runRouter = (prompt) => execFileSync(HOOK, [], { cwd: tmp, env: env(), input: JSON.stringify({ session_id: SID, hook_event_name: 'UserPromptSubmit', prompt }), encoding: 'utf8' });
const sidecar = () => { const f = path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };

describe('router consumes the sol-review turn marker', () => {
  it('activate: the plain-words request binds the pending activation to the route this turn commits', () => {
    const prompt = 'nhờ Sol phản biện fix the crash in src/a.js';
    sol.writeActivation(tmp, { sessionId: SID, goal: 'fix the crash in src/a.js', details: {} });
    sol.writeTurnMarker(tmp, { sessionId: SID, kind: 'activate', goal: 'fix the crash in src/a.js', prompt });
    runRouter(prompt);
    const id = sidecar()?.taskInstanceId;
    expect(id).toBeTruthy();
    const st = sol.readSolState(tmp, SID);
    expect(st.tasks.pending).toBeUndefined();
    expect(st.activeTaskId).toBe(id);
    expect(sol.takeTurnMarker(tmp, { sessionId: SID, prompt })).toBeNull(); // one-shot
  }, 60000);

  it('continue: "cho Sol review" on the live task leaves the route untouched', () => {
    runRouter('please fix the crash bug in src/a.js');
    const before = sidecar();
    expect(before?.taskInstanceId).toBeTruthy();
    sol.writeTurnMarker(tmp, { sessionId: SID, kind: 'continue', prompt: 'cho Sol review' });
    runRouter('cho Sol review');
    expect(sidecar().taskInstanceId).toBe(before.taskInstanceId);
  }, 60000);
});
