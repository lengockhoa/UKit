// UVE shadow calibration (`test-batches.mjs uve shadow`): the only way a project earns the right to skip tests.
// In a private clone of HEAD it plants small generic faults one at a time, asks the normal selector for its plan, runs the
// FULL suite and compares: a failing file outside the selection is a miss. The evidence is written to the project's
// ledger and the gate is evaluated from it; any confirmed miss keeps the gate closed. The project's own tree, index, git
// metadata and tests are never touched, and the selector is never told that a fault was planted.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as uve from './uve.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const norm = (r) => (r && typeof r === 'object' ? { failed: Boolean(r.failed), detail: r.detail ?? null } : { failed: Boolean(r), detail: null });
const label = (r) => (r.failed ? 'fail' : 'pass');

/**
 * Miss rule isolation-rerun-v3: a failing file outside the selection is a CONFIRMED miss when it fails alone under the
 * mutation more often than alone on the baseline, with equal run counts. After the first isolated failure the runs
 * alternate baseline / mutated so time-correlated load lands on both sides; ties are not attributed to the mutation and
 * stay in the evidence as `unconfirmed`. `rerun` returns a boolean (true = failed) or { failed, detail }.
 */
export async function confirmMisses({ candidates, rerun, attempts = 5 }) {
  const confirmed = [];
  const confirmedEvidence = [];
  const unconfirmed = [];
  for (const file of candidates) {
    const mutated = [];
    const baseline = [];
    const order = [];
    while (mutated.length < attempts && !mutated.some((r) => r.failed)) { mutated.push(norm(await rerun(file, { mutated: true }))); order.push('M'); }
    if (mutated.some((r) => r.failed)) {
      while (baseline.length < attempts || mutated.length < attempts) {
        if (baseline.length < attempts) { baseline.push(norm(await rerun(file, { mutated: false }))); order.push('B'); }
        if (mutated.length < attempts) { mutated.push(norm(await rerun(file, { mutated: true }))); order.push('M'); }
      }
    }
    const mutatedFails = mutated.filter((r) => r.failed).length;
    const baselineFails = baseline.filter((r) => r.failed).length;
    const evidence = { file, mutatedRuns: mutated.map(label), baselineRuns: baseline.map(label), order: order.join('') };
    const details = { mutated: mutated.map((r) => r.detail), baseline: baseline.map((r) => r.detail) };
    if ([...details.mutated, ...details.baseline].some((d) => d !== null)) evidence.failureDetail = details;
    if (mutatedFails > baselineFails) { confirmed.push(file); confirmedEvidence.push(evidence); continue; }
    unconfirmed.push({ ...evidence, reason: mutatedFails ? `fails alone on the unmutated baseline at least as often (${baselineFails}/${attempts} vs ${mutatedFails}/${attempts} under the mutation; not attributed to it)` : `passes alone under the mutation in ${attempts}/${attempts} isolated reruns (failed only in the full run)` });
  }
  return { confirmed, unconfirmed, confirmedEvidence };
}

// ---------------------------------------------------------------- generic faults

const OPS = [[/===/, '!=='], [/!==/, '==='], [/ >= /, ' < '], [/ <= /, ' > '], [/ > /, ' <= '], [/ < /, ' >= '], [/ && /, ' || '], [/ \|\| /, ' && '], [/\btrue\b/, 'false'], [/\bfalse\b/, 'true'], [/\bTrue\b/, 'False'], [/\bFalse\b/, 'True'], [/ \+ /, ' - '], [/ \* /, ' / '], [/\b([1-9]\d*)\b/, (m) => String(Number(m) + 1)], [/'([A-Za-z][\w-]*)'/, (m) => `'${m.slice(1, -1)}X'`], [/"([A-Za-z][\w-]*)"/, (m) => `"${m.slice(1, -1)}X"`]];
const CODE = /\.([cm]?[jt]sx?|py|vue|svelte)$/;
const TESTISH = /(^|\/)(tests?|__tests__|spec|e2e)\//;
const FIXTURE = /(^|\/)(fixtures?|__fixtures__|testdata)\//;
const TEST_CONFIG = /(^|\/)((vitest|vite|jest)\.config\.[cm]?[jt]s|pytest\.ini|pyproject\.toml|setup\.cfg|conftest\.py)$/;
const CONTRACT = /contract|schema|proto|openapi|dto|types?\b|\bapi\b|routes?/i;

