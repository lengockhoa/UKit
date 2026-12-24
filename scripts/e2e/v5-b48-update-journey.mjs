#!/usr/bin/env node
// Repo-only: real `ukit update` journeys of installed consumers, recorded as raw observations (no verdicts here;
// tests/trace/b48/l4-update-journey*.test.js judge them against docs/release/evidence/v5-b48-l4-update-expectations.json).
// Genuine published predecessors are fetched from npmjs; the candidate is `npm pack` of a clean `git archive` of HEAD,
// served with them from a local static registry. CLI, npm, git and jobs are real processes ("live-cli"); host payloads
// are replayed through the installed hook commands ("replay"). No model runs here.
// Usage: node scripts/e2e/v5-b48-update-journey.mjs --out <json> [--only v4,latest,interrupted,failed,native,timing] [--keep]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { PKG, META, JOURNAL, sha256, sriOf, readJson, readText, exists, walk, mkWorld, envFor, useRegistry, sh, shA, startRegistry, globalPkgDir, globalVersion, projectVersion, ukit, mission, planOf, mkProject, hook, prompt, tree, changedPaths, alive, spawnJob, killTree } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const ONLY = (opt('--only') || 'v4,latest,interrupted,failed,native,timing').split(',');
const OUT = opt('--out');
const V4 = '4.0.1'; const LATEST = '5.2.83'; const OLD = '5.2.81';
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uj-')));
const jobs = [];
const rec = { kind: 'ukit-v5-b48-update-journey', startedAt: new Date().toISOString(), scenarios: {} };
const lines = (s, re, n = 12) => String(s).split('\n').map((l) => l.trim()).filter((l) => l && (!re || re.test(l))).slice(0, n);
const cap = (s, n = 1500) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; };
const run = (cmd, r, mode = 'live-cli', n = 1500) => ({ command: cmd, mode, exit: r.exit, ...(r.signal ? { signal: r.signal } : {}), ms: r.ms, out: cap(r.out, n) });
const say = (m) => console.error(`[journey +${((Date.now() - Date.parse(rec.startedAt)) / 1000).toFixed(0)}s] ${m}`);

