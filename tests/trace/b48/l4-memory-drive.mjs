// One project installed by this tree's bin/ukit in an isolated HOME and CODEX_HOME, driven through its own commands and hooks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { envFor, hook, mission, mkProject, mkWorld, planOf, prompt, sh, ukit, walk, sha256 } from '../../../scripts/e2e/lib/update-world.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
export const src = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
export const json = (f) => JSON.parse(src(f));
export const CAP = json('docs/release/evidence/v5-b48-l4-memory-journey.json'); export const S = CAP.scenarios;
export const EXP = json('docs/release/evidence/v5-b48-l4-memory-expectations.json');
export function world(prefix) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); const w = mkWorld(base, 'w'); fs.mkdirSync(path.join(w.home, 'Documents'), { recursive: true }); fs.mkdirSync(path.join(w.prefix, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 });
  const install = (name) => { const d = mkProject(w, name); const r = ukit(w, d, ['install']); if (r.exit !== 0) throw new Error(r.out); return d; };
  return { base, w, install, close: () => { try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 400 }); } catch { /* a detached index refresh of the product is still writing; the run root is removed later */ } } };
}
export const at = (w, p) => ({
  mem: (...a) => ukit(w, p, ['memory', ...a]),
  explain: (q) => JSON.parse(ukit(w, p, ['memory', 'recall', q, '--explain', '--json']).stdout),
  route: (q) => sh('node', ['.claude/ukit/index/route-task.mjs', q], { cwd: p, env: envFor(w) }).out.match(/^previous-context: .*/m)?.[0] ?? '',
  mis: (s, ...a) => mission(w, p, s, a), hook: (e, t, x) => hook(w, p, e, t, x), prompt: (s, t) => prompt(w, p, s, t), plan: (s) => planOf(w, p, s),
  approve: (text) => { ukit(w, p, ['memory', 'propose', text]); const pc = ukit(w, p, ['memory', 'list', '--pending']).out.match(/^(\S+) \[/m)[1]; ukit(w, p, ['memory', 'approve', pc]); return JSON.parse(fs.readFileSync(path.join(p, '.ukit/storage/memory/v2/records.json'), 'utf8')).records.find((r) => r.text === text).id; },
  tree: () => Object.fromEntries(walk(p).filter((f) => fs.statSync(f).isFile()).map((f) => [path.relative(p, f), sha256(fs.readFileSync(f))])),
});
export const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();

// Three goals about memory, each proved only by a program that asks the memory itself: a move, a corrected note, a relevant answer.
export function gateDrive() {
  const { base, w, install, close } = world('l4-mgate-'); const o = { base, close }; const p = install('gate'); o.world = [w, p]; const m = at(w, p); const id = 's-g'; const doc = path.join(p, 'docs/MEMORY.md');
  m.approve('The shop release train leaves on Tuesday at nine'); m.approve('The shop window display changes on the first of the month'); fs.appendFileSync(doc, '- The api port is 8080\n');
  const old = path.join(base, 'old/harbor'); const q = install('harbor'); at(w, q).approve('The dock crane is serviced on Monday'); fs.mkdirSync(path.dirname(old), { recursive: true }); const movedTo = path.join(base, 'moved/harbor'); fs.mkdirSync(path.dirname(movedTo), { recursive: true }); fs.cpSync(q, old, { recursive: true }); fs.renameSync(q, movedTo); ukit(w, movedTo, ['install']);
  const PORT = 'which api port'; const TRAIN = 'when does the release train leave'; const CRANE = 'when is the dock crane serviced';
  const cases = { p8080: [['.', PORT, '8080']], p8181: [['.', PORT, '8181', '8080']], first: [['.', TRAIN, 'first of the month']], train: [['.', TRAIN, 'Tuesday at nine', 'window display']], copy: [[old, CRANE, 'on Monday']], move: [[movedTo, CRANE, 'on Monday'], [old, CRANE, '', 'Monday']] };
  fs.writeFileSync(path.join(p, 'check.js'), `const cases=${JSON.stringify(cases)};let bad=0;for(const [dir,ask,want,not] of cases[process.argv[2]]){const r=require('node:child_process').spawnSync('ukit',['memory','recall',ask],{encoding:'utf8',cwd:dir});console.log(r.stdout);if(r.status!==0||!r.stdout.includes(want)||(not&&r.stdout.includes(not)))bad=1}process.exit(bad);\n`);
  m.hook('SessionStart', '', { session_id: id, source: 'startup' });
  const look = (...ids) => ({ close: m.mis(id, 'close-check'), ac: Object.fromEntries(ids.map((x) => [x, JSON.parse(m.mis(id, 'detail', x).stdout)])) });
  const verify = (ac, ...a) => m.mis(id, 'verify', ac, 'test', ...a, '--run', '--files', 'docs/MEMORY.md'); o.verify = verify; o.look = look; o.m = m; o.p = p; o.doc = doc;
  m.prompt(id, 'fix the api port rule in docs/MEMORY.md'); o.one = look('AC-1');
  o.typed = m.mis(id, 'verify', 'AC-1', 'test', 'the corrected note is what a lookup returns'); o.logOnly = m.mis(id, 'verify', 'AC-1', 'test', 'docs/STATUS.md'); o.afterTyped = look('AC-1');
  o.fresh = verify('AC-1', 'node', 'check.js', 'p8080'); o.freshClosed = look('AC-1');
  fs.writeFileSync(path.join(p, 'notes.txt'), 'unrelated\n'); o.unrelated = look('AC-1');
  fs.writeFileSync(doc, fs.readFileSync(doc, 'utf8').replace('8080', '8181')); o.stale = look('AC-1'); o.oldCheck = verify('AC-1', 'node', 'check.js', 'p8080'); o.redo = verify('AC-1', 'node', 'check.js', 'p8181'); o.redone = look('AC-1');
  m.prompt(id, 'also fix the release train rule in docs/MEMORY.md so that the lookup answers it'); o.newRequirement = look('AC-1', 'AC-2');
  o.wrongRelevance = verify('AC-2', 'node', 'check.js', 'first'); o.afterWrong = look('AC-2'); o.relevance = verify('AC-2', 'node', 'check.js', 'train'); o.relevanceClosed = look('AC-2');
  m.prompt(id, 'also fix the move of project harbor in docs/MEMORY.md so that only the moved project keeps its rules'); o.moveOpen = look('AC-3');
  o.copyClaim = verify('AC-3', 'node', 'check.js', 'copy'); o.afterCopyClaim = look('AC-3');
  o.move = verify('AC-3', 'node', 'check.js', 'move'); o.moveClosed = look('AC-1', 'AC-2', 'AC-3'); o.receipts = JSON.parse(m.mis(id, 'detail', 'AC-3').stdout).evidence;
  o.again = verify('AC-1', 'node', 'check.js', 'p8181'); o.allClosed = look('AC-1', 'AC-2', 'AC-3');
  // the same proofs read as if they had been made on another platform, then put back
  const store = path.join(p, '.ukit/storage/mission'); const held = walk(store).filter((f) => fs.statSync(f).isFile() && fs.readFileSync(f, 'utf8').includes(`"platform":"${process.platform}"`)); const was = held.map((f) => fs.readFileSync(f, 'utf8')); held.forEach((f, i) => fs.writeFileSync(f, was[i].replaceAll(`"platform":"${process.platform}"`, '"platform":"plan9"'))); o.otherEnv = m.mis(id, 'close-check'); held.forEach((f, i) => fs.writeFileSync(f, was[i])); o.envBack = m.mis(id, 'close-check'); o.envFiles = held.length;
  return o;
}

export function recoveryDrive() {
  const { base, w, install, close } = world('l4-mrec-'); const p = install('rec'); const sib = install('sib'); const m = at(w, p); const n = at(w, sib); const id = 's-r'; const o = { base, close, p, m };
  const view = (s) => { const j = m.plan(s); return j && { nextStep: j.nextStep, milestones: j.milestones.map((x) => `${x.id}:${x.status}`), blockers: j.blockers.map((b) => b.id) }; };
  const cycle = (source, s) => { m.hook('PreCompact', '', { session_id: id, trigger: 'auto' }); return m.hook('SessionStart', '', { session_id: s, source }); }; const text = (l) => l.map((x) => x.out).join('\n');
  o.nothing = { restore: m.mis('s-none', 'restore'), start: text(m.hook('SessionStart', '', { session_id: 's-none', source: 'compact' })) };
  m.hook('SessionStart', '', { session_id: id, source: 'startup' }); m.prompt(id, 'fix the totals bug in a.js without touching docs'); const f = path.join(base, 'plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'fix the acme totals', milestones: [{ id: 'M1', title: 'fix a.js' }, { id: 'M2', title: 'docs' }] })); m.mis(id, 'plan', 'set', f); m.mis(id, 'plan', 'milestone', 'M1', 'done', 'npm test exit 0');
  m.mis(id, 'plan', 'blocker', 'set', 'net', 'mirror unreachable', 'mirror answers on port 443'); o.before = view(id); const t0 = m.tree(); const s0 = n.tree(); o.compact = cycle('compact', id); o.text = text(o.compact); o.after = view(id); o.other = text(cycle('resume', 's-new')); o.otherView = view('s-new'); o.restore = m.mis('s-new', 'restore'); o.changed = changed(t0, m.tree()); o.sibling = changed(s0, n.tree()); o.siblingRestore = n.mis(id, 'restore');
  // the plan file is gone or damaged: nothing is invented and the session still starts
  m.prompt(id, 'STOP. dừng lại ngay, đừng làm gì thêm'); o.stopped = { text: text(cycle('compact', id)), view: view(id), start: m.mis(id, 'dispatch', 'start', 'd-9', 'more') }; m.prompt(id, 'tiếp tục làm milestone M2'); m.mis(id, 'plan', 'blocker', 'clear', 'net'); o.resumed = view(id);
  o.claimed = m.mis(id, 'plan', 'milestone', 'M2', 'done'); o.afterClaim = view(id); o.closeCheck = m.mis(id, 'close-check'); return o;
}
export const METHOD = json('docs/release/evidence/v5-b48-l4-memory-method.json');
export const CHANGE = json('docs/release/evidence/v5-b48-l4-change-record.json');
export const row = (id) => { const [r, n] = id.split(':'); return json(`docs/release/v5-trace/${r}.json`).requirements.find((x) => String(x.id) === n); };
export const NONE = '[UKit] No relevant memory context found.\n';
