// @test-size large
// b48 lane 5: one ordinary `ukit update` from an older UKit that still routed two real callers elsewhere: the edit hook
// chain ran a shell wrapper the candidate retired, and the index ran an older native binary. Both old routes append to a
// log when they run, so "the old one is not used any more" is observed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkStaleManagedFiles, findDuplicateHooks } from '../../../scripts/e2e/lib/update-hygiene.mjs';
import { closeCheck, events } from './l5-cargo.js';
import { NAME, NATIVE, OBSERVER, LARGE, available, bulky, content, key } from './l5-installed-native.js';
import { REPO, mkBase, readJson, sha256, write } from './l5-installed.js';
import { OLD, PKG, RETIRED, RETIRED_EDITED, RETIRED_HOOK, ledger, owned, read, tree, updateLab, world } from './l5-update.js';

const POSIX = available && process.platform !== 'win32';
const BIN = `${NATIVE}/${NAME}`; const MANIFEST = `${NATIVE}/manifest.json`; const NEW_HOOK = '.claude/hooks/pre-edit-backup.mjs';
const SETTINGS = '.claude/settings.json'; const CONFIG = '.ukit/storage/config.json';
const PROOF = `${JSON.stringify(process.execPath)} .claude/ukit/index/query-index.mjs f3_4`;
let base; let lab; let w; let app; let oldLog; let hook; const S = {};

const oldRuns = () => { const t = fs.existsSync(oldLog) ? fs.readFileSync(oldLog, 'utf8').trim().split('\n') : []; fs.rmSync(oldLog, { force: true }); return [...new Set(t.filter(Boolean))].sort(); };
/** Run an installed index command; `cmds`/`ops` are the native processes it really started. */
function tool(dir, script, args = [], env = {}, cold = true) {
  const obs = path.join(base, 'obs.jsonl'); fs.rmSync(obs, { force: true });
  if (cold) fs.rmSync(path.join(dir, '.cache/index'), { recursive: true, force: true });
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(hook).href, path.join(dir, '.claude/ukit/index', script), ...args], { cwd: dir, env: { ...w.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '', L5_OLD: oldLog, ...env, L5_OBS: obs }, encoding: 'utf8', timeout: 120_000 });
  const log = fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { code: r.status, out: r.stdout, err: r.stderr, ops: log.filter((l) => l.start).map((l) => l.start), cmds: [...new Set(log.filter((l) => l.start).map((l) => fs.realpathSync(l.cmd)))], ok: log.filter((l) => 'end' in l).every((l) => l.ok) };
}
const build = (dir, env) => { const r = tool(dir, 'build-index.mjs', [], env); return { ...r, content: r.code === 0 ? content(dir) : null }; };
// the rare caller: a lookup for text that is no symbol, answered by scanning file contents; this project is below the native
// size for that scan, so the native arm asks for it
const search = (dir, env = { UKIT_NATIVE: '1' }) => tool(dir, 'query-index.mjs', ['error: "rare needle phrase 7731" not found'], env, false);
/** The project's own Edit hooks for one edit, exactly as its settings register them. */
function editHooks(dir, rel) {
  const s = readJson(path.join(dir, SETTINGS));
  const commands = s.hooks.PreToolUse.filter((g) => /\bEdit\b/.test(g.matcher) && !/MultiEdit/.test(g.matcher)).flatMap((g) => g.hooks.map((h) => h.command));
  const text = read(dir, rel);
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's1', cwd: dir, tool_name: 'Edit', tool_input: { file_path: path.join(dir, rel), old_string: text.slice(0, 20), new_string: '// x' } });
  return commands.map((c) => { const r = spawnSync(c, { cwd: dir, shell: true, input, encoding: 'utf8', timeout: 60_000, env: { ...w.env, CLAUDE_PROJECT_DIR: dir, L5_OLD: oldLog } }); return { c, code: r.status, out: r.stdout + r.stderr }; });
}
const registered = (dir) => Object.values(readJson(path.join(dir, SETTINGS)).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command)).join('\n');
const natives = (dir) => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(path.join(dir, d), { withFileTypes: true })) { const f = path.posix.join(d, e.name); if (e.isDirectory() && e.name !== '.git') walk(f); else if (e.isFile() && /ukit-native/.test(e.name)) out.push(f); } }; walk('.'); return out; };
const mission = (dir, ...args) => w.ukit(dir, ['mission', ...args], { UKIT_HOST: 'codex', L5_OLD: oldLog });

