#!/usr/bin/env node
// Repo-only measurement (V5-14): what the installed decision path costs, and whether another primitive would pay.
//   answer    the stored decision of a request, against asking the model again (local replay gateway, zero added latency)
//   source    owner preference + current default source: the direct config read, against a copy kept by mtime+size
//   grant     release-grant applicability on the kept plan fold, against replaying the mission events
//   workflow  the share of the plan read in a whole `ukit mission guard "npm publish"` process
// Both arms of a pair see the same cases; their answers are compared before any time is. Pairs run interleaved, the arm
// that goes first alternates. Modules are the installed project copies, nothing is imported from this checkout's product.
//   node scripts/e2e/v5-decision-cost-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--rounds 30] [--out file.json]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { git, ukit } from './v5-guard-installed.mjs';
import { CLEAR, openRecommend, PROMPTS } from './v5-recommend-installed.mjs';

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const median = (a) => { const s = [...a].sort((x, y) => x - y); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const stat = (a) => ({ n: a.length, medianMs: +median(a).toFixed(3), minMs: +Math.min(...a).toFixed(3), maxMs: +Math.max(...a).toFixed(3) });
const timed = async (fn) => { const t = performance.now(); const value = await fn(); return { value, ms: performance.now() - t }; };
async function pair(rounds, arms) {
  const ids = Object.keys(arms); const ms = Object.fromEntries(ids.map((k) => [k, []])); const values = Object.fromEntries(ids.map((k) => [k, []]));
  for (let r = 0; r < rounds; r += 1) for (const id of r % 2 ? [...ids].reverse() : ids) { const t = await timed(() => arms[id](r)); ms[id].push(t.ms); values[id].push(JSON.stringify(t.value)); }
  return { time: Object.fromEntries(ids.map((k) => [k, stat(ms[k])])), answers: Object.fromEntries(ids.map((k) => [k, [...new Set(values[k])].map((v) => JSON.parse(v))])) };
}

export async function driveDecisionCost(h, { rounds = 30, history = 300 } = {}) {
  const { inst } = h; const P = inst.project; const at = (rel) => import(pathToFileURL(path.join(P, rel)).href);
  const accept = await at('.claude/ukit/index/decision-accept-route.mjs'); const policy = await at('.claude/ukit/index/decision-accept.mjs');
  const mission = await at('.claude/ukit/runtime/mission/plan.mjs'); const out = { load: [os.loadavg()[0]], cases: {} };
  for (const k of ['UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY']) process.env[k] = inst.env[k];

  // answer: the same request, decided from the stored answer or by one more model call
  h.answer(CLEAR); const config = h.readConfig(); const summary = () => ({ intent: { kind: 'investigation' }, decisionPlane: {} });
  const applied = (cachedResult) => { const s = summary(); const o = accept.applyRouteDecisionAccept({ rootDir: P, config, routeSummary: s, promptText: PROMPTS.clear, sessionId: 'cost', cachedResult }); return { intent: s.intent.kind, applied: o.applied, reason: o.reason }; };
  const ask = () => accept.fetchAcceptDecisionInline({ rootDir: P, config, routeSummary: summary(), routingContext: { promptText: PROMPTS.clear }, deadlineMs: 60_000 });
  await ask(); const calls = h.gatewayCalls();
  out.cases.answer = await pair(Math.min(rounds, 12), { stored: () => applied(undefined), modelAgain: async () => applied(await ask()) });
  out.cases.answer.modelCalls = h.gatewayCalls() - calls;

  // source: which value decides a tie (saved preference or the default), after each kind of config edit
  const cfg = path.join(P, '.ukit/storage/config.json'); const original = fs.readFileSync(cfg, 'utf8'); const KEY = 'route.intent-kind.v1';
  const read = () => JSON.parse(fs.readFileSync(cfg, 'utf8')); const source = (c) => { const p = policy.resolveAcceptPolicy(c, 'default'); return { value: p.preferences[KEY] ?? null, threshold: p.threshold }; };
  let memo = null; const kept = () => { const s = fs.statSync(cfg); const id = `${s.mtimeMs}:${s.size}`; if (memo?.id !== id) memo = { id, c: read() }; return memo.c; };
  const put = (value, when = null) => { const c = JSON.parse(original); c.decisionPlane.accept = { ...c.decisionPlane.accept, preferences: value ? { [KEY]: value } : {} }; fs.writeFileSync(cfg, JSON.stringify(c)); if (when) fs.utimesSync(cfg, when, when); };
  const tick = new Date(1_700_000_000_000); const edits = { none: () => put(null), saved: () => put('mutation'), changed: () => put('investigation'), 'same-size-same-time': () => { put('delivery', tick); kept(); put('mutation', tick); } };
  out.cases.source = { answers: {} };
  for (const [id, edit] of Object.entries(edits)) { edit(); out.cases.source.answers[id] = { direct: source(read()), kept: source(kept()) }; }
  // the last edit replaces one eight-letter value by another inside one timestamp tick: a restored or synced file does this
  put('mutation'); Object.assign(out.cases.source, { time: (await pair(rounds * 10, { direct: () => source(read()), kept: () => source(kept()) })).time });
  fs.writeFileSync(cfg, original);

  // grant: a mission with a realistic history; valid, stale and out-of-scope grants decided by both primitives
  const m = (...a) => { const r = ukit(inst, ['mission', ...a, '--session', 'cost']); if (r.exit !== 0) throw new Error(`${a.join(' ')}: ${r.out}`); return r; };
  const head = git(inst, 'rev-parse', 'HEAD').stdout.trim(); m('capture', 'publish guard-demo 1.0.1');
  fs.writeFileSync(path.join(P, 'plan-input.json'), JSON.stringify({ objective: 'publish guard-demo', revision: 'r1', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'M1', title: 'publish', status: 'ready' }] }));
  m('plan', 'set', 'plan-input.json'); m('plan', 'candidate', head, '1.0.1'); m('plan', 'evidence', 'release-verify', 'run-1'); m('plan', 'evidence', 'review', 'review-1', 'APPROVED');
  const missionId = JSON.parse(fs.readFileSync(path.join(P, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId; const ctx = { projectRoot: P, missionId };
  for (let i = 0; i < history; i += 1) await mission.addEvidence({ ...ctx, kind: 'test', ref: `run-${i}`, summary: 'history' });
  const fold = mission._planFoldFile(P, missionId); const VERSIONS = ['1.0.1', '1.0.2'];
  const decide = () => { const st = mission.readPlan(P, missionId); return [...VERSIONS.map((version) => mission.publishDecision(st, { version }).decision), mission.publishDecision(st, { version: '1.0.1', channel: 'next' }).decision]; };
  const arms = { fold: () => decide(), replay: () => { fs.rmSync(fold, { force: true }); return decide(); } };
  const states = { 'no-grant': async () => {}, valid: () => mission.grantRelease({ ...ctx, version: '1.0.1', by: 'owner' }), 'stale-candidate': () => mission.setCandidate({ ...ctx, id: 'f'.repeat(40), version: '1.0.1' }), 'candidate-restored': () => mission.setCandidate({ ...ctx, id: head, version: '1.0.1' }) };
  out.cases.grant = { history, states: {} };
  // the fold is on disk before each change, so a kept copy that missed the change would answer from the old state
  for (const [id, change] of Object.entries(states)) { decide(); await change(); const first = decide(); const p = await pair(rounds, arms); out.cases.grant.states[id] = { first, ...p }; }

  // workflow: the guard process the release really runs, and what the plan read is of it
  const guard = []; const plan = []; const exits = new Set(); for (let r = 0; r < Math.min(rounds, 10); r += 1) { const g = await timed(() => ukit(inst, ['mission', 'guard', 'npm publish', '--session', 'cost'])); guard.push(g.ms); exits.add(g.value.exit); plan.push((await timed(() => mission.readPlan(P, missionId))).ms); }
  out.cases.workflow = { guardExits: [...exits], guard: stat(guard), planRead: stat(plan), sharePercent: +(100 * median(plan) / median(guard)).toFixed(2) };
  // a decision kept instead of the fold would answer from before the last change
  const keptDecision = decide()[0]; await mission.setCandidate({ ...ctx, id: 'e'.repeat(40), version: '1.0.1' });
  out.cases.workflow.afterCandidateChange = { keptDecision, now: decide()[0], guardExit: ukit(inst, ['mission', 'guard', 'npm publish', '--session', 'cost']).exit };
  out.load.push(os.loadavg()[0]); return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-cost-'));
  const h = await openRecommend({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
  try {
    const rec = { kind: 'ukit-v5-14-decision-cost-installed', version: h.inst.version, binSha256: sha(h.inst.bin), standIns: { model: 'local replay gateway, zero added latency' }, recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length, ...await driveDecisionCost(h, { rounds: Number(opt('--rounds', 30)) }) };
    const s = `${JSON.stringify(rec, null, 1)}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), s); else console.log(s);
  } finally { h.close(); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }); }
  process.exit(0);
}
