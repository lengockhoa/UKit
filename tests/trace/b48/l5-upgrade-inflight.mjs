// b48 lane 5, case A33 (and the update half of A34): `ukit update` on a project with work in progress. An older UKit is installed with npm
// into an isolated machine without a Rust compiler; a job runs, one task is active, one is stopped by the owner, the owner has edited files
// and denied a permission. The update is killed half way, then retried, then repeated.
//   node l5-upgrade-inflight.mjs --cand <ukit.tgz> --old <older ukit.tgz> [--next <version>] [--out <f.json>]
// `--next` re-packs the candidate under a higher number when it still carries the version of the older one; nothing else is changed.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { checkStaleManagedFiles, findDuplicateHooks } from '../../../scripts/e2e/lib/update-hygiene.mjs';
import { NAME, NATIVE, OBSERVER, content, key, source } from './l5-installed-native.js';
import { REPO, hostless, mkBase, packPrefix, readJson, sha256, write } from './l5-installed.js';
import { JOURNAL, PKG, differing, ledger, owned, read, startRegistry, tree, updateLab, world, repack } from './l5-update.js';

const BIN = `${NATIVE}/${NAME}`; const SETTINGS = '.claude/settings.json'; const CONFIG = '.ukit/storage/config.json';
export const OWNER = { skill: '.claude/skills/owner-notes/SKILL.md', hook: '.claude/hooks/owner-check.sh', live: '.claude/skills/next-step/SKILL.md', line: 'owner line kept\n', deny: 'Bash(npm publish:*)' };
export const TASKS = { stopped: 'Rename the helper in src/m2.js and update its callers.', active: 'Add input checks to src/m3.js and prove them with a test.' };
// the job: started once, writes one line per start, and finishes when it is told to; it never knows about the update
const JOB = "import fs from 'node:fs'; fs.appendFileSync('job.starts', process.pid + '\\n'); const end = Date.now() + 1500000; while (!fs.existsSync('job.finish') && Date.now() < end) await new Promise((r) => { setTimeout(r, 100); }); fs.writeFileSync('job.result', 'ok ' + process.pid);\n";
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => { setTimeout(r, 10); }); } return null; };
/** Only node, git and the system tools: no cargo, no rustc. */
export function bare(w) {
  const dir = path.join(w.root, 'tools'); fs.mkdirSync(dir, { recursive: true });
  for (const t of ['node', 'npm', 'npx', 'git', 'bash']) { const at = spawnSync('sh', ['-c', `command -v ${t}`], { encoding: 'utf8' }).stdout.trim(); if (at && !fs.existsSync(path.join(dir, t))) fs.symlinkSync(at, path.join(dir, t)); }
  w.env.PATH = `${dir}:/usr/bin:/bin`; return ['cargo', 'rustc'].filter((t) => spawnSync('sh', ['-c', `command -v ${t}`], { env: w.env }).status === 0);
}

