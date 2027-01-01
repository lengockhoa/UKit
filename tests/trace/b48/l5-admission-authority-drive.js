// b48 lane 5, V5-01: who may write what. Release authority, preparation while an approval is pending, change of source, version and
// channel, the English working view of a Vietnamese master, reservation ownership and an unreadable graph, all on an installed package.
import fs from 'node:fs';
import path from 'node:path';
import { CODE, MASTER, TESTS, host, parts, sha, task } from './l5-admission.js';
import { readJson, write } from './l5-installed.js';

export const VI = 'Thêm hàm retry(fn, times) vào src/retry.js, gọi lại fn khi lỗi cho đến khi thành công hoặc đủ times lần.\nGiữ nguyên src/sum.js.\nKhông được publish.\n';
export const EN = 'Add a function retry(fn, times) to src/retry.js that calls fn again on an error until it succeeds or times attempts were made.\nKeep src/sum.js unchanged.\nDo not publish.\n';
const PLAN = { objective: 'retry helper', releaseGates: ['release-verify', 'review', 'release-grant'], effects: ['commit', 'publish'], milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'verify' }] };
// The owner allows the publish once approved; a plain "Do not publish" would refuse it whatever the plan says.
const TASK = MASTER.replace('Do not publish.', 'Publish 1.0.0 only after my approval.');
const short = (r) => ({ exit: r.exit, out: r.out.trim().split('\n').slice(0, 3).join('\n') });

