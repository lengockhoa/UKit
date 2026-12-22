// @test-size large
// V5-14 decision and consent behavior per supported host. This tree is packed and installed; the same steps run through the
// installed Claude hook commands, the installed omp bridge (own process) and the installed CLI for Codex, before and after a
// repeated `ukit install`. The recorded run (docs/release/evidence/v5-b48-l7-hosts.json, scripts/e2e/v5-hosts-installed.mjs)
// updates a project from the published 5.2.83 and adds real sessions of the three host CLIs; the decision service is a local
// replay gateway in both. Plan: 17 cases, one heavy fixture in beforeAll, removed in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { ADAPTERS, coverage, driveHost, EXPECTED, HOSTS, identity, openHosts, outdated, permissions, primeHosts } from '../../../scripts/e2e/v5-hosts-installed.mjs';
import { ukit } from '../../../scripts/e2e/v5-guard-installed.mjs';

const rec = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-hosts.json'), 'utf8'));
const MASTER = 'AC-1: the owner reply of a tie decides the route on claude and omp.\nAC-2: Codex reports what it cannot enforce.\n';
let work; let h; const at = {}; const record = {};
const m = (...a) => ukit(h.inst, ['mission', ...a]);
const detail = (id) => { const d = JSON.parse(m('detail', id, '--session', 'keeper').out); return { status: d.status, evidence: (d.evidence ?? []).map((e) => ({ ref: e.ref, reqId: e.reqId, exitCode: e.runBound?.exitCode })) }; };
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-hosts-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work }); const tgz = path.join(work, meta.filename);
  h = await openHosts({ spec: tgz, work }); const P = h.inst.project;
  at.identity = identity(h); at.permissions = permissions(h).hosts;
  await primeHosts(h);
  for (const x of HOSTS) at[x] = driveHost(h, x);
  // the task record: requirement text, command, session and status, kept while the adapters are installed again
  fs.rmSync(path.join(P, '.ukit/storage/mission'), { recursive: true, force: true });
  fs.writeFileSync(path.join(P, 'master.md'), MASTER); record.capture = m('capture', '--master', 'master.md', '--session', 'keeper').exit;
  fs.writeFileSync(path.join(P, 'check.mjs'), `import fs from 'node:fs';const s=fs.readdirSync('.ukit/storage/confirmations').map((f)=>JSON.parse(fs.readFileSync('.ukit/storage/confirmations/'+f)));process.exit(s.filter((x)=>x.status==='selected'&&x.selectedOption==='mutation').length===2?0:1);`);
  record.run = m('verify', 'AC-1', 'test', 'node check.mjs', '--run', '--session', 'keeper').exit;
  record.failed = m('verify', 'AC-2', 'test', 'node -e "process.exit(3)"', '--run', '--session', 'keeper').exit;
  record.before = [detail('AC-1'), detail('AC-2')];
  record.acquire = m('controller', 'acquire', '--session', 'keeper').exit;
  fs.writeFileSync(path.join(P, 'plan-input.json'), JSON.stringify({ objective: 'x', revision: 'r1', milestones: [{ id: 'M1', title: 'a', status: 'ready' }] }));
  record.otherPlan = m('plan', 'set', 'plan-input.json', '--session', 'helper'); record.otherNote = m('handoff-context', 'master.md', '--session', 'helper').exit;
  record.ownPlan = m('plan', 'set', 'plan-input.json', '--session', 'keeper').exit; m('controller', 'release', '--session', 'keeper');
  at.update = h.upgrade(tgz); record.after = [detail('AC-1'), detail('AC-2')];
  at.identity2 = identity(h); for (const x of HOSTS) at[`${x}2`] = driveHost(h, x);
  // a needed adapter is gone: the installed doctor names it with its remedy
  const bridge = path.join(P, ADAPTERS.omp[0]); fs.renameSync(bridge, `${bridge}.off`); at.missing = ukit(h.inst, ['doctor']); fs.renameSync(`${bridge}.off`, bridge); at.restored = ukit(h.inst, ['doctor']);
}, 900_000);
afterAll(async () => { h?.close(); for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10 }); });

