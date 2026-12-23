#!/usr/bin/env node
// Repo-only: project memory with an installed candidate, recorded as raw observations (no verdicts here;
// tests/trace/b48/l4-memory-journey*.test.js judge them against docs/release/evidence/v5-b48-l4-memory-expectations.json).
// The candidate is `npm pack` of a clean `git archive` of HEAD in its own prefix, HOME and CODEX_HOME; the predecessor is
// the genuine npmjs tarball. Modes: "live-cli" (installed CLI, real processes), "replay" (host payload piped to the
// installed hook commands), "live-host" (a real `claude -p` session; provider variables come from the environment only).
// Usage: node scripts/e2e/v5-b48-memory-journey.mjs --out <json> [--only identity,perf,...] [--keep]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { PKG, META, sha256, sriOf, readJson, readText, exists, walk, mkWorld, envFor, sh, globalPkgDir, globalVersion, ukit, mission, planOf, mkProject, hook, prompt } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const ONLY = (opt('--only') || 'identity,ownership,precedence,learn,gate,recovery,perf,live').split(',');
const OUT = opt('--out'); const LATEST = '5.2.83';
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mj-')));
const rec = { kind: 'ukit-v5-b48-memory-journey', startedAt: new Date().toISOString(), scenarios: {} };
const cap = (s, n = 1200) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; };
const say = (m) => console.error(`[memory +${((Date.now() - Date.parse(rec.startedAt)) / 1000).toFixed(0)}s] ${m}`);
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const stats = (a) => ({ n: a.length, median: median(a), min: Math.min(...a), max: Math.max(...a) });

