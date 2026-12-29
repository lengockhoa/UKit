#!/usr/bin/env node
// The whole vitest suite of this repository on GitHub's standard runners, on demand (repository tool; never shipped).
//   node .github/ci/full-suite/suite.mjs run [--linux 14] [--mac 4] [--out <dir>]
// No test runs on the machine that starts it. GitHub gives a free account 20 machines at once, up to 5 of them with macOS. Besides
// those two kinds there are always two Linux ones: `tools` has the programs only some tests look for (agent programs, jest,
// Playwright, Maven, Rust crates), `handoff` runs the node:test files of tests/handoff in their isolated copy.
// It tests the commit at HEAD: pushes one throwaway branch, dispatches once, collects every part and prints one summary.
// PASS means: every test file of the inventory ran, and nothing failed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { SERIAL_MARK } from '../../../scripts/release/core-plan.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
export const WORKFLOW_FILE = '.github/workflows/cross-platform-ci.yml'; // GitHub only dispatches a workflow whose file name is on the default branch
export const NOTES = ':!docs/memory/topics'; // the only tracked files a candidate's fingerprint leaves out
const UNKNOWN_SECONDS = 0.7; // the mean of the files that lists.json leaves out (under 4 s)
export const readLists = () => JSON.parse(fs.readFileSync(path.join(HERE, 'lists.json'), 'utf8'));

/**
 * Files that compare two running times, by themselves or through a helper, or say so with a `@test-serial` line. Next to other tests they fail for the load alone,
 * so a machine runs them one at a time after the rest.
 */
const seen = new Map();
export function measures(file, root = ROOT) {
  const full = path.join(root, file);
  if (seen.has(full)) return seen.get(full);
  seen.set(full, false); // a circle of imports ends here
  let text = ''; try { text = fs.readFileSync(full, 'utf8'); } catch { return false; }
  const found = SERIAL_MARK.test(text) || /\b(?:speedClaim|reproduce|compareVerifierRuns)\(/.test(text)
    || [...text.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)].some((m) => { const f = path.posix.join(path.posix.dirname(file), m[1]); return f.startsWith('tests/') && measures(f, root); });
  seen.set(full, found);
  return found;
}

/** The mac list holds long measurements: a rented Mac (3 cores) takes them one at a time. */
const workersOf = (part) => (part.startsWith('linux') ? 4 : part.startsWith('mac') ? 1 : 2);
export const EXTRA = ['tools', 'handoff'];
export const partNames = (linux, mac) => [...Array.from({ length: linux }, (_, i) => `linux${i + 1}`), ...Array.from({ length: mac }, (_, i) => `mac${i + 1}`), ...EXTRA];

/** Every file goes to at least one lane: `mac`/`tools` files leave Linux, unless `also` says they run there too. */
export function assign(files, lists, { linux, mac, measures: isMeasure = () => false }) {
  if (!(linux > 0 && mac > 0)) throw new Error('the suite needs at least one Linux and one macOS machine');
  const known = new Set(files);
  const stale = [...Object.keys(lists.mac), ...Object.keys(lists.tools)].filter((f) => !known.has(f));
  if (stale.length) throw new Error(`lists.json names files that are not in the suite: ${stale.join(', ')}`);
  const listed = (lane, f) => lists[lane][f] !== undefined;
  const elsewhere = (f) => ['mac', 'tools'].some((lane) => listed(lane, f) && !lists[lane][f].also);
  const spread = (names, prefix, n) => {
    const bins = Array.from({ length: n }, (_, i) => ({ part: `${prefix}${i + 1}`, seconds: 0, files: [], quiet: [] }));
    const cost = (f) => lists.seconds[f] ?? UNKNOWN_SECONDS;
    const alone = new Set(names.filter((f) => isMeasure(f)));
    const share = (f) => cost(f) / (alone.has(f) ? 1 : workersOf(prefix)); // the time it adds to its machine
    for (const f of [...names].sort((a, b) => share(b) - share(a) || (a < b ? -1 : 1))) {
      const bin = bins.reduce((best, b) => (b.seconds < best.seconds ? b : best));
      bin.files.push(f); bin.seconds += share(f); if (alone.has(f)) bin.quiet.push(f);
    }
    return bins;
  };
  return [
    ...spread(files.filter((f) => !elsewhere(f)), 'linux', linux),
    ...spread(files.filter((f) => listed('mac', f)), 'mac', mac),
    ...spread(files.filter((f) => listed('tools', f)), 'tools', 1).map((p) => ({ ...p, part: 'tools' })),
    { part: 'handoff', seconds: 0, files: [], quiet: [] },
  ];
}