/** All one-token faults of a file: [{ line, from, to, text }] (text = the mutated file). Comments and imports are left alone. */
export function faultsOf(text) {
  const out = [];
  const lines = text.split('\n');
  lines.forEach((ln, i) => {
    if (/^\s*(\/\/|\/?\*|#|import\b|from\b|export .* from\b)|\brequire\(/.test(ln)) return;
    let rank = 0; // a second fault on the same line is used only after every line had one
    for (const [re, to] of OPS) {
      const m = re.exec(ln);
      if (!m) continue;
      const next = ln.slice(0, m.index) + (typeof to === 'function' ? to(m[0]) : to) + ln.slice(m.index + m[0].length);
      out.push({ line: i + 1, from: ln.trim().slice(0, 160), to: next.trim().slice(0, 160), rank, text: [...lines.slice(0, i), next, ...lines.slice(i + 1)].join('\n') });
      rank += 1;
    }
  });
  return out.sort((a, b) => a.rank - b.rank);
}

/** Round-robin over categories and files, reachable files first; deterministic for one tree. */
export function pickFaults({ root, files, universe, index, limit }) {
  const graph = uve.buildGraph(root, index);
  const tests = new Set(universe);
  const reach = (f) => { const seen = new Set([f]); const q = [f]; let n = 0; for (let i = 0; i < q.length; i += 1) for (const p of graph.rev.get(q[i]) ?? []) if (!seen.has(p)) { seen.add(p); q.push(p); if (tests.has(p)) n += 1; } return n; };
  const pools = { 'shared-core': [], contract: [], fixture: [], 'test-discovery-config': [], function: [] };
  const src = [];
  for (const f of files) {
    if (tests.has(f) || uve.isGeneratedPath(f)) continue;
    if (TEST_CONFIG.test(f)) pools['test-discovery-config'].push(f);
    else if (FIXTURE.test(f)) pools.fixture.push(f);
    else if (CODE.test(f) && !TESTISH.test(f)) src.push([f, reach(f)]);
  }
  src.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const core = new Set(src.slice(0, Math.max(1, Math.ceil(src.length / 10))).filter(([, n]) => n > 1).map(([f]) => f));
  for (const [f] of src) pools[core.has(f) ? 'shared-core' : CONTRACT.test(f) ? 'contract' : 'function'].push(f);
  const queues = Object.entries(pools).map(([category, list]) => {
    const per = list.slice(0, limit).map((f) => { try { const s = fs.readFileSync(path.join(root, f), 'utf8'); return s.length < 400_000 ? faultsOf(s).map((x) => ({ ...x, file: f })) : []; } catch { return []; } });
    const flat = []; for (let i = 0; per.some((p) => p[i]); i += 1) for (const p of per) if (p[i]) flat.push(p[i]);
    return flat.map((x) => ({ ...x, category }));
  });
  const out = [];
  for (let i = 0; out.length < limit && queues.some((q) => q[i]); i += 1) for (const q of queues) if (q[i] && out.length < limit) out.push(q[i]);
  return out.map((x, i) => ({ ...x, id: i + 1, kind: `${x.category}-edit (line ${x.line})` }));
}

// ---------------------------------------------------------------- run

const failing = (j) => [...new Set([...(j.failedIds ?? []).map((id) => String(id).split(/ > |::/)[0]), ...(j.fileErrors ?? []).map((e) => e.file)])].sort();

/**
 * Opt-in (`"autoCalibrate": true` or `{ "minutes": 90 }` in .ukit/storage/test-batches.json): after a green run whose gate is closed the
 * calibration starts by itself, detached, at the lowest priority and without a run slot, so no run waits for it. Once per
 * commit and rule set, never twice at a time, never on CI or for a release, and only when it can end within the allowed time.
 */
export function autoCalibrate(root, { setting, suiteMs, framework = null, limit = 24, env = process.env, start = spawn }) {
  const minutes = Number(setting?.minutes) > 0 ? Number(setting.minutes) : 60;
  const no = (reason) => ({ started: false, reason });
  if (env.UKIT_UVE_AUTO) return no('this run belongs to a calibration');
  if (env.CI || uve.purposeFromEnv(env) === 'release') return no('not started on CI or for a release');
  if (uve.ledgerLinked(root)) return no(uve.LINKED_LEDGER);
  const rules = uve.rulesHash();
  if (uve.readLedger(root).some((e) => e.rec.rulesHash === rules && e.rec.platform === uve.prebuildKey())) return no('a calibration of these rules is already recorded; its result stands');
  const expected = Math.ceil(((limit + 1) * suiteMs) / 60_000);
  if (expected > minutes) return no(`it would take about ${expected} min and ${minutes} min are allowed (autoCalibrate.minutes)`);
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 20_000 }).stdout?.trim();
  if (!head) return no('not a git repository with a commit');
  const dir = path.join(root, '.ukit', 'storage', 'uve'); const file = path.join(dir, 'auto-calibrate.json');
  if (!uve.stateDirSafe(root, dir)) return no('the state directory is a link or leaves the project');
  let last = null; try { last = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first time */ }
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  if (last?.pid && Date.now() - last.at < last.minutes * 60_000 && alive(last.pid)) return no('a calibration is running');
  if (last?.rules === rules && last.head === head) return no('already tried for this commit');
  try {
    fs.mkdirSync(dir, { recursive: true }); fs.rmSync(file, { force: true });
    const rec = { rules, head, minutes, at: Date.now() };
    fs.writeFileSync(file, JSON.stringify(rec), { flag: 'wx' }); // two runs that end together: one of them starts it
    const logFile = path.join(dir, 'auto-calibrate.log'); fs.rmSync(logFile, { force: true }); const log = fs.openSync(logFile, 'wx');
    const child = start(process.execPath, [path.join(HERE, 'test-batches.mjs'), 'uve', 'shadow', '--root', root, '--limit', String(limit), ...(framework ? ['--framework', framework] : [])],
      { cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log], env: { ...env, UKIT_UVE_AUTO: String(minutes), UKIT_UVE_SLOTS: '0' } });
    child.on('error', () => {}); child.unref(); fs.closeSync(log);
    fs.writeFileSync(file, JSON.stringify({ ...rec, pid: child.pid }));
    return { started: true, reason: `started in the background for at most ${minutes} min; no run waits for it, and later runs skip proven work once it passes` };
  } catch (e) { return no(`could not be started: ${e.code ?? e.message}`); }
}