function older(dir) {
  const real = path.join(REPO, 'prebuilds', key, NAME);
  const bin = path.join(dir, 'prebuilds', key, NAME);
  fs.writeFileSync(bin, `#!/bin/sh\n[ -n "$L5_OLD" ] && echo native >> "$L5_OLD"\nexec '${real}' "$@"\n`); fs.chmodSync(bin, 0o755);
  const mf = path.join(dir, 'prebuilds/manifest.json'); const m = readJson(mf);
  m.version = OLD; Object.assign(m.targets[key], { sha256: sha256(bin), size: fs.statSync(bin).size });
  fs.writeFileSync(mf, JSON.stringify(m, null, 2));
  write(path.join(dir, 'template_project'), RETIRED_HOOK, '#!/bin/sh\n[ -n "$L5_OLD" ] && echo hook >> "$L5_OLD"\nexit 0\n'); fs.chmodSync(path.join(dir, 'template_project', RETIRED_HOOK), 0o755);
  const sf = path.join(dir, 'template_project', SETTINGS); const t = fs.readFileSync(sf, 'utf8');
  if (!t.includes('/pre-edit-backup.mjs')) throw new Error('settings route not found');
  fs.writeFileSync(sf, t.replaceAll('/pre-edit-backup.mjs', '/pre-edit-backup.sh'));
}