/**
 * parts: [{part, inventory, files, report|null, exit}]. A missing part, a changed inventory or an unreported file is never a pass.
 * exit = how vitest itself ended: an error outside every test turns only that red, the report still says that all is well.
 */
export function summarize(expected, parts) {
  const problems = []; const failed = []; const passed = new Set(); const skipped = new Map(); const ran = new Set(); let cases = 0;
  const inventory = parts.find((p) => p.inventory)?.inventory ?? [];
  for (const name of expected) {
    const p = parts.find((x) => x.part === name);
    if (!p?.report) { problems.push(`${name}: no result`); continue; }
    if (JSON.stringify(p.inventory) !== JSON.stringify(inventory)) problems.push(`${name}: it saw another list of test files`);
    const reported = new Set(); const before = failed.length;
    for (const t of p.report.testResults) {
      reported.add(t.name); ran.add(t.name);
      const bad = t.assertionResults.filter((a) => a.status === 'failed');
      if (t.status === 'failed' && !bad.length) failed.push({ part: name, file: t.name, title: '(the file itself)', message: String(t.message ?? '').split('\n')[0] });
      for (const a of t.assertionResults) {
        const id = `${t.name} # ${a.fullName}`;
        if (a.status === 'passed') { passed.add(id); cases += 1; } else if (a.status === 'failed') failed.push({ part: name, file: t.name, title: a.fullName, message: String(a.failureMessages?.[0] ?? '').split('\n')[0] });
        else skipped.set(id, a.status);
      }
    }
    if (!Number.isInteger(p.exit)) problems.push(`${name}: it is not known how the test runner ended`);
    else if (p.exit !== 0 && failed.length === before) failed.push({ part: name, file: '(test runner)', title: `ended with ${p.exit} although no test failed`, message: `an error outside the tests; look for "Unhandled" in ${name}/out.txt` });
    const silent = p.files.filter((f) => !reported.has(f));
    if (silent.length) problems.push(`${name}: ${silent.length} files without a result: ${silent.slice(0, 5).join(', ')}`);
  }
  const never = inventory.filter((f) => !ran.has(f));
  if (!inventory.length) problems.push('no list of test files');
  if (never.length) problems.push(`${never.length} test files never ran: ${never.slice(0, 10).join(', ')}`);
  return { verdict: failed.length ? 'FAIL' : problems.length ? 'INCOMPLETE' : 'PASS', files: ran.size, inventory: inventory.length, passed: cases, failed, skippedEverywhere: [...skipped.keys()].filter((id) => !passed.has(id)).sort(), problems };
}

/** Jobs GitHub cancelled before any step began; none of them when another job failed: that result must stay visible. */
export const unserved = (jobs) => {
  const bad = jobs.filter((j) => j.conclusion !== 'success');
  return bad.every((j) => j.conclusion === 'cancelled' && !(j.steps ?? []).length) ? bad.map((j) => j.name) : [];
};

export const QUEUE_LIMIT_MS = 4 * 60_000; // a part that still has no machine by then gets a second chance on another run
const jobDone = (j) => j.status === 'completed' && !(j.conclusion === 'cancelled' && !(j.steps ?? []).length);
/** Parts that wait for a machine while the run already has others. */
export const starved = (jobs) => (jobs.some((j) => j.status === 'in_progress' || jobDone(j)) ? jobs.filter((j) => j.status !== 'completed' && j.status !== 'in_progress').map((j) => j.name) : []);

/** A job that is over and provably never had a machine. */
const neverStarted = (j) => j.status === 'completed' && (j.conclusion === 'cancelled' || j.conclusion === 'skipped') && !(j.steps ?? []).length;
const SETTLE_POLLS = 30; // how often a cancelled run is asked whether it is over

/**
 * Watches the run until every part ran in it or in the one rescue run, which starts for parts left without a machine.
 * Returns [{id, done: Set of the parts that run finished}]; a run that is no longer needed is cancelled, but a part of the first
 * run that has a machine is waited for. runs[0].never = the parts of the first run that provably never got one.
 */