export async function drive(lab, version, { name = 'inflight', to = lab.next.version } = {}) {
  const f = { from: version, to }; lab.reg.published[PKG] = [lab.old]; const w = await world(lab, name, { version }); f.compilers = bare(w);
  const files = { 'job.mjs': JOB, '.gitignore': 'node_modules\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\njob.*\n!job.mjs\n' }; for (let i = 0; i < 12; i += 1) files[`src/m${i}.js`] = source(i);
  const app = await w.project('work', files); const p = (rel) => path.join(app, rel); const old = owned(app); const ledger0 = ledger(app);
  const git = (...a) => spawnSync('git', a, { cwd: app, env: w.env, encoding: 'utf8' }).stdout; spawnSync('git', ['add', '-A'], { cwd: app, env: w.env }); spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', 'commit', '-qm', 'c'], { cwd: app, env: w.env });
  const mAt = (dir) => (session, ...a) => { const r = spawnSync(process.execPath, [path.join(w.pkg, 'bin/ukit'), 'mission', ...(session ? ['--session', session] : []), ...a], { cwd: dir, env: { ...w.env, UKIT_HOST: 'codex' }, encoding: 'utf8', timeout: 120_000 }); return { exit: r.status, out: `${r.stdout}${r.stderr}` }; };
  const m = mAt(app); const say = (session, prompt, dir = app) => { const c = readJson(path.join(dir, SETTINGS)).hooks.UserPromptSubmit.flatMap((g) => g.hooks.map((h) => h.command)); let out = ''; for (const x of c) out += spawnSync('sh', ['-c', x], { cwd: dir, env: { ...w.env, CLAUDE_PROJECT_DIR: dir }, input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, cwd: dir, prompt }), encoding: 'utf8', timeout: 60_000 }).stdout; return out; };
  const store = (dir) => path.join(dir, '.ukit/storage/mission'); const idOf = (s, dir = app) => readJson(path.join(store(dir), 'active.json')).sessions?.[s]?.missionId ?? null;
  const log = (id, dir = app) => fs.readFileSync(path.join(store(dir), id, 'journal.jsonl'), 'utf8');
  // the second project of the same owner: its task was stopped while its job was still running
  const halted = await w.project('halted', files); const hm = mAt(halted);
  const ownerState = () => ({ skill: read(app, OWNER.skill), hook: read(app, OWNER.hook), deny: readJson(p(SETTINGS)).permissions?.deny?.includes(OWNER.deny) ?? false, allow: readJson(p(SETTINGS)).permissions?.allow?.includes('Bash(make owner:*)') ?? false, concurrency: readJson(p(CONFIG)).orchestration?.maxConcurrentSubagents ?? null, dirty: read(app, 'src/m5.js')?.endsWith('// owner is still typing\n'), staged: git('diff', '--cached', '--name-only').trim(), untracked: read(app, 'src/new.js'), claudeMd: read(app, 'CLAUDE.md').includes('Owner section kept'), retired: f.edited ? read(app, f.edited)?.endsWith(OWNER.line) ?? false : null });
  // --- the owner's work in progress, made with the older UKit
  write(app, OWNER.skill, '---\nname: owner-notes\ndescription: mine\n---\nMine.\n'); write(app, OWNER.hook, '#!/bin/sh\nexit 0\n'); fs.appendFileSync(p('src/m5.js'), '// owner is still typing\n'); fs.appendFileSync(p('src/m6.js'), '// staged\n'); git('add', 'src/m6.js'); write(app, 'src/new.js', 'export const fresh = 1;\n'); fs.appendFileSync(p('CLAUDE.md'), '\n## Owner section kept\n'); fs.appendFileSync(p(OWNER.live), OWNER.line);
  const s = readJson(p(SETTINGS)); s.permissions = { ...s.permissions, deny: [...(s.permissions?.deny ?? []), OWNER.deny], allow: [...(s.permissions?.allow ?? []), 'Bash(make owner:*)'] }; fs.writeFileSync(p(SETTINGS), JSON.stringify(s, null, 2)); const c = readJson(p(CONFIG)); c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 2 }; fs.writeFileSync(p(CONFIG), JSON.stringify(c, null, 2));
  // files the candidate no longer ships: the owner edited one of them
  const next = new Set(lab.shipped); f.retired = Object.keys(old).filter((x) => x.startsWith('.claude/') && !next.has(x) && old[x] && fs.existsSync(p(x)) && !/\/(manifest\.json|ukit-native(\.exe)?|cli\.json)$/.test(x)).sort(); f.edited = f.retired.length > 1 ? f.retired[0] : null; if (f.edited) fs.appendFileSync(p(f.edited), OWNER.line);
  say('stopped', TASKS.stopped, halted); say('active', TASKS.active); f.missions = { stopped: idOf('stopped', halted), active: idOf('active') };
  f.oldKnowsPid = fs.readFileSync(path.join(w.pkg, 'src/cli/commands/mission.js'), 'utf8').includes('--pid');
  const begin = async (dir) => { const c0 = spawn(process.execPath, ['job.mjs'], { cwd: dir, env: w.env, detached: true, stdio: 'ignore' }); c0.unref(); await until(() => fs.existsSync(path.join(dir, 'job.starts')), 10_000); return c0; };
  const child = await begin(app); const held = await begin(halted); f.pid = child.pid;
  const attach = (cli, session, pid) => { if (f.oldKnowsPid) { cli(session, 'dispatch', 'start', 'd1', 'check the inputs'); return cli(session, 'job', 'start', 'j1', 'node job.mjs', '--pid', String(pid)); } cli(null, 'plan', 'set', '--goal', 'work done', '--milestones', 'run the job;finish'); return cli(null, 'plan', 'job', 'start', 'j1', 'test', '--host-id', String(pid)); };
  try {
    f.jobStart = [attach(m, 'active', child.pid), attach(hm, 'stopped', held.pid)]; say('stopped', 'STOP', halted); f.startKnown = f.oldKnowsPid ? /"proc":\{[^}]*"status":"verified"/.test(fs.readFileSync(path.join(store(app), f.missions.active, 'events.jsonl'), 'utf8')) : null; // read before the update
    f.before = { owner: ownerState(), journals: { stopped: log(f.missions.stopped, halted), active: log(f.missions.active) }, binary: sha256(p(BIN)), tree: tree(app) };
    // --- the update is killed (whole process group) as soon as the project refresh has begun
    lab.reg.published[PKG] = [lab.old, lab.next]; const up = spawn(process.execPath, [path.join(w.pkg, 'bin/ukit'), 'update'], { cwd: app, env: w.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; up.stdout.on('data', (d) => { out += d; }); up.stderr.on('data', (d) => { out += d; }); const gone = new Promise((r) => { up.on('close', (code, sig) => r({ code, sig })); });
    const phase = () => { try { return JSON.parse(read(app, JOURNAL)).phase; } catch { return null; } }; f.sawRefresh = Boolean(await until(() => phase() === 'apply' || up.exitCode !== null, 180_000)) && up.exitCode === null; const j = read(app, JOURNAL); try { process.kill(-up.pid, 'SIGKILL'); } catch { /* ended by itself */ } f.killed = { ...(await gone), phase: j ? JSON.parse(j).phase : null, claimedComplete: /Update complete/.test(out) };
    f.atKill = { version: ledger(app).version, journal: read(app, JOURNAL) !== null, owner: ownerState(), jobAlive: alive(child.pid) };
    // --- retry, then the same command again
    const retry = await w.ukit(app, ['update']); f.retry = { exit: retry.code, resumed: /was interrupted/.test(retry.out), told: retry.out.split('\n').filter((l) => /you edited|obsolete|was interrupted|Update complete/.test(l)).map((l) => l.split(lab.base).join('<work>')), ...(retry.code ? { failure: retry.out.slice(-1500).split(lab.base).join('<work>') } : {}) }; f.after = { global: w.globalVersion(), project: ledger(app).version, journal: read(app, JOURNAL), owner: ownerState(), jobAlive: alive(child.pid), starts: read(app, 'job.starts').trim().split('\n').map(Number) };
    const live1 = tree(app); const again = await w.ukit(app, ['update']); const inst = await w.ukit(app, ['install']); f.again = { exits: [again.code, inst.code], changed: differing(live1, tree(app)), owner: ownerState(), duplicates: findDuplicateHooks(app).length };
    // --- ownership of what was retired
    const hyg = checkStaleManagedFiles(app, ledger0, ledger(app)); const stones = Object.fromEntries((ledger(app).tombstones ?? []).map((t) => [t.p, t.h])); f.retirement = { stale: hyg.stale, removed: f.retired.filter((x) => read(app, x) === null), kept: f.retired.filter((x) => read(app, x) !== null), proven: f.retired.filter((x) => read(app, x) === null).every((x) => stones[x] === old[x]), told: f.edited ? retry.out.includes(f.edited) || retry.out.includes(path.basename(path.dirname(f.edited))) : null };
    // the owner's edit of a file that is still shipped: in place, or in the backup the installer makes
    const walk = (d) => (fs.existsSync(p(d)) ? fs.readdirSync(p(d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`])) : []); f.liveEdit = { inPlace: read(app, OWNER.live)?.endsWith(OWNER.line) ?? false, copies: [...walk('.ukit'), ...walk('.claude/ukit/.ukit')].filter((x) => /next-step/.test(x) && read(app, x)?.endsWith(OWNER.line)).map((x) => x.replace(/\d{8,}(?=\.)|\d{4}-?\d\d-?\d\d[^/]*/g, '<time>')) };
    // --- tasks and job as the new UKit sees them
    f.tasks = { activeKept: log(f.missions.active).startsWith(f.before.journals.active), session: idOf('active') === f.missions.active, activeRestore: m('active', 'restore').out };
    const h1 = await w.ukit(halted, ['update']); const gate = () => ({ close: JSON.parse(hm('stopped', 'close-check', '--json').out), guard: hm('stopped', 'guard', 'npm publish'), start: hm('stopped', 'job', 'start', 'late', 'node job.mjs') });
    f.halted = { exit: h1.code, version: ledger(halted).version, kept: log(f.missions.stopped, halted).startsWith(f.before.journals.stopped), session: idOf('stopped', halted) === f.missions.stopped, alive: alive(held.pid), ...gate(), restore: hm('stopped', 'restore').out, jobs: hm('stopped', 'job', 'reconcile') };
    say('stopped', 'tiếp tục', halted); f.halted.resumed = { ownerStop: JSON.parse(hm('stopped', 'close-check', '--json').out).ownerStop, alive: alive(held.pid), starts: read(halted, 'job.starts').trim().split('\n').length }; fs.writeFileSync(path.join(halted, 'job.finish'), ''); await until(() => !alive(held.pid), 15_000); f.halted.resumed.result = read(halted, 'job.result') === `ok ${held.pid}`; f.halted.resumed.after = hm('stopped', 'job', 'reconcile');
    const status = () => (f.oldKnowsPid ? m('active', 'job', 'reconcile') : m('active', 'plan', 'reconcile', '--live-jobs', alive(child.pid) ? `j1,${child.pid}` : 'none')); f.job = { running: status(), open: m('active', 'close-check', '--json') };
    fs.writeFileSync(p('job.finish'), ''); await until(() => !alive(child.pid), 15_000); f.job.result = read(app, 'job.result'); f.job.ended = f.oldKnowsPid ? m('active', 'job', 'end', 'j1', 'completed') : m('active', 'plan', 'job', 'end', 'j1', 'success', 'job.result'); if (f.oldKnowsPid) m('active', 'dispatch', 'end', 'd1', 'completed');
    write(app, 'src/m3.js', "export const f3 = (a) => { if (typeof a !== 'string') throw new TypeError('text expected'); return `a//b${a}`; };\n"); write(app, 'tests/m3.test.mjs', "import { f3 } from '../src/m3.js'; let refused = false; try { f3(1); } catch { refused = true; } if (!refused || f3('x') !== 'a//bx') process.exit(1);\n"); f.job.verify = m('active', 'verify', 'all', 'test', 'node tests/m3.test.mjs', '--run', '--files', 'src/m3.js,tests/m3.test.mjs'); f.job.closed = m('active', 'close-check', '--json'); f.job.starts = read(app, 'job.starts').trim().split('\n').length;
    // --- the native part of the update, in the installed index
    const hook = write(w.root, 'observe.mjs', OBSERVER); const build = (env = {}) => { const obs = path.join(w.root, 'obs.jsonl'); for (const x of [obs, p('.cache/index')]) fs.rmSync(x, { recursive: true, force: true }); const r = spawnSync(process.execPath, ['--import', pathToFileURL(hook).href, p('.claude/ukit/index/build-index.mjs')], { cwd: app, env: { ...w.env, ...env, L5_OBS: obs }, encoding: 'utf8', timeout: 120_000 }); const l = fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []; return { exit: r.status, ops: l.filter((x) => x.start).map((x) => x.start), index: r.status === 0 ? JSON.stringify(content(app)) : r.stderr }; };
    const ON = { UKIT_NATIVE: '1' }; /* the small app is below the size from which native is chosen by itself */ const nat = build(ON); const js = build({ UKIT_NATIVE: '0' }); const good = fs.readFileSync(p(BIN)); const doctor = () => { const r = spawnSync(process.execPath, [path.join(w.pkg, 'bin/ukit'), 'doctor'], { cwd: app, env: w.env, encoding: 'utf8', timeout: 120_000 }); return { exit: r.status, native: `${r.stdout}${r.stderr}`.split('\n').filter((l) => /native/i.test(l)).join('\n').split(lab.base).join('<work>') }; };
    f.native = { key, binary: sha256(p(BIN)), packaged: readJson(path.join(w.pkg, 'prebuilds/manifest.json')).targets[key].sha256, replaced: sha256(p(BIN)) !== f.before.binary, ops: nat.ops, sameIndex: nat.index === js.index && nat.exit === 0, doctor: doctor() };
    fs.writeFileSync(p(BIN), Buffer.concat([good, Buffer.from('x')])); const bad = build(ON); f.native.damaged = { ops: bad.ops, sameIndex: bad.index === js.index, doctor: doctor() }; fs.writeFileSync(p(BIN), good);
    // the packaged binary itself is broken for this platform: the CLI works, says why, and the next good install repairs it
    const packed = path.join(w.pkg, 'prebuilds', key, NAME); const whole = fs.readFileSync(packed); const line = (r) => r.out.split('\n').filter((l) => /native backend/i.test(l)).join('\n').split(lab.base).join('<work>'); fs.writeFileSync(packed, Buffer.concat([whole, Buffer.from('x')])); const broken = await w.ukit(app, ['install']); const stays = fs.existsSync(p(BIN)) ? sha256(p(BIN)) : null; const run = build(ON); fs.writeFileSync(packed, whole); const mended = await w.ukit(app, ['install']);
    f.native.brokenPackage = { exit: broken.code, says: line(broken), projectBinary: stays === f.native.binary ? 'kept' : stays ? 'other' : 'none', sameIndex: run.index === js.index, repaired: [mended.code, line(mended), sha256(p(BIN)) === f.native.packaged] }; f.cli = { version: w.globalVersion(), fetched: lab.reg.log.filter((u) => u.startsWith(PKG) && u.endsWith('.tgz')).map((u) => path.basename(u, '.tgz')) };
  } finally { for (const x of [child, held]) try { process.kill(x.pid, 'SIGKILL'); } catch { /* finished */ } }
  delete f.before.journals; delete f.before.tree; return f;
}
/** Files the candidate puts into a project, read from a real install of it. */
export async function shippedBy(lab) { lab.reg.published[PKG] = [lab.next]; const w = await world(lab, 'fresh', { version: lab.next.version }); return Object.keys(owned(await w.project('p', {}))); }

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; }; const base = mkBase('inflight'); let lab;
  try {
    const cand = packPrefix(base, opt('--cand')); const candSha = sha256(cand.tgz); if (opt('--next')) { cand.tgz = repack(base, cand.pkg, opt('--next')); cand.version = opt('--next'); }
    const ob = path.join(base, 'oldpkg'); fs.mkdirSync(ob); spawnSync('tar', ['-xzf', opt('--old'), '-C', ob]); const oldMeta = readJson(path.join(ob, 'package/package.json'));
    lab = await updateLab(base, { cand }); lab.old = { version: oldMeta.version, tgz: opt('--old'), manifest: { dependencies: oldMeta.dependencies, bin: oldMeta.bin, engines: oldMeta.engines } }; lab.shipped = await shippedBy(lab);
    const f = await drive(lab, oldMeta.version); const text = JSON.stringify({ host: `${process.platform}-${process.arch}`, os: fs.existsSync('/etc/os-release') ? fs.readFileSync('/etc/os-release', 'utf8').match(/PRETTY_NAME="(.*)"/)?.[1] : spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout?.trim(), node: process.version, recordedAt: new Date().toISOString(), candidateTarballSha256: candSha, oldTarballSha256: sha256(opt('--old')), ...f }, null, 1).split(base).join('<work>'); if (opt('--out')) fs.writeFileSync(opt('--out'), `${text}\n`); console.log(text);
  } finally { await lab?.reg.close(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
}
