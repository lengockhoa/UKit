// The committed capture of the registry consumer journey, the expectations written before it, and one live drive of this
// tree's own bin/ukit against a local registry in its own process (real `npm view`, real installs; nothing is stubbed).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
export { sha256 } from '../../../scripts/e2e/lib/update-world.mjs';
import { changedPaths, envFor, exists, mission, mkProject, mkWorld, planOf, prompt, readJson, readText, sha256, sh, tree, ukit } from '../../../scripts/e2e/lib/update-world.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
const ev = (n) => readJson(path.join(REPO, 'docs/release/evidence', n));
export const CAP = ev('v5-b48-l4-registry-journey.json');
export const EXP = ev('v5-b48-l4-registry-expectations.json');
export const METHOD = ev('v5-b48-l4-registry-method.json');
export const CHANGE = ev('v5-b48-l4-change-record.json');
export const S = CAP.scenarios;
export const NAME = 'l4-registry-fixture';
export const V = '1.4.0';
export const src = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
export const row = (id) => { const [r, n] = id.split(':'); return readJson(path.join(REPO, `docs/release/v5-trace/${r}.json`)).requirements.find((x) => x.id === n || x.id === id); };
export const codes = (out) => [...new Set(out.match(/\brelease-(?:receipt|registry-proof|consumer-proof)-missing\b/g) || [])];
export const REPORT = `Đã làm: bản sửa đã publish lên npm ${NAME}@${V}.\nĐã kiểm chứng: cài thử thành công.\nCần làm thêm: không có.`;
export const REQUEST = `Publish ${NAME}@${V} to npm latest and prove a consumer install and ukit update work.`;

const SERVER = `const http=require('http'),fs=require('fs');const [state,log]=process.argv.slice(1);http.createServer((q,r)=>{fs.appendFileSync(log,q.method+' '+q.url+'\\n');const s=JSON.parse(fs.readFileSync(state));const j=(c,b)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(b))};
if(s.down)return j(503,{error:'down'});if(!s.versions.length)return j(404,{error:'not_found'});const versions=Object.fromEntries(s.versions.map(v=>[v,{name:'${NAME}',version:v,dist:{tarball:'http://x/x.tgz',shasum:'0'}}]));j(200,{name:'${NAME}','dist-tags':{latest:s.versions.at(-1)},versions})}).listen(0,'127.0.0.1',function(){console.log(this.address().port)})`;

let made;
/** One world per test file; `close()` ends the registry and removes the world. */
export async function world() {
  if (made) return made;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-reg-'))); const w = mkWorld(base, 'w');
  fs.mkdirSync(path.join(w.prefix, 'bin')); fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 });
  const state = path.join(base, 'served.json'); const log = path.join(base, 'requests.log'); fs.writeFileSync(log, '');
  const serve = (...versions) => fs.writeFileSync(state, JSON.stringify({ versions })); const down = () => fs.writeFileSync(state, JSON.stringify({ versions: [], down: true })); serve();
  const server = spawn(process.execPath, ['-e', SERVER, state, log], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve) => server.stdout.once('data', (d) => resolve(String(d).trim())));
  const reg = { npm_config_registry: `http://127.0.0.1:${port}/`, npm_config_fetch_retries: '0', npm_config_userconfig: path.join(base, 'none') };
  const asked = (fn) => { const n = readText(log).length; const r = fn(); return { ...r, requests: readText(log).slice(n).split('\n').filter(Boolean) }; };
  const m = (p, args, env = {}) => ukit(w, p, ['mission', '--session', 's1', ...args], { env: { ...reg, npm_config_cache: path.join(base, `cache-${Math.random().toString(36).slice(2)}`), ...env } });
  const project = (name, { pkg = { name: NAME, version: V }, request = REQUEST } = {}) => {
    const p = mkProject(w, name); if (pkg) fs.writeFileSync(path.join(p, 'package.json'), JSON.stringify(pkg)); const install = ukit(w, p, ['install']); if (request) prompt(w, p, 's1', request);
    fs.writeFileSync(path.join(p, 'plan.json'), JSON.stringify({ objective: 'ship it', milestones: [{ id: 'M1', title: 'publish and prove' }] })); m(p, ['plan', 'set', 'plan.json']); return { p, install };
  };
  const reply = (p, text = REPORT) => { fs.writeFileSync(path.join(p, 'reply.txt'), text); return m(p, ['reply-check', '--owner-report', '--file', 'reply.txt']); };
  made = { base, w, serve, down, asked, m, project, reply, close: () => { server.kill(); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); made = undefined; } };
  return made;
}