let CW; let PW;
const obs = (command, r, mode = 'live-cli', n) => ({ command, mode, exit: r.exit, ms: r.ms, out: cap(r.out, n) });
const cli = (p, args, n) => obs(`ukit ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`, ukit(p.w, p.dir, args), 'live-cli', n);
const mem = (p, ...a) => cli(p, ['memory', ...a]);
const install = (name, w = CW) => { const dir = mkProject(w, name); const r = ukit(w, dir, ['install']); if (r.exit !== 0) throw new Error(`install ${name}: ${cap(r.out, 400)}`); return { w, dir }; };
const node = (p, js, ...a) => sh('node', ['--input-type=module', '-e', js, globalPkgDir(p.w), p.dir, ...a.map(String)], { cwd: p.dir, env: envFor(p.w) });
const approve = (p, text) => { ukit(p.w, p.dir, ['memory', 'propose', text]); const id = (ukit(p.w, p.dir, ['memory', 'list', '--pending']).out.match(/^(\S+) \[/m) || [])[1]; const r = ukit(p.w, p.dir, ['memory', 'approve', id]); const s = readJson(storeOf(p)); const hit = (s?.records || []).find((x) => x.text === text); return { id: hit?.id ?? null, exit: r.exit, out: cap(r.out, 300) }; };
const storeOf = (p) => path.join(p.dir, '.ukit/storage/memory/v2/records.json');
const route = (p, q) => obs(`node .claude/ukit/index/route-task.mjs ${JSON.stringify(q)}`, sh('node', ['.claude/ukit/index/route-task.mjs', q], { cwd: p.dir, env: envFor(p.w) }), 'replay', 2500);
const explain = (p, q) => { const r = ukit(p.w, p.dir, ['memory', 'recall', q, '--explain', '--json']); const j = json(r.stdout); return { command: `ukit memory recall ${JSON.stringify(q)} --explain --json`, mode: 'live-cli', exit: r.exit, ms: r.ms, projectId: j?.projectId ?? null, returned: j?.returned ?? null, hits: (j?.hits || []).map((h) => ({ id: h.id, ref: h.source?.ref ?? null, snippet: cap(h.snippet, 200) })), excluded: j?.excluded ?? null }; };
const snap = (dir) => Object.fromEntries(walk(dir).filter((f) => fs.statSync(f).isFile()).map((f) => [path.relative(dir, f), sha256(fs.readFileSync(f))]));
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const at = (rel) => { const r = path.join(CW.root, rel); fs.mkdirSync(path.dirname(r), { recursive: true }); return r; };

// ---------------------------------------------------------------- scenarios
function identity() {
  const Q = 'when does the shop release train leave'; const RULE = 'The shop release train leaves on Tuesday at nine'; const o = {};
  const same = install('id/a/shop'); o.rule = approve(same, RULE); o.original = mem(same, 'recall', Q);
  const side = (rel) => ({ w: CW, dir: at(rel) });
  const copy = side('id/b/shop'); fs.cpSync(same.dir, copy.dir, { recursive: true }); o.copyBeside = { recall: mem(copy, 'recall', Q), explain: explain(copy, Q) };
  const clone = side('id/c/shop'); sh('git', ['clone', '-q', same.dir, clone.dir], { env: envFor(CW) }); ukit(CW, clone.dir, ['install']); o.clone = mem(clone, 'recall', Q);
  const moved = side('id/d/shop'); fs.renameSync(same.dir, moved.dir); o.copyAskedFirst = mem(copy, 'recall', Q); o.copyWrites = approve(copy, 'The copy ships on Friday from branch blue');
  o.moved = { recall: mem(moved, 'recall', Q), explain: explain(moved, Q), copyRule: mem(moved, 'recall', 'when does the copy ship') }; o.cloneAfter = mem(clone, 'recall', Q);
  o.reinstall = cli(moved, ['install'], 200); o.afterBinding = { moved: mem(moved, 'recall', Q), copy: mem(copy, 'recall', Q), copyExplain: explain(copy, Q) };
  o.route = { moved: route(moved, Q).out, copyRuleSeen: /Friday from branch blue/.test(route(moved, 'when does the copy ship').out) };
  // the other order: the moved original is asked and written before the copy
  const b = install('id2/a/dock'); approve(b, 'The dock crane is serviced on Monday'); const bc = side('id2/b/dock'); fs.cpSync(b.dir, bc.dir, { recursive: true }); const bm = side('id2/d/dock'); fs.renameSync(b.dir, bm.dir); const Q2 = 'when is the dock crane serviced';
  o.reverse = { moved: mem(bm, 'recall', Q2), write: approve(bm, 'The dock gate opens at six'), copy: mem(bc, 'recall', Q2), movedAgain: mem(bm, 'recall', Q2), reinstall: cli(bm, ['install'], 200), copyAfterBinding: mem(bc, 'recall', Q2), movedAfterBinding: mem(bm, 'recall', Q2) };
  const t = json(node(moved, `import fs from 'node:fs';const m=await import(process.argv[1]+'/src/core/memory/projectIdentity.js');const h=process.env.HOME;const N=200;const t=async(f)=>{const a=[];for(let i=0;i<N;i++){const s=process.hrtime.bigint();await f();a.push(Number(process.hrtime.bigint()-s)/1e6)}a.sort((x,y)=>x-y);return a[N>>1]};const r=process.argv[2];console.log(JSON.stringify({resolveMs:await t(()=>m.resolveProjectIdentity(r,{homeDir:h,mint:false})),cachedReadMs:await t(()=>JSON.parse(fs.readFileSync(r+'/.ukit/storage/project-identity.json','utf8')))}))`).stdout);
  const total = [0, 1, 2, 3, 4].map(() => ukit(CW, moved.dir, ['memory', 'recall', Q]).ms); o.cacheQuestion = { workload: '200 identity resolutions in one process; 5 whole recalls', ...t, recallMs: stats(total), shareOfRecall: t.resolveMs / median(total) };
  o.registry = Object.values(readJson(path.join(CW.home, '.ukit/storage/projects/registry.json')).projects).filter((e) => e.aliases?.includes('dock') || e.roots.some((r) => /\/id2?\//.test(r))).map((e) => ({ roots: e.roots, inodes: Object.keys(e.rootIds || {}).length }));
  return o;
}
function ownership() {
  const o = {}; const a = install('own/a/acme'); const one = approve(a, 'Invoices are rounded to two decimals in billing'); const two = approve(a, 'Invoices are rounded to two decimals in exports'); o.records = [one, two]; o.show = mem(a, 'v2', 'show', one.id);
  o.userAdd = mem(a, '--user', 'add', 'I prefer short answers in Vietnamese'); const uid = (mem(a, '--user', 'list').out.match(/\b((?:mem_|v1-)[\w-]+)/) || [])[1] ?? null; o.userId = uid;
  o.forgetUserFromProject = uid && mem(a, 'forget', uid); o.purgeUserFromProject = uid && mem(a, 'purge', uid); o.purgeUserNoConfirm = uid && mem(a, '--user', 'purge', uid); o.userStill = mem(a, '--user', 'list');
  const c = { w: CW, dir: at('own/b/acme') }; fs.cpSync(a.dir, c.dir, { recursive: true }); const before = sha256(readText(storeOf(a))); o.forgetInCopy = mem(c, 'forget', one.id); o.originStoreSame = sha256(readText(storeOf(a))) === before; o.originRecall = mem(a, 'recall', 'how are invoices rounded in billing');
  o.forgetOne = mem(a, 'forget', one.id); o.after = { search: mem(a, 'search', 'invoices rounded two decimals'), recall: explain(a, 'how are invoices rounded'), route: route(a, 'how are invoices rounded').out, showForgotten: mem(a, 'v2', 'show', one.id) }; return o;
}
function precedenceOn(w, name) {
  const p = install(name, w); const Q = 'orders service deploy target'; const o = { version: globalVersion(w) }; const doc = path.join(p.dir, 'docs/MEMORY.md'); const cfg = path.join(p.dir, '.ukit/storage/config.json');
  const r = approve(p, 'The orders service deploy target is cluster-blue, see a.js'); o.record = r; const ask = () => ({ recall: mem(p, 'recall', Q), search: mem(p, 'search', Q), explain: explain(p, Q), route: route(p, Q).out }); o.before = ask();
  fs.appendFileSync(doc, `- [id: deploy-new] [supersedes: ${r.id}] The orders service deploy target is cluster-green, see a.js\n`); o.noted = ask();
  fs.writeFileSync(doc, readText(doc).replace('cluster-green', 'cluster-teal')); o.corrected = ask();
  o.show = mem(p, 'v2', 'show', r.id);
  fs.mkdirSync(path.join(p.dir, 'lib')); fs.writeFileSync(path.join(p.dir, 'lib/add.js'), 'exports.add = (x, y) => x + y;\n'); const s = approve(p, 'The add helper lives in lib/add.js and takes two numbers'); o.sourceBefore = mem(p, 'recall', 'where does the add helper live'); fs.appendFileSync(path.join(p.dir, 'lib/add.js'), 'exports.sub = (x, y) => x - y;\n'); o.sourceChanged = mem(p, 'recall', 'where does the add helper live'); o.sourceRecord = s;
  o.expiry = json(node(p, `const {mutateMemory}=await import(process.argv[1]+'/src/core/memory/mutateMemory.js');const {resolveProjectIdentity}=await import(process.argv[1]+'/src/core/memory/projectIdentity.js');const h=process.env.HOME,root=process.argv[2];const id=await resolveProjectIdentity(root,{homeDir:h});const add=(text,validUntil)=>mutateMemory({kind:'project',projectRoot:root,homeDir:h},{op:'add',payload:{type:'project_rule',scope:'repo',projectId:id.projectId,text,createdBy:'owner',provenance:'owner',evidence:[{kind:'file',locator:'a.js'}],...(validUntil?{validUntil}:{})}});const a=await add('The billing freeze window ends on the first of May',new Date(Date.now()-86400000).toISOString());const b=await add('Warehouse exports have a freeze window until the ninth of June',new Date(Date.now()+86400000).toISOString());console.log(JSON.stringify({past:a.status,future:b.status,why:[a.reason??null,b.reason??null]}))`).stdout); o.expired = mem(p, 'recall', 'when does the freeze window end');
  const c = readJson(cfg) || {}; c.memory = { ...(c.memory || {}), maxInjectionTokens: 321 }; fs.writeFileSync(cfg, JSON.stringify(c, null, 2)); const h = [sha256(readText(doc)), sha256(readText(storeOf(p)))]; o.reinstall = cli(p, ['install'], 400); o.kept = { maxInjectionTokens: readJson(cfg)?.memory?.maxInjectionTokens ?? null, ownerDoc: sha256(readText(doc)) === h[0], store: sha256(readText(storeOf(p))) === h[1], stillCorrected: mem(p, 'recall', Q) };
  o.p = p; return o;
}
function precedence() {
  const o = { candidate: precedenceOn(CW, 'prec'), previous: precedenceOn(PW, 'prec') }; const ms = { candidate: [], previous: [] }; const Q = 'orders service deploy target';
  for (let i = 0; i < 9; i++) for (const k of i % 2 ? ['candidate', 'previous'] : ['previous', 'candidate']) { const p = o[k].p; const r = sh('/usr/bin/time', ['-p', 'ukit', 'memory', 'search', Q], { cwd: p.dir, env: envFor(p.w) }); ms[k].push((Number(r.out.match(/user\s+([\d.]+)/)[1]) + Number(r.out.match(/sys\s+([\d.]+)/)[1])) * 1000); }
  for (const k of ['candidate', 'previous']) delete o[k].p; o.cost = { workload: 'ukit memory search on the same store and note, 9 interleaved runs per side, CPU user+sys ms', candidate: stats(ms.candidate), previous: stats(ms.previous) }; return o;
}
function learn() {
  const o = {}; const p = install('learn'); fs.mkdirSync(path.join(p.dir, 'lib')); const g = (...a) => sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { cwd: p.dir, env: envFor(p.w) });
  for (let i = 0; i < 3; i++) { fs.appendFileSync(path.join(p.dir, 'lib/totals.js'), `// step ${i}\n`); fs.writeFileSync(path.join(p.dir, 'lib/totals.test.js'), `// case ${i}\n`); g('add', 'lib/totals.js', 'lib/totals.test.js'); g('commit', '-qm', `fix(totals): step ${i}`); }
  o.learn = mem(p, 'learn', '--git', '--apply', '--min', '2'); o.pending = mem(p, 'list', '--pending'); const id = (o.pending.out.match(/^(\S+) \[/m) || [])[1]; o.text = (o.pending.out.match(/^\S+ \[[^\]]*\]\s*(.*)/m) || [])[1] ?? null; o.approve = mem(p, 'approve', id);
  o.recall = mem(p, 'recall', 'how many fix commits did lib/totals.js need'); o.explain = explain(p, 'how many fix commits did lib/totals.js need'); o.route = route(p, 'how many fix commits did lib/totals.js need').out;
  fs.appendFileSync(path.join(p.dir, 'lib/totals.js'), '// step later\n'); g('add', 'lib/totals.js'); g('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'feat(totals): a later step'); const FQ = 'how many fix commits did lib/totals.js need'; o.sourceMoved = { recall: mem(p, 'recall', FQ), search: mem(p, 'search', FQ), route: route(p, FQ).out };
  const bin = sh('sh', ['-c', 'command -v ukit'], { env: envFor(p.w) }).stdout.trim(); const pkg = globalPkgDir(p.w); const f = ['bin/ukit', 'src/cli/commands/memory.js', 'src/core/memory/retrieval.js', 'src/core/memory/bm25Cache.js', 'src/core/memory/projectIdentity.js', 'template_project/.claude/ukit/runtime/memory-recall.mjs'];
  o.callers = { resolves: bin, realpath: fs.realpathSync(bin), version: sh('ukit', ['--version'], { cwd: p.dir, env: envFor(p.w) }).stdout.trim(), files: f.map((x) => ({ file: x, source: sriOf(fs.readFileSync(path.join(BASE, 'src', x))), package: sriOf(fs.readFileSync(path.join(pkg, x))) })), projectCopy: sriOf(fs.readFileSync(path.join(p.dir, '.claude/ukit/runtime/memory-recall.mjs'))), installRecord: readJson(path.join(p.dir, META))?.version ?? null }; return o;
}
function gate() {
  // a claim about memory closes only on an executed check of the memory itself
  const o = {}; const p = install('gate'); const S = 's-gate'; const m = (...a) => obs(`ukit mission --session ${S} ${a.join(' ')}`, mission(p.w, p.dir, S, a)); const doc = path.join(p.dir, 'docs/MEMORY.md');
  fs.appendFileSync(doc, '- [id: port] The api port is 8080\n'); fs.writeFileSync(path.join(p.dir, 'check-memory.js'), "const r=require('node:child_process').spawnSync('ukit',['memory','recall','which api port'],{encoding:'utf8'});console.log(r.stdout);process.exit(r.stdout.includes(process.argv[2])?0:1);\n");
  hook(p.w, p.dir, 'SessionStart', '', { session_id: S, source: 'startup' }); prompt(p.w, p.dir, S, 'fix the api port rule in docs/MEMORY.md'); const run = (port) => m('verify', 'all', 'test', 'node', 'check-memory.js', port, '--run', '--files', 'docs/MEMORY.md'); const look = () => ({ close: m('close-check'), status: m('status') });
  o.typed = m('verify', 'AC-1', 'test', 'memory lookups will be faster and correct'); o.afterTyped = look(); o.failing = run('9090'); o.afterFailing = look(); o.executed = run('8080'); o.accepted = look();
  fs.writeFileSync(doc, readText(doc).replace('8080', '8181')); o.afterChange = look(); o.oldRun = run('8080'); o.rerun = run('8181'); o.final = look(); return o;
}
function recovery() {
  const o = {}; const p = install('rec'); const sib = install('rec-sibling'); const S = 's-rec'; const m = (s, ...a) => obs(`ukit mission --session ${s} ${a.join(' ')}`, mission(p.w, p.dir, s, a), 'live-cli', 6500); const view = (s) => { const j = planOf(p.w, p.dir, s); return j && { nextStep: j.nextStep, milestones: (j.milestones || []).map((x) => `${x.id}:${x.status}`), blockers: j.blockers, ownerStop: j.ownerStop ?? null }; };
  o.noState = { restore: m('s-none', 'restore'), start: hook(p.w, p.dir, 'SessionStart', '', { session_id: 's-none', source: 'compact' }).map((x) => cap(x.out, 600)) };
  hook(p.w, p.dir, 'SessionStart', '', { session_id: S, source: 'startup' }); prompt(p.w, p.dir, S, 'fix the totals bug in a.js without touching docs'); const f = path.join(CW.root, 'plan-rec.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'fix the acme totals', milestones: [{ id: 'M1', title: 'fix a.js' }, { id: 'M2', title: 'docs' }] })); m(S, 'plan', 'set', f); m(S, 'plan', 'milestone', 'M1', 'done', 'npm test exit 0');
  hook(p.w, p.dir, 'PreToolUse', 'Agent', { session_id: S, tool_use_id: 'tu-1', tool_input: { subagent_type: 'code-reviewer', description: 'review', prompt: 'review a.js' } }); m(S, 'plan', 'blocker', 'set', 'net', 'mirror unreachable', 'mirror answers on port 443'); o.before = view(S);
  const s0 = snap(p.dir); const b0 = snap(sib.dir); const t = []; const cycle = (source, sid) => { const a = Date.now(); const pre = hook(p.w, p.dir, 'PreCompact', '', { session_id: S, trigger: 'auto' }); const post = hook(p.w, p.dir, 'SessionStart', '', { session_id: sid, source }); t.push(Date.now() - a); return { pre: pre.map((x) => x.exit), exits: post.map((x) => x.exit), text: cap(post.map((x) => x.out).join('\n'), 5000) }; };
  o.compact = cycle('compact', S); for (let i = 0; i < 4; i++) cycle('compact', S); o.resume = cycle('resume', 's-new'); o.cycleMs = stats(t); o.after = view(S); o.afterNew = view('s-new'); o.restore = m(S, 'restore'); o.handoff = m(S, 'handoff-context'); o.recall = m(S, 'recall', 'totals');
  o.changed = diff(s0, snap(p.dir)); o.siblingChanged = diff(b0, snap(sib.dir));
  prompt(p.w, p.dir, S, 'STOP. dừng lại ngay, đừng làm gì thêm'); o.stopped = { cycle: cycle('compact', S), view: view(S), guard: m(S, 'dispatch', 'start', 'd-9', 'more') }; prompt(p.w, p.dir, S, 'tiếp tục làm milestone M2'); m(S, 'plan', 'blocker', 'clear', 'net'); o.resumed = view(S);
  o.module = ['restore.mjs', 'hooks.mjs', 'plan.mjs'].map((x) => ({ file: x, installed: sriOf(fs.readFileSync(path.join(p.dir, '.claude/ukit/runtime/mission', x))), package: sriOf(fs.readFileSync(path.join(globalPkgDir(p.w), 'template_project/.claude/ukit/runtime/mission', x))) })); return o;
}
const SEED = `const {mutateMemory}=await import(process.argv[1]+'/src/core/memory/mutateMemory.js');const {resolveProjectIdentity}=await import(process.argv[1]+'/src/core/memory/projectIdentity.js');const root=process.argv[2],n=+process.argv[3],h=process.env.HOME;const T={kind:'project',projectRoot:root,homeDir:h};const id=await resolveProjectIdentity(root,{homeDir:h,mint:true});let s=7;const r=(k)=>{s=(s*1103515245+12345)&0x7fffffff;return s%k};
const A=['billing','orders','ledger','search','export','login','payments','reports','sync','archive'],V=['retries','validates','caches','rejects','batches','signs','rotates','streams','rounds','merges'],O=['invoice totals','session tokens','webhook payloads','index shards','audit rows','currency rates','customer records','file uploads','job queues','feature flags'];
const first=await mutateMemory(T,{op:'add',payload:{type:'project_rule',scope:'repo',projectId:id.projectId,text:'Seed rule for the store',createdBy:'owner',provenance:'owner',evidence:[],meta:{}}});const recs=[];for(let i=0;i<n;i++)recs.push({...first.record,id:'mem_'+(i+0x100000).toString(16).padStart(12,'0'),text:'The '+A[r(10)]+' service '+V[r(10)]+' '+O[r(10)]+' in module m'+(i%97)+'/part'+(i%97)+'.ts after step '+r(1000)+', because the '+A[r(10)]+' team '+V[r(10)]+' '+O[r(10)]+' every '+(1+r(59))+' minutes and keeps note'+i+' for review',revision:1});
const x=await mutateMemory(T,{op:'restore',payload:{records:recs}});console.log(JSON.stringify({status:x.status}))`;
const EDIT = `const {mutateMemory}=await import(process.argv[1]+'/src/core/memory/mutateMemory.js');const T={kind:'project',projectRoot:process.argv[2],homeDir:process.env.HOME};const s=process.hrtime.bigint();const r=await mutateMemory(T,{op:'update',payload:{id:process.argv[3],patch:{text:process.argv[4]},text:process.argv[4]}});console.log(JSON.stringify({status:r.status,reason:r.reason??null,ms:Number(process.hrtime.bigint()-s)/1e6}))`;
function timed(p, q, env = {}) { const r = sh('/usr/bin/time', ['-l', 'ukit', 'memory', 'search', q], { cwd: p.dir, env: envFor(p.w, env) }); const c = r.out.match(/([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/); return { wall: Number(c[1]) * 1000, cpu: (Number(c[2]) + Number(c[3])) * 1000, rss: Number(r.out.match(/(\d+)\s+maximum resident/)[1]) / 1048576, hits: r.stdout }; }
function perf() {
  const Q = 'why does the ledger service round currency rates'; const N = 7; const o = { workload: `ukit memory search ${JSON.stringify(Q)}, whole process, ${N} interleaved runs per mode; CPU user+sys ms and peak RSS MB from /usr/bin/time -l`, sizes: {} };
  for (const n of [200, 2000, 10000]) {
    say(`perf ${n}`); const p = install(`s${n}`); const old = install(`s${n}`, PW); const row = { seeded: [node(p, SEED, n).stdout.trim(), node(old, SEED, n).stdout.trim()] }; const idx = path.join(p.dir, '.ukit/storage/memory/bm25-index.json');
    const R = { off: [], cold: [], warm: [], changed: [], previousCold: [], previousWarm: [] }; const hits = new Set(); const edits = []; const seen = []; const oldIdx = path.join(old.dir, '.ukit/storage/memory/bm25-index.json');
    for (let i = 0; i < N; i++) {
      const id = `mem_${(0x100000 + 5 + i).toString(16).padStart(12, '0')}`; const word = `zebrafinch${i}`;
      const off = timed(p, Q, { UKIT_MEMORY_BM25_CACHE: '0' }); fs.rmSync(idx, { force: true }); const cold = timed(p, Q); const warm = timed(p, Q); hits.add(off.hits).add(cold.hits).add(warm.hits); fs.rmSync(oldIdx, { force: true }); const pc = timed(old, Q); const pw = timed(old, Q);
      const e0 = readJson(idx)?.entries || {}; const e = json(node(p, EDIT, id, `The ${word} gateway keeps note${5 + i} for review`).stdout); const changed = timed(p, `${word} gateway`); const e1 = readJson(idx)?.entries || {}; edits.push(e); seen.push({ found: changed.hits.includes(word), entriesChanged: Object.keys(e1).filter((k) => JSON.stringify(e1[k]) !== JSON.stringify(e0[k])).length, entries: Object.keys(e1).length });
      R.off.push(off); R.cold.push(cold); R.warm.push(warm); R.changed.push(changed); R.previousCold.push(pc); R.previousWarm.push(pw);
    }
    row.modes = Object.fromEntries(Object.entries(R).map(([k, a]) => [k, { cpu: stats(a.map((x) => x.cpu)), wall: stats(a.map((x) => x.wall)), rss: stats(a.map((x) => x.rss)) }])); row.distinctAnswersAcrossModes = hits.size; row.answer = cap([...hits][0], 700); row.previousAnswer = cap(R.previousWarm[0].hits, 700); row.edits = edits; row.afterEdit = seen; row.bytes = { index: exists(idx) ? fs.statSync(idx).size : 0, previousIndex: exists(oldIdx) ? fs.statSync(oldIdx).size : 0, store: fs.statSync(storeOf(p)).size };
    // where the time goes inside one process
    row.profile = json(node(p, `import fs from 'node:fs';import path from 'node:path';const {loadBm25Cache}=await import(process.argv[1]+'/src/core/memory/bm25Cache.js');const {loadStore}=await import(process.argv[1]+'/src/core/memory/storeV2.js').catch(()=>({}));const root=process.argv[2];const f=path.join(root,'.ukit/storage/memory/v2/records.json');const ms=async(fn)=>{const s=process.hrtime.bigint();const v=await fn();return [Number(process.hrtime.bigint()-s)/1e6,v]};const {search}=await import(process.argv[1]+'/src/core/memory/retrieval.js');const {resolveProjectIdentity}=await import(process.argv[1]+'/src/core/memory/projectIdentity.js');const [identity,id]=await ms(()=>resolveProjectIdentity(root,{homeDir:process.env.HOME,mint:false}));const [readStore]=await ms(()=>JSON.parse(fs.readFileSync(f,'utf8')));const [loadIndex]=await ms(()=>loadBm25Cache(root));const q=${JSON.stringify(Q)};const o={projectRoot:root,projectId:id.projectId,homeDir:process.env.HOME,now:Date.now()};const [first,h1]=await ms(()=>search(q,'all',5,o));fs.rmSync(path.join(root,'.ukit/storage/memory/bm25-index.json'),{force:true});const [build]=await ms(()=>search(q,'all',5,o));const [second,h2]=await ms(()=>search(q,'all',5,o));console.log(JSON.stringify({identity,readStore,loadIndex,searchWithIndex:first,searchBuildingIndex:build,searchAgain:second,sameHits:JSON.stringify(h1.map(x=>x.id))===JSON.stringify(h2.map(x=>x.id)),hits:h1.length}))`).stdout);
    row.empty = mem(p, 'search', 'the of'); const store = readText(storeOf(p)); fs.writeFileSync(idx, '{broken'); row.brokenIndex = { sameAnswer: timed(p, Q).hits === [...hits][0], storeSame: readText(storeOf(p)) === store };
    fs.rmSync(idx, { force: true }); fs.mkdirSync(idx); row.unwritableIndex = { sameAnswer: timed(p, Q).hits === [...hits][0], storeSame: readText(storeOf(p)) === store }; fs.rmdirSync(idx); o.sizes[n] = row;
  }
  return o;
}
function live() {
  const e = process.env; const auth = Object.fromEntries(['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'].filter((k) => e[k]).map((k) => [k, e[k]])); if (!Object.keys(auth).length) return { skipped: 'no provider variables in the environment' };
  const fill = (p) => { for (let i = 0; i < 40; i++) { const f = path.join(p.dir, `src/mod${i % 8}/part${i}.js`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `// part ${i} of module ${i % 8}\nexports.run${i} = (input) => {\n  const rows = input.filter((r) => r.kind === ${i});\n  return rows.map((r) => r.value * ${i + 1});\n};\n${i === 27 ? '// the settlement batch is capped at 640 rows because the bank gateway rejects larger files\nexports.SETTLEMENT_CAP = 640;\n' : ''}`); } };
  const run = (p, text, maxTurns) => { const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(maxTurns), '--permission-mode', 'bypassPermissions', '--model', 'haiku', text]; const r = sh('claude', a, { cwd: p.dir, env: envFor(p.w, auth), timeout: 420000 }); const ev = r.stdout.split('\n').map(json).filter(Boolean); const init = ev.find((x) => x.type === 'system' && x.subtype === 'init'); const res = ev.find((x) => x.type === 'result');
    const msgs = new Map(); for (const x of ev.filter((y) => y.type === 'assistant')) msgs.set(x.message.id, { worker: x.parent_tool_use_id ?? null, u: x.message.usage }); const ctx = (f) => { const l = [...msgs.values()].filter(f).map((x) => (x.u?.input_tokens || 0) + (x.u?.cache_read_input_tokens || 0) + (x.u?.cache_creation_input_tokens || 0)); return { calls: l.length, first: l[0] ?? 0, peak: l.length ? Math.max(...l) : 0, sum: l.reduce((s, x) => s + x, 0) }; };
    const tools = ev.filter((x) => x.type === 'assistant').flatMap((x) => (x.message?.content || []).filter((c) => c.type === 'tool_use').map((c) => ({ name: c.name, worker: Boolean(x.parent_tool_use_id), input: cap(JSON.stringify(c.input), 260) })));
    return { command: `claude ${a.slice(0, -1).join(' ')} <prompt>`, prompt: text, mode: 'live-host', exit: r.exit, ms: r.ms, hostVersion: init?.claude_code_version ?? null, model: init?.model ?? null, tools, result: cap(res?.result, 700), main: ctx((x) => !x.worker), worker: ctx((x) => x.worker), output: res?.usage?.output_tokens ?? null, turns: res?.num_turns ?? null, stderr: res ? '' : cap(r.out, 400) }; };
  const withM = install('live-with'); const without = install('live-without'); fill(withM); fill(without); const o = { record: approve(withM, 'The settlement batch is capped at 640 rows because the bank gateway rejects larger files, see src/mod3/part27.js') };
  const ask = 'What is the maximum number of rows in one settlement batch of this project, and why? Use `ukit memory recall "settlement batch"` first; if it does not answer, search the source. Answer in one line.'; o.pairs = [];
  for (let i = 0; i < 3; i++) { const order = i % 2 ? ['without', 'with'] : ['with', 'without']; const pair = {}; for (const k of order) { say(`live ${i} ${k}`); pair[k] = run(k === 'with' ? withM : without, ask, 14); } o.pairs.push(pair); }
  say('live worker'); o.delegated = run(withM, 'Use the Agent tool once with subagent_type "Explore" and this prompt: "In src/, find the file that defines SETTLEMENT_CAP and report its path and value." Then tell me the answer in one line without reading files yourself.', 10);
  o.direct = run(without, 'In src/, find the file that defines SETTLEMENT_CAP and report its path and value in one line. Do not use the Agent tool.', 10); return o;
}

// ---------------------------------------------------------------- main
try {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).stdout.trim(); const boot = mkWorld(BASE, 'boot'); const packs = path.join(BASE, 'packs'); fs.mkdirSync(packs);
  const src = path.join(BASE, 'src'); fs.mkdirSync(src); spawnSync('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', src], { timeout: 120_000, cwd: REPO });
  const info = JSON.parse(sh('npm', ['pack', '--pack-destination', packs, '--ignore-scripts', '--json'], { cwd: src, env: envFor(boot) }).stdout)[0]; const tgz = path.join(packs, info.filename.replace('@', '').replace('/', '-'));
  const put = (name, file) => { const w = mkWorld(BASE, name); const r = sh('npm', ['install', '-g', file], { env: envFor(w) }); if (r.exit !== 0) throw new Error(`npm install ${name}: ${cap(r.out, 400)}`); return w; };
  CW = put('cand', tgz); rec.predecessors = [];
  if (ONLY.some((k) => ['precedence', 'perf'].includes(k))) { sh('npm', ['pack', `${PKG}@${LATEST}`, '--pack-destination', packs, '--silent'], { cwd: packs, env: envFor(boot) }); const f = path.join(packs, `ngockhoale-ukit-${LATEST}.tgz`); PW = put('prev', f); rec.predecessors.push({ version: LATEST, integrity: sriOf(fs.readFileSync(f)) }); }
  rec.candidate = { version: info.version, commit, integrity: sriOf(fs.readFileSync(tgz)), files: info.files.length, installedVersion: globalVersion(CW) }; rec.host = { os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, load: os.loadavg().map((x) => Math.round(x)), cpus: os.cpus().length };
  rec.modes = { 'live-cli': 'installed CLI as real processes', replay: 'host payload or lane command piped to the installed runtime (hooks in gate and recovery, route in every scenario)', 'live-host': 'real claude -p sessions (scenario live only)' };
  rec.boundaries = { platform: `${process.platform}-${process.arch} only`, hosts: 'Claude Code; Codex and omp sessions are not part of this run', identity: 'a move is a rename on one volume; a move across volumes gets a new inode and is recognised only while no recorded root is left on disk' };
  const all = { identity, ownership, precedence, learn, gate, recovery, perf, live };
  for (const k of ONLY) { say(k); try { rec.scenarios[k] = all[k](); } catch (e) { rec.scenarios[k] = { harnessError: String(e?.stack || e).slice(0, 800) }; say(`${k} harness error: ${e.message}`); } }
} finally {
  rec.finishedAt = new Date().toISOString(); let text = JSON.stringify(rec, null, 1).split(BASE).join('<W>').split(REPO).join('<repo>');
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) if (process.env[k]) text = text.split(process.env[k]).join(`<${k}>`);
  const red = redactEvidence(text); if (OUT) fs.writeFileSync(OUT, `${typeof red === 'string' ? red : JSON.stringify(red, null, 1)}\n`); else console.log(red);
  if (!argv.includes('--keep')) fs.rmSync(BASE, { recursive: true, force: true }); else say(`kept ${BASE}`);
}
