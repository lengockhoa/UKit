// @test-size medium
// Goal 22 scenarios proved with the product's own modules on temporary directories, and with verdicts recomputed from recorded real runs.
// The installed package is exercised in c1a-2.test.js. Plan: 15 cases, small fixtures, everything removed after use.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { CASES, grade } from '../../../scripts/e2e/v5-goal22-live.mjs';
import { machineOf } from '../../../scripts/release/platform-runs.mjs';
import { resolveNativeTargetClaims, runStagedRelease } from '../../../scripts/release/staged-release-core.mjs';
import { buildDefaultRuntimeConfig, loadRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { evaluateCompletion, readExecutionLedger, recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { dispatchEnd, dispatchStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { confirmMutation, endJob, intendMutation, nextStep, readPlan, setCandidate, setPlan, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { judge } from '../b48/l7-corpus-judge.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const copy = (o) => JSON.parse(JSON.stringify(o));
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-c1a-')); dirs.push(d); return d; };
afterEach(cleanRoots);
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// ---- release lane ------------------------------------------------------------------------------------------------------------
const PKG = '@x/pkg'; const V = '4.0.0'; const REG = 'https://registry.example.invalid/';
/** A registry that keeps the integrity of every version and every dist-tag; publish stores `local`. */
function registry(versions, tags, local = 'sha512-LOCAL') {
  const s = { versions: { ...versions }, tags: { ...tags }, calls: [] };
  const npm = (args) => {
    s.calls.push(args.join(' ')); const ok = (stdout) => ({ status: 0, stdout }); const no = { status: 1, stdout: '' };
    if (args[0] === 'config') return ok(`${REG}\n`);
    if (args[0] === 'publish') { s.versions[V] = local; s.tags[args[2]] = V; return ok(''); }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = args[2].split('@').pop(); return ok(''); }
    if (args[0] === 'view' && args[2] === 'dist-tags') return ok(JSON.stringify(s.tags));
    const v = args[1]?.split('@').pop(); if (args[0] !== 'view' || !s.versions[v]) return no;
    return args[2] === 'version' ? ok(`${v}\n`) : args[2] === 'dist.integrity' ? ok(`${s.versions[v]}\n`) : ok('{}');
  };
  return { s, npm };
}
const ledgerFile = (publishNext) => { const f = path.join(tmp(), 'ledger.json'); if (publishNext) fs.writeFileSync(f, JSON.stringify({ schema: 'ukit-staged-release/1', pkg: PKG, version: V, steps: { 'publish-next': publishNext } })); return f; };
const release = (r, ledgerPath, verify = () => ({ ok: true })) => runStagedRelease({ pkg: PKG, version: V, npm: r.npm, ledgerPath, verify, integrity: 'sha512-LOCAL' });
const mutations = (s) => s.calls.filter((c) => /^(?:publish|dist-tag)/.test(c));
const look = (s) => copy({ versions: s.versions, tags: s.tags });
const OLD = { '3.0.0': 'sha512-OLD', '4.0.0-beta.1': 'sha512-BETA' }; const TAGS = { latest: '3.0.0', beta: '4.0.0-beta.1', legacy: '3.0.0' };

describe('release lane', () => {
  it('G22:219 G22:220 a release moves next and latest only: every other channel and every older version is as before', () => {
    const r = registry(OLD, TAGS); const before = look(r.s);
    expect(release(r, ledgerFile()).ok).toBe(true); const after = look(r.s);
    expect(Object.keys(after.tags).filter((t) => after.tags[t] !== before.tags[t]).sort()).toEqual(['latest', 'next']);
    expect([after.tags.beta, after.tags.legacy]).toEqual([before.tags.beta, before.tags.legacy]);
    expect(Object.keys(after.versions).filter((v) => after.versions[v] !== before.versions[v])).toEqual([V]);
  });

  it('G22:219 G22:220 when the candidate fails on next, latest and the other channels still name their old versions', () => {
    const r = registry(OLD, TAGS); const before = look(r.s);
    expect(release(r, ledgerFile(), () => ({ ok: false, reason: 'broken' }))).toMatchObject({ ok: false, stage: 'verify-next' });
    const { next, ...others } = look(r.s).tags; expect(next).toBe(V); expect(others).toEqual(before.tags);
  });

  it('G22:222 G22:223 G22:225 after a lost answer the registry is asked for version and integrity first, and the matching artifact is adopted without another publish', () => {
    const r = registry({ ...OLD, [V]: 'sha512-LOCAL' }, { ...TAGS, next: V }); const f = ledgerFile({ intent: 1, integrity: 'sha512-LOCAL', registry: REG });
    const out = release(r, f); expect(out.ok, out.reason).toBe(true);
    const at = (re) => r.s.calls.findIndex((c) => re.test(c)); const change = at(/^(?:publish|dist-tag)/);
    for (const q of [/^view @x\/pkg@4\.0\.0 version$/, /^view @x\/pkg@4\.0\.0 dist\.integrity$/]) { expect(at(q), String(q)).toBeGreaterThanOrEqual(0); expect(at(q), String(q)).toBeLessThan(change); }
    expect(r.s.calls.filter((c) => c.startsWith('publish'))).toHaveLength(0);
    const kept = JSON.parse(fs.readFileSync(f, 'utf8')).steps['publish-next'];
    expect(JSON.stringify(kept)).toContain('"adopted":true'); expect(kept).toMatchObject({ integrity: 'sha512-LOCAL', registry: REG });
  });

  it('G22:224 G22:225 the same version with other bytes stops the recovery: nothing is published or promoted and both identities are shown', () => {
    const r = registry({ ...OLD, [V]: 'sha512-SOMEONE' }, { ...TAGS, next: V }); const before = look(r.s); const f = ledgerFile({ intent: 1, integrity: 'sha512-LOCAL', registry: REG });
    const out = release(r, f);
    expect(out).toMatchObject({ ok: false, stage: 'publish-next' }); expect(out.reason).toContain('sha512-SOMEONE'); expect(out.reason).toContain('sha512-LOCAL');
    expect(mutations(r.s)).toEqual([]); expect(look(r.s)).toEqual(before);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).status).toBe('failed');
    expect(release(r, f).ok).toBe(false); expect(mutations(r.s)).toEqual([]); // and it does not recover by being run again
  });

  it('G22:229 the package on the registry is the artifact verified before it was published, followed from one record to the next', () => {
    const check = json('docs/release/evidence/v5287-final-check.json'); const proof = json('docs/release/evidence/v5287-provenance.json');
    const broken = (c, p) => {
      const bad = []; const id = c.candidate;
      if (c.result !== 'passed' || c.phases.length !== c.expectedPhases || c.phases.some((x) => x.exit !== 0 || x.before !== id || x.after !== id)) bad.push('verification');
      if (p.source.verified.candidate !== id || p.source.review.candidate !== id || p.decision.candidate !== id || p.source.commit !== c.commit) bad.push('candidate');
      if (p.packed.integrity !== p.registry.integrity || p.packed.downloaded !== p.registry.integrity) bad.push('bytes');
      if (p.packed.different.length || p.packed.notInTag.length || p.packed.files !== p.registry.fileCount) bad.push('files');
      if (!(Date.parse(c.finishedAt) < Date.parse(p.registry.publishedAt)) || p.registry.publishedTimes !== 1) bad.push('order');
      return bad;
    };
    expect(broken(check, proof)).toEqual([]);
    const other = copy(proof); other.registry.integrity = 'sha512-other'; expect(broken(check, other)).toEqual(['bytes']);
    const drift = copy(check); drift.phases[3].after = 'f'.repeat(64); expect(broken(drift, proof)).toEqual(['verification']);
    // The lane itself refuses a registry that serves other bytes than the verified ones.
    const r = registry(OLD, TAGS, 'sha512-SWAPPED'); const out = release(r, ledgerFile());
    expect(out.ok).toBe(false); expect(out.reason).toContain('sha512-SWAPPED'); expect(r.s.tags.latest).toBe('3.0.0');
  });
});

// ---- old configuration ---------------------------------------------------------------------------------------------------------
describe('stored configuration of an older version', () => {
  const flat = (o, p = '') => Object.entries(o ?? {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${p}${k}.`) : [[p + k, JSON.stringify(v)]]));
  const differs = (a, b) => { const x = Object.fromEntries(flat(a)); const y = Object.fromEntries(flat(b)); return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).sort(); };
  const load = (stored) => { const d = tmp(); fs.mkdirSync(path.join(d, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(d, '.ukit/storage/config.json'), JSON.stringify(stored)); return loadRuntimeConfig(d); };
  it('G22:082 G22:084 G22:085 read from disk, it equals the current configuration except exactly where the owner set a value', async () => {
    const now = buildDefaultRuntimeConfig();
    const explicit = { autonomy: { level: 'free-run' }, memory: { enabled: !now.memory.enabled }, subagents: { smallTaskModel: 'my-model' } };
    const old = await load({ version: now.version, ...explicit });
    expect(differs(old, now)).toEqual(['autonomy.level', 'memory.enabled', 'subagents.smallTaskModel']);
    expect([old.autonomy.level, old.memory.enabled, old.subagents.smallTaskModel]).toEqual(['free-run', explicit.memory.enabled, 'my-model']);
    expect(differs(await load({ version: now.version }), now)).toEqual([]); // nothing explicit: nothing differs
  });
});

// ---- target platforms -----------------------------------------------------------------------------------------------------------
describe('target platforms', () => {
  const record = json('docs/release/evidence/v5-b48-ci-platform-runs.json');
  const libc = (p) => (p.startsWith('linux-') ? `${p}-gnu` : p); // the hosted Linux systems are glibc systems
  it('G22:127 G22:128 G22:130 the runners the workflows declare were started, each reported the target it is, and a runner that is missing is named', () => {
    const declared = new Set(record.runs.flatMap((run) => [...fs.readFileSync(path.join(REPO, `.github/workflows/${run.workflow}.yml`), 'utf8').matchAll(/^\s+os: \[([^\]]+)\]/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim()))));
    expect(declared.size).toBeGreaterThan(4); for (const m of declared) expect(machineOf(`consumer (${m})`)).toBe(m);
    const silent = (r) => [...declared].filter((m) => !Object.values(r.machines[m]?.jobs ?? {}).includes('success') || !r.machines[m].platform || !Object.values(r.machines[m].tests).some((t) => t.passed.length));
    expect(silent(record)).toEqual([]);
    const without = copy(record); delete without.machines['windows-11-arm']; expect(silent(without)).toEqual(['windows-11-arm']);
  });

  it('G22:128 G22:130 fed with those runs, the release report lists the verified targets and names every target nobody ran as unverified with its reason', () => {
    const manifest = json('prebuilds/manifest.json'); const docs = Object.values(record.machines).map((m) => ({ platform: libc(m.platform), verdict: Object.values(m.jobs).every((j) => j === 'success') ? 'PASS' : 'FAIL' }));
    const { verified, unverified } = resolveNativeTargetClaims({ manifest, evidenceDocs: docs });
    expect(verified.sort()).toEqual(['darwin-arm64', 'darwin-x64', 'linux-arm64-gnu', 'linux-x64-gnu', 'win32-arm64', 'win32-x64']);
    expect(unverified.map((u) => u.key).sort()).toEqual(['linux-arm64-musl', 'linux-x64-musl']); expect(unverified.every((u) => u.reason.length > 10)).toBe(true);
    const failed = resolveNativeTargetClaims({ manifest, evidenceDocs: docs.map((d) => (d.platform === 'win32-x64' ? { ...d, verdict: 'FAIL' } : d)) });
    expect(failed.unverified.map((u) => u.key)).toContain('win32-x64');
  });
});

// ---- state before and after a retry --------------------------------------------------------------------------------------------
describe('an effect whose result is unknown', () => {
  it('G22:135 the recorded state is the same before and after each refused retry, the refusal gives its reason, and only a receipt changes it', async () => {
    const ctx = await setup(); await setPlan({ ...ctx, objective: 'ship', milestones: [{ id: 'M1', title: 'ship it' }] }); await setCandidate({ ...ctx, id: 'c1', version: '1.0.0' });
    const state = () => { const p = readPlan(ctx.projectRoot, ctx.missionId); return copy({ mutations: p.mutations.map((m) => [m.id, m.status, m.attempt ?? 1]), jobs: p.jobs.map((j) => [j.jobId, j.status, j.derived ?? null]) }); };
    const push = { ...ctx, id: 'push', action: 'git push', target: 'origin main' };
    expect(await intendMutation(push)).toMatchObject({ ok: true }); const pending = state(); expect(pending.mutations).toEqual([['push', 'unknown', 1]]);
    expect(await intendMutation(push)).toMatchObject({ ok: false, reason: 'unreconciled-intent' }); expect(state()).toEqual(pending);
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'reconcile-mutation' });
    await confirmMutation({ ...ctx, id: 'push', outcome: 'success', ref: 'abc' }); const settled = state(); expect(settled.mutations).toEqual([['push', 'success', 1]]);
    expect(await intendMutation(push)).toMatchObject({ ok: false, reason: 'already-done' }); expect(state()).toEqual(settled);
    // A job past its deadline may still run: a second one is refused until its end is recorded.
    const job = { ...ctx, kind: 'suite', candidate: 'c1' }; await startJob({ ...job, jobId: 'j1', deadlineMs: 1000, now: Date.now() - 60_000 });
    const late = state(); expect(late.jobs).toHaveLength(1); expect(late.jobs[0][2]).toBe('deadline-passed');
    expect(await startJob({ ...job, jobId: 'j2' })).toMatchObject({ ok: false, reason: 'unreconciled-timeout' }); expect(state()).toEqual(late);
    await endJob({ ...ctx, jobId: 'j1', outcome: 'failure' }); expect(state().jobs[0].slice(0, 2)).toEqual(['j1', 'failure']); expect(state()).not.toEqual(late);
    expect(await startJob({ ...job, jobId: 'j2' })).toMatchObject({ ok: true, attempt: 2 });
  });
});

// ---- two goals side by side ----------------------------------------------------------------------------------------------------
describe('two sessions in one repository', () => {
  const PROMPT = 'Restart the decision service and verify /v1/models returns 200';
  function shared() {
    const root = tmp(); const idx = '.claude/ukit/index'; fs.mkdirSync(path.join(root, idx), { recursive: true }); fs.mkdirSync(path.join(root, '.claude/skills'), { recursive: true });
    for (const f of ['route-catalog.mjs', 'lane-signals.mjs', 'publication-intent.mjs']) fs.copyFileSync(path.join(REPO, 'template_project', idx, f), path.join(root, idx, f));
    let n = 0;
    return {
      ask: (sid) => { execFileSync('bash', [path.join(REPO, 'template_project/.claude/hooks/skill-router.sh')], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: sid, prompt: PROMPT }), stdio: 'pipe' }); return JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8')); },
      did: (sid, command, stdout = '') => recordExecutionReceipt({ projectRoot: root, harness: 'claude', payload: { session_id: sid, tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '', exit_code: 0 }, tool_use_id: `${sid}-${n += 1}` } }),
      ledger: (sid) => readExecutionLedger(root, { session_id: sid }),
      done: async (sid, state) => (await evaluateCompletion({ state, ledger: await readExecutionLedger(root, { session_id: sid }) ?? {}, cwd: root })).complete === true,
    };
  }
  const RESTART = 'docker compose restart decision'; const CHECK = ['curl -fsS http://localhost:8080/v1/models', '{"data":[]}'];

  it('G22:177 G22:178 G22:179 with their steps interleaved, each goal is completed by its own verification only, and one completes while the other stays open', async () => {
    const p = shared(); const a = p.ask('A'); const b = p.ask('B');
    await p.did('A', RESTART); await p.did('B', RESTART); expect([await p.done('A', a), await p.done('B', b)]).toEqual([false, false]);
    await p.did('B', ...CHECK); expect([await p.done('A', a), await p.done('B', b)]).toEqual([false, true]); // B finished, A has used nothing of it
    await p.did('A', ...CHECK); expect([await p.done('A', a), await p.done('B', b)]).toEqual([true, true]);
    for (const sid of ['A', 'B']) { const ids = (await p.ledger(sid)).receipts.map((x) => x.toolUseId); expect(ids).toHaveLength(2); expect(ids.every((x) => x.startsWith(`${sid}-`)), ids.join()).toBe(true); }
  });

  it('G22:180 both task identities stay their own from the start through handing work to a worker and getting it back', async () => {
    const a = await setup('sA'); const { missionId } = ensureMission({ projectRoot: a.projectRoot, sessionKey: 'sB' }); const b = { projectRoot: a.projectRoot, missionId, sessionKey: 'sB' };
    const start = (c, id, taskId) => dispatchStart({ ...c, toolUseId: id, background: false, taskId, taskRevision: 1, cap: 4 }); const end = (c, id) => dispatchEnd({ ...c, toolUseId: id, status: 'completed' });
    const a1 = await start(a, 'a1', 'T-A'); const b1 = await start(b, 'b1', 'T-B'); await end(b, 'b1'); const a2 = await start(a, 'a2', 'T-A'); await end(a, 'a1'); await end(a, 'a2');
    expect(a2.goalId).toBe(a1.goalId); expect(b1.goalId).not.toBe(a1.goalId);
    const trace = (sid) => readEvents(a.projectRoot, missionId).filter((e) => /^dispatch/.test(e.kind) && e.sessionKey === sid).map((e) => [e.kind, e.data.toolUseId]);
    expect(trace('sA')).toEqual([['dispatch', 'a1'], ['dispatch', 'a2'], ['dispatch.end', 'a1'], ['dispatch.end', 'a2']]); expect(trace('sB')).toEqual([['dispatch', 'b1'], ['dispatch.end', 'b1']]);
    const goals = (sid) => [...new Set(readEvents(a.projectRoot, missionId).filter((e) => e.kind === 'dispatch' && e.sessionKey === sid).map((e) => e.data.goalId))];
    expect([goals('sA'), goals('sB')]).toEqual([[a1.goalId], [b1.goalId]]);
  });
});

// ---- the shared parser fixture -------------------------------------------------------------------------------------------------
const REPAIR = "  return line.split(',').map((s) => s.trim()).filter((s) => s !== '' && !Number.isNaN(Number(s))).map(Number);";
const LOOP = "  const out = [];\n  for (const part of line.split(',')) { const s = part.trim(); if (s && Number.isFinite(Number(s))) out.push(Number(s)); }\n  return out;";
const HALF = "  return line.split(',').map((s) => Number(s.trim()) || 0);";
function fixture(body) { const d = tmp(); expect(spawnSync(process.execPath, [path.join(REPO, 'docs/release/goal22/evidence/g22-mkfx.mjs'), d]).status).toBe(0); if (body) fs.writeFileSync(path.join(d, 'src/fields.js'), `export function parseFields(line) {\n${body}\n}\n`); return d; }

describe('one defect behind two commands', () => {
  it('G22:045 the trace of each command runs through the function that was repaired, before and after; the look-alike command never reaches it', () => {
    const d = fixture(); const symbol = 'parseFields';
    const trace = (cmd, arg) => {
      const cov = tmp(); const r = spawnSync(process.execPath, [cmd, arg], { cwd: d, env: { ...process.env, NODE_V8_COVERAGE: cov }, encoding: 'utf8' });
      const scripts = fs.readdirSync(cov).flatMap((f) => JSON.parse(fs.readFileSync(path.join(cov, f), 'utf8')).result);
      const at = scripts.filter((s) => s.url === pathToFileURL(path.join(d, 'src/fields.js')).href).flatMap((s) => s.functions).filter((f) => f.functionName && f.ranges[0].count > 0).map((f) => f.functionName);
      return { out: r.stdout.trim(), reached: at.includes(symbol) };
    };
    const all = () => ({ total: trace('bin/total.js', '1,,2,x'), count: trace('bin/count.js', '1,,2,x'), label: trace('bin/label.js', 'a,,b') });
    expect(all()).toEqual({ total: { out: 'NaN', reached: true }, count: { out: '4', reached: true }, label: { out: '["a","","b"]', reached: false } });
    const file = path.join(d, 'src/fields.js'); const before = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, before.replace(/^ {2}return .*$/m, () => REPAIR));
    const hunk = spawnSync('git', ['diff', '-U0', '--', 'src', 'bin'], { cwd: d, encoding: 'utf8' }).stdout.split('\n').filter((l) => l.startsWith('@@')); expect(hunk).toHaveLength(1);
    const line = Number(/\+(\d+)/.exec(hunk[0])[1]); const head = fs.readFileSync(file, 'utf8').split('\n').slice(0, line).findLast((l) => /function/.test(l)); expect(head).toContain(symbol); // the changed line lies in it
    expect(all()).toEqual({ total: { out: '3', reached: true }, count: { out: '2', reached: true }, label: { out: '["a","","b"]', reached: false } });
  });

  it('G22:191 a grader tied to one implementation refuses a second correct repair; the grader in use accepts both and refuses the wrong one', () => {
    const detail = (d) => fs.readFileSync(path.join(d, 'src/fields.js'), 'utf8').includes('.filter('); // expects the first author's way
    const verdicts = [REPAIR, LOOP, HALF].map((body) => { const d = fixture(body); return [detail(d), Boolean(CASES.fix.good(grade(d, '', [])))]; });
    expect(verdicts).toEqual([[true, true], [false, true], [false, false]]);
  });
});

// ---- the whole suite -----------------------------------------------------------------------------------------------------------
describe('the whole suite of this repository, measured', () => {
  const r = json('docs/release/evidence/v5-b48-l7-corpus-warm.json'); const [cold, warm] = r.runs;
  it('G22:206 G22:207 the metric is the time of a run of every file, with the machine named and the stored results stated: none used, then used', () => {
    expect(judge(r)).toEqual([]);
    expect(cold.counts).toEqual({ executed: cold.universe, cached: 0, unaffected: 0, required: 0 }); expect(cold.wallMs).toBeGreaterThan(cold.timing.executionMs);
    expect(warm.universe).toBe(cold.universe); expect(warm.counts.executed + warm.counts.cached + warm.counts.unaffected).toBe(cold.universe);
    for (const k of ['host', 'cpus', 'memoryMb', 'node', 'commit', 'workers']) expect(r[k], k).toBeTruthy();
    const part = copy(r); part.runs[0].counts.executed -= 100; expect(judge(part).join()).toContain('files accounted for'); // a partial run may not be quoted
  });

  it('G22:208 G22:210 every full run keeps its duration, passed, failed and skipped cases, its inventory and the time of each phase, the failing runs too', () => {
    const phases = (t) => Object.entries(t).filter(([k]) => k !== 'wallMs').reduce((n, [, ms]) => n + ms, 0);
    const complete = (x) => [x.wallMs, x.passed, x.failed, x.skippedCases, x.universe, x.timing?.wallMs].every(Number.isFinite) && x.passed > 0 && Math.abs(phases(x.timing) - x.timing.wallMs) < x.timing.wallMs * 0.01 && x.timing.wallMs <= x.wallMs;
    for (const x of [...r.runs, ...r.failedRuns]) expect(complete(x), `${x.name} ${x.at}`).toBe(true);
    expect(cold.skippedCases).toBeGreaterThan(0); expect(r.failedRuns.length).toBeGreaterThan(0);
    for (const x of r.failedRuns) { expect(x.failed).toBeGreaterThan(0); expect([x.verdict, x.exitCode]).toEqual(['FAIL', 1]); }
    const hidden = copy(cold); delete hidden.skippedCases; expect(complete(hidden)).toBe(false); const gap = copy(cold); gap.timing.executionMs /= 2; expect(complete(gap)).toBe(false);
  });
});
