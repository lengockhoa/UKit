// UKit leaves nothing in the OS temp folder: ownership, idle time, live use, links, read-only trees, the guard's allowance
// and the hook that drives them. Plan: 39 cases, one fake temp folder per case (never the real one), removed in afterEach.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  env = { ...process.env, TMPDIR: base, TEMP: base, TMP: base, UKIT_TMP_ONLY: '1' }; // a real pass must never reach the machine's own /tmp
});
afterEach(() => { fs.rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const put = (rel) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
const has = (rel) => fs.existsSync(path.join(base, rel));
/** `later` minutes pass instead of back-dating files: ctime cannot be set. Only this case's folder is looked at. */
const clean = (o = {}, later = 0) => tmp.clean({ env: { ...env, UKIT_TMP_ONLY: '1' }, use: FREE, osTemp: () => true, now: Date.now() + later * MIN, ...o });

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

  it('leftovers outside a root: UKit and yarn names after 3 hours, default mktemp names after 3 days; host folders never', async () => {
    const ours = ['ukit-test-run-abc/f', 'uve-req-Ab12Cd/f', 'yarn--1766000000000-0.4175875517/node']; const anon = 'tmp.AbCdEfGh12/f';
    const theirs = ['com.apple.x/f', 'ssh-1/agent', 'ukit-safe-patch-locks/f', 'claude-501/f', 'codex-1/f', 'omp-1/f', '.X11-unix/f'];
    for (const f of [...ours, anon, ...theirs]) put(f);
    await clean({}, 170); for (const f of [...ours, anon, ...theirs]) expect(has(f), f).toBe(true);
    await clean({}, 190); for (const f of ours) expect(has(f), f).toBe(false);
    expect(has(anon)).toBe(true); await clean({}, 3 * 24 * 60 + 10); expect(has(anon)).toBe(false);
    await clean({}, 60 * 24 * 60); for (const f of theirs) expect(has(f), f).toBe(true);
  });

  it('the module cache of a killed vitest run goes after a day; an empty or other 21-character folder stays', async () => {
    const dead = 'V1StGXR8_Z5jdHi6B-myT/ssr/m.js'; const other = 'V1StGXR8_Z5jdHi6B-myU/data/m.js';
    put(dead); put(other); fs.mkdirSync(path.join(base, 'diagnosticextensionsd')); put('short-name/ssr/m.js');
    await clean({ anyIdleHours: 0 }, 23 * 60); expect(has(dead)).toBe(true);
    await clean({ anyIdleHours: 0 }, 24 * 60 + 10); expect(has(dead)).toBe(false);
    for (const n of [other, 'diagnosticextensionsd', 'short-name/ssr/m.js']) expect(has(n), n).toBe(true);
  });

  it('a name the session chose directly in the temp folder stays readable for a day, then goes; without the any-owner rule an older file stays', async () => {
    const before = put('keep.txt'); const chosen = path.join(base, 'probe-9.log').replaceAll('\\', '/');
    const cmd = `node x > ${chosen}; cat ${before.replaceAll('\\', '/')}; ls ${base.replaceAll('\\', '/')}/claude-501`;
    expect(tmp.namedTargets(cmd, env)).toEqual([path.join(base, 'probe-9.log')]);
    await runHook({ projectRoot: project, env, payload: { hook_event_name: 'PreToolUse', session_id: 'me', tool_input: { command: cmd } } });
    put('probe-9.log'); await clean({ end: 'me' }); expect(has('probe-9.log')).toBe(true);
    await clean({ anyIdleHours: 0 }, 25 * 60); expect([has('probe-9.log'), has('keep.txt')]).toEqual([false, true]);
  });

  it('garbage of any program goes after a day without use; young, empty and in-use entries wait', async () => {
    const junk = ['com.google.Chrome.x/f', 'report.md', 'a1/deep/f.bin', 'yarn--cache/f', 'uk-12345678/f', 'claude-d50d-cwd', 'snapshot-1/f']; for (const f of junk) put(f);
    for (const n of ['empty-1', 'homed']) fs.mkdirSync(path.join(base, n)); const used = put('tool/run.js');
    await clean({}, 23 * 60); for (const f of junk) expect(has(f), f).toBe(true);
    const text = WIN ? used.toLowerCase() : used;
    await clean({ use: { known: true, text: `node ${text}`, env: '' } }, 25 * 60);
    for (const f of junk) expect(has(f), f).toBe(false); expect([has('tool'), has('empty-1')]).toEqual([true, true]);
    await clean({}, 73 * 60); expect([has('tool'), has('empty-1'), has('homed')]).toEqual([false, false, true]);
  });
  it('one fresh file anywhere in it keeps a folder of unknown origin; switched off, nothing of unknown origin goes', async () => {
    put('mix/a'); const f = put('mix/x/y/z'); const at = new Date(Date.now() + 24 * 60 * MIN); fs.utimesSync(f, at, at);
    await clean({}, 26 * 60); expect(has('mix/a')).toBe(true); await clean({ anyIdleHours: 0 }, 99 * 24 * 60); expect(has('mix/a')).toBe(true);
    fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), '{"tmpCleanup":{"anyIdleHours":0}}'); expect(tmp.resolveConfig(project).anyIdleHours).toBe(0);
    fs.writeFileSync(path.join(project, '.ukit/storage/config.json'), '{"tmpCleanup":{"anyIdleHours":"x"}}'); expect(tmp.resolveConfig(project).anyIdleHours).toBe(24);
  });
  it('a git repository waits 10 days; a worktree of a repository outside the temp folder never goes', async () => {
    put('job/repo/.git/HEAD'); put('wt/a'); put('gone/a'); fs.mkdirSync(path.join(box, 'main/.git/worktrees/wt'), { recursive: true });
    fs.writeFileSync(path.join(base, 'wt/.git'), `gitdir: ${path.join(box, 'main/.git/worktrees/wt')}\n`); fs.writeFileSync(path.join(base, 'gone/.git'), `gitdir: ${path.join(box, 'nowhere/.git/worktrees/x')}\n`);
    await clean({}, 9 * 24 * 60); expect([has('job'), has('wt'), has('gone')]).toEqual([true, true, true]);
    await clean({}, 11 * 24 * 60); expect([has('job'), has('wt'), has('gone')]).toEqual([false, true, false]);
  });
  it('a TMPDIR that is not the temp folder of the OS loses only known leftovers, however old the rest is', async () => {
    put('thesis.docx'); put('photos/1.jpg'); put('ukit-test-run-abc/f'); const res = await tmp.clean({ env: { ...env, UKIT_TMP_ONLY: '1' }, use: FREE, now: Date.now() + 400 * 24 * 60 * MIN });
    expect([has('thesis.docx'), has('photos/1.jpg'), has('ukit-test-run-abc'), res.removed.length]).toEqual([true, true, false, 1]);
    const mac = (p) => tmp.isOsTemp(`/${p}`, 'darwin'); const lin = (p) => tmp.isOsTemp(`/${p}`, 'linux'); // names only: nothing on disk is read
    const onC = (...p) => path.win32.join('C:', '\\', ...p); const win = (p) => tmp.isOsTemp(p, 'win32', { SystemRoot: onC('Windows') }); const local = onC('Users', 'me', 'AppData', 'Local');
    expect(['private/tmp', 'private/var/folders/ts/19rc/T'].map(mac)).toEqual([true, true]); expect(['Users/me', 'Users/me/tmp', 'private/var/folders/ts/19rc', 'private/var/folders/ts/19rc/T/x'].map(mac)).toEqual([false, false, false, false]);
    expect([path.win32.join(local, 'Temp'), path.win32.join(local, 'Temp', '2'), onC('WINDOWS', 'TEMP')].map(win)).toEqual([true, true, true]); expect([onC('Users', 'me'), path.win32.join('D:', '\\', 'Temp'), local].map(win)).toEqual([false, false, false]);
    expect(['tmp', 'home/me', 'home/me/tmp', 'var/tmp'].map(lin)).toEqual([true, false, false, false]);
  });
  it('a TMPDIR set to a home or project directory: nothing but session roots is touched, and the guard stays closed there', async () => {
    const homeish = path.join(box, 'myhome'); const e = { ...env, TMPDIR: homeish, TEMP: homeish, TMP: homeish, UKIT_TMP_ONLY: '1' }; fs.mkdirSync(path.join(homeish, 'ukit-app/src'), { recursive: true });
    const root = tmp.ensureRoot('me', e); expect(tmp.isTempGarbage(path.join(root, 'x'), { env: e })).toBe(true); await tmp.clean({ env: e, use: FREE, end: 'me', now: Date.now() + 400 * 24 * 60 * MIN });
    expect([fs.existsSync(path.join(homeish, 'ukit-app/src')), fs.existsSync(root)]).toEqual([true, false]);
    expect(tmp.isTempGarbage(path.join(homeish, 'ukit-app'), { env: e })).toBe(false);
    expect(tmp.namedTargets(`mkdir ${homeish.replaceAll('\\', '/')}/experiment`, e)).toEqual([]); // and names chosen there are not recorded, nor honoured from an older record
    const again = tmp.ensureRoot('me', e); const made = path.join(homeish, 'experiment'); tmp.recordNamed('me', [made], e); fs.mkdirSync(made);
    fs.mkdirSync(path.join(homeish, 'repo/.git/worktrees/w'), { recursive: true }); fs.mkdirSync(path.join(again, 'w')); fs.writeFileSync(path.join(again, 'w/.git'), `gitdir: ${path.join(homeish, 'repo/.git/worktrees/w')}\n`);
    await tmp.clean({ env: e, use: FREE, end: 'me', now: Date.now() + 25 * 60 * MIN }); expect([fs.existsSync(made), fs.existsSync(path.join(again, 'w'))]).toEqual([true, true]);
    for (const n of ['Templates', 'attempts', 'contemporary']) expect(tmp.isTempFolder(path.join(box, n)), n).toBe(false);
  });
  it('a linked worktree of an outside repository survives in a session root and under a UKit name; a clone waits 10 days', async () => {
    const root = path.basename(tmp.ensureRoot('me', env)); fs.mkdirSync(path.join(box, 'main/.git/worktrees/w'), { recursive: true }); const link = `gitdir: ${path.join(box, 'main/.git/worktrees/w')}\n`;
    for (const d of [`${root}/job/w`, 'ukit-w', 'ukit-deep/w']) { put(`${d}/unsaved.txt`); fs.writeFileSync(path.join(base, d, '.git'), link); } put(`${root}/other/f`);
    put('ukit-clone/.git/HEAD'); fs.writeFileSync(path.join(base, 'ukit-clone/.git/config'), '[remote "origin"]\n'); put('ukit-fixture/.git/config');
    const r = await clean({ end: 'me' }, 9 * 24 * 60); expect(['job/w/unsaved.txt', 'other'].map((f) => has(`${root}/${f}`))).toEqual([true, false]); expect(r.kept.length).toBeGreaterThan(1);
    expect(['ukit-w/unsaved.txt', 'ukit-deep/w/unsaved.txt', 'ukit-clone', 'ukit-fixture'].map(has)).toEqual([true, true, true, false]);
    await clean({ end: 'me' }, 11 * 24 * 60); expect([has('ukit-clone'), has('ukit-w/unsaved.txt'), has(`${root}/job/w/unsaved.txt`)]).toEqual([false, true, true]);
  });
  it('a mount anywhere in an entry keeps it, also a bind mount of the same device', () => {
    put('m/deep/vol/data'); const p = path.join(base, 'm');
    expect(tmp.holds(p, base, [base], [path.join(p, 'deep/vol')])).toBe('keep'); expect(tmp.holds(p, base, [base], [p])).toBe('keep'); expect(tmp.holds(p, base, [base], [`${p}x`, base])).toBe(null);
    if (!WIN && fs.lstatSync('/dev').dev !== fs.lstatSync('/').dev) expect(tmp.holds('/dev', '/', ['/'], [])).toBe('keep'); // a real other device
  });
  it('a process id is read from a name only where a program would write one', () => {
    expect(['uve-req-Ab12Cd', 'claude-d50d-cwd', 'job-1766000000000', 'probe-9.log', 'x-12.sock', 'vim4321', 'a.77.b'].map(tmp.pidsIn)).toEqual([[], [], [], [], [12], [4321], [77]]);
  });
  it('unknown process state keeps everything, the empty shell of a root included', async () => {
    const root = tmp.ensureRoot('me', env); put('ukit-x/f'); put('junk/f'); const r = await clean({ end: 'me', use: { known: false, text: '', env: '' } }, 30 * 24 * 60);
    expect([fs.existsSync(root), has('ukit-x/f'), has('junk/f'), r.removed]).toEqual([true, true, true, []]);
  });
  it('a path a live process carries in its environment stays, as does the root it has as TMPDIR; both go once it is gone', async () => {
    const root = tmp.ensureRoot('me', env); put(`${path.basename(root)}/fixture/f`); put('ukit-fix/f'); const low = (p) => (WIN ? p.toLowerCase() : p);
    await clean({ use: { known: true, text: '', env: `TMPDIR=${low(root)}\nFIXTURE=${low(path.join(base, 'ukit-fix'))}` } }, 3 * 24 * 60); expect([fs.existsSync(path.join(root, 'fixture')), has('ukit-fix')]).toEqual([true, true]);
    await clean({}, 3 * 24 * 60); expect([fs.existsSync(path.join(root, 'fixture')), has('ukit-fix')]).toEqual([false, false]);
  });
  it('a recorded name that became the project is not deleted', async () => {
    tmp.recordNamed('me', [path.join(base, 'proj')], env); put('proj/src/a.js'); await clean({ projectRoot: path.join(base, 'proj') }, 25 * 60); expect(has('proj/src/a.js')).toBe(true);
  });
  it('a long pass asks again: what came into use after the first look stays', async () => {
    put('junk-a/f'); put('junk-b/f'); let n = 0; const seen = () => { n += 1; const p = path.join(base, 'junk-b'); return { known: true, env: '', text: n > 1 ? `node ${WIN ? p.toLowerCase() : p}/f` : '' }; };
    await clean({ use: seen, freshMs: 0 }, 25 * 60); expect([has('junk-a/f'), has('junk-b/f'), n > 1]).toEqual([false, true, true]);
  });
  it('looking at a small file does not make it look used', async () => {
    const f = put('small.txt'); const old = new Date(Date.now() - 5 * 24 * 60 * MIN); fs.utimesSync(f, old, old); // an old atime is what a read renews
    const reads = fs.statSync(f).atimeMs; await clean({}, 23 * 60); expect(fs.statSync(f).atimeMs).toBe(reads);
    const w = put('wt/a'); fs.writeFileSync(path.join(base, 'wt/.git'), 'gitdir: /nowhere/x\n'); fs.utimesSync(path.join(base, 'wt/.git'), old, old);
    const spy = vi.spyOn(fs, 'readFileSync'); // read once: only as the last step before the delete
    await clean({}, 11 * 24 * 60); const at = spy.mock.calls.map((c) => String(c[0])); spy.mockRestore();
    expect(at.filter((x) => x === f)).toHaveLength(1); expect([fs.existsSync(f), fs.existsSync(w)]).toEqual([false, false]);
  });
  it('a process list cut short by a timeout or by its size counts as missing; an exit code alone does not', async () => {
    const node = (code, ms = 20_000) => tmp.run(process.execPath, ['-e', code], ms);
    expect(await node("process.stdout.write('part'); setTimeout(() => {}, 120_000)", 1500)).toBe(null); expect(await node("process.stdout.write('all'); process.exitCode = 1")).toBe('all');
  });
  it('the project itself and the pid file of a running daemon stay', async () => {
    put('proj/src/a.js'); fs.writeFileSync(path.join(base, 'svc.pid'), String(process.pid)); fs.writeFileSync(path.join(base, 'dead.pid'), '999999999');
    await clean({ projectRoot: path.join(base, 'proj') }, 5 * 24 * 60); expect([has('proj'), has('svc.pid'), has('dead.pid')]).toEqual([true, true, false]);
  });
  it('work that is still going on stays: a name with a live process id, and a file written while the pass was looking', async () => {
    put(`srv-${process.pid}/f`); put('srv-999999999/f'); const f = put('job-a/f'); put('job-b/f');
    const use = new Proxy(FREE, { ownKeys(t) { const at = new Date(Date.now() + 48 * 60 * MIN); fs.utimesSync(f, at, at); return Reflect.ownKeys(t); } });
    await clean({ use }, 48 * 60); expect([has(`srv-${process.pid}`), has('srv-999999999'), has('job-a'), has('job-b')]).toEqual([true, false, true, false]);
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

/** A busy machine may not list its processes in time; the pass then rightly keeps everything, and the next one does the work. */
const passes = async (one, gone) => { for (let i = 0; i < 4; i += 1) { await one(); if (gone()) return; } };

describe('what a live process uses', () => {
  it('real process running inside the root: kept while it runs, removed afterwards', async () => {
    const root = tmp.ensureRoot('me', env); const dir = path.join(root, 'srv'); fs.mkdirSync(dir); fs.mkdirSync(path.join(root, 'idle'));
    const child = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(() => {}, 120_000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((r) => { child.stdout.once('data', r); });
    try {
      await passes(() => clean({ end: 'me', use: null }), () => !fs.existsSync(path.join(root, 'idle'))); expect([fs.existsSync(dir), fs.existsSync(path.join(root, 'idle'))]).toEqual([true, false]);
    } finally { child.kill(); await new Promise((r) => { child.once('exit', r); }); }
    await passes(() => clean({ end: 'me', use: null }), () => !fs.existsSync(root)); expect(fs.existsSync(root)).toBe(false);
  }, 600_000);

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
  it('refuses $TMPDIR once the command may have emptied or changed it, and always when an empty one would hit a system folder', async () => {
    const top = WIN ? 'usr' : fs.readdirSync('/').find((n) => /^[A-Za-z]{3,}$/.test(n));
    for (const c of [`unset TMPDIR; rm -rf $TMPDIR/${top}`, `unset TMPDIR && rm -rf "$TMPDIR/probe-1"`, `rm -rf $TMPDIR/${top}`, `rm -rf $TMPDIR//${top}`, `rm -rf "$TMPDIR"///${top}`, `rm -rf "$TMPDIR"/${top.slice(0, 3)}*`, 'read TMPDIR; rm -rf $TMPDIR/probe-1', 'TMPDIR+=/x; rm -rf $TMPDIR/probe-1', 'export -n TMPDIR; rm -rf $TMPDIR/probe-1', 'source ./e; rm -rf $TMPDIR/probe-1', '. ./e && rm -rf $TMPDIR/probe-1', "eval \"$X\"; rm -rf ${TMPDIR}/probe-1", "sudo sh -c 'rm -rf $TMPDIR/probe-1'"]) expect(await verdict(c), c).toBe('deny');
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
    await passes(() => new Promise((r) => { tmp.startClean({ projectRoot: project, env, end: 'me' }).once('exit', r); }), () => !fs.existsSync(root));
    expect(fs.existsSync(root)).toBe(false); expect(JSON.parse(fs.readFileSync(path.join(project, '.ukit/storage/tmp-clean.json'), 'utf8')).removed).toBe(1);
    expect(tmp.startClean({ projectRoot: project, env })).toBeNull();
  }, 400_000);
  it.skipIf(WIN)('the script deletes a path although the shell that runs it names that path too', () => {
    put('junk2/f'); const r = spawnSync('bash', ['-c', `node '${RUNTIME}' rm '${path.join(base, 'junk2')}'; echo end`], { env, encoding: 'utf8' }); expect([r.stdout.includes('removed'), has('junk2')]).toEqual([true, false]);
  });
  it.skipIf(WIN)('the script keeps a path that a running process names only in its environment', async () => {
    put('data/f'); const held = path.join(base, 'data'); const p = spawn(process.execPath, ['-e', 'console.log(1); setTimeout(() => {}, 120_000)'], { env: { ...env, APP_DATA: held }, stdio: ['ignore', 'pipe', 'ignore'] });
    try { await new Promise((r) => { p.stdout.once('data', r); }); const r = spawnSync(process.execPath, [RUNTIME, 'rm', held], { env, encoding: 'utf8' }); expect([r.status, has('data')]).toEqual([1, true]); expect(r.stdout).toContain('a running process uses it'); } finally { p.kill('SIGKILL'); }
  });
  it('the script deletes a named path and refuses one outside the temp folder', () => {
    put('junk/f'); const r = spawnSync(process.execPath, [RUNTIME, 'rm', path.join(base, 'junk'), path.join(project, '.ukit')], { env, encoding: 'utf8' });
    expect([r.status, has('junk'), fs.existsSync(path.join(project, '.ukit'))]).toEqual([1, false, true]); expect(r.stdout).toMatch(/kept .*not a removable/);
  }, 120_000);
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
