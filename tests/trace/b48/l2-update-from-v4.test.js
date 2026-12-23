// @test-size large
// UVE part 2 section 20 for a v4 project: the tagged 4.0.1 installs itself for real, the owner and the runtime leave state
// behind, then the current UKit installs over it. Isolated home (Claude and Codex), no network. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './l2-project.mjs';

const hasTag = spawnSync('git', ['rev-parse', '-q', '--verify', 'refs/tags/v4.0.1^{commit}'], { cwd: REPO }).status === 0;
const J = (o) => `${JSON.stringify(o, null, 2)}\n`;
const read = (...f) => fs.readFileSync(path.join(...f), 'utf8');
// one entry per kind of the requirement; each file is written after the v4 install, as the runtime or the owner would
const STATE = {
  'user configuration': { '.ukit/storage/test-batches.json': J({ budgets: { unit: { file: 55 } } }), '.claude/settings.local.json': J({ permissions: { allow: ['Bash(make:*)'] } }) },
  'project state': { 'docs/STATUS.md': '# Status\nOwner line: billing is half done.\n' },
  'dependency evidence': { '.ukit/storage/uve/impact/checkpoint.json': J({ seeded: true }) },
  'test history': { '.ukit/storage/test-batches/history.json': J({ schema: 1, files: { 'tests/a.test.js': { ms: 110, rss: 80 } } }) },
  'verified results': { '.ukit/storage/uve/evidence/one.json': J({ file: 'tests/a.test.js', seeded: true }) },
  'release records': { 'docs/release/uve-evidence/shadow-one.json': J({ kind: 'uve-shadow', seeded: true }), 'docs/release/history.json': J([{ version: '1.0.0' }]) },
};

describe.skipIf(!hasTag || process.platform === 'win32')('UVE part 2: a v4 project keeps its state on the way to this version', () => {
  let tmp; let proj; let env; let v4; let missionBefore; let missionAfter; let config; let indexBefore; let installed;
  const cli = (root, ...args) => { const r = spawnSync(process.execPath, [path.join(root, 'bin/ukit'), ...args], { cwd: proj, env, encoding: 'utf8', timeout: 180_000 }); if (r.status !== 0) throw new Error(`${args[0]}: ${(r.stdout + r.stderr).slice(-900)}`); return r.stdout; };
  const missions = () => { const d = path.join(proj, '.ukit/storage/mission'); return fs.existsSync(d) ? fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(proj, path.join(e.parentPath, e.name)), read(e.parentPath, e.name)]) : []; };
  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-from-v4-'))); const home = path.join(tmp, 'home'); fs.mkdirSync(home);
    env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), CI: '1', UKIT_CODEX_PLUGIN: 'off' }; delete env.CLAUDE_PROJECT_DIR;
    v4 = path.join(tmp, 'v4'); fs.mkdirSync(v4); const tar = spawnSync('git', ['archive', 'v4.0.1'], { cwd: REPO, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
    if (tar.status !== 0 || spawnSync('tar', ['-x', '-C', v4], { input: tar.stdout }).status !== 0) throw new Error('v4.0.1 could not be unpacked');
    fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(v4, 'node_modules'));
    proj = path.join(tmp, 'proj'); const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(proj, f)), { recursive: true }); fs.writeFileSync(path.join(proj, f), text); };
    put('package.json', J({ name: 'from-v4', private: true })); put('src/leaf.js', 'export const leaf = 1;\n'); put('tests/a.test.js', "import { leaf } from '../src/leaf.js';\n"); spawnSync('git', ['init', '-q'], { cwd: proj });
    cli(v4, 'install'); installed = [JSON.parse(read(proj, '.claude/ukit/.ukit/install.json'))];
    for (const files of Object.values(STATE)) for (const [f, text] of Object.entries(files)) put(f, text);
    put('.ukit/storage/uve/env.json', J({ hash: 'seeded' })); // a record without a schema number: the update may wrap it, not drop it
    const c = JSON.parse(read(proj, '.ukit/storage/config.json')); c.autonomy = { ...c.autonomy, level: 'free-run' }; c.compact = { ...c.compact, bestTokens: 90_000 }; c.ownerKey = 'kept'; put('.ukit/storage/config.json', J(c));
    cli(v4, 'mission', 'capture', 'finish the billing export with totals per month'); missionBefore = missions();
    spawnSync(process.execPath, ['.claude/ukit/index/refresh-index.mjs'], { cwd: proj, env }); indexBefore = JSON.parse(read(proj, '.cache/index/imports.json'));
    cli(REPO, 'install'); missionAfter = Object.fromEntries(missions()); config = JSON.parse(read(proj, '.ukit/storage/config.json')); installed.push(JSON.parse(read(proj, '.claude/ukit/.ukit/install.json')));
  }, 400_000);
  afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

  it('UVE-P2:L428 the update really went from 4.0.1 to this version', () => {
    expect(installed.map((m) => m.version ?? m.ukitVersion ?? m.kitVersion)).toEqual(['4.0.1', JSON.parse(read(REPO, 'package.json')).version]);
    expect(fs.existsSync(path.join(v4, 'template_project/.claude/ukit/index/uve.mjs'))).toBe(false); expect(fs.existsSync(path.join(proj, '.claude/ukit/index/uve.mjs'))).toBe(true);
  });
  it('UVE-P2:L428 no kind of state is discarded: every file is still there byte for byte, a record in an older format is converted with its content, and changed settings keep the owner\'s value', () => {
    for (const [kind, files] of Object.entries(STATE)) for (const [f, text] of Object.entries(files)) expect(fs.existsSync(path.join(proj, f)) ? read(proj, f) : null, `${kind}: ${f}`).toBe(text);
    expect(JSON.parse(read(proj, '.ukit/storage/uve/env.json'))).toMatchObject({ schema: 1, migratedFrom: 0, env: { hash: 'seeded' } });
    expect(config).toMatchObject({ autonomy: { level: 'free-run' }, compact: { bestTokens: 90_000 }, ownerKey: 'kept' });
    expect(missionBefore.length).toBeGreaterThan(0); expect(missionBefore.map(([, t]) => t).join('')).toContain('billing export'); for (const [f, was] of missionBefore) expect(missionAfter[f], f).toBe(was);
    expect(cli(REPO, 'mission', 'restore')).toContain('billing export');
  });
  it('UVE-P2:L428 the managed index is rebuilt by the new version, never left missing or with a lost edge', () => {
    const now = JSON.parse(read(proj, '.cache/index/imports.json')); expect(JSON.stringify(indexBefore)).toContain('src/leaf.js'); expect(JSON.stringify(now)).toContain('src/leaf.js');
    expect(JSON.parse(read(proj, '.cache/index/files.json'))).toBeTruthy();
  });
});
