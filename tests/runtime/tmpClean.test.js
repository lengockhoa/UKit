// UKit leaves nothing in the OS temp folder: ownership, idle time, live use, links, read-only trees, the guard's allowance
// and the hook that drives them. Plan: 19 cases, one fake temp folder per case (never the real one), removed in afterEach.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as tmp from '../../template_project/.claude/ukit/runtime/tmp-clean.mjs';
import { runHook } from '../../template_project/.claude/hooks/tmp-clean.mjs';
import { runSessionShutdown, useSessionTmp } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { runHook as guard } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const WIN = process.platform === 'win32';
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime/tmp-clean.mjs');
const FREE = { known: true, text: '', env: '' };
const MIN = 60_000;
let box; let base; let env; let project;
beforeEach(() => {
  box = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-')));
  base = path.join(box, 'T'); project = path.join(box, 'project'); fs.mkdirSync(base); fs.mkdirSync(path.join(project, '.ukit/storage'), { recursive: true });
  env = { ...process.env, TMPDIR: base, TEMP: base, TMP: base };
});
afterEach(() => { fs.rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const put = (rel) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
const has = (rel) => fs.existsSync(path.join(base, rel));
/** `later` minutes pass instead of back-dating files: ctime cannot be set. Only this case's folder is looked at. */
const clean = (o = {}, later = 0) => tmp.clean({ env: { ...env, UKIT_TMP_ONLY: '1' }, use: FREE, now: Date.now() + later * MIN, ...o });

describe('what is cleaned', () => {
  it('session end removes everything in its own root, and only there', async () => {
    const mine = tmp.ensureRoot('me', env); const other = tmp.ensureRoot('other', env);
    put(`${path.basename(mine)}/probe/deep/a.txt`); put(`${path.basename(other)}/b.txt`); put('Chrome.x/c');
    await clean({ end: 'me' });
    expect([fs.existsSync(mine), fs.existsSync(path.join(other, 'b.txt')), has('Chrome.x/c')]).toEqual([false, true, true]);
  });

  it('a turn end removes only what was idle long enough, and never the root of a session with background work', async () => {
    const root = tmp.ensureRoot('me', env); put(`${path.basename(root)}/old.log`);
    await clean({ idleMinutes: 60 }, 30); expect(fs.existsSync(path.join(root, 'old.log'))).toBe(true);
    await clean({ idleMinutes: 60, skip: 'me' }, 90); expect(fs.existsSync(path.join(root, 'old.log'))).toBe(true);
    await clean({ idleMinutes: 60 }, 90); expect(fs.existsSync(path.join(root, 'old.log'))).toBe(false);
  });

  it('a file written deep inside a directory keeps the whole directory', async () => {
    const root = tmp.ensureRoot('me', env); const f = put(`${path.basename(root)}/build/a/b/c.txt`); const at = new Date(Date.now() + 80 * MIN);
    fs.utimesSync(f, at, at); await clean({ idleMinutes: 60 }, 90); expect(fs.existsSync(f)).toBe(true);
  });

  it('leftovers outside a root: UKit and yarn names after 3 hours, default mktemp names after 3 days, nothing else', async () => {
    const ours = ['ukit-test-run-abc/f', 'uve-req-Ab12Cd/f', 'yarn--1766000000000-0.123/node']; const anon = 'tmp.AbCdEfGh12/f';
    const theirs = ['com.google.Chrome.x/f', 'ssh-1/agent', 'ukit-safe-patch-locks/f', 'yarn--cache/f', 'report.md', 'uk-12345678/f'];
    for (const f of [...ours, anon, ...theirs]) put(f);
    await clean({}, 170); for (const f of [...ours, anon, ...theirs]) expect(has(f), f).toBe(true);
    await clean({}, 190); for (const f of ours) expect(has(f), f).toBe(false);
    expect(has(anon)).toBe(true); await clean({}, 3 * 24 * 60 + 10); expect(has(anon)).toBe(false);
    for (const f of theirs) expect(has(f), f).toBe(true); // uk-12345678 has no marker: not provably ours
  });

  it('the module cache of a killed vitest run goes after a day; an empty or other 21-character folder stays', async () => {
    const dead = 'V1StGXR8_Z5jdHi6B-myT/ssr/m.js'; const other = 'V1StGXR8_Z5jdHi6B-myU/data/m.js';
    put(dead); put(other); fs.mkdirSync(path.join(base, 'diagnosticextensionsd')); put('short-name/ssr/m.js');
    await clean({}, 23 * 60); expect(has(dead)).toBe(true);
    await clean({}, 24 * 60 + 10); expect(has(dead)).toBe(false);
    for (const n of [other, 'diagnosticextensionsd', 'short-name/ssr/m.js']) expect(has(n), n).toBe(true);
  });

  it('a name the session chose directly in the temp folder stays readable for a day, then goes; an older file never does', async () => {
    const before = put('keep.txt'); const chosen = path.join(base, 'probe-9.log').replaceAll('\\', '/');
    const cmd = `node x > ${chosen}; cat ${before.replaceAll('\\', '/')}; ls ${base.replaceAll('\\', '/')}/claude-501`;
    expect(tmp.namedTargets(cmd, env)).toEqual([path.join(base, 'probe-9.log')]);
    await runHook({ projectRoot: project, env, payload: { hook_event_name: 'PreToolUse', session_id: 'me', tool_input: { command: cmd } } });
    put('probe-9.log'); await clean({ end: 'me' }); expect(has('probe-9.log')).toBe(true);
    await clean({}, 25 * 60); expect([has('probe-9.log'), has('keep.txt')]).toEqual([false, true]);
  });

  it('an interrupted delete is finished by the next pass', async () => {
    put('uk-trash-0123456789ab/half/f'); await clean({}, 11); expect(has('uk-trash-0123456789ab')).toBe(false);
  });

  it.skipIf(WIN)('a read-only tree is removed, a link is removed without touching what it points to', async () => {
    const root = tmp.ensureRoot('me', env); const n = path.basename(root); const f = put(`${n}/ro/mod/f`); fs.chmodSync(path.dirname(f), 0o555);
    fs.writeFileSync(path.join(box, 'outside.txt'), 'x'); fs.symlinkSync(box, path.join(root, 'link'));
    const res = await clean({ end: 'me' }); expect(res.failed).toEqual([]);
    expect([fs.existsSync(root), fs.existsSync(path.join(box, 'outside.txt'))]).toEqual([false, true]);
  });

  it.skipIf(WIN)('a link planted at the session root is never used or followed', async () => {
    const target = path.join(box, 'victim'); fs.mkdirSync(target); fs.writeFileSync(path.join(target, tmp.MARKER), '{}'); fs.writeFileSync(path.join(target, 'f'), 'x');
    fs.symlinkSync(target, path.join(base, tmp.rootName('me')));
    expect(tmp.ensureRoot('me', env)).toBeNull(); await clean({ end: 'me' }); expect(fs.existsSync(path.join(target, 'f'))).toBe(true);
  });
});

describe('what a live process uses', () => {
  it('real process running inside the root: kept while it runs, removed afterwards', async () => {
    const root = tmp.ensureRoot('me', env); const dir = path.join(root, 'srv'); fs.mkdirSync(dir); fs.mkdirSync(path.join(root, 'idle'));
    const child = spawn(process.execPath, ['-e', 'console.log(1);setInterval(()=>{},1e3)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((r) => { child.stdout.once('data', r); });
    try {
      await clean({ end: 'me', use: null }); expect([fs.existsSync(dir), fs.existsSync(path.join(root, 'idle'))]).toEqual([true, false]);
    } finally { child.kill(); await new Promise((r) => { child.once('exit', r); }); }
    await clean({ end: 'me', use: null }); expect(fs.existsSync(root)).toBe(false);
  }, 120_000);

  it('unknown process state keeps everything; a name that is only a prefix of a used one does not protect it', async () => {
    const root = tmp.ensureRoot('me', env); put(`${path.basename(root)}/a`);
    await clean({ end: 'me', use: { known: false, text: '', env: '' } }); expect(fs.existsSync(path.join(root, 'a'))).toBe(true);
    const spelled = (p) => (WIN ? p.toLowerCase() : p);
    await clean({ end: 'me', use: { known: true, text: `tail ${spelled(path.join(root, 'ab'))}`, env: '' } }); expect(fs.existsSync(path.join(root, 'a'))).toBe(false);
  });
});

describe('the guard lets temp garbage go', () => {
  const verdict = async (command) => /"deny"/.test((await guard({ env: { ...env, CLAUDE_PROJECT_DIR: project }, payloadText: JSON.stringify({ tool_input: { command } }) })).stdout ?? '') ? 'deny' : 'allow';
  const b = () => base.replaceAll('\\', '/');
  it('allows literal paths and named globs strictly inside the temp folder', async () => {
    put('probe-1/f'); put('probe-2/f'); put('b41/x/f');
    for (const c of [`rm -rf ${b()}/probe-1`, `rm -rf "${b()}/probe-1/" ${b()}/b41`, `cd / && rm -rf ${b()}/probe-*`, `rm -rf ${b()}/b41/*`, 'rm -rf "$TMPDIR/probe-1"', 'rm -rf "$TMPDIR"/probe-1', 'rm -rf ${TMPDIR}/probe-1', `if [ -d ${b()}/b41 ]; then rm -rf ${b()}/b41 2>/dev/null; fi`, `rm -rf ${b()}/not-there`]) expect(await verdict(c), c).toBe('allow');
  });
  it('still refuses the folder itself, everything in it, host folders, escapes and anything outside', async () => {
    put('claude-501/f'); put('probe-1/f'); put('wt/.git'); const home = os.homedir().replaceAll('\\', '/');
    for (const c of [`rm -rf ${b()}`, `rm -rf ${b()}/`, `rm -rf ${b()}/*`, `rm -rf ${b()}/cla*`, `rm -rf ${b()}/claude-501`, `rm -rf ${b()}/../project`, `rm -rf ${b()}/probe-1/../../project`, `rm -rf ${b()}/probe-1 ${home}`, `rm -rf ${home}/x`, `rm -rf ${b()}/$X`, `rm -rf ${b()}/wt`, `rm -rf ${b()}/probe-1; rm -rf ${home}`, `bash -c "rm -rf ${b()}/probe-1 /"`, `sudo rm -rf /; rm -rf ${b()}/probe-1`, `rm -rf ${b()}/{a,b}`, 'rm -rf "$TMPDIR"', 'TMPDIR=/etc; rm -rf "$TMPDIR/x"', `ln -s ${home} ${b()}/l; rm -rf ${b()}/l/x`, "rm -rf '$TMPDIR/x'"]) expect(await verdict(c), c).toBe('deny');
  });
  it('refuses a project that itself lives in the temp folder, and a linked parent', async () => {
    const p = path.join(base, 'proj'); fs.mkdirSync(path.join(p, 'src'), { recursive: true });
    expect(tmp.isTempGarbage(p, { env, projectRoot: p })).toBe(false); expect(tmp.isTempGarbage(path.join(p, 'src'), { env, projectRoot: p })).toBe(false);
    expect(tmp.isTempGarbage(path.join(base, 'pro*'), { env, projectRoot: p })).toBe(false);
    fs.symlinkSync(project, path.join(base, 'l'), WIN ? 'junction' : 'dir'); expect(tmp.isTempGarbage(path.join(base, 'l', '.ukit'), { env })).toBe(false); expect(tmp.isTempGarbage(path.join(base, 'l'), { env })).toBe(false);
  });
});

describe('the hook', () => {
  const run = (event, extra = {}, more = {}) => { const calls = []; return runHook({ projectRoot: project, env: { ...env, ...more }, startClean: (o) => calls.push([o.end ?? null, o.skip ?? null]), payload: { hook_event_name: event, session_id: 'me', ...extra } }).then((r) => ({ r, calls })); };
  it('starts the right pass per event, never blocks, and does nothing when switched off', async () => {
    expect((await run('Stop')).calls).toEqual([[null, null]]); expect((await run('Stop', { background_tasks: [{ id: 'x' }] })).calls).toEqual([[null, 'me']]);
    const end = await run('SessionEnd'); expect([end.calls, end.r.code, end.r.stdout]).toEqual([[['me', null]], 0, '']);
    fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), '{"tmpCleanup":{"enabled":false}}');
    for (const e of ['SessionStart', 'Stop', 'SessionEnd']) expect((await run(e)).calls).toEqual([]);
    expect(fs.readdirSync(base)).toEqual([]);
  });
  it('commands of the session, bare mktemp included, land in its root; an unwritable root leaves the shell alone', async () => {
    const f = path.join(box, 'env.sh'); await run('SessionStart', {}, { CLAUDE_ENV_FILE: f }); const root = tmp.sessionRoot('me', env);
    const sh = (text) => spawnSync('bash', ['-c', text], { env, encoding: 'utf8' }).stdout.trim();
    const src = f.replaceAll('\\', '/');
    expect(sh(`. '${src}'; '${process.execPath.replaceAll('\\', '/')}' -p 'require("os").tmpdir()'`).replaceAll('\\', '/').toLowerCase()).toBe(root.replaceAll('\\', '/').toLowerCase());
    sh(`. '${src}'; d=$(mktemp -d); : > "$d/f"; mktemp`); expect(fs.readdirSync(root).filter((n) => n.startsWith('tmp.'))).toHaveLength(2);
    fs.writeFileSync(f, tmp.envFileText(path.join(project, 'file', 'x'))); fs.writeFileSync(path.join(project, 'file'), '');
    expect(sh(`. '${src}'; echo "$TMPDIR"`)).toBe(sh('echo "$TMPDIR"')); // Git Bash spells it its own way
  });
  it('the detached pass of a session end really deletes, and one sweep per ten minutes is enough', async () => {
    const root = tmp.ensureRoot('me', env); put(`${path.basename(root)}/f`);
    const child = tmp.startClean({ projectRoot: project, env, end: 'me' }); await new Promise((r) => { child.once('exit', r); });
    expect(fs.existsSync(root)).toBe(false); expect(JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/tmp-clean.json'), 'utf8')).removed).toBe(1);
    expect(tmp.startClean({ projectRoot: project, env })).toBeNull();
  }, 120_000);
  it('the script deletes a named path and refuses one outside the temp folder', () => {
    put('junk/f'); const r = spawnSync(process.execPath, [RUNTIME, 'rm', path.join(base, 'junk'), path.join(project, '.ukit')], { env, encoding: 'utf8' });
    expect([r.status, has('junk'), fs.existsSync(path.join(project, '.ukit'))]).toEqual([1, false, true]); expect(r.stdout).toMatch(/kept .*not a removable/);
  });
});

describe('hosts without an env file', () => {
  it('omp: the first session owns the temp folder of the process; a subagent shares it and cannot delete it', async () => {
    const holder = {}; const e = { ...env }; const calls = []; const opt = { projectRoot: project, env: e, holder, startClean: (o) => calls.push([o.end, o.env.TMPDIR]) };
    const root = await useSessionTmp('main', opt); expect([e.TMPDIR, e.TMP, e.TEMP, path.basename(root)]).toEqual([root, root, root, tmp.rootName('main')]);
    expect(await useSessionTmp('sub', opt)).toBeNull(); await runSessionShutdown({ sessionId: 'sub' }, opt); expect([calls, e.TMPDIR]).toEqual([[], root]);
    await runSessionShutdown({ sessionId: 'main' }, opt); expect([calls, e.TMPDIR]).toEqual([[['main', base]], base]);
    await runSessionShutdown({ sessionId: 'main' }, opt); expect(calls).toHaveLength(1);
  });
  it('Codex: `mission capture` and `mission restore` start the sweep, unless it is switched off', async () => {
    fs.mkdirSync(path.join(project, '.claude/ukit'), { recursive: true }); fs.cpSync('template_project/.claude/ukit', path.join(project, '.claude/ukit'), { recursive: true });
    const swept = (sub) => { for (const n of fs.readdirSync(base)) if (n.startsWith('uk-sweep-')) fs.rmSync(path.join(base, n)); spawnSync(process.execPath, [path.resolve('bin/ukit'), 'mission', ...sub, '--session', 's'], { cwd: project, env: { ...env, UKIT_TMP_ONLY: '1' }, encoding: 'utf8' }); return fs.readdirSync(base).some((n) => n.startsWith('uk-sweep-')); };
    expect([swept(['capture', 'fix the login']), swept(['restore']), swept(['detail', 'AC-1'])]).toEqual([true, true, false]);
    fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), '{"tmpCleanup":{"enabled":false}}'); expect(swept(['restore'])).toBe(false);
  }, 60_000);
});
