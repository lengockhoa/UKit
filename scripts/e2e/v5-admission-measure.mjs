#!/usr/bin/env node
// V5-01: time, bytes and requirement counts of the installed admission path, a published package against this tree. Same master, same
// acceptance, fresh project per sample, order alternating per round. It reports medians and ranges and names no winner.
// `node scripts/e2e/v5-admission-measure.mjs <published.tgz> <out.json> [rounds]` (needs npm and git; its own HOME).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkBase, packPrefix, readJson, ukit, write } from '../../tests/trace/b48/l5-installed.js';
import { MASTER, host, sha, task } from '../../tests/trace/b48/l5-admission.js';
import { EXPECTED, PROMPT, driveReview, driveSteering } from '../../tests/trace/b48/l5-admission-drive.js';
import { EN, VI } from '../../tests/trace/b48/l5-admission-authority-drive.js';
import { redactEvidence } from './registry-consumer.mjs';

/** Written before the first run: `orders` is how many new requirements the owner gave with that message. */
export const MESSAGES = [
  ['tiếp tục', 0], ['Tiếp tục đi', 0], ['ok tiếp tục nhé', 0], ['làm tiếp đi', 0], ['continue', 0], ['Go on.', 0], ['ok, go ahead please', 0], ['keep going', 0],
  ['tiếp tục sửa lỗi trong src/sum.js', 1], ['Continue and add a test for sum in tests/sum.test.mjs', 1], ['ok, also rename sum to add in src/sum.js', 1], ['làm tiếp phần kiểm tra cho src/sum.js', 1],
];
/** Also written before the first run. A cache, option or helper is worth a look only where it could save this much of one step: the
 * step minus the start of the command line itself, which nothing inside a step can save. */
