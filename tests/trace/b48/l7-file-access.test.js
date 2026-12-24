// UVE:283/284: a test run can close the files outside the project, so a test cannot lean on one by accident. Real runs of the shipped
// runner over a throwaway project; the sentinel lies in the (isolated) home folder, which no project declares.
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { accessRules, fileAccess, fileAccessKey } from '../../../template_project/.claude/ukit/index/uve-file-access.mjs';
import { project } from './l1-kit.js';

const usable = process.platform === 'darwin' || (process.platform === 'linux' && spawnSync('bwrap', ['--dev-bind', '/', '/', 'true']).status === 0);
const RESTRICT = { UKIT_TEST_FILE_ACCESS: 'restricted' };
let p; let sentinel; let tmp;
const reads = (file) => `import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nit('reads', () => expect(fs.readFileSync(${JSON.stringify(file)}, 'utf8')).toBe('yes'));\n`;
const writes = (file) => `import fs from 'node:fs';\nimport { it } from 'vitest';\nit('writes', () => fs.writeFileSync(${JSON.stringify(file)}, 'changed'));\n`;
const inside = "import fs from 'node:fs';\nimport os from 'node:os';\nimport path from 'node:path';\nimport { execFileSync } from 'node:child_process';\nimport { it, expect } from 'vitest';\nit('works in its own space', () => {\n  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'own-')); fs.writeFileSync(path.join(d, 'x'), 'ok');\n  expect(execFileSync(process.execPath, ['-p', '1+1'], { cwd: d, encoding: 'utf8' }).trim()).toBe('2');\n  expect(fs.readFileSync('package.json', 'utf8')).toContain('uve-fx');\n});\n";
const run = (env = {}) => p.json(['run', '--framework', 'vitest'], { TMPDIR: tmp, ...env });

beforeAll(async () => {
  p = await project({ 'tests/inside.test.js': inside });
  tmp = path.join(p.root, '.tmp'); fs.mkdirSync(tmp);
  sentinel = path.join(p.home, 'notes', 'sentinel.txt'); fs.mkdirSync(path.dirname(sentinel)); fs.writeFileSync(sentinel, 'yes');
  p.write('tests/reads.test.js', reads(sentinel)); p.write('tests/writes.test.js', writes(path.join(p.home, 'notes', 'made.txt')));
  await p.refresh();
}, 120_000);
afterAll(() => p?.cleanup());

describe('files outside the project (UVE:283, UVE:284)', () => {
  it.runIf(usable)('a restricted run stops a test that reads or writes a file nobody declared, an open run lets it pass', async () => {
    const open = await run();
    expect(open.body.verdict, open.stdout.slice(-800)).toBe('PASS');
    expect(open.body.fileAccess).toBeUndefined();
    fs.rmSync(path.join(p.home, 'notes', 'made.txt'));
    const closed = await run(RESTRICT);
    expect(closed.body.verdict).toBe('FAIL');
    expect(closed.body.failedIds.map((x) => /(\w+)\.test\.js/.exec(x)[1]).sort()).toEqual(['reads', 'writes']);
    expect(closed.body.counts.passed).toBe(1);
    expect(fs.existsSync(path.join(p.home, 'notes', 'made.txt'))).toBe(false);
    expect(fs.readFileSync(sentinel, 'utf8')).toBe('yes');
    expect(closed.body.fileAccess).toMatchObject({ mode: 'restricted', applied: true });
    expect(JSON.stringify(closed.body.fileAccess)).not.toContain('deny file-read-data');
  }, 240_000);

  it.runIf(usable)('the project can ask for it in its settings and declare the folder its tests need', async () => {
    p.config({ fileAccess: 'restricted', fileAccessAllow: [path.join(p.home, 'notes')] });
    try {
      const r = await run();
      expect(r.body.verdict, r.stdout.slice(-800)).toBe('PASS');
      expect(r.body.fileAccess.allowed).toContain(fs.realpathSync(path.join(p.home, 'notes')));
      const text = await p.cli(['run', '--framework', 'vitest'], { TMPDIR: tmp });
      expect(text.stdout).toMatch(/files outside the project were closed to the tests \((sandbox-exec|bubblewrap): .*fileAccessAllow/);
      expect((await run({ UKIT_TEST_FILE_ACCESS: 'open' })).body.fileAccess).toBeUndefined();
    } finally { p.config({}); }
  }, 240_000);

  it('says so and runs open where the system cannot restrict access', () => {
    const none = fileAccess(p.root, { platform: 'win32', env: RESTRICT });
    expect(none).toEqual({ mode: 'restricted', applied: false, prefix: [], reason: 'win32 has no supported way to restrict file access' });
    const missing = fileAccess(p.root, { platform: 'linux', env: { ...RESTRICT, PATH: '' }, run: () => ({ error: { code: 'ENOENT' } }) });
    expect(missing).toMatchObject({ applied: false, prefix: [], reason: 'bubblewrap is not usable here: ENOENT' });
  });

  it('a pass made with open files is not one for a restricted run', async () => {
    const dir = path.join(p.home, 'bin'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'bwrap'), '');
    const key = (env, platform = 'linux') => fileAccessKey(p.root, { env, platform });
    expect(key({})).toBe('');
    expect(key({ ...RESTRICT, PATH: dir })).toBe('restricted');
    expect(key({ ...RESTRICT, PATH: '' })).toBe('restriction not available');
    expect(key(RESTRICT, 'win32')).toBe('restriction not available');
    const uve = await import('../../../template_project/.claude/ukit/index/uve.mjs');
    const shared = (o) => { p.config(o); return uve.sharedInputs(p.root, uve.createHasher(p.root)); };
    try {
      const open = shared({}); const closed = shared({ fileAccess: 'restricted' });
      expect(open.fileAccess).toBeUndefined();
      expect(closed.fileAccess).toBeTruthy();
    } finally { p.config({}); }
  });

  it('closes home and other disks, and keeps the project, its linked packages, tools and caches usable', () => {
    fs.mkdirSync(path.join(p.home, 'tool', 'bin'), { recursive: true }); fs.mkdirSync(path.join(p.home, '.cache'), { recursive: true });
    const real = fs.realpathSync(p.home);
    const was = process.env.TMPDIR; process.env.TMPDIR = tmp; // the temporary folder is open; here it must not contain the home folder
    onTestFinished(() => { process.env.TMPDIR = was; });
    const r = accessRules(p.root, { home: p.home, env: { PATH: `${path.join(p.home, 'tool', 'bin')}${path.delimiter}relative` }, config: { fileAccessAllow: [['~', 'notes'].join('/'), '../does-not-exist', 7] } });
    expect(r.closed.some((c) => real === c || real.startsWith(`${c}/`))).toBe(true);
    for (const d of ['tool', '.cache', 'notes']) expect(r.allowed).toContain(path.join(real, d));
    expect(r.allowed).not.toContain(real);
    expect(r.allowed.some((a) => a.includes('does-not-exist'))).toBe(false);
  });
});