export async function follow({ names, id, view, startRescue, cancel, rerun, pause, now = Date.now, log = console.log, limit = QUEUE_LIMIT_MS }) {
  const started = now(); const runs = [{ id, done: new Set(), over: false }];
  let tried = false; let last = ''; let misses = 0; let again = 0;
  const finished = () => { runs[0].never = runs[0].over ? runs[0].jobs.filter(neverStarted).map((j) => j.name) : []; return runs; };
  // A queued job can get its machine before the cancel lands: only the run's final state says what each job did.
  const settle = async (run) => {
    for (let i = 0; i < SETTLE_POLLS && !run.over; i += 1) {
      await pause();
      try { const state = await view(run.id); run.over = state.status === 'completed'; run.jobs = state.jobs; } catch (e) { log(e.message); }
    }
  };
  for (;;) {
    await pause();
    let jobs;
    try {
      for (const run of runs) {
        const state = await view(run.id);
        run.over = state.status === 'completed'; run.jobs = state.jobs;
        for (const j of state.jobs) if (jobDone(j)) run.done.add(j.name);
        if (run === runs[0]) jobs = state.jobs;
      }
      misses = 0;
    } catch (e) { misses += 1; if (misses > 15) throw e; continue; }
    const done = names.filter((n) => runs.some((r) => r.done.has(n))).length;
    const line = `${done}/${names.length} parts done`;
    if (line !== last) log(`${Math.round((now() - started) / 1000)} s: ${line}`);
    last = line;
    const running = runs.length > 1 && !runs[0].over && jobs.some((j) => j.status === 'in_progress'); // it may still fail: see it
    if (done === names.length && !running) {
      for (const run of runs.filter((r) => !r.over)) {
        await cancel(run.id).catch((e) => log(e.message));
        if (run === runs[0] && runs.length > 1) await settle(run);
      }
      return finished();
    }
    if (!tried && !runs[0].over && now() - started >= limit) {
      const lost = starved(jobs);
      if (lost.length) {
        tried = true; log(`no machine for ${lost.join(', ')} after ${Math.round(limit / 60_000)} min: starting a second run for that alone`);
        try { runs.push({ id: await startRescue(lost), done: new Set(), over: false }); } catch (e) { log(`no second run: ${e.message}`); }
      }
    }
    if (!runs.every((r) => r.over)) continue;
    // GitHub gives up on a job it finds no machine for within 15 minutes; no step of it ran. `gh run rerun --failed` would
    // also repeat a part whose tests failed and could turn it green unseen, so ask again only when nothing else went wrong.
    if (again >= 3 || !unserved(jobs).length) return finished();
    again += 1; log(`no machine for ${unserved(jobs).join(', ')}: asking again (${again}/3)`);
    try { await rerun(runs[0].id); } catch (e) { log(e.message); return finished(); }
  }
}

const failedPart = (p) => (p.exit !== 0 && Number.isInteger(p.exit)) || (p.report?.testResults ?? []).some((t) => t.status === 'failed' || t.assertionResults?.some((a) => a.status === 'failed'));
/**
 * One result per part: `first` is what the first run left (also when it left nothing), `later` what finished in the second run.
 * A failure of either wins. A pass of the second run counts only for a part that never had a machine in the first; else what the
 * first run left stands, and no report or a failed download there is no pass.
 */
export const pickPart = (first, later = [], never = false) => {
  const all = [first, ...later];
  return all.find((p) => p.report && failedPart(p)) ?? all.find(failedPart) ?? (never ? later.find((p) => p.report) : null) ?? first;
};

export const workflowText = (template, linux, mac, parts = partNames(linux, mac)) => template.replace('__PARTS__', parts.join(', ')).replace('__LINUX__', linux).replace('__MAC__', mac);

/** The two counts node:test prints at the end; null when they are not there. */
export const nodeTestCounts = (text) => { const n = (k) => text.match(new RegExp(`^(?:#|ℹ) ${k} (\\d+)$`, 'm'))?.[1]; const [pass, fail] = [n('pass'), n('fail')]; return pass && fail ? { pass: Number(pass), fail: Number(fail) } : null; };

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')}: ${(r.stderr || r.error?.message || r.stdout || '').trim().slice(-600)}`);
  return r.stdout.trim();
};
const vitest = path.join(ROOT, 'node_modules/vitest/vitest.mjs');
const inventoryOf = () => sh(process.execPath, [vitest, 'list', '--filesOnly']).split('\n').map((l) => l.trim().split(path.sep).join('/')).filter((l) => /\.(?:test|spec)\./.test(l)).sort();

