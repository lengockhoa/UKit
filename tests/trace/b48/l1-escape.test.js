// Test execution gets no rights the caller lacks, and nothing UVE unpacks or copies can land outside its own folder.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acquireTool } from '../../../template_project/.claude/ukit/security/acquire.mjs';
import { evaluateGate } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { project } from './l1-kit.js';

const WHO = `import fs from 'node:fs';
const me = { uid: process.getuid?.() ?? null, euid: process.geteuid?.() ?? null, gid: process.getegid?.() ?? null, groups: process.getgroups?.().sort() ?? null, umask: process.umask(), env: { ...process.env } };
fs.writeFileSync(process.env.L1_WHO, JSON.stringify(me));
`;
const canLink = process.platform !== 'win32';

describe('UVE rights of an executed test', () => {
  let p; let direct; let tested; let body;
  beforeAll(async () => {
    p = await project({ 'src/v.js': 'export const v = 1;\n', 'tests/a.test.js': `import { it, expect } from 'vitest';\n${WHO}\nit('a', () => { expect(me.env.L1_WHO).toBeTruthy(); });\n`, 'who.mjs': WHO });
    const env = { ...process.env, ...p.env }; for (const k of ['UKIT_TEST_TMPDIR', 'UKIT_BATCH_EVENTS', 'UKIT_UVE_COV_DIR', 'NODE_COMPILE_CACHE']) delete env[k]; // set when UKit's own runner runs this file
    const read = (n) => JSON.parse(fs.readFileSync(path.join(p.home, n), 'utf8'));
    spawnSync(process.execPath, ['who.mjs'], { cwd: p.root, env: { ...env, L1_WHO: path.join(p.home, 'direct') } });
    ({ body } = await p.start(['run'], { L1_WHO: path.join(p.home, 'tested') }).done);
    direct = read('direct'); tested = read('tested');
  }, 90_000);
  afterAll(() => p?.cleanup());

  it('UVE:430 the test runs as the caller: same user, group, groups and file mask', () => {
    expect(body.verdict).toBe('PASS');
    for (const k of ['uid', 'euid', 'gid', 'groups', 'umask']) expect(tested[k], k).toEqual(direct[k]);
  });

  it('UVE:430 the environment gains only paths and switches of the runner, never a key or token', () => {
    const own = /^(UKIT_(TEST_TMPDIR|BATCH_EVENTS|UVE_COV_DIR)|NODE_COMPILE_CACHE|npm_\w+|VITEST\w*|VITE_\w+|TEST|NODE_ENV|NODE_V8_COVERAGE|BASE_URL|MODE|DEV|PROD|SSR|TINYPOOL_WORKER_ID|FORCE_COLOR|INIT_CWD|COLOR|EDITOR|NODE|_|__CF_USER_TEXT_ENCODING|SHLVL|PWD|OLDPWD)$/;
    const added = Object.keys(tested.env).filter((k) => !(k in direct.env)); expect(added).toContain('UKIT_TEST_TMPDIR');
    expect(added.filter((k) => !own.test(k))).toEqual([]);
    const key = path.join(p.home, '.ukit', 'uve-integrity.key');
    const secret = fs.existsSync(key) ? fs.readFileSync(key, 'utf8').trim() : null; expect(secret, 'the run signed its evidence').toBeTruthy();
    expect(Object.values(tested.env).filter((v) => v.includes(secret))).toEqual([]);
  });
});

