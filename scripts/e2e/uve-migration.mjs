#!/usr/bin/env node
// A project moves from a UKit without UVE (5.0.x) to the candidate with the ordinary `ukit update`. Afterwards every managed file that
// calls the test runner or the verification plan must be the file a fresh installation of the candidate has, and must end on UVE. Repo-only.
// Usage: node scripts/e2e/uve-migration.mjs --old <ukit-5.0.x.tgz> --cand <candidate.tgz> --work <new empty dir> --out <file>
import fs from 'node:fs';
import path from 'node:path';
import { envFor, globalPkgDir, globalVersion, mkWorld, projectVersion, readText, sh, sha256, shA, startRegistry, tree, useRegistry, walk } from './lib/update-world.mjs';

const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : path.resolve(process.argv[i + 1]); };
const [old, cand, work, out] = ['--old', '--cand', '--work', '--out'].map(arg);
if (!old || !cand || !work || !out) throw new Error('--old, --cand, --work and --out are required');
const NM = path.resolve(import.meta.dirname, '../../node_modules');
const CALLS = /test-batches\.mjs|verification-plan\.mjs|verify-context\.mjs|post-edit-verify/;
const FILES = {
  'package.json': '{"name":"migrated","type":"module","scripts":{"test":"vitest run"}}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n',
  'vitest.config.js': 'export default {};\n', 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 1;\n',
  ...Object.fromEntries(['a', 'b'].map((n) => [`tests/${n}.test.js`, `import { it, expect } from 'vitest';\nimport { ${n} } from '../src/${n}.js';\nit('${n}', () => expect(${n}).toBe(1));\n`])),
};
function project(w) {
  const p = path.join(w.root, 'project'); const git = (...a) => sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: envFor(w) });
  for (const [f, s] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(p, f)), { recursive: true }); fs.writeFileSync(path.join(p, f), s); }
  fs.symlinkSync(NM, path.join(p, 'node_modules')); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base'); return { p, git };
}
const must = (r, what) => { if (r.exit !== 0) throw new Error(`${what}: exit ${r.exit}\n${r.out.slice(-1500)}`); return r; };
const npm = (w, file) => shA('npm', ['install', '-g', '--no-audit', '--no-fund', '--loglevel=error', file], { cwd: w.root, env: envFor(w) });
const json = (s) => JSON.parse(s.slice(s.indexOf('{')));
const engine = (w, p) => { const f = (n) => path.join(p, '.claude/ukit/index', n); return {
  plan: fs.existsSync(f('uve.mjs')), files: fs.readdirSync(path.join(p, '.claude/ukit/index')).filter((n) => /^uve/.test(n)).length,
  matches: fs.existsSync(f('uve.mjs')) && sha256(fs.readFileSync(f('uve.mjs'))) === sha256(fs.readFileSync(path.join(globalPkgDir(w), 'template_project/.claude/ukit/index/uve.mjs'))),
}; };

fs.mkdirSync(work, { recursive: true }); const server = await startRegistry([old, cand], JSON.parse(sh('tar', ['-xzOf', cand, 'package/package.json']).stdout).version);
try {
  const moved = useRegistry(mkWorld(work, 'moved'), server); const { p, git } = project(moved);
  must(await npm(moved, old), 'install of the old version'); const from = globalVersion(moved);
  must(await shA('ukit', ['install', '--tools=all'], { cwd: p, env: envFor(moved) }), 'old ukit install');
  const callersOf = (dir) => Object.keys(tree(dir)).filter((f) => !/^(?:src|tests|node_modules)\//.test(f) && CALLS.test(readText(path.join(dir, f)))).sort();
  const before = { version: projectVersion(p), engine: engine(moved, p), callers: callersOf(p) }; const oldTree = tree(p);
  must(await shA('ukit', ['update'], { cwd: p, env: envFor(moved) }), 'ukit update'); const nowTree = tree(p);

  const fresh = useRegistry(mkWorld(work, 'fresh'), server); const f = project(fresh);
  must(await npm(fresh, cand), 'install of the candidate'); must(await shA('ukit', ['install', '--tools=all'], { cwd: f.p, env: envFor(fresh) }), 'fresh ukit install');
  const freshTree = tree(f.p); const after = callersOf(p);
  const differs = [...new Set([...Object.keys(nowTree), ...Object.keys(freshTree)])].filter((k) => nowTree[k]?.h !== freshTree[k]?.h)
    .filter((k) => readText(path.join(p, k)).split(p).join('<root>') !== readText(path.join(f.p, k)).split(f.p).join('<root>')).sort(); // CLAUDE.md names the project folder

  const run = (tool, args) => sh(process.execPath, [path.join(p, '.claude/ukit/index', tool), ...args], { cwd: p, env: envFor(moved) });
  must(run('refresh-index.mjs', ['--root', p]), 'index'); git('add', '-A'); git('commit', '-qm', 'updated');
  fs.writeFileSync(path.join(p, 'src/a.js'), 'export const a = 1; // changed\n'); must(run('refresh-index.mjs', ['--root', p]), 'index after the edit');
  const first = json(run('test-batches.mjs', ['run', '--changed', '--json', '--root', p]).stdout);
  const verify = run('verify-context.mjs', ['src/a.js']);
  const result = {
    schema: 1, date: new Date().toISOString().slice(0, 10), node: process.version, platform: `${process.platform}-${process.arch}`,
    from, to: globalVersion(moved), candidateSha256: sha256(fs.readFileSync(cand)), before, after: { version: projectVersion(p), engine: engine(moved, p), callers: after },
    callersKeptFromOldVersion: after.filter((k) => oldTree[k]?.h === nowTree[k]?.h && nowTree[k]?.h !== freshTree[k]?.h),
    callersRemoved: before.callers.filter((k) => !nowTree[k]), callersThatDifferFromFresh: after.filter((k) => differs.includes(k)), otherDifferences: differs.filter((k) => !after.includes(k)),
    run: { verdict: first.verdict, uve: Object.keys(first.plan?.files ?? {}).length > 0, changed: first.plan?.changed ?? null, reasons: Object.fromEntries(Object.entries(first.plan?.files ?? {}).map(([k, v]) => [k, v.reasons?.[0] ?? null])), passed: first.counts?.passed ?? null },
    verifyContext: { exit: verify.exit, text: verify.stdout.slice(0, 1200) }, managedFiles: walk(path.join(p, '.claude')).length,
  };
  fs.writeFileSync(out, `${JSON.stringify(result, null, 1).split(work).join('<work>')}\n`);
} finally { server.close(); }
