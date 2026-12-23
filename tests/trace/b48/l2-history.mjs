// What git says about the whole history of UKit's test engine, for l2-history.test.js. `node tests/trace/b48/l2-history.mjs` writes the record.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const RECORD = 'docs/release/evidence/v5-b48-l2-history.json';
export const V4 = '7643fb23c61be8d13a03a165281eae1aa38b0dcd'; // v4.0.1, the last release before V5
export const PART2 = '1c8e9da1e98401570ef3ac4e88c438893c8cb9d0'; // the parent of the first commit that carries the ledger of part 2
export const NOW = '3089dc9ee4e24dd03d0d2000a81a8f90fa1fb820'; // the last commit the list of removed modules covers
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 29 }).stdout ?? '';
export const hasHistory = () => [V4, PART2, NOW].every((c) => spawnSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: ROOT }).status === 0) && git('rev-parse', '--is-shallow-repository').trim() === 'false';
export const isTest = (f) => /\.test\.m?js$/.test(f);
export const titlesOf = (text) => [...text.matchAll(/\b(?:it|test)(?:\.\w+(?:\([^)]*\))?)*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]);
const files = (ref, ...at) => git('ls-tree', '-r', '--name-only', ref, ...at).split('\n').filter(Boolean);

/** Test files of v4.0.1 that start real processes: the integration tests that existed before the engine did. */
export const integrationAtV4 = () => git('grep', '-lE', 'child_process', V4, '--', 'tests').split('\n').filter(Boolean).map((l) => l.slice(V4.length + 1)).filter(isTest).sort();
/** Engine files and engine test titles at the start of part 2. */
export function engineAtPart2() {
  const engine = files(PART2, 'template_project/.claude/ukit/index', 'native', 'crates').filter((f) => /uve|test-batches|^native|^crates/.test(f)).sort();
  const tests = files(PART2, 'tests').filter((f) => isTest(f) && /uve|batch|w182|preflight/i.test(f)).sort();
  return { engine, tests: Object.fromEntries(tests.map((f) => [f, titlesOf(git('show', `${PART2}:${f}`))])) };
}
/** Every shipped module deleted from v4.0.1 to NOW with its commit, and the files that still imported it right after that commit. */
export function removedModules() {
  const out = []; let c = '';
  for (const l of git('log', '-M', '--no-merges', '--diff-filter=D', '--name-only', '--format=@%H', `${V4}..${NOW}`, '--', 'src', 'template_project/.claude/ukit', 'template_project/.claude/hooks').split('\n')) {
    if (l.startsWith('@')) c = l.slice(1); else if (/\.m?js$/.test(l)) out.push({ module: l, commit: c.slice(0, 9) });
  }
  for (const r of out) {
    const base = path.basename(r.module).replace(/[.]/g, '\\.'); const users = git('grep', '-nE', `(from|import\\(|import) *['"][^'"]*/${base}['"]`, r.commit, '--', 'src', 'bin', 'scripts', 'template_project', 'tests').split('\n').filter(Boolean);
    r.importers = users.filter((l) => { const [, file, , ...rest] = l.split(':'); const spec = /['"](\.[^'"]*)['"]/.exec(rest.join(':'))?.[1]; return spec && path.posix.join(path.posix.dirname(file), spec) === r.module; }).map((l) => l.split(':')[1]);
  }
  return out.sort((a, b) => (a.module < b.module ? -1 : 1));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const old = fs.existsSync(path.join(ROOT, RECORD)) ? JSON.parse(fs.readFileSync(path.join(ROOT, RECORD), 'utf8')) : {};
  const rec = { kind: 'uve-history', schema: 1, v4: V4, part2: PART2, command: 'node tests/trace/b48/l2-history.mjs', integration: integrationAtV4(), split: old.split ?? {}, ...engineAtPart2(), renamed: old.renamed ?? {}, removed: removedModules(), earlyRepair: old.earlyRepair };
  fs.writeFileSync(path.join(ROOT, RECORD), `${JSON.stringify(rec, null, 1)}\n`);
  console.log(rec.integration.length, rec.engine.length, Object.keys(rec.tests).length, rec.removed.length, rec.removed.filter((r) => r.importers.length));
}