export function driveAuthority(base, prefix) {
  const root = task(base, 'authority', prefix); const h = host(prefix, root, 'owner-1'); const at = {}; h.command(TASK);
  h.edit('src/retry.js', CODE.fixed); h.edit('tests/retry.test.mjs', TESTS + parts.FATAL); write(root, 'plan.json', JSON.stringify(PLAN));
  const plan = (...a) => short(h.mission('plan', ...a)); const publish = (...t) => short(h.mission('guard', 'npm', 'publish', ...t)); const prove = () => h.mission('verify', 'all', 'test', 'npm test', '--run').exit; const proof = () => h.closure().verdict;
  at.set = plan('set', 'plan.json'); at.unowned = h.mission('controller', 'status').out; h.mission('controller', 'acquire'); at.controller = h.mission('controller', 'status').out; const k0 = host(prefix, root, 'worker-1'); at.foreign = [short(k0.mission('plan', 'grant', '1.0.0', '--by', 'owner')), short(k0.mission('plan', 'intent', 'I-8', 'git commit -m x', 'main'))]; at.scope = h.mission('plan', 'show').out;
  plan('candidate', 'cand-a', '1.0.0'); at.pending = [publish()];
  // independent work goes on: a worker is dispatched, the real check runs, a milestone and a job end, only the publish waits
  at.worker = h.agent('w1', 'Check the retry loop in src/retry.js.').denied; at.ran = { exit: prove(), proof: proof() }; plan('milestone', 'M1', 'done'); at.job = [plan('job', 'start', 'v1', 'verify').exit, plan('job', 'end', 'v1', 'success', 'verify.log').exit]; plan('milestone', 'M2', 'done');
  const qualify = () => { plan('evidence', 'release-verify', 'run-1'); plan('evidence', 'review', 'receipt-1'); }; qualify(); at.pending.push(publish()); at.milestones = JSON.parse(h.mission('plan', 'json').stdout).milestones.map((m) => m.status);
  // the owner's grant: reused for exactly this action, version, candidate and channel
  at.grant = plan('grant', '1.0.0', '--by', 'owner'); at.open = publish(); at.reuse = plan('authority', '1.0.0'); at.again = plan('grant', '1.0.0', '--by', 'owner'); at.grants = h.events().filter((e) => e.kind === 'evidence.add' && e.data.kind === 'release-grant').length;
  at.differs = Object.fromEntries([['action', ['1.0.0', '--action', 'unpublish']], ['version', ['1.0.1']], ['candidate', ['1.0.0', '--candidate', 'cand-b']], ['channel', ['1.0.0', '--channel', 'next']]].map(([k, a]) => [k, plan('authority', ...a)])); at.next = publish('--tag', 'next');
  at.tag = short(h.mission('guard', 'git push origin v1.0.0')); at.effect = plan('intent', 'I-9', 'git tag v1.0.0', 'main');
  // a source change, then a version change: old proof and old grant do not carry over
  h.edit('src/retry.js', CODE.missed); at.source = { proof: proof(), rerun: prove() }; h.edit('src/retry.js', `${CODE.fixed}// second candidate\n`); at.source.fixed = [proof(), prove(), proof()]; plan('candidate', 'cand-b', '1.0.0'); at.source.publish = publish(); at.source.authority = plan('authority', '1.0.0'); qualify(); plan('grant', '1.0.0', '--by', 'owner'); at.source.renewed = publish();
  h.edit('package.json', JSON.stringify({ ...readJson(path.join(root, 'package.json')), version: '1.1.0' })); at.version = { proof: [proof(), prove(), proof()] }; plan('candidate', 'cand-c', '1.1.0'); at.version.publish = publish(); at.version.authority = plan('authority', '1.1.0');
  // the task graph file is damaged by the test: it is rebuilt from the events, the exact condition is reported, no requirement is lost
  const file = path.join(h.storage, 'mission', h.active(), 'graph.json'); const reqs = () => Object.values(h.graph().reqs).map((r) => `${r.id} ${r.status} ${r.text}`); const before = { reqs: reqs(), closure: h.closure() }; const kept = fs.readFileSync(file); fs.writeFileSync(file, kept.subarray(0, Math.floor(kept.length / 2)));
  at.torn = { restore: h.mission('restore').out, dispatch: h.agent('w2', 'Check the retry loop again.').raw, closure: h.closure().verdict }; const c = h.closure(); at.torn.same = JSON.stringify(c.requirements) === JSON.stringify(before.closure.requirements) && c.verdict === before.closure.verdict; h.say('tiếp tục'); at.torn.after = reqs(); at.torn.before = before.reqs;

  // a Vietnamese master: one stored English view, produced by the session that reserved it
  const r2 = task(base, 'authority-vi', prefix); const o = host(prefix, r2, 'owner-1'); const k = host(prefix, r2, 'worker-1'); o.say(VI); const v = { mission: o.active(), reqs: Object.values(o.graph().reqs).map((r) => r.text) }; const nz = (x, ...a) => short(x.mission('normalize', '--prompt', 'P-1', ...a));
  const e1 = o.agent('e1', 'Viết hàm retry trong src/retry.js.'); v.early = JSON.stringify([e1.updated, e1.raw]); v.lease = o.mission('controller', 'acquire').exit; v.reserve = nz(o, '--reserve'); const dir = path.join(o.storage, 'mission', v.mission, 'normalized'); const intent = () => fs.readdirSync(dir).filter((f) => f.endsWith('.intent.json')).map((f) => readJson(path.join(dir, f)))[0];
  v.intent = intent(); write(r2, 'en.md', EN); write(r2, 'wrong.md', 'Publish everything.\n'); v.other = [nz(k, '--reserve'), nz(k, '--release'), nz(k, '--file', 'wrong.md')]; v.intentAfter = intent();
  // the owner's session changes; the reservation still names its first session until that one ends it
  o.mission('controller', 'release'); const n = host(prefix, r2, 'owner-2'); n.hook('SessionStart', null, { source: 'startup' }); n.say('tiếp tục'); v.next = { mission: n.active(), reserve: nz(n, '--reserve'), intent: intent() };
  v.stored = nz(o, '--file', 'en.md'); v.second = nz(o, '--file', 'wrong.md'); v.view = fs.readdirSync(dir).filter((f) => /^[0-9a-f]+\.json$/.test(f)).map((f) => readJson(path.join(dir, f))); v.read = n.mission('normalize', '--prompt', 'P-1').out; v.raw = sha(o.mission('raw', 'P-1').stdout.replace(/\n$/, '')); v.detail = JSON.parse(o.mission('detail', 'P-1').stdout);
  const d = n.agent('w1', 'Viết hàm retry trong src/retry.js.'); v.late = JSON.stringify([d.updated, d.raw]);
  // an inheriting dispatch also carries its bound model in updated, so the pointer is read from both
  v.dispatches = o.events().filter((e) => e.kind === 'dispatch').map((e) => ({ session: e.sessionKey, tool: e.data.toolUseId })); v.reqsAfter = Object.values(o.graph().reqs).map((r) => r.text); at.vi = v;
  return at;
}
