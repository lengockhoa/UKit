// What the clean-up of the test engine changed outside the engine, read from git, for l2-cleanup-scope.test.js.
// `node tests/trace/b48/l2-cleanup.mjs` writes the record.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const RECORD = 'docs/release/evidence/v5-b48-l2-cleanup.json';
/** The commits that removed second implementations: the shared helper module, and the second way to run a batch. */
export const COMMITS = ['ce2343a97', 'ce7ea0717'];
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).stdout ?? '';
export const hasHistory = () => COMMITS.every((c) => spawnSync('git', ['cat-file', '-e', `${c}^`], { cwd: ROOT }).status === 0);
const ENGINE = /^native\/|\/ukit\/index\/(uve|test-batches|lib\/)/;
const declared = (t) => [...t.matchAll(/^(?:export )?(?:default )?(?:async )?(?:function\*? (\w+)|const (\w+) = (?:async )?(?:\(|\w+ =>|\/))/gm)].map((m) => m[1] ?? m[2]);
/** Lines that only take a definition from elsewhere, or say something about it. */
export const wiring = (l) => /^\s*$|^\s*(\/\/|\/?\*)|^import [^;]*;$|^export (\*|\{[^}]*\}) from '[^']+';$/.test(l);
export function cleanup(commit) {
  const files = {};
  for (const l of git('diff', '--name-status', '--no-renames', `${commit}^`, commit, '--', 'src', 'bin', 'template_project', 'native').split('\n').filter(Boolean)) {
    const [status, file] = l.split('\t'); if (!/\.m?js$/.test(file) || ENGINE.test(file)) continue;
    const at = (ref) => git('show', `${ref}:${file}`); const was = declared(at(`${commit}^`)); const is = declared(at(commit));
    const added = git('diff', '-U0', `${commit}^`, commit, '--', file).split('\n').filter((x) => x.startsWith('+') && !x.startsWith('+++')).map((x) => x.slice(1));
    files[file] = { status, gone: was.filter((n) => !is.includes(n)), added: added.filter((x) => !wiring(x)).map((x) => x.trim()) };
  }
  return files;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rec = { schema: 1, kind: 'uve-cleanup-scope', command: 'node tests/trace/b48/l2-cleanup.mjs', commits: COMMITS.map((c) => ({ commit: git('rev-parse', c).trim(), subject: git('log', '-1', '--format=%s', c).trim(), files: cleanup(c) })) };
  fs.writeFileSync(path.join(ROOT, RECORD), `${JSON.stringify(rec, null, 1)}\n`);
  for (const c of rec.commits) for (const [f, v] of Object.entries(c.files)) console.log(v.status, f, '-', v.gone.join(','), v.added.length ? `\n     + ${v.added.join('\n     + ')}`.slice(0, 900) : '');
}
