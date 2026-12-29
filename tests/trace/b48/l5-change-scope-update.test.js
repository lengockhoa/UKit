// @test-size large
// b48 lane 5: the retirement change of 2026-12-22 (retry after a rolled-back update, uninstall that keeps the owner's
// settings) against its contract: every recorded part is taken out once from the packed UKit and must cost a clause.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edit } from './l5-cargo.js';
import { REPO, mkBase, packPrefix, project, readJson, ukit } from './l5-installed.js';

const [CHANGE] = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-change-scope.json')).changes.retirement;
const DIFF = 'src/core/diffPlan.js'; const UN = 'src/core/uninstall.js'; const JOURNAL = 'src/core/installJournal.js'; const SAFE = 'src/core/updateSafety.js';
const SETTINGS = '.claude/settings.json';
let base; let prefix; let pristine; let n = 0;
beforeAll(() => { base = mkBase('scopeup'); prefix = packPrefix(base); pristine = project(base, 'pristine', { 'package.json': '{"name":"p"}\n' }, prefix); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const removed = (change) => {
  const root = path.join(base, `u${n += 1}`); fs.cpSync(pristine, root, { recursive: true, verbatimSymlinks: true });
  const f = path.join(root, SETTINGS); change(f, root);
  const r = ukit(prefix, root, ['uninstall']); if (r.status !== 0) throw new Error(r.stderr);
  const text = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; let json = null; try { json = JSON.parse(text); } catch { /* kept as text */ }
  return { text, json, root };
};
const withSettings = (fn) => removed((f) => { const s = readJson(f); fn(s); fs.writeFileSync(f, JSON.stringify(s, null, 2)); });
/** A rolled-back update, through the installed module the update command uses. */
const rolledBack = () => {
  const root = path.join(base, `r${n += 1}`); fs.cpSync(pristine, root, { recursive: true, verbatimSymlinks: true });
  const code = `const [root, pkg] = process.argv.slice(1); const fs = await import('node:fs'); const J = root + '/.claude/ukit/.ukit/install.journal.json';
const m = await import(pkg + '/src/core/updateSafety.js'); const w = (p) => fs.writeFileSync(J, JSON.stringify({ schemaVersion: 1, status: 'in-progress', phase: 'prune', pruned: p }));
w([{ p: 'earlier.md', done: true }, { p: 'planned.md', done: false }]);
const s = await m.createUpdateSnapshot({ projectRoot: root, previousGlobalVersion: '1.0.0' });
w([{ p: 'earlier.md', done: true }, { p: 'planned.md', done: true }, { p: 'now.md', done: true }]);
const r = await m.restoreUpdateSnapshot({ projectRoot: root, snapshotDir: s.dir });
console.log(JSON.stringify({ ok: r.ok, pruned: JSON.parse(fs.readFileSync(J, 'utf8')).pruned.map((e) => e.p) }));`;
  return JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', code, root, prefix.pkg], { env: prefix.env, encoding: 'utf8', timeout: 60_000 }).stdout);
};
const OWN_HOOK = { hooks: [{ type: 'command', command: 'sh ./mine.sh' }] };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const CLAUSES = {
  'untouched settings go with UKit': () => removed(() => {}).text === null,
  'an owner hook stays, every UKit hook goes': () => same(withSettings((s) => { s.hooks.SessionStart.push(OWN_HOOK); }).json, { hooks: { SessionStart: [OWN_HOOK] } }),
  'an owner variable stays, shipped ones go': () => same(withSettings((s) => { s.env = { ...s.env, ACME: '1' }; }).json, { env: { ACME: '1' } }),
  'an owner permission stays, shipped ones go': () => same(withSettings((s) => { s.permissions ??= {}; s.permissions.deny = [...(s.permissions.deny ?? []), 'Bash(acme:*)']; }).json, { permissions: { deny: ['Bash(acme:*)'] } }),
  'an owner key stays': () => same(withSettings((s) => { s.acme = { a: 1 }; }).json, { acme: { a: 1 } }),
  'a file that cannot be read as settings is left as it is': () => removed((f) => fs.writeFileSync(f, '{ mine')).text === '{ mine',
  'settings reformatted by the owner without own entries go': () => removed((f) => fs.writeFileSync(f, JSON.stringify(readJson(f)))).text === null,
  'a folder linked from elsewhere is not rewritten': () => { let out; removed((f, root) => { const s = readJson(f); s.acme = 1; fs.writeFileSync(f, JSON.stringify(s)); out = path.join(base, `linked${n}`); fs.renameSync(path.join(root, '.claude'), out); fs.symlinkSync(out, path.join(root, '.claude')); }); const s = readJson(path.join(out, 'settings.json')); return s.acme === 1 && Boolean(s.hooks); },
  'after a rollback only deletions of an earlier run stay recorded': () => same(rolledBack(), { ok: true, pruned: ['earlier.md'] }),
};
const CUTS = [
  ['hook owner', DIFF, '.filter((h) => !isUkitManagedHook(h, names)) }))', ' }))'], ['empty hooks', DIFF, 'if (kept.length > 0) hooks[event] = kept;', 'hooks[event] = kept;'],
  ['shipped env', DIFF, '.filter(([k, v]) => (k in (template.env ?? {})\n        ? unchanged.has(k)\n        : owned.has(k) || !(k in gatewayDefaults && String(gatewayDefaults[k]) === String(v)))));', ');'],
  ['permission items', DIFF, 'const own = pValue.filter((item) => !(Array.isArray(shipped) ? shipped : []).some((t) => same(t, item)));', 'const own = pValue;'],
  ['other keys', DIFF, '    } else if (had.has(key) || !(key in template) || !(same(value, template[key]) || same(value, shippedDefaults?.[key] ?? null))) {', '    } else if (true) {'],
  ['unreadable', DIFF, "  const template = parseSettingsJson(templateContent);\n  if (!current || !template) return currentContent;\n  const same", "  const template = parseSettingsJson(templateContent);\n  if (!current || !template) return null;\n  const same"],
  ['nothing left', DIFF, 'return Object.keys(left).length > 0 ? `${JSON.stringify(left, null, 2)}\\n` : null;', 'return `${JSON.stringify(left, null, 2)}\\n`;'],
  ['edited file', UN, 'const settingsEdited = preservedOwnerEdited.indexOf(settingsAbs);', 'const settingsEdited = -1;'],
  ['edited file without own entries', UN, 'if (text === null && settingsEdited !== -1) {', 'if (false) {'],
  ['the write', UN, '    await writeFileAtomic(settingsAbs, settingsRewrite);', ''], ['linked parent', UN, 'if (settingsRewrite !== null && await hasSymlinkedParent(projectRoot, settingsAbs)) {', 'if (false) {'],
  ['rewind', JOURNAL, 'pruned: data.pruned.filter((e) => keep.has(e?.p)) });', 'pruned: data.pruned });'], ['called on restore', SAFE, '  await rewindJournalPrunes(path.join(projectRoot, INSTALL_META_REL), manifest.prunedBefore ?? []);', ''],
  ['earlier deletions', SAFE, 'const manifest = { version: 1, createdAt: new Date(now).toISOString(), previousGlobalVersion, files, prunedBefore };', 'const manifest = { version: 1, createdAt: new Date(now).toISOString(), previousGlobalVersion, files };'],
];
const broken = () => Object.entries(CLAUSES).filter(([, fn]) => { try { return fn() !== true; } catch { return true; } }).map(([name]) => name);
const code = (h) => h.added.filter((l) => !/^\s*(\/\/|\*|\/\*|import |\w+,$|$)/.test(l)).join('\n');

describe.skipIf(process.platform === 'win32')('b48 l5: the retirement change is as large as its contract needs', () => {
  it('V5-13:113 every part of the recorded change is needed by a clause, and nothing outside its four owners was touched', () => {
    expect(CHANGE.commit).toMatch(/^f8adfabf/); expect(CHANGE.files.map((f) => [f.status, f.file])).toEqual([DIFF, JOURNAL, UN, SAFE].map((f) => ['M', f]));
    const parts = CHANGE.hunks.filter((h) => /\w/.test(code(h))); expect(parts.length).toBeGreaterThan(4);
    expect(parts.filter((h) => !CUTS.some(([, file, from]) => file === h.file && from.split('\n').some((l) => l.trim() && code(h).includes(l.trim())))).map((h) => `${h.file}: ${code(h).slice(0, 100)}`)).toEqual([]);
    expect(broken()).toEqual([]);
    const seen = {};
    for (const [name, file, from, to] of CUTS) { const f = path.join(prefix.pkg, file); const good = fs.readFileSync(f, 'utf8'); edit(prefix.pkg, file, [from, to]); try { seen[name] = broken(); } finally { fs.writeFileSync(f, good); } }
    expect(Object.entries(seen).filter(([, b]) => b.length === 0).map(([name]) => name)).toEqual([]);
  }, 580_000);
});
