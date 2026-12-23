// UVE:101: verification data is kept locally, in the application-data place this tool family uses on each system.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { profilePath, leasesDir } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { A, passed, t } from './l1-kit.js';

const open = []; afterAll(() => { for (const p of open) p.cleanup(); });
const DOC = fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/uve.md'), 'utf8').split('## Where verification data is stored')[1].split('\n## ')[0];
const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/')).filter((f) => !/^(node_modules|\.git)\//.test(f));

describe('place of the verification data (UVE:101)', () => {
  it('a real run writes only below .ukit and .cache of the project and .ukit of the home folder', async () => {
    const xdg = {};
    const p = await passed({ [A]: t("import { subject } from '../src/subject.js';", 'subject') }, (q) => {
      for (const k of ['XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'LOCALAPPDATA', 'APPDATA']) { xdg[k] = path.join(q.home, 'other', k); q.env[k] = xdg[k]; }
    }, open);
    const tracked = new Set(p.git('ls-files').stdout.split('\n'));
    const inProject = files(p.root).filter((f) => !tracked.has(f));
    expect(inProject.some((f) => f.startsWith('.ukit/storage/uve/evidence/'))).toBe(true);
    expect(inProject.some((f) => f.startsWith('.cache/index/'))).toBe(true);
    expect(inProject.filter((f) => !/^\.(ukit|cache)\//.test(f))).toEqual([]);
    const inHome = files(p.home);
    expect(inHome).toContain('.ukit/uve-integrity.key');
    expect(inHome.filter((f) => !f.startsWith('.ukit/'))).toEqual([]);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(p.home, '.ukit', 'uve-integrity.key')).mode & 0o077).toBe(0);
  }, 120_000);

  it('the user folder is found from HOME, and from USERPROFILE where HOME is not set', () => {
    for (const env of [{ HOME: path.join(path.sep, 'h') }, { USERPROFILE: path.join(path.sep, 'h') }]) {
      expect(profilePath(env)).toBe(path.join(path.sep, 'h', '.ukit', 'machine-profile.json'));
      expect(leasesDir(env)).toBe(path.join(path.sep, 'h', '.ukit', 'leases'));
    }
  });

  it('the page names the place on each system and why the folders of the platform are not used', () => {
    for (const text of ['macOS and Linux', '%USERPROFILE%', 'Library/Application Support', '$XDG_DATA_HOME', '%LOCALAPPDATA%', 'uninstall` leaves']) expect(DOC).toContain(text);
  });
});
