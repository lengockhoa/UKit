// The committed capture of the real `ukit update` journey, the expectations written before it, and one live drive of this
// tree's own bin/ukit (install, owner edits, tasks, STOP, second install, interruption) that reproduces the same properties.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { META, JOURNAL, changedPaths, envFor, exists, hook, killTree, mission, mkProject, mkWorld, planOf, prompt, readJson, readText, sh, spawnJob, tree, ukit, walk, sha256, alive } from '../../../scripts/e2e/lib/update-world.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
const ev = (n) => readJson(path.join(REPO, 'docs/release/evidence', n));
export const CAP = ev('v5-b48-l4-update-journey.json');
export const EXP = ev('v5-b48-l4-update-expectations.json');
export const METHOD = ev('v5-b48-l4-update-method.json');
export const CHANGE = ev('v5-b48-l4-change-record.json');
export const S = CAP.scenarios;
export const UPDATES = [S.v4, S.latest];
export const POINTS = Object.values(S.interrupted.points);
export const src = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
export const row = (id) => { const [r] = id.split(':'); return readJson(path.join(REPO, `docs/release/v5-trace/${r}.json`)).requirements.find((x) => x.id === id || `${r}:${x.id}` === id); };
export const change = (slice) => CHANGE.changes.find((c) => c.slice === slice);

const EDITED = '.claude/skills/delivery/SKILL.md';
const owner = (p) => ({
  files: Object.fromEntries(['docs/PROJECT.md', 'PROJECT_IMPORTANT.md', '.claude/settings.local.json', '.claude/skills/acme-release-notes/SKILL.md', 'a.js', 'owner.txt'].map((f) => [f, exists(path.join(p, f)) ? sha256(fs.readFileSync(path.join(p, f))) : null])),
  env: readJson(path.join(p, '.claude/settings.json'))?.env?.ACME_OWNER ?? null, allow: (readJson(path.join(p, '.claude/settings.json'))?.permissions?.allow || []).includes('Bash(acme-tool:*)'),
  section: readText(path.join(p, 'CLAUDE.md')).includes('acme owner line 5521'),
  backups: walk(path.join(p, '.claude/ukit/.ukit/backups')).filter((f) => readText(f).includes('acme managed edit 3141')).length,
});
const tasks = (w, p, s) => ({ plan: planOf(w, p, s), jobs: mission(w, p, s, ['job', 'status']).out, guard: mission(w, p, s, ['guard', 'npm publish']) });

let made;
/** One real run per test file; `close()` ends its job process and removes the world. */
export function drive() {
  if (made) return made;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-upd-'))); const w = mkWorld(base, 'w'); const o = { w };
  fs.mkdirSync(path.join(w.prefix, 'bin')); fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 });
  const seed = (name) => {
    const p = mkProject(w, name); fs.mkdirSync(path.join(p, 'docs')); fs.writeFileSync(path.join(p, 'docs/PROJECT.md'), '# acme notes 7719\n'); fs.writeFileSync(path.join(p, 'owner.txt'), 'keep me\n');
    const r = ukit(w, p, ['install']); const s = readJson(path.join(p, '.claude/settings.json'));
    s.env = { ...s.env, ACME_OWNER: 'owner-7788' }; s.permissions = { ...s.permissions, allow: [...(s.permissions?.allow || []), 'Bash(acme-tool:*)'] }; fs.writeFileSync(path.join(p, '.claude/settings.json'), JSON.stringify(s, null, 2));
    fs.writeFileSync(path.join(p, '.claude/settings.local.json'), '{"env":{"ACME_LOCAL":"1"}}\n'); fs.mkdirSync(path.join(p, '.claude/skills/acme-release-notes'), { recursive: true }); fs.writeFileSync(path.join(p, '.claude/skills/acme-release-notes/SKILL.md'), '---\nname: acme-release-notes\ndescription: acme release notes\n---\n# acme\n');
    fs.appendFileSync(path.join(p, 'CLAUDE.md'), '\n## Acme\nacme owner line 5521\n'); fs.appendFileSync(path.join(p, EDITED), '\nacme managed edit 3141\n'); return { p, r };
  };
  const { p, r } = seed('app'); o.p = p; o.first = r; o.pid = spawnJob();
  o.close = () => { killTree(o.pid); fs.rmSync(base, { recursive: true, force: true }); made = undefined; };
  const plan = path.join(base, 'plan.json'); fs.writeFileSync(plan, JSON.stringify({ objective: 'ship acme release', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'ship' }] }));
  hook(w, p, 'SessionStart', '', { session_id: 'sa', source: 'startup' }); prompt(w, p, 'sa', 'finish the acme release in a.js'); mission(w, p, 'sa', ['plan', 'set', plan]); mission(w, p, 'sa', ['plan', 'milestone', 'M1', 'done', 'built']);
  mission(w, p, 'sa', ['dispatch', 'start', 'd-1', 'review a.js']); mission(w, p, 'sa', ['job', 'start', 'job-1', 'sleep 3000', '--pid', String(o.pid)]);
  o.before = { owner: owner(p), tasks: tasks(w, p, 'sa'), ledger: readJson(path.join(p, META)) };
  o.second = ukit(w, p, ['install']); o.after = { owner: owner(p), tasks: tasks(w, p, 'sa'), ledger: readJson(path.join(p, META)), journal: exists(path.join(p, JOURNAL)), alive: alive(o.pid) };
  const t = tree(p); o.third = ukit(w, p, ['install']); o.thirdChanged = changedPaths(t, tree(p)); o.backupsAfterThird = owner(p).backups;
  prompt(w, p, 'sa', 'STOP. dừng lại ngay, đừng làm gì thêm'); o.stopped = tasks(w, p, 'sa'); o.fourth = ukit(w, p, ['install']); o.stoppedAfter = { ...tasks(w, p, 'sa'), dispatch: mission(w, p, 'sa', ['dispatch', 'start', 'd-2', 'more work']) };
  const b = seed('cut'); o.cut = { before: owner(b.p) }; o.cut.run = ukit(w, b.p, ['install'], { env: { UKIT_TEST_FAULT_AT: 'apply' } }); o.cut.journal = readJson(path.join(b.p, JOURNAL)); o.cut.doctor = ukit(w, b.p, ['doctor']);
  o.cut.rerun = ukit(w, b.p, ['install']); o.cut.after = owner(b.p); o.cut.journalLeft = exists(path.join(b.p, JOURNAL)); o.cut.ledger = readJson(path.join(b.p, META)); o.cut.doctorAfter = ukit(w, b.p, ['doctor']);
  fs.rmSync(path.join(b.p, META)); o.cut.noRecord = { doctor: ukit(w, b.p, ['doctor']), status: ukit(w, b.p, ['status']) };
  ukit(w, b.p, ['install']); const bin = path.join(b.p, '.claude/ukit/native', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'); const good = exists(bin) ? sha256(fs.readFileSync(bin)) : null; if (good) fs.appendFileSync(bin, 'x');
  o.damaged = { packaged: good !== null, doctor: ukit(w, b.p, ['doctor']), install: ukit(w, b.p, ['install']), doctorAfter: ukit(w, b.p, ['doctor']) }; o.damaged.same = good !== null && sha256(fs.readFileSync(bin)) === good;
  return (made = o);
}
