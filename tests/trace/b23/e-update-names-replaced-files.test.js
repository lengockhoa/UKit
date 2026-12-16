// @test-size medium
// b23 lane E: through the real `ukit install` command (runInstall) a managed file whose owner-edited content is replaced is NAMED in the output with
// where the owner's bytes were kept, while owner-only files are not listed as replaced and stay byte-identical. 1 case; isolated HOME + project.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstall } from '../../../src/cli/commands/install.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
let tmp; let project; let saved; let out = [];
const install = async (packageVersion) => {
  out = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await runInstall({ packageRoot: ROOT, projectRoot: project, packageVersion, argv: ['--tools=none'] }); } finally { spy.mockRestore(); warn.mockRestore(); }
  return out.join('\n');
};
const P = (rel) => path.join(project, rel);

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'b23e-upd-'));
  project = path.join(tmp, 'project'); await fs.mkdir(project, { recursive: true });
  saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CODEX: process.env.UKIT_CODEX_PLUGIN };
  process.env.HOME = path.join(tmp, 'home'); process.env.USERPROFILE = process.env.HOME; process.env.UKIT_CODEX_PLUGIN = 'off';
  await fs.mkdir(process.env.HOME, { recursive: true });
});
afterAll(async () => {
  for (const [k, v] of [['HOME', saved.HOME], ['USERPROFILE', saved.USERPROFILE], ['UKIT_CODEX_PLUGIN', saved.CODEX]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('an update names every owner-edited managed file it replaces', () => {
  it('[V5-06:367] the install output names the owner-edited managed Skill that was replaced and the backup directory holding the owner bytes, and does not name the owner’s own files', async () => {
    await install('4.9.0');
    const EDIT = '\nOWNER EDIT: our review checklist addition\n';
    await fs.appendFile(P('.claude/skills/code-review/SKILL.md'), EDIT);
    const edited = await fs.readFile(P('.claude/skills/code-review/SKILL.md'), 'utf8');
    await fs.mkdir(P('.claude/skills/team-deploy'), { recursive: true });
    await fs.writeFile(P('.claude/skills/team-deploy/SKILL.md'), '---\nname: team-deploy\n---\n# ours\n');
    await fs.writeFile(P('.claude/settings.local.json'), '{"env":{"TEAM":"1"}}\n');
    const text = await install('5.0.0');
    const line = text.split('\n').find((l) => l.includes('Replaced managed file(s)'));
    expect(line).toBeTruthy();
    expect(line).toContain('.claude/skills/code-review/SKILL.md');
    expect(line).not.toContain('team-deploy');
    expect(line).not.toContain('settings.local.json');
    const dir = /backups under ([^\s]+) /.exec(line)[1];
    const found = [];
    const walk = async (d) => { for (const e of await fs.readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else found.push(f); } };
    await walk(path.join(project, dir));
    const kept = await Promise.all(found.filter((f) => f.includes(path.join('skills', 'code-review'))).map((f) => fs.readFile(f, 'utf8')));
    expect(kept).toContain(edited);
    expect(await fs.readFile(P('.claude/skills/team-deploy/SKILL.md'), 'utf8')).toContain('# ours');
    expect(await fs.readFile(P('.claude/settings.local.json'), 'utf8')).toBe('{"env":{"TEAM":"1"}}\n');
  });
});