describe.skipIf(!canLink)('UVE writes stay inside their folder', () => {
  const open = []; afterAll(() => open.forEach((p) => p.cleanup()));

  it('UVE:431 a snapshot never writes through a link that the commit holds in place of a folder', async () => {
    const p = await project({ 'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { v } from '../lib/v.js';\nit('a', () => { expect(v).toBe(2); });\n" }); open.push(p);
    const outside = path.join(p.home, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'v.js'), 'export const v = 1;\n');
    fs.symlinkSync(outside, path.join(p.root, 'lib')); p.git('add', '-A'); p.git('commit', '-qm', 'lib is a link');
    fs.unlinkSync(path.join(p.root, 'lib')); p.write('lib/v.js', 'export const v = 2;\n'); p.write('lib/w.js', 'export {};\n');
    const { body } = await p.json(['run', '--isolated']);
    expect(fs.readdirSync(outside)).toEqual(['v.js']); expect(fs.readFileSync(path.join(outside, 'v.js'), 'utf8')).toContain('v = 1');
    expect(body.verdict, JSON.stringify(body.problems ?? body.error)).toBe('PASS'); expect(p.snapshots()).toEqual([]);
  }, 60_000);

  it('UVE:431 the gate record is refused when its folder is a link, and replaces a link at its own name', async () => {
    const p = await project({ 'src/v.js': 'export const v = 1;\n' }); open.push(p);
    const outside = path.join(p.home, 'elsewhere'); fs.mkdirSync(outside); const dir = path.join(p.root, 'docs/release/uve-evidence'); fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.symlinkSync(outside, dir);
    const refused = await evaluateGate(p.root, { nativeProbe: () => true });
    expect(refused).toMatchObject({ open: false, record: null }); expect(refused.reasons.join()).toContain('is a link or leaves the project'); expect(fs.readdirSync(outside)).toEqual([]);
    fs.unlinkSync(dir); fs.mkdirSync(dir); const victim = path.join(outside, 'victim.json'); fs.writeFileSync(victim, 'mine'); fs.symlinkSync(victim, path.join(dir, 'gate.json'));
    expect((await evaluateGate(p.root, { nativeProbe: () => false })).open).toBe(false);
    expect(fs.readFileSync(victim, 'utf8')).toBe('mine'); expect(fs.lstatSync(path.join(dir, 'gate.json')).isFile()).toBe(true);
  });
});

describe.skipIf(!canLink)('UVE archives of a downloaded program', () => {
  const entry = (name, text, link = null) => {
    const h = Buffer.alloc(512); const put = (s, at) => h.write(s, at, 'latin1'); const size = link ? 0 : Buffer.byteLength(text);
    put(name, 0); put('0000755\0', 100); put('0000000\0', 108); put('0000000\0', 116); put(`${size.toString(8).padStart(11, '0')}\0`, 124); put('00000000000\0', 136); put(link ? '2' : '0', 156); put(link ?? '', 157); put('ustar\0' + '00', 257);
    h.fill(' ', 148, 156); put(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return Buffer.concat([h, link ? Buffer.alloc(0) : Buffer.concat([Buffer.from(text), Buffer.alloc((512 - (size % 512)) % 512)])]);
  };
  const archive = (...entries) => zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
  let dir; let server; let served; const had = process.env.UKIT_SECURITY_TEST_BASEURL;
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'l1-archive-'));
    server = http.createServer((_q, r) => r.end(served)); await new Promise((r) => server.listen(0, '127.0.0.1', r));
    process.env.UKIT_SECURITY_TEST_BASEURL = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => { if (had == null) delete process.env.UKIT_SECURITY_TEST_BASEURL; else process.env.UKIT_SECURITY_TEST_BASEURL = had; await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); });
  const get = (bytes, name) => { served = bytes; const toolsDir = path.join(dir, name, 'tools'); return acquireTool('probe', { toolsDir, platform: 'linux', arch: 'x64', pins: { probe: { version: '1.0.0', binary: 'probe', base: 'unused', assets: { 'linux-x64': ['probe.tar.gz', crypto.createHash('sha256').update(bytes).digest('hex')] } } } }).then((r) => ({ ...r, left: fs.readdirSync(path.join(dir, name), { recursive: true }).sort() })); };

  it('UVE:431 an archive with a parent-relative or absolute member is refused before anything is unpacked', async () => {
    expect(await get(archive(entry('probe', 'ok')), 'good')).toMatchObject({ ok: true });
    for (const [i, bad] of ['../evil', 'a/../../evil', path.join(dir, 'evil')].entries()) expect(await get(archive(entry('probe', 'ok'), entry(bad, 'x')), `bad${i}`), bad).toMatchObject({ ok: false, code: 'unsafe-archive', left: ['tools'] });
    expect(fs.existsSync(path.join(dir, 'evil'))).toBe(false);
  });

  it('UVE:431 a program that is a link inside its archive is refused', async () => {
    expect(await get(archive(entry('probe', '', '/bin/ls')), 'link')).toMatchObject({ ok: false, code: 'extract-failed', left: ['tools'] });
  });
});
