// b48 lane 5: the native boundary UKit ships (Cargo topology, prebuilt CLI, no Node-API addon) as an installed consumer
// meets it, and the per-operation parity cases behind "native = JavaScript" (V5-16).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events, planFor } from './l5-cargo.js';
import { available, base, index, NAME, NATIVE, prefix, setup, teardown } from './l5-installed-native.js';
import { commitAll, project, REPO, ukit, write } from './l5-installed.js';

const OPS = 'node tools/ops.mjs';
// runs every operation the installed loader offers through the installed binary and through its JavaScript twin, on the
// same named inputs; fails when an operation has no case, was not answered by native, or differs
const OPS_JS = `import fs from 'node:fs';import path from 'node:path';
const lib = '../.claude/ukit/index/lib/'; const n = await import(lib + 'native.mjs'); const core = await import(lib + 'index-core.mjs'); const { computeImpact } = await import(lib + 'impact.mjs');
const root = process.cwd(); const files = fs.readdirSync('edge').sort().map((f) => 'edge/' + f); const text = (f) => fs.readFileSync(f, 'utf8');
const js = async (fn) => { process.env.UKIT_NATIVE = '0'; n.resetNativeBackendCache(); try { return await fn(); } finally { process.env.UKIT_NATIVE = '1'; n.resetNativeBackendCache(); } };
process.env.UKIT_NATIVE = '1'; // the seven edge files are below the native size of discover; parity asks for native
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b); const maxBytes = 1 << 20; const out = {};
const put = (op, cases, bad) => { out[op] = { cases, bad }; };
const found = async () => (await core.discoverProjectFiles(root)).map((f) => [path.relative(root, f.absolutePath), f.sha256]).sort();
{ const a = await found(); const ran = n.getLastNativeStatus()?.backend; const b = await js(found); put('discover', a.map((x) => x[0]).filter((f) => f.startsWith('edge/')), ran !== 'native' ? ['not native'] : eq(a, b) ? [] : ['set']); }
{ const a = await n.nativeHashFiles(root, files, { maxBytes }); const bad = []; for (const f of files) if (a?.get(f) !== await core.hashFileContent(path.resolve(f))) bad.push(f); put('hash', files, bad); }
{ const a = await n.nativeGrepFiles(root, files, ['keep'], { maxBytes, maxMatchesPerFile: 9 }); const bad = files.filter((f, i) => !eq(a?.[i]?.lines, text(f).toLowerCase().split('\\n').flatMap((l, k) => (l.includes('keep') ? [k + 1] : [])))); put('grep', files, bad); }
{ const a = await n.nativeStripFiles(root, files, { maxBytes }); put('strip', files, files.filter((f) => a?.get(f) !== core.stripCommentsStringAware(text(f)))); }
{ const req = (d) => ({ root, projectId: 'p', stateDir: path.join(root, '.cache', d), files, edges: [{ from: files[1], to: './' + path.basename(files[0]), kind: 'import' }] });
  for (const d of ['in', 'ij']) fs.rmSync(path.join('.cache', d), { recursive: true, force: true }); fs.mkdirSync('.cache', { recursive: true }); const keep = text(files[0]); const seen = [];
  const both = async (name) => { const r = await n.runNativeOpV2('impact', req('in'), { candidateId: 'c', projectId: 'p' }); const j = computeImpact(req('ij')); seen.push([name, r.ok && eq(Object.entries(r.payload.changes).sort(), Object.entries(j.changes).sort()) && eq(r.payload.plan.affectedTests, j.plan.affectedTests)]); };
  try { await both('cold'); await both('warm'); fs.writeFileSync(files[0], keep + '\\n//x'); await both('changed'); } finally { fs.writeFileSync(files[0], keep); }
  put('impact', seen.map((s) => s[0]), seen.filter((s) => !s[1]).map((s) => s[0])); }
const missing = n.NATIVE_OPS.filter((op) => !out[op]?.cases.length); const wrong = n.NATIVE_OPS.filter((op) => out[op]?.bad.length);
fs.mkdirSync('.cache', { recursive: true }); fs.writeFileSync('.cache/ops.json', JSON.stringify(out));
console.log([...n.NATIVE_OPS.map((op) => op + ' ' + (out[op]?.cases.length ?? 0)), 'missing ' + missing.join('+'), 'wrong ' + wrong.join('+')].join(', ')); process.exit(missing.length || wrong.length ? 1 : 0);
`;
const EDGE = {
  'edge/a.test.js': 'const keep = 1; // c\n', 'edge/b.js': "import './a.test.js';\nconst re = /\\/\\/[/]x/g; // Keep\n",
  'edge/crlf.js': 'a // keep\r\nb /* x\r\n y */ c\r\n', 'edge/empty.js': '', 'edge/quotes.js': "const s = '// not a comment'; const u = `a ${b /* c */} // keep`;\n",
  'edge/unicode.js': "// lỗi\nconst a = 'xin chào 😀'; /* İ */ const KEEP = 1; // c\n", 'edge/open.js': "const a = 'abc\n// still open?\n",
};
const TASK = 'Show that every native index operation in this project returns the same result as the JavaScript one.';
// what the three parts of the boundary are, each asked of the project itself
const TOPOLOGY = 'cargo metadata --no-deps --offline --format-version 1 --manifest-path native/Cargo.toml';
const CLI = `"${NATIVE}/${NAME}" --handshake`;
const NODE_API = 'node tools/node-api.mjs';
const NODE_API_JS = `import fs from 'node:fs';import path from 'node:path';import { spawnSync } from 'node:child_process';
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const addons = ['.claude', 'native', ...process.argv.slice(2)].flatMap(walk).filter((f) => f.endsWith('.node'));
const bound = walk('native').filter((f) => f.endsWith('Cargo.toml') && /napi|cdylib/.test(fs.readFileSync(f, 'utf8')));
const trap = 'data:text/javascript,' + encodeURIComponent("process.dlopen = () => { console.error('ADDON LOADED'); process.exit(7); };");
const r = spawnSync(process.execPath, ['--import', trap, '.claude/ukit/index/build-index.mjs'], { encoding: 'utf8', env: { ...process.env, UKIT_NATIVE: '' } });
console.log('Node-API: ' + (addons.length || bound.length ? 'PRESENT ' + [...addons, ...bound].join(' ') : 'not applicable, this package ships no addon and the index loads none') + '; index exit ' + r.status);
process.exit(addons.length || bound.length || r.status !== 0 ? 1 : 0);
`;
const cargo = spawnSync('cargo', ['--version'], { encoding: 'utf8' }).status === 0;