// ---------------------------------------------------------------- owner state
const PLAN = { objective: 'ship acme release', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'docs' }] };
const EDITED = '.claude/skills/delivery/SKILL.md';
const OWNER_FILES = ['docs/PROJECT.md', 'notes/owner.txt', 'PROJECT_IMPORTANT.md', '.claude/settings.local.json', '.claude/skills/acme-release-notes/SKILL.md', 'a.js', 'owner-private.log'];
function seedOwner(proj) {
  const w = (rel, body) => { const f = path.join(proj, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
  w('docs/PROJECT.md', '# Acme project\n\nowner-written project notes 5512\n');
  w('notes/owner.txt', Buffer.from([0x6f, 0x77, 0x0a, 0x00, 0xff, 0x7f, 0x0a]));
  w('owner-private.log', 'private 1\n');
  w('PROJECT_IMPORTANT.md', `${readText(path.join(proj, 'PROJECT_IMPORTANT.md'))}\nowner rule 9021\n`);
  w('.claude/settings.local.json', `${JSON.stringify({ env: { ACME_LOCAL: 'local-3311' }, permissions: { allow: ['Bash(acme-local:*)'] } }, null, 2)}\n`);
  w('.claude/skills/acme-release-notes/SKILL.md', '---\nname: acme-release-notes\ndescription: Acme release notes writer\ntriggers:\n  - acme changelog\n---\n# Acme release notes\nUse the Acme changelog template.\n');
  fs.appendFileSync(path.join(proj, EDITED), '\n<!-- owner edit 7731: keep my delivery checklist -->\n');
  fs.appendFileSync(path.join(proj, 'CLAUDE.md'), '\n## Owner Notes\nOWNER-CLAUDE-MD-SECTION-4417\n');
  const sp = path.join(proj, '.claude/settings.json'); const s = readJson(sp);
  s.permissions = { ...(s.permissions || {}), allow: [...(s.permissions?.allow || []), 'Bash(acme-tool:*)'] }; s.env = { ...(s.env || {}), ACME_OWNER_SETTING: 'owner-7788' }; s.ownerCustomKey = { keep: 'me' };
  fs.writeFileSync(sp, `${JSON.stringify(s, null, 2)}\n`);
  return fs.readFileSync(path.join(proj, EDITED));
}
function ownerView(proj, editedBytes) {
  const s = readJson(path.join(proj, '.claude/settings.json'));
  const backups = walk(path.join(proj, '.claude/ukit/.ukit/backups')).filter((f) => f.includes('delivery'));
  return {
    files: Object.fromEntries(OWNER_FILES.map((f) => [f, exists(path.join(proj, f)) ? sha256(fs.readFileSync(path.join(proj, f))) : 'missing'])),
    settings: { allow: (s?.permissions?.allow || []).filter((x) => /acme/.test(x)), env: s?.env?.ACME_OWNER_SETTING ?? null, customKey: s?.ownerCustomKey ?? null },
    claudeMdSection: readText(path.join(proj, 'CLAUDE.md')).includes('## Owner Notes\nOWNER-CLAUDE-MD-SECTION-4417'),
    editedManaged: { path: EDITED, liveHasOwnerEdit: readText(path.join(proj, EDITED)).includes('owner edit 7731'), backupsWithExactOwnerBytes: backups.filter((f) => fs.readFileSync(f).equals(editedBytes)).length },
  };
}
// ---------------------------------------------------------------- memory, tasks
function seedMemory(world, proj) {
  const p = ukit(world, proj, ['memory', 'propose', 'Acme invoices always round half-even to two decimals']);
  const id = p.out.match(/\bpc_[\w-]+/)?.[0];
  const a = ukit(world, proj, ['memory', 'approve', id || 'missing']);
  const q = ukit(world, proj, ['memory', 'propose', 'Acme drafts maybe use tabs in templates']); // stays an unapproved candidate
  return { propose: run('ukit memory propose <rule>', p, 'live-cli', 400), approve: run('ukit memory approve <id>', a, 'live-cli', 400), candidate: run('ukit memory propose <second rule, left unapproved>', q, 'live-cli', 400) };
}
function memoryView(world, proj) {
  const dir = path.join(proj, '.ukit/storage/memory');
  const v2 = readJson(path.join(dir, 'v2/records.json')) || readJson(path.join(dir, 'v2/projects/records.json'));
  const records = Array.isArray(v2) ? v2 : Array.isArray(v2?.records) ? v2.records : Object.values(v2?.records || {});
  return {
    recall: run('ukit memory recall "round acme invoices"', ukit(world, proj, ['memory', 'recall', 'round acme invoices half-even']), 'live-cli', 1200),
    v1Stores: Object.fromEntries(walk(path.join(dir, 'projects')).map((f) => [path.basename(f), sha256(fs.readFileSync(f))])),
    v1Rules: walk(path.join(dir, 'projects')).filter((f) => f.endsWith('.json')).flatMap((f) => { const j = readJson(f); return (j?.conventions || []).map((c) => (typeof c === 'string' ? c : c.text || c.rule || c.content || JSON.stringify(c))); }),
    v2Records: records.map((r) => ({ id: r.id, type: r.type, status: r.status, trust: r.trust_tier ?? r.trustTier, createdBy: r.createdBy ?? r.created_by, provenance: r.provenance, text: cap(r.content ?? r.text ?? r.summary, 120), revision: r.revision })),
    storeFiles: walk(dir).map((f) => path.relative(dir, f)).sort(),
  };
}
const S_ACT = 'sess-active'; const S_STOP = 'sess-stopped';
// A project holds one mission: the running task lives in `proj`; the stopped one in its own project when `twin` is given,
// else the STOP is delivered to the running task itself.
const TWIN = new Map(); let dispatchNo = 100;
function seedTasks(world, proj, twin = null) {
  const at = twin || proj; if (twin) TWIN.set(proj, twin);
  const planFile = path.join(world.root, 'plan.json'); fs.writeFileSync(planFile, JSON.stringify(PLAN));
  const log = []; const m = (s, ...a) => { const r = mission(world, s === S_STOP ? at : proj, s, a); log.push(run(`ukit mission ${world.session ? '' : `--session ${s} `}${a.map((x) => (x === planFile ? '<plan.json>' : x)).join(' ')}`, r, 'live-cli', 300)); return r; };
  m(S_ACT, 'capture', 'finish the acme release in a.js'); m(S_ACT, 'plan', 'set', planFile); m(S_ACT, 'plan', 'milestone', 'M1', 'done', 'built');
  m(S_ACT, 'dispatch', 'start', 'd-1', 'review a.js');
  const pid = spawnJob(); jobs.push(pid);
  m(S_ACT, 'job', 'start', 'job-1', 'sleep 3000', '--pid', String(pid));
  const started = hook(world, proj, 'PostToolUse', 'Bash', { session_id: S_ACT, tool_use_id: 'toolu_bg1', tool_input: { command: 'sleep 3000', run_in_background: true }, tool_response: { stdout: '', stderr: '', backgroundTaskId: 'bg-77' } });
  log.push({ command: 'PostToolUse(Bash, run_in_background) through the installed hooks', mode: 'replay', exit: Math.max(0, ...started.map((x) => x.exit)), out: '' });
  if (twin) { m(S_STOP, 'capture', 'finish the second acme task in a.js'); m(S_STOP, 'plan', 'set', planFile); }
  prompt(world, at, twin ? S_STOP : S_ACT, 'STOP. dừng lại ngay, đừng làm gì thêm');
  log.push({ command: 'UserPromptSubmit("STOP. ...") through the installed hooks', mode: 'replay', exit: 0, out: '' });
  return { log, pid };
}
function taskView(world, proj, pid) {
  const at = TWIN.get(proj) || proj; const S = TWIN.has(proj) ? S_STOP : S_ACT; const d = `d-${dispatchNo += 1}`;
  const plan = (dir, s) => { const p = planOf(world, dir, s); return p && { goalId: p.goalId ?? p.goal?.id ?? null, revision: p.revision ?? null, objective: p.objective ?? null, milestones: (p.milestones || []).map((x) => `${x.id}:${x.status}`), nextStep: p.nextStep?.kind ?? null, ownerStop: p.ownerStop?.promptId ?? null }; };
  return {
    active: { plan: plan(proj, S_ACT), jobs: lines(mission(world, proj, S_ACT, ['job', 'status']).out, /job-1|bg-77/), pidAlive: alive(pid) },
    stopped: { sameProject: at === proj, plan: plan(at, S), guard: run('ukit mission guard "npm publish"', mission(world, at, S, ['guard', 'npm publish']), 'live-cli', 300), dispatch: run(`ukit mission dispatch start ${d} "more work"`, mission(world, at, S, ['dispatch', 'start', d, 'more work']), 'live-cli', 300) },
  };
}
const jobEnds = (proj, id) => walk(path.join(proj, '.ukit/storage/mission')).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readText(f).split('\n')).filter((l) => l.includes(`"${id}"`) && /job[-_]?end|"kind":"job/.test(l)).map((l) => { try { const e = JSON.parse(l); return { kind: e.kind, taskId: e.data?.taskId ?? e.data?.jobId, status: e.data?.status ?? null }; } catch { return null; } }).filter(Boolean);

// ---------------------------------------------------------------- managed assets
function assetView(world, proj) {
  const meta = readJson(path.join(proj, META)); const ledger = new Map((meta?.files || []).map((e) => [typeof e === 'string' ? e : e.p, e]));
  const onDisk = Object.keys(tree(proj)).filter((p) => /^(\.claude|\.codex|\.omp)\//.test(p) || ['CLAUDE.md', 'AGENTS.md'].includes(p));
  const s = readJson(path.join(proj, '.claude/settings.json'));
  const commands = Object.entries(s?.hooks || {}).flatMap(([ev, gs]) => gs.flatMap((g) => g.hooks.map((h) => `${ev}|${g.matcher || ''}|${h.command}`)));
  const scripts = [...new Set(commands.flatMap((c) => [...c.matchAll(/\.claude\/[\w./-]+\.(?:sh|mjs|js|cjs)/g)].map((m) => m[0])))];
  return {
    version: meta?.version ?? null, operation: meta?.operation ?? null, provenance: meta?.provenance ?? null, summary: meta?.summary ?? null,
    ledgerFiles: ledger.size, missingOnDisk: [...ledger.keys()].filter((p) => !exists(path.join(proj, p))),
    unledgered: onDisk.filter((p) => !ledger.has(p)),
    hookCommands: commands.length, duplicateHooks: commands.filter((c, i) => commands.indexOf(c) !== i), hookScriptsMissing: scripts.filter((f) => !exists(path.join(proj, f))), hookScriptsUnledgered: scripts.filter((f) => !ledger.has(f)),
    adapters: Object.fromEntries(['.claude', '.codex', '.omp'].map((d) => [d, onDisk.filter((p) => p.startsWith(`${d}/`)).length])),
    doctor: ((r) => ({ command: 'ukit doctor', mode: 'live-cli', exit: r.exit, lines: lines(r.out, /\[(FAIL|WARN|OK|PASS)|fail|warn|passed|stale|native/i, 40) }))(ukit(world, proj, ['doctor'])),
  };
}
const masked = (proj) => Object.fromEntries((readJson(path.join(proj, META))?.files || []).filter((e) => e.t !== 'link' && e.t !== 'dir').map((e) => { const f = path.join(proj, e.p); if (!exists(f) || !fs.statSync(f).isFile()) return [e.p, 'missing']; const b = fs.readFileSync(f); return [e.p, b.includes(0) ? sha256(b) : sha256(b.toString().split(path.basename(proj)).join('<P>'))]; }));
const diffMap = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const updateRun = async (world, proj, extra) => run('ukit update', await shA('ukit', ['update'], { cwd: proj, env: envFor(world, extra) }), 'live-cli', 6000);
function installPred(world, tgz) { const r = sh('npm', ['install', '-g', tgz], { env: envFor(world) }); if (r.exit !== 0) throw new Error(`predecessor install: ${cap(r.out, 400)}`); }
function installIn(world, name) { const p = mkProject(world, name); const r = ukit(world, p, ['install']); if (r.exit !== 0) throw new Error(`ukit install ${name}: ${cap(r.out, 500)}`); return p; }

// ---------------------------------------------------------------- scenarios
async function upgrade(name, version, { noop = false } = {}) {
  say(`${name}: install ${version}`);
  const world = useRegistry(mkWorld(BASE, name), REG.main); installPred(world, TGZ[version]);
  if (version.startsWith('4.')) world.session = 'codex';
  const proj = installIn(world, 'acmeproj7q'); const twin = installIn(world, 'stopproj7q');
  const o = { predecessor: version, before: { globalVersion: globalVersion(world), cli: ukit(world, proj, ['--version']).stdout.trim(), projectVersion: projectVersion(proj), resolves: sh('sh', ['-c', 'command -v ukit'], { env: envFor(world) }).stdout.trim() } };
  const edited = seedOwner(proj); o.memorySeed = seedMemory(world, proj); const t = seedTasks(world, proj, twin); o.taskSeed = t.log;
  o.before.owner = ownerView(proj, edited); o.before.memory = memoryView(world, proj); o.before.tasks = taskView(world, proj, t.pid); o.before.assets = assetView(world, proj); o.before.jobEvents = jobEnds(proj, 'bg-77');
  const predLedger = (readJson(path.join(proj, META))?.files || []).map((e) => e.p);
  o.host = { os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, npm: sh('npm', ['--version'], { env: envFor(world) }).stdout.trim() };
  say(`${name}: ukit update`); const from = REG.main.log.length;
  o.update = await updateRun(world, proj); o.registryCalls = REG.main.log.slice(from); o.updateStopped = await updateRun(world, twin);
  o.after = { globalVersion: globalVersion(world), cli: ukit(world, proj, ['--version']).stdout.trim(), projectVersion: projectVersion(proj), owner: ownerView(proj, edited), memory: memoryView(world, proj), tasks: taskView(world, proj, t.pid), assets: assetView(world, proj), journal: exists(path.join(proj, JOURNAL)) ? readJson(path.join(proj, JOURNAL)) : 'absent' };
  const ledgerNow = new Set((readJson(path.join(proj, META))?.files || []).map((e) => e.p));
  o.after.retired = predLedger.filter((p) => !ledgerNow.has(p)).map((p) => ({ path: p, onDisk: exists(path.join(proj, p)) }));
  // the same job notice delivered twice by the host, through the installed UserPromptSubmit hook
  const notice = '<task-notification>\n<task-id>bg-77</task-id>\n<tool-use-id>toolu_bg1</tool-use-id>\n<status>completed</status>\n<summary>Background command completed (exit code 0)</summary>\n</task-notification>';
  prompt(world, proj, S_ACT, notice); const once = jobEnds(proj, 'bg-77'); prompt(world, proj, S_ACT, notice);
  o.notice = { mode: 'replay', delivered: 2, eventsAfterFirst: once, eventsAfterSecond: jobEnds(proj, 'bg-77'), jobs: lines(mission(world, proj, S_ACT, ['job', 'status']).out, /job-1|bg-77/) };
  o.route = lines(prompt(world, proj, 'sess-route', 'please write the acme changelog for the release').map((x) => x.out).join('\n'), /acme-release-notes/, 3);
  // a new user of the same candidate
  const fresh = installIn(world, 'freshproj7q'); o.freshDiff = diffMap(masked(proj), masked(fresh)); o.freshLedger = (readJson(path.join(fresh, META))?.files || []).length;
  if (noop) {
    say(`${name}: second update`); const a = tree(proj); const r2 = await updateRun(world, proj); const b = tree(proj);
    o.second = { update: r2, contentChanged: changedPaths(a, b), rewritten: changedPaths(a, b, 'm').length, summary: readJson(path.join(proj, META))?.summary, tasks: taskView(world, proj, t.pid), backups: ownerView(proj, edited).editedManaged.backupsWithExactOwnerBytes };
    // a material input changes: the owner edits files and another update runs
    fs.appendFileSync(path.join(proj, 'docs/PROJECT.md'), 'later owner note 88\n'); fs.appendFileSync(path.join(proj, EDITED), '\n<!-- second owner edit 9912 -->\n');
    const s = readJson(path.join(proj, '.claude/settings.json')); s.env.ACME_OWNER_SETTING = 'owner-9999'; fs.writeFileSync(path.join(proj, '.claude/settings.json'), `${JSON.stringify(s, null, 2)}\n`);
    prompt(world, proj, S_ACT, 'STOP. dừng lại ngay');
    const edited2 = fs.readFileSync(path.join(proj, EDITED)); const before = ownerView(proj, edited2);
    const r3 = await updateRun(world, proj);
    o.changedInput = { before, update: r3, after: ownerView(proj, edited2), summary: readJson(path.join(proj, META))?.summary, tasks: taskView(world, proj, t.pid), memory: memoryView(world, proj).recall };
  }
  // the ownership ledger is missing, then unreadable: what do the shipped commands say, and how is it recovered?
  if (name === 'latest') {
    const mf = path.join(proj, META); const saved = fs.readFileSync(mf);
    fs.rmSync(mf); o.manifestMissing = { status: run('ukit status', ukit(world, proj, ['status'])), doctor: run('ukit doctor', ukit(world, proj, ['doctor']), 'live-cli', 5000) };
    fs.writeFileSync(mf, '{broken'); o.manifestUnreadable = { status: run('ukit status', ukit(world, proj, ['status'])), doctor: run('ukit doctor', ukit(world, proj, ['doctor']), 'live-cli', 5000) };
    // `ukit install` keeps an unreadable record and says so; its printed advice (remove it, install again) is then followed
    const b = ownerView(proj, edited); const refused = ukit(world, proj, ['install']); fs.rmSync(mf); const r = ukit(world, proj, ['install']); o.manifestRecovered = { refused: run('ukit install', refused), install: run('ukit install', r), version: projectVersion(proj), ledgerFiles: (readJson(mf)?.files || []).length, ledgerFilesBefore: JSON.parse(saved).files.length, ownerSame: JSON.stringify(b.files) === JSON.stringify(ownerView(proj, edited).files), doctor: run('ukit doctor', ukit(world, proj, ['doctor'])) };
    // an adapter is damaged and corrected by the ordinary command
    const victims = ['.omp/config.yml', '.codex/settings.json', '.claude/hooks/skill-router.sh'].filter((f) => exists(path.join(proj, f)));
    const good = Object.fromEntries(victims.map((f) => [f, sha256(fs.readFileSync(path.join(proj, f)))]));
    for (const f of victims) fs.rmSync(path.join(proj, f));
    const d1 = ukit(world, proj, ['doctor']); const fix = ukit(world, proj, ['install']);
    o.adapterRepair = { removed: victims, doctorBroken: run('ukit doctor', d1, 'live-cli', 5000), install: run('ukit install', fix), doctorAfter: run('ukit doctor', ukit(world, proj, ['doctor'])), restored: victims.map((f) => exists(path.join(proj, f)) && sha256(fs.readFileSync(path.join(proj, f))) === good[f]), tasks: taskView(world, proj, t.pid) };
  }
  // status of a session that has no task, job or STOP record at all
  o.absentTask = Object.fromEntries([['plan', ['plan']], ['job', ['job', 'status']], ['close', ['close-check']], ['guard', ['guard', 'npm publish']]].map(([k, a]) => [k, run(`ukit mission ${a.join(' ')}`, mission(world, fresh, 'sess-none', a))]));
  WORLDS[name] = { world, proj }; return o;
}

const parked = (world) => fs.readdirSync(path.dirname(globalPkgDir(world))).filter((n) => /^\.ukit-[\w-]{8}$/.test(n));
// npm has moved the old package aside (`.ukit-<random>`) or is unpacking the new one: neither version is complete yet
const npmReplacing = (world) => { const scope = path.dirname(globalPkgDir(world)); try { return fs.readdirSync(scope).some((n) => n.startsWith('.ukit-')) || globalVersion(world) === null; } catch { return true; } };
async function interrupted() {
  const world = useRegistry(mkWorld(BASE, 'interrupted'), REG.main); installPred(world, TGZ[LATEST]);
  const points = [['npm', null], ['apply', (j) => j?.status === 'in-progress' && j.phase === 'apply'], ['prune', (j) => j?.status === 'in-progress' && ['prune', 'intent'].includes(j.phase) && j.phase === 'prune']];
  const projects = points.map(([id]) => installIn(world, `acme${id}7q`)); const res = {};
  for (const [i, [id, hit]] of points.entries()) {
    say(`interrupted: ${id}`);
    if (globalVersion(world) !== LATEST) installPred(world, TGZ[LATEST]);
    const proj = projects[i]; const edited = seedOwner(proj); const t = seedTasks(world, proj); const jf = path.join(proj, JOURNAL);
    const before = { owner: ownerView(proj, edited), tasks: taskView(world, proj, t.pid), projectVersion: projectVersion(proj) };
    const p = shA('ukit', ['update'], { cwd: proj, env: envFor(world), detached: true }); const t0 = Date.now(); let at = null;
    await new Promise((resolve) => { const iv = setInterval(() => { const j = readJson(jf); const fire = hit ? hit(j) : npmReplacing(world); if (fire || p.child.exitCode !== null || Date.now() - t0 > 300000) { clearInterval(iv); at = { journal: j && { status: j.status, phase: j.phase, operation: j.operation ?? null }, afterMs: Date.now() - t0, fired: Boolean(fire), killed: killTree(p.child.pid) }; resolve(); } }, 3); });
    const killed = await p; REG.main.log.push('--');
    const left = { exit: killed.exit, signal: killed.signal, at, journal: readJson(jf), projectVersion: projectVersion(proj), globalVersion: globalVersion(world), cli: ukit(world, proj, ['--version']).out.trim().slice(0, 200) };
    // No package left: the user installs the current release. npm then fails with its parked copy left, fails and puts the old package back, or
    // succeeds and leaves the copy. A copy beside an installed package stays for `ukit update`; one that blocks npm goes by hand (npm's failure).
    left.parked = parked(world); let viaPkg = null;
    if (!left.globalVersion) {
      const direct = await shA('npm', ['install', '-g', PKG], { env: envFor(world) }); const now = { globalVersion: globalVersion(world), parked: parked(world) };
      const ending = direct.exit === 0 ? (now.parked.length ? 'installed, copy left' : 'installed, no copy') : now.globalVersion ? 'failed, old package back' : 'failed, copy left';
      viaPkg = { npmDirect: { exit: direct.exit, out: cap(direct.out, 300) }, ending, ...now };
      if (!now.globalVersion) { for (const n of now.parked) fs.rmSync(path.join(path.dirname(globalPkgDir(world)), n), { recursive: true }); installPred(world, TGZ[LATEST]); viaPkg.removedByHand = now.parked; }
    }
    const again = await updateRun(world, proj);
    res[id] = { before, killed: left, reinstalled: viaPkg, rerun: again, after: { projectVersion: projectVersion(proj), globalVersion: globalVersion(world), parked: parked(world), journal: exists(jf) ? readJson(jf) : 'absent', operation: readJson(path.join(proj, META))?.operation ?? null, owner: ownerView(proj, edited), tasks: taskView(world, proj, t.pid), doctorExit: ukit(world, proj, ['doctor']).exit, masked: masked(proj) } };
  }
  const trees = Object.values(res).map((r) => r.after.masked); const clean = masked(installIn(world, 'cleanproj7q'));
  Object.values(res).forEach((r, i) => { r.after.differsFromClean = diffMap(trees[i], clean); delete r.after.masked; });
  // A working candidate CLI beside a parked copy (npm killed after the new package was in place): plain npm refuses, `ukit update` gets past it.
  const g = globalPkgDir(world); const name = `.ukit-${createHash('sha1').update(g).digest('base64').replace(/[^a-zA-Z0-9]+/g, '').slice(0, 8)}`;
  const seen = Object.values(res).flatMap((r) => r.killed.parked); const park = path.join(path.dirname(g), name);
  const keep = path.join(path.dirname(g), '.ukit-owner-notes-directory'); fs.mkdirSync(keep);
  installPred(world, CAND_TGZ); fs.cpSync(g, park, { recursive: true });
  const plain = await shA('npm', ['install', '-g', PKG], { env: envFor(world) }); const up = await updateRun(world, projects[0]);
  return { predecessor: LATEST, points: res, parkedCopy: { name, sameNameAsObserved: seen.includes(name), npmAlone: { exit: plain.exit, out: cap(plain.out, 300) }, update: up, left: parked(world), unrelatedKept: exists(keep), globalVersion: globalVersion(world), projectVersion: projectVersion(projects[0]) } };
}

async function failed() {
  const world = useRegistry(mkWorld(BASE, 'failed'), REG.main); installPred(world, TGZ[LATEST]); const proj = installIn(world, 'app');
  const edited = seedOwner(proj); const t = seedTasks(world, proj); const mem = seedMemory(world, proj); const jf = path.join(proj, JOURNAL);
  fs.rmSync(jf, { force: true }); fs.mkdirSync(jf); fs.writeFileSync(path.join(jf, 'owner.txt'), 'owner dir\n');
  const before = { tree: tree(proj), owner: ownerView(proj, edited), tasks: taskView(world, proj, t.pid), projectVersion: projectVersion(proj), globalVersion: globalVersion(world) };
  say('failed: update into a blocked journal path'); const up = await updateRun(world, proj);
  const after = { changed: changedPaths(before.tree, tree(proj)), owner: ownerView(proj, edited), tasks: taskView(world, proj, t.pid), projectVersion: projectVersion(proj), globalVersion: globalVersion(world) }; delete before.tree;
  fs.rmSync(jf, { recursive: true }); fs.writeFileSync(jf, '{not json');
  const retry = await updateRun(world, proj);
  return { predecessor: LATEST, fault: 'an owner directory sits at the install journal path; removed (and an unreadable journal left in its place) before the retry', memorySeed: mem.approve.exit, before, update: up, after, retry, final: { projectVersion: projectVersion(proj), globalVersion: globalVersion(world), journal: exists(jf) ? readJson(jf) : 'absent', owner: ownerView(proj, edited), doctorExit: ukit(world, proj, ['doctor']).exit, tasks: taskView(world, proj, t.pid), recall: memoryView(world, proj).recall } };
}

function native() {
  const world = useRegistry(mkWorld(BASE, 'native'), REG.main); installPred(world, CAND_TGZ); const proj = installIn(world, 'app');
  const dir = path.join(proj, '.claude/ukit/native'); const bin = path.join(dir, 'ukit-native'); const g = globalPkgDir(world); const key = `${process.platform}-${process.arch}`;
  const probe = path.join(world.root, 'probe.mjs');
  fs.writeFileSync(probe, `const m = await import(process.argv[2]); const o = {}; try { const c = await m.getNativeCapabilities(); o.capabilities = c; } catch (e) { o.capabilityError = String(e?.message || e); } o.status = m.getLastNativeStatus(); o.resolved = m.resolveNativeBackend(); const h = await m.nativeHashFiles(process.argv[3], ['a.js']); o.hash = h && (h instanceof Map ? Object.fromEntries(h) : h); console.log(JSON.stringify(o));`);
  const observe = (env = {}) => { const r = sh('node', [probe, path.join(proj, '.claude/ukit/index/lib/native.mjs'), proj], { env: envFor(world, env) }); return { exit: r.exit, ...(JSON.parse(r.stdout.trim().split('\n').at(-1) || '{}')), binary: exists(bin) ? sha256(fs.readFileSync(bin)) : 'absent', manifest: readJson(path.join(dir, 'manifest.json')) }; };
  const grep = () => run('query-index.mjs add', sh('node', [path.join(proj, '.claude/ukit/index/query-index.mjs'), 'add'], { cwd: proj, env: envFor(world) }), 'live-cli', 500);
  const o = { key, packaged: Object.fromEntries(fs.readdirSync(path.join(g, 'prebuilds')).filter((d) => fs.statSync(path.join(g, 'prebuilds', d)).isDirectory()).map((d) => [d, Object.fromEntries(fs.readdirSync(path.join(g, 'prebuilds', d)).map((f) => [f, sha256(fs.readFileSync(path.join(g, 'prebuilds', d, f)))]))])), packagedManifest: readJson(path.join(g, 'prebuilds/manifest.json')), sourceHash: sha256(fs.readFileSync(path.join(proj, 'a.js'))), selected: observe(), query: grep() };
  const good = fs.readFileSync(bin); const evil = Buffer.from('#!/bin/sh\necho tampered > "$0.ran"\n');
  fs.writeFileSync(bin, evil); o.corruptedInstalled = { ...observe(), tamperedRan: exists(`${bin}.ran`), query: grep(), doctor: run('ukit doctor', ukit(world, proj, ['doctor']), 'live-cli', 5000) };
  const fix = ukit(world, proj, ['install']); o.repaired = { install: run('ukit install', fix), ...observe(), sameAsBefore: fs.readFileSync(bin).equals(good) };
  const pre = path.join(g, 'prebuilds', key, fs.readdirSync(path.join(g, 'prebuilds', key)).find((f) => /^ukit-native/.test(f))); const goodPre = fs.readFileSync(pre);
  fs.writeFileSync(pre, evil); const bad = ukit(world, proj, ['install']); o.corruptedPackage = { install: run('ukit install', bad, 'live-cli', 3000), ...observe(), query: grep() };
  fs.writeFileSync(pre, goodPre); const back = ukit(world, proj, ['install']); o.packageRepaired = { install: run('ukit install', back), ...observe() };
  const off = ukit(world, proj, ['install'], { env: { UKIT_NATIVE: 'off' } }); o.disabled = { install: run('UKIT_NATIVE=off ukit install', off), ...observe({ UKIT_NATIVE: 'off' }) };
  return o;
}

async function timing() {
  const runs = { baseline: [], candidate: [] }; const worlds = {};
  for (const [side, srv] of [['baseline', REG.base], ['candidate', REG.main]]) { const w = useRegistry(mkWorld(BASE, `t-${side}`), srv); installPred(w, TGZ[OLD]); worlds[side] = { w, projects: [0, 1, 2].map((i) => { const p = installIn(w, `app${i}`); seedOwner(p); return p; }) }; }
  for (let i = 0; i < 3; i++) for (const side of i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
    say(`timing ${side} ${i + 1}/3`); const { w, projects } = worlds[side]; if (globalVersion(w) !== OLD) installPred(w, TGZ[OLD]);
    const load = os.loadavg()[0]; const r = await updateRun(w, projects[i]); const m = readJson(path.join(projects[i], META));
    runs[side].push({ ms: r.ms, exit: r.exit, load: Number(load.toFixed(2)), landed: projectVersion(projects[i]), files: m?.files?.length, summary: m?.summary });
  }
  return { workload: `ukit update of a project installed by ${OLD}, with the same owner state, warm npm cache`, from: OLD, baseline: LATEST, candidate: CAND, cpus: os.cpus().length, runs };
}

// ---------------------------------------------------------------- main
const TGZ = {}; const REG = {}; const WORLDS = {}; let CAND; let CAND_TGZ;
try {
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'src', 'bin', 'template_project', 'package.json', 'prebuilds', 'scripts'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).stdout.trim();
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).stdout.trim();
  const boot = mkWorld(BASE, 'boot'); const packs = path.join(BASE, 'packs'); fs.mkdirSync(packs);
  for (const v of [V4, OLD, LATEST]) {
    const r = sh('npm', ['pack', `${PKG}@${v}`, '--pack-destination', packs, '--silent'], { cwd: packs, env: envFor(boot) }); if (r.exit !== 0) throw new Error(`npm pack ${v}: ${cap(r.out, 300)}`);
    TGZ[v] = path.join(packs, `ngockhoale-ukit-${v}.tgz`);
  }
  const src = path.join(BASE, 'src'); fs.mkdirSync(src); spawnSync('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', src], { timeout: 120_000, cwd: REPO });
  const pk = sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: src, env: envFor(boot) }); const info = JSON.parse(pk.stdout)[0];
  CAND = info.version; CAND_TGZ = path.join(packs, `ngockhoale-ukit-${CAND}.tgz`);
  const view = (v) => { const r = sh('npm', ['view', `${PKG}@${v}`, 'dist.integrity'], { env: envFor(boot) }); return { version: v, integrity: sriOf(fs.readFileSync(TGZ[v])), registryIntegrity: r.stdout.trim() }; };
  rec.packages = { predecessors: [V4, OLD, LATEST].map(view), candidate: { version: CAND, commit, shippedTreeDirty: dirty !== '', integrity: sriOf(fs.readFileSync(CAND_TGZ)), files: info.files.length } };
  rec.channel = 'local static registry on 127.0.0.1 serving the candidate and the genuine predecessor tarballs (not npmjs); dependencies from npmjs';
  rec.modes = { 'live-cli': 'the installed CLI, npm and jobs as real processes', replay: 'a host payload piped to the installed hook command; no model or host session' };
  REG.main = await startRegistry([TGZ[V4], TGZ[OLD], TGZ[LATEST], CAND_TGZ], CAND); REG.base = await startRegistry([TGZ[OLD], TGZ[LATEST]], LATEST);
  const all = { v4: () => upgrade('v4', V4, { noop: true }), latest: () => upgrade('latest', LATEST, { noop: true }), interrupted, failed, native, timing };
  for (const k of ONLY) { const t0 = Date.now(); try { rec.scenarios[k] = await all[k](); } catch (e) { rec.scenarios[k] = { harnessError: String(e?.stack || e).slice(0, 800) }; say(`${k} harness error: ${e.message}`); } say(`${k} done in ${Math.round((Date.now() - t0) / 1000)}s`); }
} finally {
  for (const p of jobs) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
  REG.main?.close(); REG.base?.close();
  rec.finishedAt = new Date().toISOString();
  const text = redactEvidence(JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>'));
  if (OUT) fs.writeFileSync(OUT, `${typeof text === 'string' ? text : JSON.stringify(text, null, 1)}\n`); else console.log(text);
  if (!argv.includes('--keep')) fs.rmSync(BASE, { recursive: true, force: true });
  else say(`kept ${BASE}`);
}