export const RULE = { minSavingMs: 250 };
export const STEPS = { raw: 'immutable master storage', storeEnglish: 'english representation', readEnglish: 'english representation', restore: 'resume and durable recovery', restoreAgain: 'resume and durable recovery' };
/** The first recording (same rule) flagged `restore`. `look` is that look: every start hook alone, first and repeated, on both sides. */
const [tgz, out, n = '5'] = process.argv.slice(2);
if (out) {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 60_000, cwd: path.resolve(import.meta.dirname, '../..'), encoding: 'utf8' }).stdout.trim(); // read before the tree is packed
  const base = mkBase('adm-ms'); const plan = path.join(base, 'expected.json'); fs.writeFileSync(plan, JSON.stringify({ at: new Date().toISOString(), requirements: EXPECTED.requirements, restated: EXPECTED.restated, appendix: EXPECTED.appendix, steered: EXPECTED.steered, review: EXPECTED.review, closure: EXPECTED.closure, messages: MESSAGES, rule: RULE })); const expected = JSON.parse(fs.readFileSync(plan, 'utf8')); // on disk before the first run
  for (const d of ['a', 'b']) fs.mkdirSync(path.join(base, d)); const sides = { published: packPrefix(path.join(base, 'a'), tgz), candidate: packPrefix(path.join(base, 'b')) }; const got = { published: [], candidate: [] };
  const timed = (fn) => { const t = performance.now(); const r = fn(); return [Math.round(performance.now() - t), r]; };
  const sample = (side, i) => {
    const p = sides[side]; const dir = path.join(base, side === 'published' ? 'a' : 'b'); const root = task(dir, `t${i}`, p); const h = host(p, root, 'owner'); const load = os.loadavg()[0]; const [admit] = timed(() => h.command(MASTER)); const id = h.active(); const reqs = Object.values(h.graph(id).reqs).map((r) => r.text);
    const [start] = timed(() => ukit(p, root, ['--version'])); const [raw, r] = timed(() => h.mission('raw', 'P-1')); const [close, c] = timed(() => h.closure()); const [taskId] = Object.keys(h.graph(id).tasks);
    // the goal reaches a worker when it starts, not through the rewritten Agent input
    const [dispatch, { agent, sent }] = timed(() => ({ agent: h.agent('w1', `ASSIGNMENT ${taskId}: implement retry in src/retry.js.`), sent: h.hook('SubagentStart', null, { agent_id: 'w1', agent_type: 'general-purpose' }).raw })); const f = host(p, root, 'fresh'); const [restore, s] = timed(() => f.hook('SessionStart', null, { source: 'startup' })); const [restoreAgain] = timed(() => host(p, root, 'fresh2').hook('SessionStart', null, { source: 'startup' }));
    const vi = host(p, task(dir, `v${i}`, p), 'owner'); vi.say(VI); write(vi.root, 'en.md', EN); const [store, w] = timed(() => vi.mission('normalize', '--prompt', 'P-1', '--file', 'en.md')); const [read, v] = timed(() => vi.mission('normalize', '--prompt', 'P-1'));
    got[side].push({ round: i, load: Math.round(load * 10) / 10, ms: { start, admit, raw, close, dispatch, restore, restoreAgain, storeEnglish: store, readEnglish: read }, bytes: { master: Buffer.byteLength(PROMPT), workerGuidance: Buffer.byteLength(sent), restore: Buffer.byteLength(s.raw) },
      accepted: { requirements: JSON.stringify(reqs) === JSON.stringify(EXPECTED.requirements), original: sha(r.stdout.replace(/\n$/, '')) === sha(PROMPT), refused: c.verdict === 'not-closable', workerHasGoal: agent.denied.length === 0 && sent.includes('src/retry.js') && sent.includes('ukit-worker-guidance'), english: w.exit === 0 && v.stdout.includes('calls fn again on an error') } });
  };
  for (let i = 0; i < Number(n); i += 1) for (const side of i % 2 ? ['candidate', 'published'] : ['published', 'candidate']) { sample(side, i); console.error(`${side} ${i} ${JSON.stringify(got[side].at(-1).ms)}`); }
  const look = { published: {}, candidate: {} }; // a fresh project each time: how long one start hook takes the first time and the second time
  for (let i = 0; i < 3; i += 1) for (const side of i % 2 ? ['candidate', 'published'] : ['published', 'candidate']) {
    const p = sides[side]; const root = task(path.join(base, side === 'published' ? 'a' : 'b'), `h${i}`, p); host(p, root, 'owner').command(MASTER);
    for (const [, hook, outside, inside] of readJson(path.join(root, '.claude/settings.json')).hooks.SessionStart[0].hooks.map((h) => h.command).join('\n').matchAll(/hooks\/([^":]+)(?:":(\d+)|:(\d+)")/g)) { // published (suffix outside the quotes) or candidate (inside)
      const limit = outside ?? inside;
      const run = () => timed(() => spawnSync('sh', ['-c', `node "$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs" --emit-verdict - "$CLAUDE_PROJECT_DIR/.claude/hooks/${hook}":${limit}`], { timeout: 60_000, cwd: root, env: { ...p.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: `look${i}`, cwd: root, source: 'startup' }) }))[0];
      const row = (look[side][hook] ??= { first: [], again: [] }); row.first.push(run()); row.again.push(run());
    }
  }
  const orders = Object.fromEntries(Object.entries(sides).map(([side, p]) => { const h = host(p, task(path.join(base, side === 'published' ? 'a' : 'b'), 'msgs', p), 'owner'); h.say('Fix the retry limit in src/retry.js.'); const count = () => { const g = path.join(h.storage, 'mission', h.active(), 'events.jsonl'); return fs.readFileSync(g, 'utf8').split('\n').filter((l) => l.includes('"kind":"req.add"')).length; }; return [side, MESSAGES.map(([m]) => { const b = count(); h.say(m); return count() - b; })]; }));
  const review = { published: [], candidate: [] }; // the whole review journey: packet, finding, correction, second round, closure
  for (let i = 0; i < 3; i += 1) for (const side of i % 2 ? ['candidate', 'published'] : ['published', 'candidate']) {
    const dir = path.join(base, side === 'published' ? 'a' : 'b', `r${i}`); fs.mkdirSync(dir); const load = os.loadavg()[0]; const r = driveReview(dir, sides[side], null);
    review[side].push({ round: i, load: Math.round(load * 10) / 10, ms: r.ms, reviewerCalls: r.calls, packetBytes: r.packet.bytes, appendix: r.packet.appendix, missed: r.packet.missed, restriction: r.packet.restriction, finding: [r.first.findings[0].status, r.follow.findings[0].status], closure: [r.openClosure.verdict, r.close.verdict], observedAt: new Date().toISOString() }); console.error(`review ${side} ${i} ${r.ms}`);
  }
  const st = driveSteering(path.join(base, 'b'), sides.candidate); const texts = (l) => l.map((r) => r.text); const old = st.before.reqs.find((r) => r.text === expected.appendix)?.id; // steering, observed after the expectation was written
  const steering = { observedAt: new Date().toISOString(), before: texts(st.before.reqs), after: texts(st.after.reqs), superseded: st.after.closure.superseded, replacedId: old, verdicts: [st.before.closure.verdict, st.after.closure.verdict], untouchedProofKept: Object.entries(st.before.acs).filter(([, a]) => a.req !== old).every(([id, a]) => JSON.stringify(st.after.acs[id]) === JSON.stringify(a)) };
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]; const summary = Object.fromEntries(Object.entries(got).map(([side, rows]) => [side, Object.fromEntries(Object.keys(rows[0].ms).map((k) => [k, { median: med(rows.map((r) => r.ms[k])), min: Math.min(...rows.map((r) => r.ms[k])), max: Math.max(...rows.map((r) => r.ms[k])) }]))]));
  const impact = Object.fromEntries(Object.entries(STEPS).map(([step, area]) => { const atMostMs = Math.max(0, summary.candidate[step].median - summary.candidate.start.median); return [step, { area, atMostMs, worthALook: atMostMs >= expected.rule.minSavingMs }]; }));
  fs.writeFileSync(out, redactEvidence(`${JSON.stringify({ kind: 'v5-b48-l5-admission-measure', published: { package: `@ngockhoale/ukit@${sides.published.version}`, tarballSha256: createHash('sha256').update(fs.readFileSync(tgz)).digest('hex') }, candidate: { package: `@ngockhoale/ukit@${sides.candidate.version}`, commit }, host: { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length }, expected, recordedAt: new Date().toISOString(), masterSha256: sha(MASTER), rounds: Number(n), order: 'alternating per round', samples: got, summary, impact, look, messages: MESSAGES.map(([text, orders0], i) => ({ text, orders: orders0, published: orders.published[i], candidate: orders.candidate[i] })), steering, review }, null, 1)}\n`));
  console.log(`recorded ${out}`);
}
