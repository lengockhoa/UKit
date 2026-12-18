// Shared harness for the w97 playbook caller tests: a temp installed project (template .claude copied) and a temp HOME,
// plus the supported callers - router hook in-process, installed Codex route-task spawn, playbook show, mission CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { routeInProcess } from '../helpers/routerInProcess.js';
import { runPlaybook } from '../../src/cli/commands/playbook.js';
import { runMission } from '../../src/cli/commands/mission.js';

export const BUG = 'Fix the profile crash when the avatar is empty';
export const pb = (id, text, lanes = '[find-cause]') => `---\nid: ${id}\n${lanes ? `lanes: ${lanes}\n` : ''}---\n${text}\n`;
export const body = (out) => /<ukit-playbook id="([^"]+)">\n([\s\S]*?)\n<\/ukit-playbook>/.exec(out)?.[2] ?? null;
export const write = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };

export function useInstalledProject() {
  const p = {};
  let snap; let n = 0;
  beforeAll(() => {
    snap = fs.mkdtempSync(path.join(os.tmpdir(), 'w97-pbc-snap-'));
    fs.cpSync(path.resolve('template_project/.claude'), path.join(snap, '.claude'), { recursive: true });
  });
  afterAll(() => fs.rmSync(snap, { recursive: true, force: true }));
  beforeEach(() => {
    p.root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w97-pbc-')));
    p.home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w97-pbch-')));
    fs.cpSync(path.join(snap, '.claude'), path.join(p.root, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(p.root, 'package.json'), '{"name":"demo","scripts":{"test":"vitest run"}}\n');
    process.exitCode = 0;
  });
  afterEach(() => { fs.rmSync(p.root, { recursive: true, force: true }); fs.rmSync(p.home, { recursive: true, force: true }); process.exitCode = 0; });
  p.projectFile = () => path.join(p.root, '.ukit/playbooks/bug-fix.md');
  p.userFile = () => path.join(p.home, '.ukit/playbooks/bug-fix.md');
  p.routeState = (sid) => JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/cache/route-state', `${sid}.json`), 'utf8')).routeSummary;
  p.hook = async (prompt = BUG, sid = `h${(n += 1)}`) => {
    const r = await routeInProcess({ session_id: sid, hook_event_name: 'UserPromptSubmit', cwd: p.root, prompt }, { root: p.root, home: p.home });
    return { ...r, sid };
  };
  p.codex = (prompt = BUG, sid = `c${(n += 1)}`) => {
    const entry = path.join(p.root, '.claude/ukit/index/route-task.mjs');
    const r = spawnSync(process.execPath, [entry, '--root', p.root, '--adapter', 'codex', '--session-id', sid, prompt], { cwd: p.root, encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: p.home, USERPROFILE: p.home } });
    return { out: `${r.stdout}\n${r.stderr}`, status: r.status, sid };
  };
  p.show = async (id) => {
    const lines = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
    try { await runPlaybook({ projectRoot: p.root, homeDir: p.home, argv: ['show', id], builtinDir: null }); } finally { spy.mockRestore(); }
    return lines.join('\n');
  };
  p.mission = async (session, ...argv) => {
    const lines = [];
    process.exitCode = 0;
    await runMission({ projectRoot: p.root, argv: ['--session', session, ...argv], log: (l) => lines.push(l) });
    const exit = process.exitCode || 0;
    process.exitCode = 0;
    return { out: lines.join('\n'), exit };
  };
  p.installedRegistry = () => import(`${pathToFileURL(path.join(p.root, '.claude/ukit/index/playbook-registry.mjs')).href}?v=${(n += 1)}`);
  return p;
}
