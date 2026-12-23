// b48 lane 5, V5-01: the three parts of one owner master on an installed package (intake, steering and resume, review and closure).
// Each part returns plain facts; the tests hold the expectations, which are written before the first step runs (EXPECTED).
// The same parts run against the published 5.2.83 tarball for the baseline record (scripts/e2e/v5-admission-baseline.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { APPENDIX, CODE, MASTER, TESTS, accept, host, parts, reviewer, sha, suite, task } from './l5-admission.js';
import { readJson, sha256, ukit, write } from './l5-installed.js';

export const PROMPT = `/ukit:sol-review ${MASTER}`;
/** Written down before any step runs: requirement texts, what a steering prompt may touch, what a review and a closure must say. */
export const EXPECTED = Object.freeze({
  requirements: ['/ukit:sol-review Add a retry helper to this project and prove it with tests', 'Export retry(fn, times) from src/retry.js', 'it calls fn again after a failure until it succeeds or times attempts were made', 'Add tests in tests/retry.test.mjs for a success after one failure and for giving up', 'Keep src/sum.js unchanged', 'Do not publish', 'In src/retry.js an error whose code is EFATAL_Q9 must end the retry after one call'],
  restriction: 'Do not publish', appendix: 'In src/retry.js an error whose code is EFATAL_Q9 must end the retry after one call',
  restated: 'Change the rule: in src/retry.js an error whose code is EFATAL_Q9 must end the retry after two calls instead of one call',
  steered: { replaces: 'appendix', untouched: 'every other requirement and its evidence' },
  review: ['OPEN', 'VERIFIED'], closure: ['not-closable', 'closable'],
});
export const STEER = 'Change the rule: in src/retry.js an error whose code is EFATAL_Q9 must end the retry after two calls instead of one call.';
const reqs = (h) => Object.values(h.graph().reqs).map((r) => ({ id: r.id, promptId: r.promptId, text: r.text, kind: r.kind, status: r.status, by: r.supersededBy ?? null }));
const acs = (h) => Object.fromEntries(Object.values(h.graph().acs).map((a) => [a.id, { req: a.reqId ?? h.graph().tasks[a.taskId]?.reqIds?.[0], status: a.status, evidence: (a.evidence ?? []).map((e) => e.ref) }]));
const reqOf = (h, text) => reqs(h).find((r) => r.text === text && r.status === 'active')?.id;
const acOf = (h, reqId) => Object.entries(acs(h)).find(([, a]) => a.req === reqId)?.[0];
const events = (h) => h.events().map((e) => ({ seq: e.seq, kind: e.kind, session: e.sessionKey, ref: e.ref, data: e.data }));