// The tests see every file of the checkout, so an untracked one counts as a change too. The session notes no test reads do not.
const changes = () => sh('git', ['status', '--porcelain', '--untracked-files=normal', '--', '.', NOTES]);
async function execPart(part, linux, mac, out) {
  fs.mkdirSync(out, { recursive: true });
  const inventory = inventoryOf();
  const { files, quiet } = assign(inventory, readLists(), { linux, mac, measures }).find((p) => p.part === part);
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ part, head: sh('git', ['rev-parse', 'HEAD']), inventory, files, quiet }));
  fs.writeFileSync(path.join(out, 'machine.json'), JSON.stringify({ platform: process.platform, arch: process.arch, node: process.version }));
  const ended = (code) => { fs.writeFileSync(path.join(out, 'exit.json'), JSON.stringify(code)); return code; };
  const log = fs.createWriteStream(path.join(out, 'out.txt'));
  if (part === 'handoff') {
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['scripts/test/run-handoff-isolated.mjs'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log.write(d); process.stdout.write(d); });
      child.on('close', (c) => resolve(c ?? 1));
    });
    await new Promise((done) => log.end(done));
    const counts = nodeTestCounts(fs.readFileSync(path.join(out, 'out.txt'), 'utf8'));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ testResults: [], nodeTest: counts }));
    return ended(code || (counts?.pass > 0 && counts.fail === 0 ? 0 : 1));
  }
  const phase = (names, workers, name) => !names.length ? null : new Promise((resolve) => {
    const child = spawn(process.execPath, [vitest, 'run', ...names, `--maxWorkers=${workers}`, '--testTimeout=60000', '--reporter=default', '--reporter=json', `--outputFile.json=${path.join(out, name)}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, UKIT_TEST_PRIORITY_FILES: JSON.stringify(names.slice(0, 40)) } }); // longest first
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log.write(d); process.stdout.write(d); });
    child.on('close', (code) => resolve(code ?? 1));
  });
  const first = await phase(files.filter((f) => !quiet.includes(f)), workersOf(part), 'report-together.json');
  const second = await phase(quiet, 1, 'report-alone.json');
  await new Promise((done) => log.end(done));
  const reports = [[first, 'report-together.json'], [second, 'report-alone.json']].filter(([code]) => code !== null).map(([, f]) => { try { return JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')); } catch { return null; } });
  if (reports.every(Boolean)) fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ testResults: reports.flatMap((r) => r.testResults) }));
  return ended(first || second || 0);
}

export function readPart(dir, part) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, part, f), 'utf8')); } catch { return null; } };
  const plan = read('plan.json'); const report = plan && read('report.json');
  if (!plan) return { part, inventory: null, files: [], report: null, exit: null };
  const byLength = [...plan.inventory].sort((a, b) => b.length - a.length); // the longest match is the exact file
  const cut = new Map();
  for (const t of report?.testResults ?? []) { const n = t.name.replaceAll('\\', '/'); if (!cut.has(n)) cut.set(n, byLength.find((f) => n.endsWith(`/${f}`)) ?? n); t.name = cut.get(n); }
  return { ...plan, report, exit: read('exit.json') };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const BRANCH = 'ci/full-suite-';
const STALE_MS = 24 * 3_600_000; // a run lasts minutes; GitHub ends any job after 6 hours
/** Throwaway branches a killed run left behind: the name this tool gives, with a start time more than a day ago. */
export const staleBranches = (names, now = Date.now()) => names.filter((name) => {
  const time = parseInt(name.match(/^ci\/full-suite-[0-9a-f]{9}-([0-9a-z]{8})$/)?.[1] ?? '', 36);
  return time > Date.UTC(2026, 0, 1) && now - time > STALE_MS;
});

// While a program runs through `call`, this process still answers signals; spawnSync would hold them back until it ends.
let current = null;
let told = false; // told to stop: only the cleanup may still start a program, anything else waits for the end of the process
const call = (cmd, args, { timeout, detached = false, cleanup = false } = {}) => new Promise((resolve, reject) => {
  if (told && !cleanup) return;
  const child = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL', detached, windowsHide: true });
  const text = { stdout: '', stderr: '' };
  for (const k of ['stdout', 'stderr']) child[k].setEncoding('utf8').on('data', (d) => { text[k] += d; });
  let end; const mine = { child, ended: new Promise((done) => { end = done; }) };
  if (!detached) current = mine;
  const finish = (error) => { if (current === mine) current = null; end(); if (error) reject(new Error(`${cmd} ${args.slice(0, 3).join(' ')}: ${error.trim().slice(-600)}`)); else resolve(text.stdout.trim()); };
  child.on('error', (e) => finish(e.message));
  const ended = (code, signal) => finish(code === 0 ? null : text.stderr || text.stdout || `ended with ${signal ?? code}`);
  child.on('close', ended);
  // A helper of git that keeps the pipe open must not hold up the run: the rest of the output gets 5 seconds.
  child.on('exit', (code, signal) => setTimeout(ended, 5000, code, signal).unref());
});

/**
 * Deletes the branch on GitHub exactly once, whether the run ends, fails or is told to stop. A stop waits at most 25 s and
 * then ends with the usual 128 + signal number. SIGKILL cannot be caught: the next run sweeps what it leaves.
 */
function branchGuard(branches) {
  let removing = null; let stopping = false;
  // one call per branch: git deletes nothing when one of the names it is given is not there
  // A name is listed before its push and never taken off: a push that failed here may still have arrived. git saying that the branch
  // is not there is as good as a deletion.
  const drop = (branch, options) => call('git', ['push', '-q', 'origin', '--delete', branch], { ...options, cleanup: true }).then(() => true, (e) => /remote ref does not exist/.test(e.message) || console.error(`the branch ${branch} may still be on GitHub (git push origin --delete ${branch}): ${e.message}`));
  const remove = (options) => { removing ??= Promise.all(branches.map((b) => drop(b, options))).then((all) => all.every(Boolean)); return removing; };
  const stop = async (signal) => {
    if (stopping) return; // a second Ctrl-C does not cut the cleanup short
    stopping = true; told = true;
    console.error(`${signal}: deleting the branch ${branches.join(' and ')}`);
    // A push on its way must land first, or it would bring the branch back after the deletion.
    const running = removing ? null : current;
    if (running?.child.spawnfile === 'git') await Promise.race([running.ended, wait(10_000)]);
    running?.child.kill('SIGKILL');
    // Its own process group: a Ctrl-C in the terminal goes to every program of this one. It may also have cut the deletion
    // that ends a normal run; only then is it asked for again.
    const options = { timeout: 15_000, detached: process.platform !== 'win32' };
    const again = async () => { const first = removing; if (await remove(options) || !first) return; removing = null; await remove(options); };
    await Promise.race([again(), wait(15_000)]);
    process.exit(128 + os.constants.signals[signal]);
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const handlers = signals.map((signal) => [signal, () => { stop(signal); }]);
  for (const [signal, handler] of handlers) process.on(signal, handler);
  return {
    async end({ pushed }) {
      if (stopping) await new Promise(() => {}); // `stop` ends the process
      if (pushed) await remove({ timeout: 60_000 });
      if (stopping) await new Promise(() => {});
      for (const [signal, handler] of handlers) process.off(signal, handler);
    },
  };
}

/** Best effort: a leftover never stops a run. */
async function sweep() {
  try {
    const refs = await call('git', ['ls-remote', '--heads', 'origin', `${BRANCH}*`], { timeout: 30_000 });
    const old = staleBranches(refs.split('\n').map((l) => l.split('\t')[1]?.replace('refs/heads/', '') ?? ''));
    if (!old.length) return;
    await call('git', ['push', '-q', 'origin', '--delete', ...old], { timeout: 30_000 });
    console.log(`deleted ${old.length} leftover branches of earlier runs: ${old.join(', ')}`);
  } catch (e) { console.log(`leftover branches not swept: ${e.message}`); }
}
async function run({ linux, mac, out }) {
  const head = sh('git', ['rev-parse', 'HEAD']);
  fs.mkdirSync(out, { recursive: true });
  if (fs.readdirSync(out).length) throw new Error(`${out} is not empty: results of an earlier run must not mix with this one, name a new folder`);
  if (changes()) throw new Error('commit or set aside the local changes and new files first (session notes in docs/memory/topics do not count): the runners test the commit at HEAD');
  const newBranch = () => `${BRANCH}${head.slice(0, 9)}-${Date.now().toString(36)}`;
  const env = { ...process.env, GIT_INDEX_FILE: path.join(out, 'index') };
  const template = fs.readFileSync(path.join(HERE, 'workflow.yml'), 'utf8');
  const throwaway = (parts) => {
    const blob = sh('git', ['hash-object', '-w', '--stdin'], { input: workflowText(template, linux, mac, parts) });
    sh('git', ['read-tree', head], { env });
    sh('git', ['update-index', '--cacheinfo', `100644,${blob},${WORKFLOW_FILE}`], { env });
    return sh('git', ['commit-tree', sh('git', ['write-tree'], { env }), '-p', head, '-m', 'throwaway: whole suite on GitHub'], { env });
  };
  const push = (commit, branch) => call('git', ['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]);
  const dispatch = async (branch) => {
    await call('gh', ['workflow', 'run', path.basename(WORKFLOW_FILE), '--ref', branch]);
    for (let i = 0; i < 30; i += 1) {
      await wait(4000);
      const id = JSON.parse(await call('gh', ['run', 'list', '--branch', branch, '--json', 'databaseId']))[0]?.databaseId;
      if (id) return id;
    }
    throw new Error('dispatched, but GitHub does not show the run');
  };
  const commit = throwaway();
  await sweep();
  const started = Date.now();
  const branches = [newBranch()];
  const guard = branchGuard(branches); let pushed = false;
  try {
    pushed = true; // from here on there may be a branch, also when the push fails
    await push(commit, branches[0]);
    const id = await dispatch(branches[0]);
    console.log(`GitHub run ${id} for ${head.slice(0, 9)} (${linux} Linux + ${mac} macOS parts + ${EXTRA.join(' + ')})`);
    const runs = await follow({
      names: partNames(linux, mac), id, pause: () => wait(20_000),
      view: async (run) => JSON.parse(await call('gh', ['run', 'view', String(run), '--json', 'status,jobs'])),
      startRescue: async (parts) => {
        const second = newBranch(); const tree = throwaway(parts);
        branches.push(second); // listed before the push: a stop during it must delete the branch too
        await push(tree, second);
        return dispatch(second);
      },
      cancel: (run) => call('gh', ['run', 'cancel', String(run)]),
      rerun: (run) => call('gh', ['run', 'rerun', String(run), '--failed']),
    });
    const kept = [];
    for (const [i, r] of runs.entries()) {
      const dir = i ? 'rescue' : '';
      try { await call('gh', ['run', 'download', String(r.id), '-D', path.join(out, dir)]); } catch (e) { console.log(`download: ${e.message.slice(0, 300)}`); }
      kept.push({ dir, id: r.id, done: [...r.done], never: r.never ?? [] });
    }
    fs.writeFileSync(path.join(out, 'runs.json'), JSON.stringify(kept));
    return report(out, linux, mac, { head, run: id, ...(runs[1] ? { rescueRun: runs[1].id } : {}), wallSeconds: Math.round((Date.now() - started) / 1000) });
  } finally {
    await guard.end({ pushed });
  }
}

/** A part comes from the first run, or from the second one where `pickPart` allows that. */
export function readParts(out, names) {
  let runs = []; try { runs = JSON.parse(fs.readFileSync(path.join(out, 'runs.json'), 'utf8')); } catch { /* one run */ }
  const [first, ...more] = runs;
  return names.map((n) => pickPart(readPart(out, n), more.filter((r) => r.done.includes(n)).map((r) => readPart(path.join(out, r.dir), n)), Boolean(first?.never?.includes(n))));
}

function report(out, linux, mac, meta) {
  const names = partNames(linux, mac);
  const s = { ...meta, parts: names, ...summarize(names, readParts(out, names)) };
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(s, null, 1));
  console.log(`FULL_SUITE: ${s.verdict}  files ${s.files}/${s.inventory}  passed ${s.passed}  failed ${s.failed.length}  skipped everywhere ${s.skippedEverywhere.length}  ${meta.wallSeconds ?? '?'} s`);
  for (const p of s.problems) console.log(`  problem: ${p}`);
  for (const f of s.failed.slice(0, 60)) console.log(`  FAIL [${f.part}] ${f.file} # ${f.title.slice(-140)}\n       ${f.message.slice(0, 260)}`);
  return s.verdict === 'PASS' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (name, fallback) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback);
  const n = { linux: Number(opt('--linux', 14)), mac: Number(opt('--mac', 4)) };
  const main = { exec: () => execPart(rest[0], Number(rest[1]), Number(rest[2]), path.resolve(rest[3])), run: () => run({ ...n, out: path.resolve(opt('--out', null) ?? fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-full-suite-'))) }), summary: () => report(path.resolve(rest[0]), n.linux, n.mac, {}) }[mode];
  if (!main) { console.log('usage: suite.mjs run [--linux 14] [--mac 4] [--out <dir>] | summary <dir> [same options]'); process.exit(2); }
  Promise.resolve().then(main).then((code) => process.exit(code), (e) => { console.error(e.message); process.exit(1); });
}
