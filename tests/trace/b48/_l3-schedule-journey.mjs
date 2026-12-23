// V5-04 installed journey: one sequence through an installed package's own registered hooks, CLI and helper scripts. No assertions here.
// Workers are CONTROLLED child processes that really write and commit in their worktrees; no AI host runs in this driver.
//   node tests/trace/b48/_l3-schedule-journey.mjs <cli path> <out.json>   (records a comparison run of another package)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { getPackedFiles } from '../../helpers/packageArtifactFixture.mjs';
import { installed } from './_l3-installed.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const A = 'jrn-a'; const B = 'jrn-b';
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];
const PROMPT = 'Add a shared contract module src/contract.js and eight feature modules src/f1.js to src/f8.js that use it.\nEach feature module must export its own name.\nThe full test suite must pass on the combined result.';
const CASES = 360;
const files = () => {
  const out = { 'package.json': JSON.stringify({ name: 'jrn', version: '1.0.0', private: true, type: 'module', scripts: { test: 'vitest run' } }), '.gitignore': 'node_modules\n.ukit\n.cache\n.claude\n.codex\n.omp\nruns\n', 'README.md': 'journey\n', 'src/contract.js': "export const VERSION = 1;\nexport const label = (name) => name;\n" };
  for (let f = 0; f < 12; f += 1) out[`tests/s${f}.test.js`] = `import { it, expect } from 'vitest';\nfor (let i = 0; i < ${CASES / 12}; i += 1) it('s${f} case ' + i, () => { let x = 0; for (let k = 0; k < 2e6; k += 1) x += k % 7; expect(x).toBeGreaterThan(0); });\n`;
  // this case holds the suite open until the light work beside it is finished (at most 90 s), so the overlap does not depend on speed
  out['tests/hold.test.js'] = "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nit('waits for the light work', async () => { for (let i = 0; i < 900 && !fs.existsSync(new URL('../../light.done', import.meta.url)); i += 1) await new Promise((r) => setTimeout(r, 100)); expect(true).toBe(true); }, 95000);\n";
  return out;
};