/** Every stage of one publication, from a packed candidate to consumer proof, through the public CLI. */
export function stages(k) {
  const { p } = k.project('ship'); const { m } = k; const o = { p }; const at = (n) => { const c = m(p, ['close-check']); o[n] = { ...c, codes: codes(c.out), reply: k.reply(p) }; };
  const look = (name, args = ['--version', V], env) => { o[name] = k.asked(() => m(p, ['plan', 'reconcile', ...args], env)); };
  k.serve(); m(p, ['plan', 'candidate', 'c'.repeat(40), V]); at('packaged');
  m(p, ['plan', 'intent', 'pub1', `npm publish ${NAME}@${V}`, `${NAME}@${V}`]); at('intent'); look('absent');
  k.down(); look('failing'); look('offline', ['--version', V], { npm_config_registry: 'http://127.0.0.1:9/' });
  k.serve(V); look('served'); look('servedAgain'); o.decision = m(p, ['plan', 'reconcile', '--version', V, '--registry-version', V]);
  m(p, ['plan', 'receipt', 'pub1', 'success', 'npm-exit-0']); at('receipt');
  m(p, ['plan', 'release', V, 'latest', 'c'.repeat(40)]); at('recorded'); k.serve(); look('recordedUnserved'); k.serve(V);
  m(p, ['plan', 'release', V, 'latest', 'c'.repeat(40), '--verified-ref', 'verify-release-post-publish-exit-0']); at('registry');
  m(p, ['plan', 'release', V, 'latest', 'c'.repeat(40), '--verified-ref', 'verify-release-post-publish-exit-0', '--consumer-ref', 'registry-consumer-exit-0']); at('consumer');
  o.plan = planOf(k.w, p, 's1'); return o;
}