describe.skipIf(!POSIX)('b48 l5 ordinary update retires the old native and hook routes', () => {
  beforeAll(async () => {
    base = mkBase('updn'); oldLog = path.join(base, 'old.log'); hook = write(base, 'observe.mjs', OBSERVER);
    lab = await updateLab(base, { older });
    lab.reg.published[PKG] = [lab.old];
    w = await world(lab, 'main');
    const files = { 'src/auth.js': 'export const allowed = (user) => user.role === "admin";\r\n', 'src/notes.js': '// rare needle phrase 7731\nexport const z = 1;\n', '.gitignore': 'node_modules\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\n' };
    for (let i = 0; i < LARGE; i += 1) files[`src/m${i}.js`] = bulky(i);
    app = await w.project('work', files);
    S.edited = await w.project('edited', files);
    fs.appendFileSync(path.join(app, RETIRED_EDITED), 'owner line\n');
    fs.appendFileSync(path.join(S.edited, RETIRED_HOOK), '# owner line\n');
    for (const dir of [app, S.edited]) { const f = path.join(dir, CONFIG); const c = readJson(f); c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 2 }; c.solReview = { ...c.solReview, maxRounds: 1 }; fs.writeFileSync(f, JSON.stringify(c, null, 2)); }
    const s = readJson(path.join(app, SETTINGS)); s.permissions = { ...s.permissions, deny: [...(s.permissions?.deny ?? []), 'Bash(npm publish:*)'] }; fs.writeFileSync(path.join(app, SETTINGS), JSON.stringify(s, null, 2));

    S.build0 = build(app); S.search0 = search(app); S.nativeOld = oldRuns();
    S.hooks0 = editHooks(app, 'src/m1.js'); S.hookOld = oldRuns();
    S.cap = await mission(app, 'capture', 'Look up f3_4 through the installed index and keep it working.');
    S.proof0 = await mission(app, 'verify', 'all', 'test', PROOF, '--run', '--files', `${BIN},${SETTINGS}`);
    S.close0 = closeCheck({ mission: (dir, a) => { const r = spawnSync(process.execPath, [path.join(w.pkg, 'bin/ukit'), 'mission', ...a], { cwd: dir, env: { ...w.env, UKIT_HOST: 'codex' }, encoding: 'utf8', timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; } }, app);
    // readers of the old state: they may report, only the update retires
    S.tree0 = tree(app);
    for (const a of [['status'], ['doctor'], ['diff'], ['mission', 'close-check'], ['memory', 'export']]) await w.ukit(app, a);
    S.treeRead = tree(app); S.ledger0 = ledger(app); S.owned0 = owned(app); oldRuns();

    lab.reg.published[PKG] = [lab.old, lab.next];
    S.update = await w.ukit(app, ['update']);
    S.install = await w.ukit(S.edited, ['install']); // the CLI is the candidate now
    S.ledger1 = ledger(app); S.leftBehind = oldRuns();
  }, 420_000);
  afterAll(async () => { await lab?.reg.close(); if (base) fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });
  const close = () => { const r = spawnSync(process.execPath, [path.join(w.pkg, 'bin/ukit'), 'mission', 'close-check', '--json'], { cwd: app, env: { ...w.env, UKIT_HOST: 'codex' }, encoding: 'utf8', timeout: 120_000 }); return JSON.parse(r.stdout); };

  it('V5-16:341 V5-16:359 one validated native route is live after the ordinary update, and a planted old binary is refused', () => {
    expect([S.update.code, S.nativeOld], S.update.out).toEqual([0, ['native']]);
    // the updater keeps one rollback copy in its snapshot; nothing below starts it
    const [copies, live] = [true, false].map((snap) => natives(app).filter((f) => f.includes('/.ukit/update-snapshots/') === snap));
    expect([live, copies.map((f) => sha256(path.join(app, f)))]).toEqual([[BIN], [S.tree0[BIN]]]);
    expect(sha256(path.join(app, BIN))).toBe(sha256(path.join(w.pkg, 'prebuilds', key, NAME)));
    expect(sha256(path.join(app, BIN))).not.toBe(S.tree0[BIN]);
    const r = build(app);
    expect(r.ops).toEqual(expect.arrayContaining(['discover', 'handshake', 'strip']));
    expect([r.ok, r.cmds, oldRuns()]).toEqual([true, [fs.realpathSync(path.join(app, BIN))], []]);
    // the old one, put back where it was: not started, JavaScript answers the same
    const good = fs.readFileSync(path.join(app, BIN));
    fs.writeFileSync(path.join(app, BIN), '#!/bin/sh\necho native >> "$L5_OLD"\nexit 0\n');
    try { const p = build(app); expect([p.ops, oldRuns(), p.content]).toEqual([[], [], r.content]); } finally { fs.writeFileSync(path.join(app, BIN), good); }
  }, 120_000);

  it('V5-16:346 the update leaves no stale or doubly registered live route: the check retires real paths and sees a planted one', () => {
    const r = checkStaleManagedFiles(app, S.ledger0, S.ledger1);
    expect([r.stale, r.removed.sort(), r.ownerModified]).toEqual([[], [RETIRED, RETIRED_HOOK].sort(), [RETIRED_EDITED]]);
    expect(findDuplicateHooks(app)).toEqual([]);
    expect(registered(app)).not.toContain('pre-edit-backup.sh');
    const back = path.join(base, 'copy'); fs.cpSync(app, back, { recursive: true, verbatimSymlinks: true });
    write(back, RETIRED_HOOK, '#!/bin/sh\n[ -n "$L5_OLD" ] && echo hook >> "$L5_OLD"\nexit 0\n');
    expect(checkStaleManagedFiles(back, S.ledger0, S.ledger1).stale.map((x) => x.p ?? x)).toEqual([RETIRED_HOOK]);
  });

  it('V5-13:284 V5-13:298 the edit hook that ran the retired wrapper now runs the kept module and really backs the file up', () => {
    expect([S.hookOld, S.hooks0.map((h) => h.code)], JSON.stringify(S.hooks0)).toEqual([['hook'], [0]]);
    write(app, 'src/big.js', Array.from({ length: 900 }, (_, i) => `export const big${i} = ${i};`).join('\n')); // large: a restore point is due
    const backups = () => Object.entries(tree(app, '.ukit')).filter(([f, h]) => f.includes('/backups/') && h === sha256(path.join(app, 'src/big.js')));
    expect(backups()).toEqual([]);
    const r = editHooks(app, 'src/big.js');
    expect([r.map((h) => h.code), oldRuns()], r.map((h) => h.out).join()).toEqual([[0], []]);
    expect(r[0].c).toContain(NEW_HOOK);
    expect(backups().length, r[0].out).toBe(1);
    fs.rmSync(path.join(app, 'src/big.js')); // later cases compare the index of the original files
  }, 60_000);

  it('V5-16:342 V5-16:356 the rare content search and the whole index answer as before the update, natively and in JavaScript', () => {
    const now = build(app); const js = build(app, { UKIT_NATIVE: '0' });
    expect([now.content, js.content, js.ops]).toEqual([S.build0.content, S.build0.content, []]);
    const a = search(app); const b = search(app, { UKIT_NATIVE: '0' });
    expect(a.out).toContain('src/notes.js');
    expect([a.ops.includes('grep'), a.ok, b.ops, oldRuns()]).toEqual([true, true, [], []]);
    // each answer names the snapshot it was read from (V5-18:344), and every build is one of its own; the answer itself is the same
    const SNAPSHOT = /^snapshot: [\w-]{12} \(index built [\dT:.-]+Z\)\n/m; expect([a.out, b.out]).toEqual([expect.stringMatching(SNAPSHOT), expect.stringMatching(SNAPSHOT)]);
    expect([a.out, b.out].map((t) => t.replace(SNAPSHOT, ''))).toEqual(Array(2).fill(S.search0.out.replace(SNAPSHOT, '')));
  }, 120_000);

  it('V5-16:350 an owner-edited retired wrapper is kept but no longer called, and with native switched off the caller still answers', () => {
    const dir = S.edited; expect(S.install.code, S.install.out).toBe(0);
    expect(read(dir, RETIRED_HOOK)).toMatch(/# owner line\n$/);
    expect(S.install.out).toContain(`kept obsolete path ${RETIRED_HOOK}`);
    expect(registered(dir)).not.toContain('pre-edit-backup.sh');
    expect([editHooks(dir, 'src/auth.js').map((h) => h.code), oldRuns()]).toEqual([[0], []]);
    const off = build(dir, { UKIT_NATIVE: 'off' }); const on = build(dir);
    expect([off.ops, on.ops.length > 0, off.content]).toEqual([[], true, on.content]);
  }, 120_000);

  it('V5-16:157 V5-16:160 only the update retires, after checking ownership: readers change nothing, an owner edit is kept', () => {
    expect(S.treeRead).toEqual(S.tree0);
    expect([RETIRED, RETIRED_EDITED, RETIRED_HOOK].map((f) => f in S.tree0)).toEqual([true, true, true]);
    expect([RETIRED, RETIRED_EDITED, RETIRED_HOOK].map((f) => read(app, f) !== null)).toEqual([false, true, false]);
    expect(sha256(path.join(app, RETIRED_EDITED))).toBe(S.tree0[RETIRED_EDITED]);
    expect(S.ledger1.tombstones.map((t) => [t.p, t.h]).filter(([p]) => [RETIRED, RETIRED_HOOK].includes(p)).sort()).toEqual([[RETIRED, S.owned0[RETIRED]], [RETIRED_HOOK, S.owned0[RETIRED_HOOK]]].sort());
  });

  it('V5-16:352 V5-16:353 V5-16:358 V5-13:312 a proof taken before the update no longer closes the task; the rerun is recorded with command, host and result', async () => {
    expect([S.proof0.code, S.close0.verdict], S.proof0.out).toEqual([0, 'closable']);
    const stale = close(); expect(stale.verdict).toBe('not-closable');
    expect(stale.items.join('\n')).toMatch(/stale evidence[^\n]*(ukit-native|settings\.json)/);
    const bad = await mission(app, 'verify', 'all', 'test', `${JSON.stringify(process.execPath)} -e "process.exit(4)"`, '--run', '--files', `${BIN},${SETTINGS}`);
    expect([bad.code === 0, close().verdict]).toEqual([false, 'not-closable']);
    const again = await mission(app, 'verify', 'all', 'test', PROOF, '--run', '--files', `${BIN},${SETTINGS}`);
    expect([again.code, close().verdict], again.out).toEqual([0, 'closable']);
    const runs = events(app, 'verify.run').map((e) => e.data ?? e);
    expect(runs.map((r) => [r.command, r.producer.engine, r.observed.exitCode])).toEqual([[PROOF, 'codex', 0], [expect.stringContaining('exit(4)'), 'codex', 4], [PROOF, 'codex', 0]]);
  }, 180_000);

  it('V5-16:224 the owner limits survive the update: concurrency, review rounds and the publish denial', () => {
    const c = readJson(path.join(app, CONFIG));
    expect([c.orchestration.maxConcurrentSubagents, c.solReview.maxRounds]).toEqual([2, 1]);
    expect(readJson(path.join(app, SETTINGS)).permissions.deny).toContain('Bash(npm publish:*)');
    const t = lab.reg.log.filter((u) => /-\/.*\.tgz$/.test(u) && u.startsWith(PKG));
    expect(t.map((u) => path.basename(u, '.tgz'))).toEqual([OLD, lab.cand.version]); // fetched, nothing sent
  });
});