// `parts` limits a run to some sections, so each test file drives only what it reads; without it the whole sequence runs
export async function drive({ cli, tag = 'l3-jrn-', parts = ['writers', 'heavy', 'proof', 'stop'] }) {
  const on = (x) => parts.includes(x);
  const I = installed(files(), tag, cli); const O = { steps: {} }; const S = O.steps;
  const real = (p) => fs.realpathSync(p); const gitIn = (dir, ...a) => { const r = spawnSync('git', ['-c', 'user.name=f', '-c', 'user.email=f@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  const inst = I.ukit('install'); O.install = { exit: inst.exit, version: I.ukit('--version').out.trim() };
  fs.symlinkSync(path.join(REPO, 'node_modules'), I.file('node_modules'));
  const base = gitIn(I.p, 'rev-parse', 'HEAD');
  const conf = (o) => { const c = I.json('.ukit/storage/config.json'); c.orchestration = { ...c.orchestration, ...o }; I.put('.ukit/storage/config.json', JSON.stringify(c, null, 2)); };
  conf({ criticalFreeMb: 0 });
  // the journal of the project's mission, read back from the installed runtime's own store
  const events = () => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => x.startsWith('M-')).flatMap((m) => fs.readdirSync(path.join(d, m)).filter((f) => /^events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(d, m, f), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean))); };
  const deny = (out) => (/"permissionDecision":\s*"deny"/.test(out) ? (/"permissionDecisionReason":\s*"((?:[^"\\]|\\.)*)"/.exec(out)?.[1] || 'deny') : null);
  const start = (s, id, prompt, more = {}) => { const { cwd, input, ...rest } = more; const r = I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt, ...input }, ...(cwd ? { cwd } : {}), ...rest }); return { id, denied: deny(r.out), exits: r.exit, note: r.out.slice(0, 1500) }; };
  const end = (s, id, text = 'done', more = {}) => { const r = I.event(s, 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, prompt: id }, tool_response: { status: 'completed', content: [{ type: 'text', text }] }, ...more }); return r.exit; };
  const mission = (s, ...a) => I.ukit('mission', '--session', s, ...a);
  const evidence = (s) => { const r = mission(s, 'schedule-report', '--evidence', '--json'); try { return JSON.parse(r.out); } catch { return { raw: r.out.slice(0, 800) }; } };
  // a worker writes and commits after `ms`, or (ms = 'go') once <root>/go exists, so that all eight are alive together
  const go = path.join(I.root, 'go'); const worker = (dir, id, rel, text, ms = 0) => new Promise((ok) => { const c = spawn(process.execPath, ['-e', `const fs=require('fs'),cp=require('child_process');const t0=Date.now();fs.mkdirSync('src',{recursive:true});const work=()=>{if(process.argv[4]&&!fs.existsSync(process.argv[4])&&Date.now()-t0<120000)return setTimeout(work,50);fs.writeFileSync(process.argv[1],process.argv[2]);const g=(...a)=>cp.execFileSync('git',['-c','user.name=w','-c','user.email=w@example.invalid','-c','commit.gpgsign=false',...a]);g('add',process.argv[1]);g('commit','-qm',process.argv[3]);console.log(JSON.stringify({pid:process.pid,t0,t1:Date.now()}))};setTimeout(work,${Number(ms) || 0})`, rel, text, id, ms === 'go' ? go : ''], { cwd: dir, env: I.env }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', (code) => { let j = {}; try { j = JSON.parse(o); } catch { /* failed worker */ } ok({ id, code, ...j }); }); });
  const land = (task, src, dst, baseCommit, targets) => { const scope = path.join(I.root, `${task}.scope.json`); const receipt = path.join(I.root, `${task}.receipt.json`); fs.writeFileSync(scope, JSON.stringify({ schemaVersion: 1, taskId: task, baseCommit, sourceRoot: real(src), destinationRoot: real(dst), sourceHead: gitIn(src, 'rev-parse', 'HEAD'), destinationHead: gitIn(dst, 'rev-parse', 'HEAD'), targetPaths: targets })); const r = I.run(process.execPath, [I.file('.claude/ukit/index/land-worktree.mjs'), '--scope', scope, '--receipt', receipt]); return { exit: r.exit, out: r.out.slice(0, 600), receipt: fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null }; };
  const wt = (s, name, at) => { const dir = path.join(I.root, name); const r = I.bash(s, `git worktree add -q -b ${name} ${dir} ${at}`); return { dir, exit: r.r?.exit, denied: r.denied }; };
  try {
    // A. the owner's request, with the owner's own uncommitted change in the main tree
    I.put('README.md', 'journey\nowner note, not committed\n');
    S.request = { exits: I.say(A, PROMPT).exit };
    let trees = []; let dst = null; let shared = null; if (on('writers')) {
    // B. one owner for the shared contract; the dependent writer waits, then starts from the landed revision
    const owner = wt(A, 'w-contract', base);
    S.owner = start(A, 'c-owner', 'Implement src/contract.js version 2: label returns the name in square brackets.', { cwd: owner.dir });
    S.sameFile = start(A, 'c-second', 'Update src/contract.js so that label returns upper case.', { cwd: owner.dir });
    S.reader = start(A, 'c-reader', 'Read src/contract.js and report its exports. Do not change any file.', { agent_id: 'agent-other' }); end(A, 'c-reader', 'exports VERSION and label');
    S.generated = [start(A, 'g-one', 'Regenerate dist/bundle.js and package-lock.json.'), start(A, 'g-two', 'Rebuild dist/bundle.js with source maps.'), start(A, 'g-three', 'Update package-lock.json for the new version.')]; for (const g of S.generated) if (!g.denied) end(A, g.id); S.generated.push(start(A, 'g-four', 'Rebuild dist/bundle.js with source maps.')); end(A, 'g-four');
    dst = wt(A, 'w-main', base);
    const w0 = await worker(owner.dir, 'contract', 'src/contract.js', "export const VERSION = 2;\nexport const label = (name) => `[${name}]`;\n");
    S.ownerEnd = end(A, 'c-owner');
    const l0 = land('TASK-100', owner.dir, dst.dir, base, ['src/contract.js']); gitIn(dst.dir, 'add', '-A'); gitIn(dst.dir, 'commit', '--allow-empty', '-qm', 'land contract'); shared = gitIn(dst.dir, 'rev-parse', 'HEAD');
    S.contract = { worker: w0, land: l0, shared, ownerBase: base };
    S.afterOwner = start(A, 'c-second2', 'Update src/contract.js so that label returns upper case.', { cwd: owner.dir }); end(A, 'c-second2', 'no change needed');
    // C. eight at once in their own claimed worktrees, one launched by a worker; the ninth is refused, then admitted when a slot frees
    trees = WORDS.map((w) => wt(A, `w-${w}`, shared)); S.trees = trees.map((t) => ({ exit: t.exit, denied: t.denied, base: gitIn(t.dir, 'rev-parse', 'HEAD') }));
    const running = []; S.eight = [];
    for (let i = 0; i < 8; i += 1) {
      const r = start(A, `f-${WORDS[i]}`, `Implement src/f${i + 1}.js in this worktree.`, { cwd: trees[i].dir, ...(i === 7 ? { agent_id: 'agent-alpha', agent_type: 'general-purpose' } : {}) });
      S.eight.push(r); if (!r.denied) running.push(worker(trees[i].dir, WORDS[i], `src/f${i + 1}.js`, `import { label } from './contract.js';\nexport default label('${WORDS[i]}');\n`, 'go'));
    }
    S.ninth = start(A, 'f-ninth', 'Read src/contract.js and report its exports. Do not change any file.');
    S.during = evidence(A); S.alive = running.length;
    // the owner lowers the limit while eight run: the next decision uses the new limit, the running ones are left alone
    conf({ maxConcurrentSubagents: 2 }); S.lowered = start(A, 'f-lowered', 'Read src/contract.js and report its exports. Do not change any file.'); S.loweredView = evidence(A); conf({ maxConcurrentSubagents: 8 }); fs.writeFileSync(go, '1');
    S.workers = await Promise.all(running);
    S.slotFreed = end(A, 'f-alpha'); S.ninthAgain = start(A, 'f-ninth2', 'Read src/contract.js and report its exports. Do not change any file.');
    for (const w of WORDS.slice(1)) end(A, `f-${w}`); end(A, 'f-ninth2', 'VERSION and label');
    // D. integration in the owner's order; the owner's own uncommitted change stays as it was
    const t0 = Date.now(); S.lands = trees.map((t, i) => { const l = land(`TASK-10${i + 1}`, t.dir, dst.dir, shared, [`src/f${i + 1}.js`]); gitIn(dst.dir, 'add', '-A'); gitIn(dst.dir, 'commit', '--allow-empty', '-qm', `land f${i + 1}`); return { exit: l.exit, base: l.receipt?.baseCommit ?? null, receipt: Boolean(l.receipt) }; }); S.integrateMs = Date.now() - t0;
    fs.writeFileSync(path.join(I.root, 'combined.mjs'), `const out=[];for(let i=1;i<=8;i++)out.push((await import(process.argv[2]+'/src/f'+i+'.js')).default);console.log(JSON.stringify(out));`);
    S.combined = I.run(process.execPath, [path.join(I.root, 'combined.mjs'), dst.dir]).out.trim();
    S.ownerNote = { text: I.read('README.md'), status: gitIn(I.p, 'status', '--porcelain'), mainHead: gitIn(I.p, 'rev-parse', 'HEAD'), inTrees: trees.filter((t) => fs.readFileSync(path.join(t.dir, 'README.md'), 'utf8').includes('owner note')).length };
    // the contract changes after the features were built on it: landing a feature built on the older revision is refused
    fs.writeFileSync(path.join(trees[0].dir, 'src/f1.js'), "import { label } from './contract.js';\nexport default label('alpha two');\n"); gitIn(trees[0].dir, 'commit', '-qam', 'late change');
    fs.appendFileSync(path.join(dst.dir, 'src/f1.js'), '// integration owner edit\n'); gitIn(dst.dir, 'commit', '-qam', 'owner edit after landing');
    S.staleLand = land('TASK-110', trees[0].dir, dst.dir, shared, ['src/f1.js']); S.staleLand.kept = fs.readFileSync(path.join(dst.dir, 'src/f1.js'), 'utf8').includes('integration owner edit');
    S.worktrees = { mine: mission(A, 'worktree', 'status', '--json').out, other: mission(B, 'worktree', 'status', '--json').out, foreignClaim: mission(B, 'worktree', 'claim', trees[1].dir), foreignRemove: mission(B, 'worktree', 'cleanup', '--json').out, cleanup: mission(A, 'worktree', 'cleanup', '--json').out, stillThere: trees.every((t) => fs.existsSync(t.dir)) };
    // one controller of the shared record: another session is refused while the lease is held and adds scoped evidence after its release
    const seen = (r) => ({ exit: r.exit, out: r.out.slice(0, 400) }); const bProof = () => seen(mission(B, 'verify', 'AC-2', 'test', 'node --check src/contract.js', '--run', '--files', 'src/contract.js'));
    S.control = { hold: seen(mission(A, 'controller', 'acquire')), takeover: seen(mission(B, 'controller', 'acquire')), held: bProof(), status: seen(mission(B, 'controller', 'status')), release: seen(mission(A, 'controller', 'release')), afterRelease: bProof(), handBack: seen(mission(B, 'controller', 'release')), claims: mission(A, 'worktree', 'status', '--json').out };
    }
    if (on('heavy')) {
    // a shell is recorded once the session has a Goal, and the first worker opens it; in the full run section A did that
    if (!on('writers')) { start(A, 'h-first', 'Read src/contract.js. Do not change any file.'); end(A, 'h-first', 'read'); }
    // E. one heavy budget: the primary's own suite is running, eight slots are free, a second suite is refused, light work goes on
    const runDir = path.join(I.root, 'suite'); const command = `node .claude/ukit/index/test-batches.mjs run --framework vitest --workers 1 --critical-free-mb 0 --out ${runDir} --json`;
    I.event(A, 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'suite-1', tool_input: { command, run_in_background: true } });
    const swapUsed = () => { const m = process.platform === 'darwin' ? /used = ([\d.]+)M/.exec(spawnSync('sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' }).stdout) : null; if (m) return Math.round(+m[1]); try { const t = fs.readFileSync('/proc/meminfo', 'utf8'); return Math.round((+/SwapTotal:\s+(\d+)/.exec(t)[1] - +/SwapFree:\s+(\d+)/.exec(t)[1]) / 1024); } catch { return null; } };
    const suiteT0 = Date.now(); const samples = []; const swapBefore = swapUsed();
    const suite = spawn('sh', ['-c', command], { cwd: I.p, env: I.env, stdio: ['ignore', 'pipe', 'pipe'] }); let so = ''; let se = ''; let suiteEnd = null; suite.stdout.on('data', (d) => { so += d; }); suite.stderr.on('data', (d) => { se += d; });
    const done = new Promise((ok) => suite.on('close', (code) => { suiteEnd = Date.now(); ok(code); }));
    I.event(A, 'PostToolUse', { tool_name: 'Bash', tool_use_id: 'suite-1', tool_input: { command, run_in_background: true }, tool_response: { stdout: '', stderr: '', backgroundTaskId: 'bg-suite-1' } });
    // the suite's own process group: processes and resident memory, plus the machine's swap
    const kids = (pid, rows) => rows.filter((r) => r[1] === pid).flatMap((r) => [r, ...kids(r[0], rows)]);
    const sample = () => { const rows = spawnSync('ps', ['-axo', 'pid=,ppid=,rss=,pcpu='], { encoding: 'utf8' }).stdout.split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((r) => r.length === 4); const mine = kids(suite.pid, rows); if (mine.length) samples.push({ at: Date.now() - suiteT0, processes: mine.length, rssMb: Math.round(mine.reduce((n, r) => n + r[2], 0) / 1024), cpu: Math.round(mine.reduce((n, r) => n + r[3], 0)) }); };
    const breath = () => new Promise((r) => setTimeout(r, 20));
    sample(); S.heavy = start(A, 'h-second', 'Run the full test suite with `node .claude/ukit/index/test-batches.mjs run`.'); S.heavy.whileSuite = suiteEnd === null; await breath(); sample();
    S.light = start(A, 'l-read', 'Read src/contract.js and report its exports. Do not change any file.'); const light = await worker(trees[2]?.dir ?? wt(A, 'w-light', base).dir, 'light', 'notes.txt', 'light work\n'); await breath(); S.light.endedWhileSuite = suiteEnd === null; S.light.worker = light; end(A, 'l-read', 'VERSION and label'); await breath(); sample(); S.light.recordedWhileSuite = suiteEnd === null; I.put('../light.done', '1');
    const timer = setInterval(sample, 150); const code = await done; clearInterval(timer); S.suite = { exit: code, ms: suiteEnd - suiteT0, command }; try { S.suite.result = JSON.parse(so); } catch { S.suite.raw = so.slice(-600) + se.slice(-600); }
    try { S.suite.summary = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8')); } catch { /* reported by the test */ }
    const bytes = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
    const byName = {}; for (const e of fs.existsSync(runDir) ? fs.readdirSync(runDir, { recursive: true, withFileTypes: true }) : []) if (e.isFile()) byName[e.name] = (byName[e.name] ?? 0) + fs.statSync(path.join(e.parentPath, e.name)).size;
    S.samples = samples; S.disk = { runDirBytes: fs.existsSync(runDir) ? bytes(runDir) : null, byName, swapBeforeMb: swapBefore, swapAfterMb: swapUsed() }; I.event(A, 'UserPromptSubmit', { prompt: '<task-notification>\n<task-id>bg-suite-1</task-id>\n<status>completed</status>\n<summary>Background command completed (exit code 0)</summary>\n</task-notification>' });
    S.heavyAfter = start(A, 'h-third', 'Run the full test suite with `node .claude/ukit/index/test-batches.mjs run`.'); end(A, 'h-third', 'suite passed');
    // F. the same start under low memory, then with memory back
    conf({ criticalFreeMb: 99999999 }); S.idleUnderPressure = start(A, 'p-one', 'Read src/contract.js. Do not change any file.'); S.pressure = start(A, 'p-two', 'Read package.json. Do not change any file.'); conf({ criticalFreeMb: 0 }); S.recovered = start(A, 'p-three', 'Read package.json. Do not change any file.'); end(A, 'p-one'); end(A, 'p-three');
    // H. a suite under a memory limit that cannot be met: never green, and the run says which one it was
    I.put('.ukit/storage/test-batches.json', JSON.stringify({ criticalFreeMb: 99999999, lowMemWaitMs: 300 })); const gateDir = path.join(I.root, 'gated'); const g0 = Date.now(); const g = I.run(process.execPath, [I.file('.claude/ukit/index/test-batches.mjs'), 'run', '--framework', 'vitest', '--out', gateDir, '--json']); S.gated = { exit: g.exit, ms: Date.now() - g0 }; try { S.gated.result = JSON.parse(g.out.slice(g.out.indexOf('{'))); } catch { S.gated.raw = g.out.slice(-800); } try { S.gated.summary = JSON.parse(fs.readFileSync(path.join(gateDir, 'summary.json'), 'utf8')); } catch { /* reported by the test */ }
    const suiteCmd = 'node .claude/ukit/index/test-batches.mjs run --framework vitest --workers 1'; S.gatedProof = mission(A, 'verify', 'AC-3', 'test', suiteCmd, '--run'); fs.rmSync(I.file('.ukit/storage/test-batches.json')); S.suiteProof = mission(A, 'verify', 'AC-3', 'test', suiteCmd, '--run'); S.suiteCmd = suiteCmd;
    }
    if (on('proof')) {
    // I. the combined result is the recorded proof of the requirements; a later change makes it stale
    for (let i = 1; i <= 8; i += 1) fs.copyFileSync(path.join(dst.dir, `src/f${i}.js`), I.file(`src/f${i}.js`)); fs.copyFileSync(path.join(dst.dir, 'src/contract.js'), I.file('src/contract.js'));
    I.put('check.mjs', "import { VERSION } from './src/contract.js';\nimport f1 from './src/f1.js';\nif (VERSION !== 2 || !f1.startsWith('[')) process.exit(1);\nconsole.log('combined ok');\n");
    const proof = () => mission(A, 'verify', 'all', 'test', 'node check.mjs', '--run', '--files', 'src/contract.js,src/f1.js,check.mjs');
    S.proof = proof(); S.proven = mission(A, 'close-check', '--json').out; I.put('src/contract.js', "export const VERSION = 2;\nexport const label = (name) => `[${name}!]`;\n"); S.stale = mission(A, 'close-check', '--json').out; S.reproof = proof(); S.fresh = mission(A, 'close-check', '--json').out;
    }
    if (on('stop')) {
    // G. owner STOP with work running, waiting and nested; another session is not touched; explicit resume
    S.beforeStop = [start(A, 's-run', 'Read src/f1.js. Do not change any file.'), start(A, 's-nested', 'Read src/f2.js. Do not change any file.', { agent_id: 'agent-run' }), start(A, 's-writer', 'Update src/f5.js so that it exports epsilon in capitals.'), start(A, 's-wait', 'Update src/f5.js so that it also exports its length.')];
    S.stop = { exits: I.say(A, 'STOP').exit }; S.whileStopped = [start(A, 's-new', 'Read src/f3.js. Do not change any file.'), start(A, 's-new-nested', 'Read src/f4.js. Do not change any file.', { agent_id: 'agent-run' })];
    S.stopNow = evidence(A); S.restoreStopped = mission(A, 'restore').out; S.late = end(A, 's-run', 'late result'); end(A, 's-nested', 'late nested result'); end(A, 's-writer', 'stopped early'); S.endsOnce = events().filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 's-run').length; S.lateAgain = end(A, 's-run', 'late result'); S.endsTwice = events().filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 's-run').length; S.stoppedView = evidence(A);
    conf({ hostSubagentLimits: { claude: 2 } }); S.resume = { exits: I.say(A, 'Resume the task now and finish the feature modules.').exit }; S.afterResume = start(A, 's-after', 'Read src/f3.js. Do not change any file.'); S.overLive = start(A, 's-over', 'Read src/f4.js. Do not change any file.'); S.resumedView = evidence(A); S.waitAgain = start(A, 's-wait2', 'Update src/f5.js so that it also exports its length.'); end(A, 's-after'); end(A, 's-over'); S.waitDone = start(A, 's-wait3', 'Update src/f5.js so that it also exports its length.'); end(A, 's-wait3');
    }
    // J. what another session, and another project, see
    S.report = evidence(A); S.reportText = mission(A, 'schedule-report', '--evidence').out; S.reportPlain = mission(A, 'schedule-report').out; S.restore = mission(A, 'restore').out; S.otherSession = mission(B, 'restore').out; O.events = events();
    if (on('stop')) { const other = installed({ 'package.json': '{"name":"other"}' }, `${tag}o-`, cli); try { other.ukit('install'); other.say(A, 'Add src/other.js that exports 1.'); const r = other.event(A, 'PreToolUse', { tool_name: 'Agent', tool_use_id: 'o-1', tool_input: { description: 'o', subagent_type: 'general-purpose', prompt: 'Implement src/contract.js.' } }); O.otherProject = { denied: deny(r.out), exits: r.exit }; } finally { other.clean(); } }
    O.base = base; O.shared = shared; O.host = { platform: process.platform, node: process.version, load: os.loadavg() };
    // no path of this machine leaves the driver
    return JSON.parse(JSON.stringify(O).replaceAll(I.root, '<root>').replaceAll(REPO, '<repo>').replaceAll(real(os.tmpdir()), '<tmp>'));
  } catch (e) { e.observed = O; throw e; } finally { I.clean(); }
}