/** Native implementation in a real installed project: selection, answers, damage, repair, and a host without a prebuild. */
export function native(k) {
  const { p } = k.project('nat', { request: null }); const o = { p }; const dir = path.join(p, '.claude/ukit/native'); const file = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'; const bin = path.join(dir, file);
  const node = (args, env) => sh(process.execPath, args, { cwd: p, env: envFor(k.w, env) }); const sha = () => (exists(bin) ? sha256(fs.readFileSync(bin)) : null);
  o.manifest = readJson(path.join(dir, 'manifest.json')); o.sha = sha(); o.published = readJson(path.join(REPO, 'prebuilds/manifest.json')).targets[o.manifest?.target]?.sha256; o.files = exists(dir) ? fs.readdirSync(dir).sort() : [];
  const probe = 'const {pathToFileURL}=await import("node:url");const m=await import(pathToFileURL(process.cwd()+"/.claude/ukit/index/lib/native.mjs"));const d=await m.describeNativeCapability({});const h=await m.nativeHashFiles(process.cwd(),["a.js"]);console.log(JSON.stringify({backend:d.backend,reason:d.reason,hashedByNative:!!h}))';
  const backend = (env) => JSON.parse(node(['--input-type=module', '-e', probe], env).stdout); o.on = backend({}); o.off = backend({ UKIT_NATIVE: '0' });
  const ask = (env) => { fs.rmSync(path.join(p, '.cache/index'), { recursive: true, force: true }); const b = node(['.claude/ukit/index/build-index.mjs'], env); return { exit: b.exit, answer: node(['.claude/ukit/index/query-index.mjs', 'a.js'], env).stdout.replace(/\(index built [^)]*\)/, '(index built <time>)') }; };
  o.answerOn = ask({}); o.answerOff = ask({ UKIT_NATIVE: '0' }); fs.appendFileSync(bin, 'x'); o.damaged = { backend: backend({}), answer: ask({}), doctor: ukit(k.w, p, ['doctor']) }; const t = tree(p); o.repair = ukit(k.w, p, ['install']); o.repairedFiles = changedPaths(t, tree(p)); o.repairedSha = sha(); o.doctorAfter = ukit(k.w, p, ['doctor']);
  const before = fs.statSync(bin).mtimeMs; o.again = ukit(k.w, p, ['install']); o.untouched = fs.statSync(bin).mtimeMs === before;
  o.roles = { mission: k.m(p, ['status']).exit, index: node(['.claude/ukit/index/build-index.mjs']).exit, route: node(['.claude/ukit/index/route-task.mjs', 'fix a.js']).exit, sha: sha() };
  const pre = path.join(k.base, 'host.mjs'); fs.writeFileSync(pre, 'Object.defineProperty(process,"arch",{value:"riscv64"});'); const q = mkProject(k.w, 'other'); const env = { NODE_OPTIONS: `--import=${pre}` };
  o.unsupported = { ...ukit(k.w, q, ['install'], { env }), binary: exists(path.join(q, '.claude/ukit/native', file)), index: sh(process.execPath, ['.claude/ukit/index/build-index.mjs'], { cwd: q, env: envFor(k.w, env) }).exit }; return o;
}

/** Questions the registry cannot answer: a removal, and a project without a package name. */
export function noQuestion(k) {
  const run = (name, pkg, action, target) => { const { p } = k.project(name, { pkg }); k.m(p, ['plan', 'intent', 'x1', action, target]); return k.asked(() => k.m(p, ['plan', 'reconcile'])); };
  k.serve(V); const o = { removal: run('removal', { name: NAME, version: V }, `npm unpublish ${NAME}@${V}`, `${NAME}@${V}`), nameless: run('nameless', null, 'npm publish', V), named: run('named', { name: NAME, version: V }, 'npm publish', V) }; k.serve(); return o;
}

/** The release waits for an approval while an independent check runs; the request, later steering and unaffected proof stay. */
export function work(k) {
  const { p } = k.project('wait'); const { m } = k; const o = { p, request: REQUEST, steering: 'Also keep the CHANGELOG entry of 1.3.9 unchanged when you publish.' }; const run = ['verify', 'AC-1', 'test', 'node', '--check', 'a.js', '--run', '--files', 'a.js'];
  prompt(k.w, p, 's1', o.steering); o.raw = m(p, ['raw', 'P-1']); o.restore = m(p, ['restore']); m(p, ['plan', 'intent', 'pub1', `npm publish ${NAME}@${V}`, `${NAME}@${V}`]);
  o.delay = m(p, ['delay', 'start', 'ap', 'approval', 'independent review of the exact candidate is still missing']); o.verify = m(p, run); const look = () => JSON.parse(m(p, ['detail', 'AC-1']).stdout);
  o.verified = look(); o.close = m(p, ['close-check']); o.plan = planOf(k.w, p, 's1'); fs.writeFileSync(path.join(p, 'notes.txt'), 'unrelated\n'); o.afterUnrelated = look(); o.closeUnrelated = m(p, ['close-check']);
  fs.appendFileSync(path.join(p, 'a.js'), '// changed\n'); o.closeAfterChange = m(p, ['close-check']); o.afterChange = look(); o.rerun = m(p, run); o.afterRerun = look(); o.ended = m(p, ['delay', 'end', 'ap']); return o;
}
