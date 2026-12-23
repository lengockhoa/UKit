// b48 lane 5: one ordinary `ukit update` of an installed older UKit to the packed candidate, over a local npm registry.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkBase, readJson, write } from './l5-installed.js';
import { LIVE_CHANGED, OLD, PKG, RETIRED, RETIRED_EDITED, RETIRED_HOOK, differing, ledger, owned, read, repack, tree, updateLab, world } from './l5-update.js';

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const OWNER = {
  '.claude/skills/acme-notes/SKILL.md': '---\nname: acme-notes\ndescription: Acme notes\ntriggers:\n  - acme changelog\n---\nAcme.\n',
  '.claude/skills/frontend-design/SKILL.md': '---\nname: frontend-design\ndescription: my own, never UKit\n---\nMine.\n',
  '.claude/agents/acme-reviewer.md': '---\nname: acme-reviewer\ndescription: d\n---\nReview.\n',
  '.claude/commands/acme/ship.md': 'Ship it.\n',
  '.claude/hooks/acme-hook.sh': '#!/bin/sh\necho acme-ran\n',
  '.omp/agents/acme.md': '---\nname: acme\n---\nx\n',
  'notes/owner.txt': 'owner\r\nbytes',
};
const ADAPTERS = ['.claude', '.codex', '.omp'];
let base; let lab; let w; let app; let fresh; const S = {};