// this tree, packed and installed into an empty prefix under `work`, then driven through that package
export async function installAndDrive(work, parts) {
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work }); const prefix = path.join(work, 'prefix'); fs.mkdirSync(prefix);
  const r = spawnSync('npm', ['install', '--prefix', prefix, '--no-audit', '--no-fund', '--ignore-scripts', '--prefer-offline', path.join(work, meta.filename)], { encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, npm_config_cache: path.join(work, 'cache') } }); if (r.status) throw new Error(r.stderr.slice(-800));
  const root = fs.realpathSync(path.join(prefix, 'node_modules/@ngockhoale/ukit')); return { ...await drive({ cli: path.join(root, 'bin/ukit'), parts }), packageRoot: root };
}
// readers over one observation
export const readers = (O) => ({ row: (id, view = O.steps.report) => view.dispatchRows.find((x) => x.toolUseId === id), start: (id) => O.events.find((e) => e.kind === 'dispatch' && e.data.toolUseId === id), endOf: (id) => O.events.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id), runs: (cmd) => O.events.filter((e) => e.kind === 'verify.run' && e.data.command === cmd) });
export const verdict = (json) => { const c = JSON.parse(json); return [c.verdict, `${c.requirements.satisfied}/${c.requirements.total}`]; };

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(import.meta.filename)) { const o = await drive({ cli: path.resolve(process.argv[2]), tag: 'l3-jrc-' }).catch((e) => ({ error: String(e.stack), ...e.observed })); fs.writeFileSync(process.argv[3], `${JSON.stringify(o, null, 1)}\n`); }