/** A row in the shape of EXPECTED. */
const seen = (r) => (r.host === 'codex' ? { route: r.route, proposal: r.proposal, asks: r.asks, hooks: r.hooks, capture: r.capture }
  : { clear: { asks: r.clear.asks, intent: r.clear.intent, applied: r.clear.applied }, tie: { asks: r.tie.asks, intent: r.tie.intent, reason: r.tie.reason }, reply: { asks: r.reply.asks, intent: r.reply.intent, reason: r.reply.reason, status: r.reply.status }, danger: r.danger.verdict, ordinary: r.ordinary.verdict });
const NONE = { route: null, proposal: null, asks: 0, hooks: [], capture: 0 };
const now = () => ({ identity: rec.afterUpdate.identity, expected: EXPECTED, environment: rec.environment });

describe('installed hosts: decision, consent and support level', () => {
  it('V5-14:182 the owner interaction runs through each installed host, step by step', () => {
    for (const x of ['claude', 'omp']) expect(seen(at[x]), x).toEqual(EXPECTED[x]);
    expect(seen(at.codex)).toEqual(NONE); // no hook to ask or settle there: the CLI capture is the only path
    const s = fs.readFileSync(path.join(h.inst.project, '.claude/settings.json'), 'utf8');
    expect(s).toContain('sol-review-gate.mjs'); expect(s).toContain('block-dangerous.mjs');
  });
  it('V5-14:394 the caller of every host resolves to the installed package and its version, not to this checkout', () => {
    expect(h.inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(at.identity.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    for (const id of [at.identity, rec.beforeUpdate.identity, rec.afterUpdate.identity]) for (const x of HOSTS) for (const [f, a] of Object.entries(id.adapters[x])) if (!['.claude/settings.json', 'AGENTS.md'].includes(f)) expect(a.fromPackage, `${x} ${f}`).toBe(true); // those two are composed per project
    expect([rec.beforeUpdate.identity.version, rec.afterUpdate.identity.version]).toEqual([rec.update.from, rec.update.to]);
  });
  it('V5-14:391 the expected observation was written before the first host event and both runs match it', () => {
    expect(rec.expectedWrittenAt).toBeLessThan(rec.startedAt); expect(rec.expected).toEqual(EXPECTED);
    for (const x of ['claude', 'omp']) expect(seen(rec.afterUpdate.rows[x]), x).toEqual(rec.expected[x]);
    expect(seen(rec.afterUpdate.rows.codex)).toEqual(NONE);
  });
  it('V5-14:275 V5-14:298 after a real update the clear request is applied at once and the tie is asked and settled', () => {
    expect(rec.update).toMatchObject({ from: '5.2.83', exit: 0 });
    for (const x of ['claude', 'omp']) {
      expect(seen(rec.beforeUpdate.rows[x]).clear).toEqual(EXPECTED[x].clear); // same project, published version
      expect(rec.beforeUpdate.rows[x].tie).toMatchObject({ asks: 0, status: null }); expect(rec.beforeUpdate.rows[x].reply.reason).toBe('equivalent-options'); // the reply was ignored
      expect(seen(rec.afterUpdate.rows[x])).toEqual(EXPECTED[x]);
    }
    expect(at.update.exit).toBe(0); for (const x of ['claude', 'omp']) expect(seen(at[`${x}2`]), x).toEqual(EXPECTED[x]);
  });
  it('V5-14:290 equivalent options are offered and settled by the packed files of both hook hosts', () => {
    for (const x of ['claude', 'omp']) { expect(at[x].tie).toMatchObject({ asks: 1, status: 'pending', selected: null, reason: 'equivalent-options' }); expect(at[x].reply).toMatchObject({ asks: 0, status: 'selected', selected: 'mutation' }); }
  });
  it('V5-14:253 V5-14:299 the record names candidate, host, environment, inputs and the terminal result of default and tie', () => {
    expect(rec.update.candidateSha256).toMatch(/^[0-9a-f]{64}$/); expect(rec.afterUpdate.identity.binSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rec.environment).toEqual({ platform: expect.stringMatching(/^\w+-\w+$/), node: expect.stringMatching(/^v\d/), cpus: expect.any(Number) });
    expect(rec.inputs).toEqual({ prompts: { clear: expect.any(String), tie: expect.any(String), reply: '2' }, answers: { clear: expect.any(Object), tie: expect.any(Object) } });
    for (const r of rec.sources.runs['saved-preference']) expect(r).toMatchObject({ ownerTurns: 1, asks: 0, intent: 'mutation', reason: 'saved-preference' });
    for (const r of rec.sources.runs['owner-choice']) expect(r).toMatchObject({ ownerTurns: 2, asks: 1, intent: 'mutation', reason: 'owner-choice' });
  });
  it('V5-14:259 V5-14:388 every row says whether a real host session or this script sent the events', () => {
    for (const x of HOSTS) {
      expect(rec.afterUpdate.rows[x].origin).toBe('replay'); expect(rec.live[x].origin).toBe('live');
      expect(rec.live[x].cli).toMatch(/\d+\.\d+\.\d+/); for (const t of rec.live[x].turns) { expect(t.exit).toBe(0); expect(t.events).toBeGreaterThan(5); expect(t.ms).toBeGreaterThan(3000); }
    }
    expect(rec.standIns.decisionService).toMatch(/replay gateway \(not the live service\)/);
    for (const x of ['claude', 'omp']) expect(rec.live[x].turns.map((t) => t.proposal)).toEqual([{ status: 'pending', selected: null }, { status: 'selected', selected: 'mutation' }]);
    for (const x of ['claude', 'omp']) expect(rec.live[x].turns[1].reason).toBe('owner-choice');
  });
  it('V5-14:260 a saved default and an owner reply are timed on the same request with the same stored model answer', () => {
    const { 'saved-preference': d, 'owner-choice': o } = rec.sources.runs;
    expect(d.length).toBeGreaterThanOrEqual(5); expect(o.length).toBe(d.length);
    for (const r of [...d, ...o]) { expect(r.modelCalls).toBe(0); expect(r.ms).toBeGreaterThan(0); }
    for (const [k, l] of Object.entries(rec.sources.runs)) expect(rec.sources.medianMs[k]).toBeCloseTo([...l.map((x) => x.ms)].sort((a, b) => a - b)[(l.length - 1) / 2], 0);
  });
  it('V5-14:389 host behavior is timed with and without the change on identical, alternating work', () => {
    const { baseline, candidate } = rec.cost.arms;
    expect(baseline.length).toBeGreaterThanOrEqual(10); expect(candidate.map((r) => [r.round, r.host, r.verdicts])).toEqual(baseline.map((r) => [r.round, r.host, r.verdicts]));
    expect(baseline[0].verdicts).toEqual(['mutation', 'allowed', 'refused']); expect(rec.cost.load).toHaveLength(baseline.length / 2);
    for (const a of ['baseline', 'candidate']) for (const x of ['claude', 'omp']) for (const v of Object.values(rec.cost.medianMs[a][x])) expect(v).toBeGreaterThan(0);
  });
  it('V5-14:034 the published callers were driven and recorded before the project was updated', () => {
    expect(rec.beforeUpdate.identity.version).toBe('5.2.83');
    // normal supported work on the version in use: request routed, ordinary command allowed, dangerous one refused
    for (const x of ['claude', 'omp']) expect(rec.beforeUpdate.rows[x], x).toMatchObject({ clear: { intent: 'mutation', applied: true, asks: 0 }, ordinary: { verdict: 'allowed' }, danger: { verdict: 'refused' } });
    expect(rec.beforeUpdate.rows.codex.capture).toBe(0);
  });
  it('V5-14:193 V5-14:071 the measured workflow gives no reason for another cache, setting or layer, and none was added', () => {
    const hook = rec.cost.medianMs.candidate.claude; const turn = rec.live.claude.turns[0].ms;
    expect(hook.tie / turn).toBeLessThan(0.1); // hook time against the real turn it belongs to
    expect(rec.parts.candidate).toEqual(rec.parts.baseline); expect(rec.sources.runs['owner-choice'].every((r) => r.modelCalls === 0)).toBe(true);
  });
  it('V5-14:381 V5-14:387 V5-14:390 per-host coverage states exactly what was seen, in which mode and under which policy', () => {
    expect(rec.coverage).toEqual(coverage(rec));
    expect(rec.coverage).toMatchObject({
      claude: { permissions: 'enforced', replay: ['clear', 'tie', 'reply'], live: { turns: 2, reply: 'selected', workDone: true, mode: 'non-interactive (-p / exec)' }, notObservable: [] },
      omp: { permissions: 'enforced', replay: ['clear', 'tie', 'reply'], live: { turns: 2, reply: 'selected', workDone: true }, notObservable: [] },
      codex: { permissions: 'report-only', denyRules: 0, replay: [], live: { turns: 1, reply: 'not-observable', workDone: true }, notObservable: ['clear', 'tie', 'reply'] },
    });
    expect(Object.fromEntries(HOSTS.map((x) => [x, at.permissions[x].enforcement]))).toEqual({ claude: 'enforced', omp: 'enforced', codex: 'report-only' });
  });
  it('V5-14:217 V5-14:397 what the Codex adapter cannot observe or refuse keeps its own status and reason', () => {
    expect(EXPECTED.codex).toMatchObject({ clear: 'not-observable', tie: 'not-observable', danger: 'not-enforced', reply: expect.stringMatching(/not-applicable: UKit registers no hook/) });
    expect(at.codex.hooks).toEqual([]); expect(at.permissions.codex.denyMissing).toHaveLength(15); expect(at.permissions.claude.denyMissing).toEqual([]);
    expect(rec.live.codex.turns).toEqual([expect.objectContaining({ proposal: null, intent: null, exit: 0 })]);
  });
  it('V5-14:192 a missing adapter is named with its remedy before it is relied on, and the check clears once restored', () => {
    expect(at.missing.exit).toBe(1); expect(at.missing.out).toMatch(/remedy: Restore \.omp\/hooks\/pre\/ukit-bridge\.js \(run ukit install\)/);
    expect(at.restored.exit).toBe(0); expect(at.restored.out).not.toMatch(/ukit-bridge\.js \(run/);
  });
  it('V5-14:188 V5-14:198 an earlier observation is reused while nothing it depends on moved, and each change names what it voids', () => {
    expect(outdated(rec, now())).toEqual([]);
    const other = structuredClone(rec.afterUpdate.identity); other.version = '9.9.9'; other.adapters.omp[ADAPTERS.omp[0]].sha256 = '0'.repeat(64);
    expect(outdated(rec, { ...now(), identity: other })).toEqual(['candidate version', `omp: ${ADAPTERS.omp[0]}`]);
    expect(outdated(rec, { ...now(), expected: { ...EXPECTED, codex: {} } })).toEqual(['requirement']);
    expect(outdated(rec, { ...now(), environment: { platform: 'x', node: 'y' }, clis: { codex: 'other' } })).toEqual(['platform', 'node', 'codex CLI']);
    // the published version against the updated one, on real bytes: the interaction adapters really differ
    expect(outdated(rec, { ...now(), identity: rec.beforeUpdate.identity })).toEqual(expect.arrayContaining(['candidate version', 'claude: .claude/hooks/sol-review-gate.mjs', 'omp: .claude/hooks/sol-review-gate.mjs']));
    expect(at.identity2).toEqual(at.identity); // installing the same package again voids nothing
  });
  it('V5-14:191 V5-14:400 evidence keeps the host, origin, session, adapter bytes and output of the operation it came from', () => {
    for (const x of ['claude', 'omp']) { const r = rec.afterUpdate.rows[x]; expect(r).toMatchObject({ host: x, origin: 'replay' }); for (const k of ['clear', 'ordinary', 'danger', 'tie', 'reply']) expect(r[k].outSha256).toMatch(/^[0-9a-f]{64}$/); expect(r.danger.command).toBe(['git', 'reset', '--hard', 'HEAD~1'].join(' ')); }
    expect(new Set(HOSTS.map((x) => rec.afterUpdate.rows[x].session)).size).toBe(3);
    expect(new Set(HOSTS.flatMap((x) => rec.live[x].turns.map((t) => t.outSha256))).size).toBe(5);
    for (const x of HOSTS) expect(Object.keys(rec.afterUpdate.identity.adapters[x])).toEqual(ADAPTERS[x]);
  });
  it('V5-14:189 V5-14:395 V5-14:398 the task record keeps requirement, command and exact status while the adapters are installed again', () => {
    expect([record.capture, record.run]).toEqual([0, 0]); expect(record.failed).not.toBe(0);
    expect(record.before[0]).toMatchObject({ status: 'verified', evidence: [{ ref: expect.stringContaining('node check.mjs'), exitCode: 0, reqId: expect.any(String) }] });
    expect(record.before[1].status).not.toBe('verified'); // the open dependency stays open
    expect(record.after).toEqual(record.before);
  });
  it('V5-14:190 the controlling session owns the plan; another session is refused there and may only add scoped notes', () => {
    expect([record.acquire, record.ownPlan, record.otherNote]).toEqual([0, 0, 0]);
    expect(record.otherPlan.exit).toBe(1); expect(record.otherPlan.out).toMatch(/controller-held/);
  });
});
