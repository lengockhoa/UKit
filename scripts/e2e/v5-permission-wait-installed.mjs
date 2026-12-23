#!/usr/bin/env node
// Repo-only observation harness (V5-14): one operation waits for the owner's permission while the other work of the same
// goal goes on, through the `ukit mission` CLI and the Claude hooks of an INSTALLED package. Every row keeps what the
// process printed, plus the plan state read back through `plan json`. No model and no network take part.
//   node scripts/e2e/v5-permission-wait-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out file.json]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, installSpec, ukit } from './v5-guard-installed.mjs';

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export const REQUEST = 'publish guard-demo 1.0.1 to npm, fix the typo in src/label.js and mention it in NOTES.md';
export const MILESTONES = [
  { id: 'M1', title: 'publish 1.0.1', status: 'ready' },
  { id: 'M2', title: 'fix the typo in src/label.js', status: 'ready' },
  { id: 'M3', title: 'mention the fix in NOTES.md', status: 'ready', after: ['M2'] },
  { id: 'M4', title: 'announce 1.0.1', status: 'ready', after: ['M1'] },
];

export function drivePermissionWait(inst) {
  const P = inst.project; const store = path.join(P, '.ukit', 'storage', 'mission'); const rows = {};
  const m = (sid, ...a) => ukit(inst, ['mission', ...a, '--session', sid]);
  const must = (sid, ...a) => { const r = m(sid, ...a); if (r.exit !== 0) throw new Error(`${a.join(' ')}: ${r.out}`); return r; };
  const state = (sid = 'a') => {
    const s = JSON.parse(must(sid, 'plan', 'json').out); const next = s.next ?? s.nextStep;
    return { next, objective: s.objective, milestones: Object.fromEntries((s.milestones ?? s.plan?.milestones ?? []).map((x) => [x.id, x.status])), blockers: (s.blockers ?? []).map((b) => ({ id: b.id, milestone: b.milestone || null })), mutations: (s.mutations ?? []).map((x) => ({ id: x.id, status: x.status })) };
  };
  const mission = () => JSON.parse(fs.readFileSync(path.join(store, 'active.json'), 'utf8')).activeMissionId;
  const row = (id, sid, ...a) => { const r = a.length ? m(sid, ...a) : { exit: 0, out: '' }; rows[id] = { session: sid, cmd: a.join(' '), exit: r.exit, out: r.out, mission: mission(), controller: m(sid, 'controller', 'status').out, state: state(sid) }; return rows[id]; };
  const plan = (extra = {}, milestones = MILESTONES) => { fs.writeFileSync(path.join(P, 'plan-input.json'), JSON.stringify({ objective: REQUEST, revision: 'r1', releaseGates: ['release-verify', 'review', 'release-grant'], milestones, ...extra })); return m('a', 'plan', 'set', 'plan-input.json'); };
  const edit = (rel, from, to) => JSON.parse(spawnSync(process.execPath, [path.join(P, '.claude/ukit/index/safe-patch.mjs'), '--file', rel, '--anchor', from, '--old', from, '--new', to, '--json'], { timeout: 180_000, cwd: P, env: inst.env, encoding: 'utf8' }).stdout).status;
  fs.mkdirSync(path.join(P, 'src'), { recursive: true }); fs.writeFileSync(path.join(P, 'src/label.js'), 'export const label = () => "Repot";\n'); fs.writeFileSync(path.join(P, 'NOTES.md'), '# Notes\n\nnothing yet\n');
  git(inst, 'add', 'src', 'NOTES.md'); git(inst, 'commit', '-qm', 'fixture'); const head = git(inst, 'rev-parse', 'HEAD').stdout.trim();

  must('a', 'capture', REQUEST); if (plan().exit !== 0) throw new Error('plan set');
  must('a', 'plan', 'candidate', head, '1.0.1'); must('a', 'controller', 'acquire');
  must('a', 'plan', 'evidence', 'release-verify', 'run-1'); must('a', 'plan', 'evidence', 'review', 'review-1', 'APPROVED');
  row('waiting', 'a', 'plan', 'blocker', 'set', 'B1', 'publish needs the owner grant', 'owner grants 1.0.1', '--milestone', 'M1');
  row('waiting-publish', 'a', 'guard', 'npm publish'); row('waiting-other-command', 'a', 'guard', 'npm test');
  // the independent work really happens while the publish waits
  rows['independent-edit'] = { status: edit('src/label.js', 'Repot', 'Report'), sha: sha(path.join(P, 'src/label.js')) };
  row('independent-1', 'a', 'plan', 'milestone', 'M2', 'done');
  rows['dependent-edit'] = { status: edit('NOTES.md', 'nothing yet', 'label typo fixed'), sha: sha(path.join(P, 'NOTES.md')) };
  row('independent-2', 'a', 'plan', 'milestone', 'M3', 'done');
  // concrete limits: controller, owner, operation
  row('other-session-reads', 'b', 'plan', 'show'); row('other-session-effect', 'b', 'plan', 'intent', 'publish', 'npm publish', 'guard-demo@1.0.1');
  row('other-session-clears', 'b', 'plan', 'blocker', 'clear', 'B1'); row('other-session-grants', 'b', 'plan', 'grant', '1.0.1', '--by', 'b');
  row('wrong-version-grant', 'a', 'plan', 'grant', '1.0.0', '--by', 'owner'); row('wrong-version-publish', 'a', 'guard', 'npm publish');
  // the owner answers: the waiting operation, and only then what depends on it, becomes ready
  row('granted', 'a', 'plan', 'grant', '1.0.1', '--by', 'owner'); row('released', 'a', 'plan', 'blocker', 'clear', 'B1'); row('released-publish', 'a', 'guard', 'npm publish');
  row('published', 'a', 'plan', 'intent', 'publish', 'npm publish', 'guard-demo@1.0.1'); must('a', 'plan', 'receipt', 'publish', 'success', 'guard-demo@1.0.1');
  row('dependent-ready', 'a', 'plan', 'milestone', 'M1', 'done');
  // continuation owner: a second session takes over after the release and sees the same goal
  must('a', 'controller', 'release'); row('takeover', 'b', 'controller', 'acquire'); row('late-first-session', 'a', 'plan', 'milestone', 'M4', 'done'); row('goal-finished', 'b', 'plan', 'milestone', 'M4', 'done');
  must('b', 'controller', 'release');

  // cases where "the other work goes on" does not apply, each with the condition that makes it so
  const fresh = (sid, text, extra, ms) => { fs.rmSync(store, { recursive: true, force: true }); must('a', 'capture', text); const r = plan(extra, ms); if (r.exit !== 0) throw new Error(r.out); must('a', 'plan', 'candidate', head, '1.0.1'); };
  fresh('a', REQUEST); row('na-global-blocker', 'a', 'plan', 'blocker', 'set', 'B2', 'the repository is read-only', 'owner restores write access');
  fresh('a', REQUEST, {}, [MILESTONES[0], MILESTONES[3]]); row('na-no-independent-work', 'a', 'plan', 'blocker', 'set', 'B1', 'publish needs the owner grant', 'owner grants 1.0.1', '--milestone', 'M1');
  fresh('a', REQUEST, { releaseGates: ['release-verify', 'review'] }); must('a', 'plan', 'evidence', 'release-verify', 'run-1'); must('a', 'plan', 'evidence', 'review', 'review-1', 'APPROVED'); row('na-standing-authority', 'a', 'guard', 'npm publish');
  fresh('a', REQUEST, { exclusions: ['publish'] }); row('excluded-effect', 'a', 'plan', 'intent', 'publish', 'npm publish', 'guard-demo@1.0.1'); row('excluded-other-work', 'a', 'plan', 'milestone', 'M1', 'blocked');
  fresh('a', REQUEST); must('a', 'plan', 'blocker', 'set', 'B1', 'publish needs the owner grant', 'owner grants 1.0.1', '--milestone', 'M1'); must('a', 'capture', 'dừng lại'); row('na-owner-stop', 'a', 'plan', 'intent', 'publish', 'npm publish', 'guard-demo@1.0.1');
  return { head, rows };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-permwait-'));
  try {
    const inst = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
    const rec = { kind: 'ukit-v5-14-permission-wait-installed', version: inst.version, binSha256: sha(inst.bin), planSha256: sha(path.join(P0(inst), 'plan.mjs')), recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, ...drivePermissionWait(inst) };
    const s = `${JSON.stringify(rec, null, 1).replaceAll(work, '<work>')}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), s); else console.log(s);
  } finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }); }
}
function P0(inst) { return path.join(inst.root, 'template_project/.claude/ukit/runtime/mission'); }