/** In the process started by autoCalibrate: lowest priority, and the same clean stop as Ctrl-C when the time is over. */
export function boundAuto(env = process.env) {
  const minutes = Number(env.UKIT_UVE_AUTO); if (!(minutes > 0)) return;
  try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch { /* it still ends in time */ }
  setTimeout(() => { process.stderr.write('[uve shadow] time is over; stopped, the gate stays closed\n'); if (!process.emit('SIGTERM')) process.exit(130); }, minutes * 60_000).unref();
}

export async function runShadow(root, { limit = 24, framework = null, out = null, log = () => {} } = {}) {
  const git = (cwd, ...a) => spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'core.longpaths=true', ...a], { cwd, encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
  const fail = (error) => ({ ok: false, error });
  if (git(root, 'rev-parse', 'HEAD').status !== 0) return fail('not a git repository with a commit');
  if (!out && uve.ledgerLinked(root)) return fail(uve.LINKED_LEDGER); // before the long run, not after it
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uve-shadow-'));
  const box = path.join(work, 'tree');
  let child = null; let stopping = false;
  // The runner in the clone ends its own test processes on SIGTERM (Windows has no such signal: the whole tree is ended there); until it has, they still write there and the folder would come back.
  const stop = async () => {
    if (stopping) return; stopping = true;
    const c = child;
    if (c) await new Promise((done) => { c.once('close', done); if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else c.kill('SIGTERM'); setTimeout(() => { c.kill('SIGKILL'); setTimeout(done, 500); }, 10_000); });
    for (let i = 0; i < 20; i += 1) {
      try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 }); } catch { /* somebody still writes there */ }
      await new Promise((next) => setTimeout(next, 100));
      if (!fs.existsSync(work)) break;
    }
    process.exit(130);
  };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  const node = (args) => new Promise((resolve) => {
    if (stopping) return; // stop() ends the process
    child = spawn(process.execPath, args, { cwd: box, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let so = ''; let se = '';
    child.stdout.on('data', (d) => { so += d; }); child.stderr.on('data', (d) => { se = (se + d).slice(-4000); });
    child.on('error', (e) => resolve({ status: null, json: null, se: String(e) }));
    child.on('close', (status) => { child = null; if (stopping) return; let json = null; try { json = JSON.parse(so); } catch { /* no report */ } resolve({ status, json, se: se || so.slice(-400) }); });
  });
  const fw = framework ? ['--framework', framework] : [];
  const cli = (mode, ...rest) => node([path.join(HERE, 'test-batches.mjs'), mode, '--json', '--root', box, ...fw, ...rest]);
  const refresh = (f) => node([path.join(HERE, 'refresh-index.mjs'), '--root', box, ...(f ? ['--changed', f] : [])]);
  try {
    const t0 = performance.now();
    const c = git(root, 'clone', '-q', '--no-hardlinks', '--', root, box); // own .git: nothing is registered in the project's repository. Long paths: Windows git refuses to write them unless told
    if (c.status !== 0) return fail(`clone failed: ${(c.stderr ?? '').trim().slice(0, 200)}`);
    const head = git(root, 'rev-parse', 'HEAD').stdout.trim();
    if (git(box, 'checkout', '-q', '--detach', head).status !== 0) return fail('checkout of HEAD failed');
    const createMs = Math.round(performance.now() - t0);
    const exclude = ['.ukit/', '.cache/'];
    for (const dep of ['node_modules', '.venv', 'venv']) if (fs.existsSync(path.join(root, dep)) && !fs.existsSync(path.join(box, dep))) { fs.symlinkSync(path.join(root, dep), path.join(box, dep), process.platform === 'win32' ? 'junction' : undefined); exclude.push(dep); }
    fs.appendFileSync(path.join(box, '.git', 'info', 'exclude'), `\n${exclude.join('\n')}\n`);
    // The selector under test is the one this project uses: same settings, same learned runtime edges.
    for (const rel of [path.join('.ukit', 'storage', 'config.json'), path.join('.ukit', 'storage', 'uve', 'coverage.json')]) if (fs.existsSync(path.join(root, rel)) && !fs.existsSync(path.join(box, rel))) { fs.mkdirSync(path.dirname(path.join(box, rel)), { recursive: true }); fs.copyFileSync(path.join(root, rel), path.join(box, rel)); }
    await refresh();
    const base = await cli('run', '--changed'); // full run on the clean tree; a PASS commits the native checkpoint
    if (base.json?.verdict !== 'PASS') return fail(`the unchanged suite is not green in a clean clone (${base.json?.verdict ?? 'no report'}); fix it before calibrating: ${(base.json?.failedIds ?? []).slice(0, 3).join(', ') || base.json?.error || base.se.slice(-200)}`);
    const universe = Object.keys(base.json.plan.files);
    const index = uve.loadIndex(box);
    if (!index.ok) return fail('no index in the clone');
    const tracked = git(box, 'ls-files').stdout.split('\n').filter(Boolean);
    const faults = pickFaults({ root: box, files: tracked, universe, index, limit });
    const results = []; const unplannable = [];
    for (const m of faults) {
      const abs = path.join(box, m.file); const orig = fs.readFileSync(abs, 'utf8');
      const digest = crypto.createHash('sha256').update(JSON.stringify([m.category, m.kind, m.file, m.from, m.to])).digest('hex');
      const head3 = { id: m.id, category: m.category, kind: m.kind, file: m.file, from: m.from, to: m.to, mutationDigest: digest };
      try {
        fs.writeFileSync(abs, m.text); await refresh(m.file);
        fs.rmSync(path.join(box, '.ukit', 'storage', 'uve', 'evidence'), { recursive: true, force: true }); // no cached evidence: selection only
        const p = (await cli('plan', '--changed')).json?.plan;
        const full = await cli('run');
        // The fault broke discovery itself: no plan exists, so nothing could be skipped. That is safe only when the selective
        // run refuses as well; it is recorded, but it is not a comparison (it says nothing about recall).
        if (!p && full.json?.verdict !== 'PASS' && (await cli('run', '--changed')).json?.verdict !== 'PASS') { unplannable.push(head3); log(`#${m.id}/${faults.length} ${m.category} ${m.file}:${m.line} breaks test discovery: refused by the selective run too`); continue; }
        if (!p) { results.push({ ...head3, error: 'no plan' }); continue; }
        const selected = new Set(Object.keys(p.files).filter((f) => p.files[f].status === 'required'));
        // No report at all (the fault broke discovery or the config) is a failure of the whole suite.
        const bad = full.json?.failedIds || full.json?.fileErrors ? failing(full.json) : [];
        const broke = !bad.length && full.json?.verdict !== 'PASS';
        const failingTests = broke ? [...universe] : bad;
        const { confirmed, unconfirmed, confirmedEvidence } = await confirmMisses({
          candidates: failingTests.filter((f) => !selected.has(f)),
          rerun: async (file, { mutated }) => { fs.writeFileSync(abs, mutated ? m.text : orig); try { const r = await cli('run', '--', file); return { failed: r.json?.verdict !== 'PASS', detail: (r.json?.failedIds ?? []).slice(0, 5) }; } finally { fs.writeFileSync(abs, m.text); } },
        });
        const k = p.counts;
        results.push({ ...head3, authority: p.authority, changed: p.changed, forcedAll: p.forcedAll, selected: selected.size, universe: p.universe, accountingEqual: k.required + k.cached + k.unaffected + k.executed === p.universe, selectionRatio: +(selected.size / p.universe).toFixed(4), detected: failingTests.length > 0, failingTests, falseNegatives: confirmed, falseNegativeEvidence: confirmedEvidence, unconfirmedOutside: unconfirmed });
        log(`#${m.id}/${faults.length} ${m.category} ${m.file}:${m.line} selected ${selected.size}/${p.universe}, failing ${failingTests.length}, missed ${confirmed.length}`);
      } finally { fs.writeFileSync(abs, orig); await refresh(m.file); }
    }
    const ok = results.filter((r) => !r.error); const failed = ok.reduce((a, r) => a + r.failingTests.length, 0); const missed = ok.reduce((a, r) => a + r.falseNegatives.length, 0);
    const rec = {
      schema: 2, kind: 'uve-shadow', date: new Date().toISOString(), head, snapshot: { head, tree: git(box, 'rev-parse', 'HEAD^{tree}').stdout.trim(), clean: true, createMs },
      rulesHash: uve.rulesHash(), platform: uve.prebuildKey(), node: process.version, universe: universe.length, mutations: ok.length, mutationsDetectedByTests: ok.filter((r) => r.detected).length,
      failingTestFilesTotal: failed, falseNegatives: missed, recall: failed ? +((failed - missed) / failed).toFixed(4) : null,
      meanSelectionRatio: ok.length ? +(ok.reduce((a, r) => a + r.selectionRatio, 0) / ok.length).toFixed(4) : null, missRule: uve.SHADOW_MISS_RULE, unplannable, results,
    };
    const file = out ?? path.join(uve.ledgerDir(root), `shadow-${rec.date.slice(0, 10)}-${head.slice(0, 8)}-${rec.platform}.json`);
    uve.writeLedgerFile(root, file, rec);
    return { ok: true, file, summary: { mutations: rec.mutations, detected: rec.mutationsDetectedByTests, falseNegatives: missed, recall: rec.recall, meanSelectionRatio: rec.meanSelectionRatio } };
  } finally {
    process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop);
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 }); } catch { /* temp dir */ }
  }
}