describe.skipIf(!available)('b48 l5: native boundary', () => {
  beforeAll(setup, 400_000);
  afterAll(teardown);
  let n = 0;
  const start = (files, prompts) => {
    const root = project(base, `n${n += 1}`, { '.gitignore': '.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\ntarget\n', 'package.json': '{"name":"consumer","type":"module"}', ...files }, prefix);
    commitAll(root);
    const m = (...args) => { const r = ukit(prefix, root, ['mission', ...args], { UKIT_NATIVE: '' }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
    for (const p of [prompts].flat()) expect(m('capture', p).code).toBe(0);
    return { root, m, prove: (cmd, id = 'all', ...more) => m('verify', id, 'test', cmd, '--run', ...more), close: () => closeCheck({ mission: (_, a) => m(...a) }, root), runs: () => events(root, 'verify.run').map((e) => e.data) };
  };

  it('V5-16:332 V5-16:337 native parity counts only with real cases for every operation, and a changed input or binary needs a new result', () => {
    const p = start({ ...EDGE, 'tools/ops.mjs': OPS_JS }, TASK); const report = () => JSON.parse(fs.readFileSync(path.join(p.root, '.cache/ops.json'), 'utf8'));
    const all = Object.keys(EDGE).sort();
    const first = p.prove(OPS); expect(first.code, `${first.out}${JSON.stringify(p.runs())}`).toBe(0);
    expect(report()).toEqual({ ...Object.fromEntries(['discover', 'hash', 'grep', 'strip'].map((op) => [op, { cases: all, bad: [] }])), impact: { cases: ['cold', 'warm', 'changed'], bad: [] } });
    expect(p.runs().at(-1).observed.output).toContain('discover 7, hash 7, grep 7, strip 7, impact 3, missing , wrong');
    expect(p.close().verdict).toBe('closable');
    // a run that selected nothing for an operation is not parity
    edit(p.root, 'tools/ops.mjs', ["put('impact', seen.map((s) => s[0])", "put('impact', []"]);
    expect(p.close().verdict).toBe('not-closable'); expect(p.prove(OPS).code).toBe(1); expect(p.runs().at(-1).observed.output).toContain('missing impact');
    write(p.root, 'tools/ops.mjs', OPS_JS); expect([p.prove(OPS).code, p.close().verdict]).toEqual([0, 'closable']);
    // a material input changes before integration: the earlier result no longer counts, the rerun covers the new input
    write(p.root, 'edge/unicode.js', '/* Đ */ keep // keep\n'); expect(p.close().verdict).toBe('not-closable');
    expect([p.prove(OPS).code, p.close().verdict]).toEqual([0, 'closable']);
    // and a binary that no longer is the verified one is never reported as parity
    fs.appendFileSync(path.join(p.root, NATIVE, NAME), 'x'); expect(p.prove(OPS).code).toBe(1); expect(p.close().verdict).toBe('not-closable');
  }, 400_000);

  it.skipIf(!cargo)('V5-16:122 the installed planner reads who owns each native crate, and the consumer sees one stable interface', () => {
    const files = {}; const walk = (d) => { for (const e of fs.readdirSync(path.join(REPO, d), { withFileTypes: true })) { if (e.name === 'target') continue; const rel = `${d}/${e.name}`; if (e.isDirectory()) walk(rel); else files[rel] = fs.readFileSync(path.join(REPO, rel), 'utf8'); } };
    walk('native'); const p = start(files, TASK);
    const rs = (c) => Object.keys(files).filter((f) => f.startsWith(`native/crates/${c}/src/`) && /\/(strip|main)\.rs$/.test(f))[0];
    const owners = (f) => [...new Set(planFor(p.root, f, 'change the native index').commands.flatMap((c) => [...c.matchAll(/ -p (\S+)/g)].map((x) => x[1])))];
    // the library is owned by ukit-core and used by the binary crate; the binary crate has no Rust dependents
    expect({ core: owners(rs('ukit-core')), native: owners(rs('ukit-native')) }).toEqual({ core: ['ukit-core', 'ukit-native'], native: ['ukit-native'] });
    const meta = JSON.parse(spawnSync(TOPOLOGY, { cwd: p.root, shell: true, encoding: 'utf8' }).stdout);
    expect(meta.packages.map((x) => [x.name, x.publish, x.targets.map((t) => t.kind[0]).filter((k) => k !== 'test')]).sort()).toEqual([['ukit-core', [], ['lib']], ['ukit-native', [], ['bin']]]);
    // the interface every caller uses: what the binary answers is what the installed loader offers
    const hs = JSON.parse(spawnSync(path.join(p.root, NATIVE, NAME), ['--handshake'], { encoding: 'utf8' }).stdout);
    const loader = spawnSync(process.execPath, ['--input-type=module', '-e', "const n = await import('./.claude/ukit/index/lib/native.mjs'); console.log(JSON.stringify([n.NATIVE_PROTOCOL_VERSION, n.NATIVE_OPS]))"], { cwd: p.root, encoding: 'utf8' });
    expect(JSON.parse(loader.stdout)).toEqual([hs.protocol, hs.capabilities]);
  }, 400_000);

  it.skipIf(!cargo)('V5-16:329 V5-16:130 V5-16:131 V5-16:139 V5-16:351 topology, prebuilt CLI and Node-API each keep their own result, and the next session gets the open one', () => {
    const crate = (x, extra = '') => `[package]\nname = "${x}"\nversion = "0.1.0"\nedition = "2021"\n${extra}`;
    const p = start({ 'tools/node-api.mjs': NODE_API_JS, 'src/a.js': 'export const a = 1;\n', 'native/Cargo.toml': '[workspace]\nresolver = "2"\nmembers = ["core", "cli"]\n', 'native/core/Cargo.toml': crate('core-lib'), 'native/core/src/lib.rs': 'pub fn a() {}\n', 'native/cli/Cargo.toml': crate('cli', '[dependencies]\ncore-lib = { path = "../core" }\n'), 'native/cli/src/main.rs': 'fn main() {}\n' },
      ['Check that the Cargo topology under native/ resolves.', 'Check that the prebuilt native command answers its handshake.', 'Check that no Node-API addon is loaded by the index.']);
    const bin = path.join(p.root, NATIVE, NAME); const kept = fs.readFileSync(bin);
    // unresolved dependencies: a workspace member and the executable; nothing is accepted and the index is still built
    fs.renameSync(path.join(p.root, 'native/core/Cargo.toml'), path.join(p.root, 'native/core/Cargo.off')); fs.unlinkSync(bin);
    expect([p.prove(TOPOLOGY, 'AC-1').code, p.prove(CLI, 'AC-2').code, p.prove(NODE_API, 'AC-3').code]).toEqual([1, 1, 0]);
    expect(index('build-index.mjs', { dir: p.root })).toMatchObject({ code: 0, ops: [] });
    expect(p.close().requirements).toEqual({ total: 3, satisfied: 1 });
    fs.renameSync(path.join(p.root, 'native/core/Cargo.off'), path.join(p.root, 'native/core/Cargo.toml')); fs.writeFileSync(bin, kept, { mode: 0o755 });
    // the Node-API result was about the broken candidate, so it is asked for again as well
    expect([p.prove(TOPOLOGY, 'AC-1').code, p.prove(CLI, 'AC-2').code]).toEqual([0, 0]); expect(p.close().stale.map((x) => x.id)).toEqual(['R-3']);
    expect(p.prove(NODE_API, 'AC-3').code).toBe(0);
    const last = Object.fromEntries(p.runs().map((r) => [r.command, r]));
    expect(Object.keys(last)).toEqual([TOPOLOGY, CLI, NODE_API]);
    expect([last[TOPOLOGY], last[CLI], last[NODE_API]].map((r) => [r.status, r.observed.exitCode, Boolean(r.producer?.engine ?? r.producer)])).toEqual([['passed', 0, true], ['passed', 0, true], ['passed', 0, true]]);
    expect(last[TOPOLOGY].observed.output).toContain('"workspace_root"'); expect(last[CLI].observed.output).toContain('"protocol":1');
    expect(last[NODE_API].observed.output).toBe('Node-API: not applicable, this package ships no addon and the index loads none; index exit 0');
    expect(p.close().requirements).toEqual({ total: 3, satisfied: 3 });
    // the scope condition is what makes it inapplicable: one shipped addon and the entry is refused, and handed on as open
    write(p.root, '.claude/ukit/native/ukit.node', 'x'); expect(p.prove(NODE_API, 'AC-3').code).toBe(1);
    expect(p.runs().at(-1).observed.output).toContain('PRESENT .claude/ukit/native/ukit.node');
    expect(p.close().requirements).toEqual({ total: 3, satisfied: 2 });
    expect(p.m('--session', 'next', 'restore').out).toContain('no Node-API addon is loaded');
  }, 400_000);
});