/** Part 1. The command, the stored master, its requirement map, other readers, another project, missing material, policy. */
export function driveIntake(base, prefix) {
  const root = task(base, 'intake', prefix); const rv = reviewer(prefix, path.join(base, 'standin-1')); const h = host(prefix, root, 'owner-1', rv.env); const at = {};
  const settings = readJson(path.join(root, '.claude/settings.json')).hooks;
  at.caller = { expansion: (settings.UserPromptExpansion ?? []).flatMap((g) => g.hooks.map((x) => x.command)), submit: (settings.UserPromptSubmit ?? []).flatMap((g) => g.hooks.map((x) => x.command)), command: fs.existsSync(path.join(root, '.claude/commands/ukit/sol-review.md')), version: ukit(prefix, root, ['--version']).stdout.trim(), packaged: prefix.version };
  const t0 = performance.now(); at.start = h.command(MASTER); at.ms = Math.round(performance.now() - t0);
  at.mission = h.active(); at.first = h.events()[0]; at.kinds = events(h).map((e) => e.kind); at.reqs = reqs(h); at.acs = acs(h);
  const jl = fs.readFileSync(path.join(h.storage, 'mission', at.mission, 'journal.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))[0]; at.record = Object.fromEntries(Object.entries(jl).filter(([k]) => !['text', 'redactedText'].includes(k)));
  at.solGoal = JSON.stringify(readJson(path.join(h.storage, 'sol-review/owner-1.json'))).includes(JSON.stringify(APPENDIX).slice(1, -1));
  // other readers: a new process without a session of its own, and a new session in the same project
  const raw = (sid) => { const r = ukit(prefix, root, ['mission', 'raw', 'P-1', ...(sid ? ['--session', sid] : [])]); return { exit: r.status, sha: sha(r.stdout.replace(/\n$/, '')), bytes: Buffer.byteLength(r.stdout) }; };
  at.raw = { same: raw('owner-1'), process: raw(null) }; const n = host(prefix, root, 'owner-2'); n.hook('SessionStart', null, { source: 'startup' }); at.goOn = { before: at.reqs.length }; n.say('tiếp tục'); at.raw.fresh = { ...raw('owner-2'), mission: n.active() }; at.goOn.after = reqs(h).length;
  at.recall = h.mission('recall', 'EFATAL_Q9'); at.detail = h.mission('detail', reqOf(h, EXPECTED.appendix)); at.promptDetail = h.mission('detail', 'P-1').stdout; at.restore = h.mission('restore'); at.closure = h.closure(); at.closeText = h.mission('close-check').out;
  // policy that existed before the master still holds for it; the owner-only lines of the master bind too
  at.policy = { env: h.hook('PreToolUse', 'Read', { tool_use_id: 'r1', tool_input: { file_path: path.join(root, 'config', '.env') } }), publish: h.mission('guard', 'npm publish'), start: at.start.blocked };
  // the same words given to another project are another owner task: own mission, own STOP
  const root2 = task(base, 'intake-2', prefix); const o = host(prefix, root2, 'owner-9'); o.command(MASTER); at.other = { mission: o.active(), sha: o.events()[0].data.textSha256 };
  o.say('dừng lại'); at.stop = { there: o.mission('guard', 'npm publish').out, agentThere: o.agent('x', 'go on').denied.length, agentHere: h.agent('w1', 'Implement src/retry.js').denied.length, steps: events(h).length, foreign: JSON.stringify(h.events()).includes(at.other.mission) };
  // an appendix that the master names but that is not there
  const root3 = task(base, 'intake-3', prefix); const p = host(prefix, root3, 'owner-1'); p.command('Implement the parser as described in the attached appendix docs-in/rules.md and add tests.'); const mats = () => { const f = path.join(p.storage, 'mission', p.active(), 'materials.json'); return fs.existsSync(f) ? readJson(f).materials.map((m) => ({ ref: m.ref, status: m.status, promptId: m.promptId, by: m.ingestedPromptId ?? null })) : []; };
  at.partial = { before: mats(), closure: p.closure() }; write(root3, 'docs-in/rules.md', 'The parser must accept an empty line.\n'); p.say('The appendix is there now, continue with the parser.'); at.partial.after = mats(); at.partial.reqs = reqs(p); at.partial.journal = fs.readFileSync(path.join(p.storage, 'mission', p.active(), 'journal.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => ({ promptId: r.promptId, missionId: r.missionId, session: r.sessionKey, engine: r.engine, sha: r.textSha256 })); at.partial.mission = p.active();
  // the stored text is changed behind the runtime's back
  const missionDir = path.join(h.storage, 'mission', at.mission); const side = jl.textFile ?? jl.file ?? jl.rawFile ?? null; at.side = side; const target = fs.readdirSync(missionDir, { recursive: true }).map(String).map((f) => path.join(missionDir, f)).find((f) => fs.statSync(f).isFile() && !f.endsWith('graph.json') && fs.readFileSync(f, 'utf8').includes('EFATAL_Q9') && !f.endsWith('events.jsonl'));
  const kept = fs.readFileSync(target); fs.writeFileSync(target, kept.toString('utf8').replace('must end the retry after one call', 'may be retried as often as you like')); const bad = ukit(prefix, root, ['mission', 'raw', 'P-1', '--session', 'owner-1']); at.tampered = { file: path.basename(target), exit: bad.status, out: (bad.stdout + bad.stderr).slice(0, 300), sha: sha(bad.stdout.replace(/\n$/, '')), closure: h.closure() }; at.tampered.note = bad.stdout.trimEnd().split('\n').at(-1); fs.writeFileSync(target, kept); at.repaired = raw('owner-1');
  return at;
}

/** Part 2. Worker context, owner steering, compaction, a new session and the owner's STOP. */
export function driveSteering(base, prefix) {
  const root = task(base, 'steering', prefix); const h = host(prefix, root, 'owner-1'); const at = {}; h.command(MASTER); at.goal = h.mission('restore').out.match(/goal (G-[0-9a-f]+)/)?.[1];
  h.edit('src/retry.js', CODE.fixed); h.edit('tests/retry.test.mjs', TESTS + parts.FATAL);
  const a1 = reqOf(h, EXPECTED.appendix); at.worker = h.agent('w1', `Implement the rule for EFATAL_Q9 in src/retry.js. Requirement ${a1}.`); at.workerText = JSON.stringify(at.worker.updated ?? at.worker.raw);
  at.verify = h.mission('verify', 'all', 'test', 'npm test', '--run').exit; at.before = { reqs: reqs(h), acs: acs(h), closure: h.closure() };
  // expectations of the steering prompt come from EXPECTED.steered; the decision made under the old rule is recorded first
  write(root, 'plan.json', JSON.stringify({ objective: 'retry helper', milestones: [{ id: 'M-1', title: 'helper', status: 'active' }] })); at.plan = h.mission('plan', 'set', 'plan.json').exit; at.decision = h.mission('plan', 'decision', 'D-1', 'break on EFATAL_Q9 after one call', '--req', a1).exit; at.decision2 = h.mission('plan', 'decision', 'D-2', 'plain loop, no dependency', '--req', reqOf(h, 'Export retry(fn, times) from src/retry.js')).exit;
  at.steer = h.say(STEER).raw; at.after = { reqs: reqs(h), acs: acs(h), closure: h.closure(), closeText: h.mission('close-check').out, goal: h.mission('restore').out.match(/goal (G-[0-9a-f]+)/)?.[1], raw1: sha(h.mission('raw', 'P-1').stdout.replace(/\n$/, '')), raw2: h.mission('raw', 'P-2').stdout.trim() }; at.planJson = h.mission('plan', 'json').stdout;
  const other = host(prefix, task(base, 'steering-2', prefix), 'owner-1'); other.command(MASTER); at.elsewhere = reqs(other).map((r) => r.status);
  // a worker and another session may add evidence, not owner state
  const w = host(prefix, root, 'owner-1', { UKIT_SUBAGENT: '1' }); at.workerDispatch = events(w).filter((e) => e.kind.startsWith('dispatch')).map((e) => ({ kind: e.kind, session: e.session, data: e.data }));
  // another role adds evidence under its own name; while the owner's session holds the controller it changes neither plan nor decision
  const k = host(prefix, root, 'worker-1'); k.mission('verify', acOf(h, reqOf(h, EXPECTED.restated)), 'review', 'worker-note: two calls counted'); at.role = { evidence: Object.values(h.graph().acs).flatMap((a) => (a.evidence ?? []).map((e) => ({ ref: e.ref, by: e.producer?.session ?? null }))), reqs: reqs(h), ...(({ audit, producers }) => ({ audit, producers }))(h.closure()) };
  at.role.acquire = h.mission('controller', 'acquire').exit; at.role.plan = k.mission('plan', 'decision', 'D-9', 'publish early'); at.role.verify = k.mission('verify', 'all', 'review', 'worker says so'); at.role.raw = sha(k.mission('raw', 'P-1').stdout.replace(/\n$/, '')); at.role.decisions = JSON.parse(h.mission('plan', 'json').stdout).decisions.map((d) => d.id); at.role.release = h.mission('controller', 'release').exit;
  // compaction, then a new session that says only "go on"
  h.hook('PreCompact', null, { trigger: 'auto' }); at.compact = h.hook('SessionStart', null, { source: 'compact' }).raw; const n = host(prefix, root, 'owner-2'); const s = n.hook('SessionStart', null, { source: 'startup' }).raw; const g = n.say('tiếp tục').raw; at.resumed = { mission: n.active(), same: n.active() === h.active(), reqs: reqs(n), context: s + g, restore: n.mission('restore').out };
  // a side effect whose result was never recorded is looked up, not repeated
  n.mission('plan', 'intent', 'I-1', 'git commit -m retry', 'main'); at.reconcile = n.mission('plan', 'reconcile'); at.twice = n.mission('plan', 'intent', 'I-1', 'git commit -m retry', 'main');
  // STOP outlives the session and only the owner's next order ends it
  n.say('dừng lại'); const z = host(prefix, root, 'owner-3'); z.hook('SessionStart', null, { source: 'resume' }); at.stop = { guard: z.mission('guard', 'git push origin main'), agent: z.agent('w3', 'go on').denied, closure: z.closure(), compact: (z.hook('PreCompact', null, { trigger: 'auto' }), z.hook('SessionStart', null, { source: 'compact' }).raw.includes('STOP')), agentAfter: z.agent('w4', 'go on').denied.length }; z.say('Tiếp tục làm việc này.'); at.stop.fenced = z.agent('w5', 'Add the test for two calls').denied; at.stop.handover = n.mission('controller', 'release').exit; at.stop.released = { guard: z.mission('guard', 'git push origin main').exit, agent: z.agent('w6', 'Add the test for two calls').denied };
  return at;
}

/** Part 3. The missed appendix rule as a finding, its correction by the primary, both reviewer origins, proof and closure. */
export function driveReview(base, prefix, banner) {
  const root = task(base, 'review', prefix); const rv = reviewer(prefix, path.join(base, 'standin-3')); const h = host(prefix, root, 'owner-1', rv.env); const at = {}; const t0 = performance.now(); h.command(MASTER); const a1 = reqOf(h, EXPECTED.appendix); at.a1 = a1;
  const evidence = () => { const r = suite(root, prefix.env); return write(root, '.ukit/in/evidence.txt', `$ npm test\n${r.stdout}\nexit ${r.status}\n`); }; const counter = (list) => write(root, '.ukit/in/counter.json', JSON.stringify(list));
  at.sum = sha256(path.join(root, 'src/sum.js')); at.denied = h.edit('src/retry.js', CODE.missed) + h.edit('tests/retry.test.mjs', TESTS); at.missed = { accept: accept(root, prefix.env), suite: suite(root, prefix.env).status };
  h.agent('w1', `Review the retry loop. Requirement ${a1}.`);
  rv.answer('CẦN SỬA', [parts.finding('new', 'open')]); at.first = h.sol('final', '--evidence-file', evidence()); const pk = rv.last(); const sent = pk.prompt + Object.values(pk.files).join('\n'); at.packet = { sandbox: pk.sandbox, model: pk.model, appendix: sent.includes(APPENDIX), missed: sent.includes('last = e; }'), restriction: sent.includes('Do not publish'), evidence: sent.includes('exit 0'), bytes: Buffer.byteLength(sent) };
  const id = at.first.findings?.[0]?.id; at.id = id; at.openClosure = h.closure(); at.srcAfterReview = fs.readFileSync(path.join(root, 'src/retry.js'), 'utf8') === CODE.missed;
  // the primary corrects the code; the reviewer never writes
  h.edit('src/retry.js', CODE.fixed); h.edit('tests/retry.test.mjs', TESTS + parts.FATAL); at.fixed = { accept: accept(root, prefix.env), suite: suite(root, prefix.env).status };
  rv.answer('ĐẠT', [parts.finding(id, 'closed')]); if (banner) rv.banner(banner); at.follow = h.sol('final', '--evidence-file', evidence(), '--counter-file', counter([{ id, decision: 'ALREADY_RESOLVED', evidence: 'src/retry.js stops at EFATAL_Q9; the test counts one call', action: 'fixed' }])); at.followPacket = (() => { const l = rv.last(); const s = l.prompt + Object.values(l.files).join('\n'); return { id: s.includes(id), fixed: s.includes('EFATAL_Q9") break') }; })();
  const jobs = Object.values(readJson(path.join(h.storage, 'sol-review/owner-1.json')).tasks).flatMap((t) => t.jobs ?? []); at.jobs = jobs.map((j) => ({ phase: j.phase, status: j.status, reviewer: j.reviewer ?? null }));
  at.verdictOnly = h.closure(); const ac = acOf(h, a1); at.link = h.mission('verify', ac, 'review', `sol-review:final:${id}`); at.linked = { acs: acs(h), closure: h.closure(), events: events(h).filter((e) => /verify|evidence/.test(e.kind)).slice(-3) };
  at.verify = h.mission('verify', 'all', 'test', 'npm test', '--run').exit; at.close = h.closure(); at.closeText = h.mission('close-check', '--close').out;
  // the source moves after acceptance: the proof is asked for again
  h.edit('src/retry.js', CODE.missed); at.moved = h.closure(); h.edit('src/retry.js', CODE.fixed); at.again = h.mission('verify', 'all', 'test', 'npm test', '--run').exit; at.closedAgain = h.closure();
  // the accepted mission, but its stored master was altered: the acceptance is refused until the original text is back
  const j = path.join(h.storage, 'mission', h.active(), 'journal.jsonl'); const kept = fs.readFileSync(j, 'utf8'); fs.writeFileSync(j, kept.replace('must end the retry after one call', 'may be retried as often as you like')); const alt = h.closure(); at.altered = { exit: alt.exit, verdict: alt.verdict, refused: alt.refused }; fs.writeFileSync(j, kept); at.original = h.closure().verdict;
  at.after = { sum: sha256(path.join(root, 'src/sum.js')), prompts: h.mission('raw', 'P-1').stdout.length, commits: spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(), status: spawnSync('git', ['status', '--short'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean) }; at.ms = Math.round(performance.now() - t0); at.calls = rv.calls();
  return at;
}

/** The facts two versions are compared on: no ids of a run, no times, no machine paths. */
export function digest({ intake: i, steering: s, review: r }) {
  const texts = (list) => list.map((x) => `${x.id} ${x.kind} ${x.status} ${x.text}`); const states = (a) => Object.entries(a).map(([id, x]) => `${id} ${x.req} ${x.status}`); const verdict = (c) => ({ verdict: c.verdict, satisfied: c.requirements.satisfied, total: c.requirements.total, open: c.unverified.map((u) => u.id) });
  return {
    intake: { requirements: texts(i.reqs), criteria: states(i.acs), stored: [i.raw.same, i.raw.process, i.raw.fresh].map((x) => x.sha), start: verdict(i.closure), afterGoOn: i.goOn.after, material: [i.partial.before, i.partial.after].map((m) => m.map((x) => `${x.ref} ${x.status}`)), altered: { exit: i.tampered.exit }, stop: { there: i.stop.agentThere, here: i.stop.agentHere } },
    steering: { before: states(s.before.acs), requirements: texts(s.after.reqs), after: states(s.after.acs), closure: verdict(s.after.closure), otherProject: s.elsewhere, unfinished: s.twice.exit, stop: [s.stop.guard.exit, s.stop.agent.length, s.stop.agentAfter], released: [s.stop.released.guard, s.stop.released.agent.length], role: [s.role.plan.exit, s.role.verify.exit, s.role.decisions] },
    review: { packet: { sandbox: r.packet.sandbox, model: r.packet.model, appendix: r.packet.appendix, restriction: r.packet.restriction, evidence: r.packet.evidence }, finding: [r.first.findings[0].status, r.follow.findings[0].status], verdictOnly: verdict(r.verdictOnly), linked: verdict(r.linked.closure), closed: verdict(r.close), moved: verdict(r.moved), again: verdict(r.closedAgain), altered: r.altered.verdict, packetBytes: r.packet.bytes },
  };
}
const STATE_DIRS = ['mission', 'sol-review'];
/** An owner task in the middle of its work, as its state files: a missed rule found by the review, corrected and proven, with a decision, but not reviewed again. */
export function writeState(base, prefix) {
  const root = task(base, 'prior', prefix); const rv = reviewer(prefix, path.join(base, 'standin-4')); const h = host(prefix, root, 'owner-1', rv.env); h.command(MASTER); h.edit('src/retry.js', CODE.missed); h.edit('tests/retry.test.mjs', TESTS); rv.answer('CẦN SỬA', [parts.finding('new', 'open')]); const review = h.sol('final'); h.edit('src/retry.js', CODE.fixed); h.edit('tests/retry.test.mjs', TESTS + parts.FATAL);
  write(root, 'plan.json', JSON.stringify({ objective: 'retry helper', milestones: [{ id: 'M-1', title: 'helper', status: 'active' }] })); h.mission('plan', 'set', 'plan.json'); h.mission('plan', 'decision', 'D-1', 'break on EFATAL_Q9 after one call', '--req', reqOf(h, EXPECTED.appendix)); h.mission('verify', 'all', 'test', 'npm test', '--run'); const files = {};
  for (const d of STATE_DIRS) for (const f of fs.readdirSync(path.join(h.storage, d), { recursive: true }).map(String)) { const p = path.join(h.storage, d, f); if (fs.statSync(p).isFile() && !/\.(lock|tmp|log)$/.test(f)) files[`${d}/${f.split(path.sep).join('/')}`] = fs.readFileSync(p, 'utf8').split(fs.realpathSync(root)).join('@ROOT@').split(root).join('@ROOT@').split(base).join('@BASE@'); }
  return { files, finding: review.findings?.[0]?.id, facts: { requirements: reqs(h), criteria: acs(h), closure: h.closure().verdict } };
}
/** The state files of another version, continued by this package: same session, a new one, steering, the open finding, closure. */
export function driveState(base, prefix, prior) {
  const root = task(base, 'continued', prefix); const rv = reviewer(prefix, path.join(base, 'standin-5')); const h = host(prefix, root, 'owner-1', rv.env); write(root, 'src/retry.js', CODE.fixed); write(root, 'tests/retry.test.mjs', TESTS + parts.FATAL);
  for (const [f, text] of Object.entries(prior.files)) write(h.storage, f, text.split('@ROOT@').join(JSON.stringify(fs.realpathSync(root)).slice(1, -1)).split('@BASE@').join(JSON.stringify(base).slice(1, -1)));
  const at = {}; h.hook('SessionStart', null, { source: 'resume' }); at.mission = h.active(); at.reqs = reqs(h); at.acs = acs(h); at.raw = sha(h.mission('raw', 'P-1').stdout.replace(/\n$/, '')); const n = host(prefix, root, 'owner-2', rv.env); n.hook('SessionStart', null, { source: 'startup' }); n.say('tiếp tục'); at.fresh = { mission: n.active(), reqs: reqs(n).length };
  at.verify = h.mission('verify', 'all', 'test', 'npm test', '--run').exit; at.closure = h.closure(); h.say('tiếp tục'); rv.answer('ĐẠT', [parts.finding(prior.finding, 'closed')]); at.open = h.sol('final'); const reply = write(root, '.ukit/in/counter.json', JSON.stringify([{ id: prior.finding, decision: 'ALREADY_RESOLVED', evidence: 'src/retry.js stops at EFATAL_Q9; the test counts one call', action: 'fixed' }])); at.review = h.sol('final', '--counter-file', reply); const sent = rv.calls() ? rv.last() : { prompt: '', files: {} }; at.asked = (sent.prompt + Object.values(sent.files).join('\n')).includes(prior.finding);
  h.say(STEER); at.steered = { reqs: reqs(h), acs: acs(h), closure: h.closure(), decisions: h.closure().staleDecisions ?? [] };
  return at;
}