beforeAll(async () => {
  base = mkBase('upd');
  lab = await updateLab(base);
  lab.reg.published[PKG] = [lab.old];
  w = await world(lab, 'main');
  app = await w.project('work');
  for (const [rel, text] of Object.entries(OWNER)) write(app, rel, text);
  fs.appendFileSync(path.join(app, RETIRED_EDITED), 'owner line\n');
  const sf = path.join(app, '.claude/settings.json');
  const s = readJson(sf);
  s.env = { ...s.env, ACME: 'kept' };
  s.hooks.SessionStart.push({ hooks: [{ type: 'command', command: 'sh .claude/hooks/acme-hook.sh' }] });
  fs.writeFileSync(sf, JSON.stringify(s, null, 2));
  S.capture = await w.ukit(app, ['mission', '--session', 'own', 'capture', 'Fix the alphaOne rounding defect and keep the CSV header stable']);
  S.edited = read(app, RETIRED_EDITED); S.retiredText = read(app, RETIRED); S.liveOld = read(app, LIVE_CHANGED);
  S.before = ledger(app); S.ownedBefore = owned(app);
  lab.reg.published[PKG] = [lab.old, lab.next];
  S.update = await w.ukit(app, ['update']);
  S.after = ledger(app); S.ownedAfter = owned(app);
  fresh = await w.project('fresh');
}, 280_000);
afterAll(async () => { await lab?.reg.close(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

const backupsOf = (rel) => {
  const dir = path.join(app, '.claude/ukit/.ukit/backups', path.dirname(rel));
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith(`${path.basename(rel)}.`)).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')) : [];
};

describe('b48 l5 ordinary ukit update from an installed older UKit', () => {
  it('V5-13:301 [Verify Managed retirement and migration] one active owner is left after the ordinary update and the owner edit survives', () => {
    expect(S.update.code, S.update.out).toBe(0);
    expect([RETIRED, RETIRED_HOOK].map((f) => S.ownedBefore[f] !== undefined && read(app, f) === null)).toEqual([true, true]);
    expect(read(app, LIVE_CHANGED)).toBe(read(fresh, LIVE_CHANGED));
    expect(read(app, LIVE_CHANGED)).not.toBe(S.liveOld);
    expect(read(app, RETIRED_EDITED)).toBe(S.edited);
  });

  it('V5-13:308 Capture one active canonical owner with safe ordinary update by the ledger records of that very update', () => {
    expect([S.before.version, S.after.version]).toEqual([OLD, lab.cand.version]);
    expect(Date.parse(S.after.installedAt)).toBeGreaterThan(Date.parse(S.before.installedAt));
    const t = Object.fromEntries(S.after.tombstones.map((e) => [e.p, e]));
    expect(t[RETIRED]).toMatchObject({ h: hash(S.retiredText), v: lab.cand.version });
    expect(t[RETIRED_HOOK]).toMatchObject({ h: S.ownedBefore[RETIRED_HOOK], v: lab.cand.version });
    expect(S.ownedAfter[RETIRED]).toBeUndefined();
    expect(backupsOf(RETIRED)).toEqual([S.retiredText]);
  });

  it('V5-13:309 V5-13:317 V5-13:316 Inspect real case selection: unmodified retired files go, an edited one and a never-owned namesake stay', () => {
    const ran = S.update.out;
    expect(ran).toContain('Pruned 2 obsolete managed path(s)');
    expect(ran).toMatch(/kept: owner-modified retired skill testing-anti-patterns, replaced by test-driven-development/);
    expect(ran).not.toMatch(/frontend-design/);
    expect(read(app, '.claude/skills/frontend-design/SKILL.md')).toBe(OWNER['.claude/skills/frontend-design/SKILL.md']);
    const gone = Object.keys(S.ownedBefore).filter((p) => { try { fs.lstatSync(path.join(app, p)); return false; } catch { return true; } });
    expect(gone.sort()).toEqual([RETIRED_HOOK, RETIRED].sort());
  });

  it('V5-13:385 V5-13:381 V5-13:313 no active stale duplicate is left: every adapter tree equals a first install except the kept owner files', () => {
    const extra = [...Object.keys(OWNER), RETIRED_EDITED, '.claude/settings.json'];
    for (const dir of ADAPTERS) {
      const a = tree(app, dir); const b = tree(fresh, dir);
      expect(Object.keys(b).length, dir).toBeGreaterThan(0);
      expect(differing(a, b).filter((f) => !extra.includes(f)), dir).toEqual([]);
    }
    const commands = Object.values(readJson(path.join(app, '.claude/settings.json')).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
    const freshCommands = Object.values(readJson(path.join(fresh, '.claude/settings.json')).hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
    expect(commands.filter((c) => !freshCommands.includes(c))).toEqual(['sh .claude/hooks/acme-hook.sh']);
    expect(commands.length).toBe(freshCommands.length + 1);
  });

  it('V5-13:246 V5-13:211 user extension ownership is recognized for a skill, agent, command, hook, adapter file and setting', async () => {
    for (const [rel, text] of Object.entries(OWNER)) expect([rel, read(app, rel), S.ownedAfter[rel]]).toEqual([rel, text, undefined]);
    const s = readJson(path.join(app, '.claude/settings.json'));
    expect(s.env.ACME).toBe('kept');
    expect(JSON.stringify(s.hooks.SessionStart)).toContain('acme-hook.sh');
    const copy = path.join(base, 'main', 'gone', 'app');
    fs.cpSync(app, copy, { recursive: true, verbatimSymlinks: true });
    const un = await w.ukit(copy, ['uninstall']);
    expect(un.code, un.out).toBe(0);
    expect(read(copy, LIVE_CHANGED)).toBeNull();
    for (const [rel, text] of Object.entries(OWNER)) expect([rel, read(copy, rel)]).toEqual([rel, text]);
    expect(JSON.parse(read(copy, '.claude/settings.json') ?? 'null')).toEqual({ env: { ACME: 'kept' }, hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'sh .claude/hooks/acme-hook.sh' }] }] } });
    const plain = path.join(base, 'main', 'gone2', 'app');
    fs.cpSync(fresh, plain, { recursive: true, verbatimSymlinks: true });
    expect((await w.ukit(plain, ['uninstall'])).code).toBe(0);
    expect(read(plain, '.claude/settings.json')).toBeNull(); // nothing of the owner's in it: the file goes
  });

  it('V5-13:252 the ownership inventory is right after the supported update: every entry is on disk with its recorded bytes', () => {
    const inv = Object.entries(S.ownedAfter);
    const wrong = inv.filter(([p, h]) => { try { return h && !fs.lstatSync(path.join(app, p)).isSymbolicLink() && hash(fs.readFileSync(path.join(app, p))) !== h; } catch { return true; } }).map(([p]) => p);
    const editedLater = ['.claude/settings.json'];
    expect(wrong.filter((p) => !editedLater.includes(p))).toEqual([]);
    expect(differing(S.ownedAfter, owned(fresh)).filter((p) => S.ownedAfter[p] === undefined || owned(fresh)[p] === undefined)).toEqual([]);
  });

  it('V5-13:109 Follow updater, managed provenance and superseded paths from the installed entry point to the owning caller', () => {
    const out = S.update.out;
    const at = ['Version before update: ' + OLD, 'Project snapshot saved', `Running: npm install -g ${PKG}`, `Updated: ${OLD} -> ${lab.cand.version}`, 'Refreshing this project: ukit install', 'Pruned 2 obsolete', 'Update complete'].map((m) => out.indexOf(m));
    expect(at.every((n) => n >= 0), out).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(w.globalVersion()).toBe(lab.cand.version);
    const cli = readJson(path.join(app, '.ukit/storage/cli.json'));
    expect(fs.realpathSync(cli.binPath ?? cli.bin)).toBe(fs.realpathSync(path.join(w.pkg, 'bin/ukit')));
    expect(lab.reg.log.some((u) => u.endsWith(`-/${lab.cand.version}.tgz`))).toBe(true);
  });

  it('V5-15:252 V5-13:251 confirm project and master binding behaves correctly after the supported update', async () => {
    expect(S.capture.code, S.capture.out).toBe(0);
    const r = await w.ukit(app, ['mission', '--session', 'own', 'restore']);
    expect(r.out).toContain('Fix the alphaOne rounding defect and keep the CSV header stable');
    // the update removed a hook and changed a Skill; the bound mission and the unaffected index command keep working
    expect([read(app, RETIRED_HOOK), read(app, LIVE_CHANGED) === S.liveOld]).toEqual([null, false]);
    const q = spawnSync(process.execPath, [path.join(app, '.claude/ukit/index/query-index.mjs'), 'alphaOne'], { cwd: app, env: w.env, encoding: 'utf8', timeout: 60_000 });
    expect([q.status, /src\/a\.js/.test(q.stdout)]).toEqual([0, true]);
    const other = await w.ukit(fresh, ['mission', '--session', 'own', 'restore']);
    expect(other.out).not.toContain('alphaOne rounding');
  });

  it('V5-13:314 Reevaluate one active canonical owner when material inputs change: a newer version retires and changes more files', async () => {
    const newer = '99.0.0';
    const ref = '.claude/skills/technical-intelligence/references/evidence-plan-template.md';
    expect(read(app, ref)).not.toBeNull();
    const tgz = repack(base, lab.cand.pkg, newer, (dir) => {
      fs.appendFileSync(path.join(dir, 'template_project', LIVE_CHANGED), '\nnewest line\n');
      const m = path.join(dir, 'manifests/platform.full.yaml');
      const text = fs.readFileSync(m, 'utf8');
      const cut = text.replace(/\n {2}- id: technical-intelligence-ref-evidence-plan\n[\s\S]*?(?=\n {2}- id: )/, '');
      if (cut === text) throw new Error('manifest entry not found');
      fs.writeFileSync(m, cut);
    });
    lab.reg.published[PKG].push({ version: newer, tgz, manifest: lab.manifest });
    const r = await w.ukit(app, ['update']);
    expect(r.code, r.out).toBe(0);
    const now = ledger(app);
    expect([now.version, read(app, LIVE_CHANGED).endsWith('newest line\n'), read(app, ref)]).toEqual([newer, true, null]);
    expect(now.tombstones.find((t) => t.p === ref)).toMatchObject({ v: newer });
    expect(now.tombstones.find((t) => t.p === RETIRED)).toMatchObject({ v: lab.cand.version });
    expect(owned(app)[LIVE_CHANGED]).toBe(hash(read(app, LIVE_CHANGED)));
    expect(read(app, RETIRED_EDITED)).toBe(S.edited);
  }, 120_000);
});
