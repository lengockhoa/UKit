// b48 lane 5: who uses a rule, asked of an installed UKit. One project whose rule is used from a command, a runtime module,
// a hook, a host adapter, a generated asset and a test; the same questions and failures can be put to any packed version.
//   node tests/trace/b48/l5-inventory.js <ukit.tgz> <out.json>   records what that package answers
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { commitAll, hostless, mkBase, packPrefix, project, readJson, sha256, write } from './l5-installed.js';

const use = (from, rest) => `import { checkRule } from '${from}';\n${rest}\n`;
export const FILES = {
  'package.json': '{"name":"tool","type":"module","bin":{"tool":"bin/tool.js"}}\n', 'yarn.lock': '',
  'src/rules.js': 'export function checkRule(x) {\n  return x > 1;\n}\n',
  'bin/tool.js': use('../src/rules.js', 'console.log(checkRule(2));'),
  'src/runtime.js': use('./rules.js', 'export const run = (x) => checkRule(x);'),
  'hooks/pre.js': use('../src/rules.js', 'process.exitCode = checkRule(2) ? 0 : 1;'),
  'adapters/codex.js': use('../src/rules.js', 'export const codex = () => checkRule(3);'),
  'generated/table.js': use('../src/rules.js', 'export const table = [checkRule(1)]; // generated'),
  'tests/rules.test.js': use('../src/rules.js', 'if (!checkRule(2)) throw new Error("rule");'),
};
export const USERS = Object.keys(FILES).filter((f) => /\.js$/.test(f) && f !== 'src/rules.js').sort();

export function shop(base, prefix, name) {
  const root = project(base, name, FILES, prefix); commitAll(root);
  const at = (rel) => path.join(root, rel); const env = { ...hostless(), HOME: prefix.env.HOME, CODEX_HOME: prefix.env.CODEX_HOME, CLAUDE_PROJECT_DIR: root };
  const node = (...args) => { const r = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 60_000 }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  const ix = (script, ...args) => node(`.claude/ukit/index/${script}.mjs`, ...args);
  const meta = () => readJson(at('.cache/index/meta.json'));
  /** Files the index records as importing the rule: the whole list, where a printed answer may be capped. */
  const users = () => readJson(at('.cache/index/imports.json')).items.filter((i) => i.to === 'src/rules.js' || /(?:^|\/)rules\.js$/.test(i.to)).map((i) => i.from).sort();
  return { root, at, env, node, ix, meta, users, query: (...a) => ix('query-index', ...a), callers: () => ix('resolve-context', '--target', 'src/rules.js', 'callers') };
}

const FAILURES = {
  intact: () => {},
  'new caller': (s) => write(s.root, 'src/late.js', use('./rules.js', 'export const late = checkRule(9);')),
  'caller with a syntax error': (s) => write(s.root, 'src/runtime.js', `${FILES['src/runtime.js']}export const = ;\n`),
  'index absent': (s) => fs.rmSync(s.at('.cache/index'), { recursive: true }),
  'meta unreadable': (s) => fs.writeFileSync(s.at('.cache/index/meta.json'), '{'),
  'rule deleted': (s) => fs.rmSync(s.at('src/rules.js')),
  'index cut short': (s) => { for (const f of ['files.json', 'symbols.json', 'imports.json', 'edit-graph.json']) fs.truncateSync(s.at(`.cache/index/${f}`), 40); },
};
const QUESTIONS = { symbol: ['query-index', '--symbol', 'checkRule'], text: ['query-index', 'checkRule'], path: ['query-index', 'src/rules.js'], unknown: ['query-index', 'zzNoSuchThing'], nothing: ['query-index'],
  callers: ['resolve-context', '--target', 'src/rules.js', 'callers'], 'callers of a missing file': ['resolve-context', '--target', 'src/none.js', 'callers'] };
/** A copy that keeps timestamps still shifts them by less than a microsecond, and the index reads a shift across a millisecond as an edit:
 *  the intact project then answered "stale index refreshed" now and then. Whole seconds survive a copy exactly, so set them before the index is built. */
function wholeSeconds(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) wholeSeconds(p); else if (!e.isSymbolicLink()) fs.utimesSync(p, Math.floor(fs.statSync(p).mtimeMs / 1000), Math.floor(fs.statSync(p).mtimeMs / 1000)); }
  fs.utimesSync(dir, Math.floor(fs.statSync(dir).mtimeMs / 1000), Math.floor(fs.statSync(dir).mtimeMs / 1000));
}
/** Every question under every condition; times, ids and the project path are removed so that two versions can be compared. */
export function observe(base, prefix) {
  const seed = shop(base, prefix, 'seed'); wholeSeconds(seed.root); seed.query('checkRule'); const out = {};
  const clean = (t) => t.replaceAll(fs.realpathSync(seed.root), '<root>').replaceAll(seed.root, '<root>').replace(/last=[\dT:.Z-]+/g, 'last=<time>').replace(/\b\d+(?:\.\d+)?ms\b/g, '<ms>').trimEnd();
  const keep = path.join(base, 'keep'); fs.cpSync(seed.root, keep, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
  for (const [failure, breakIt] of Object.entries(FAILURES)) for (const [question, [script, ...args]] of Object.entries(QUESTIONS)) {
    fs.rmSync(seed.root, { recursive: true }); fs.cpSync(keep, seed.root, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    breakIt(seed); const r = seed.ix(script, ...args); (out[failure] ??= {})[question] = { code: r.code, out: clean(r.out), err: clean(r.err) };
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tgz, target] = process.argv.slice(2); const base = mkBase('inv-rec');
  try {
    const prefix = packPrefix(base, tgz);
    fs.writeFileSync(target, `${JSON.stringify({ schema: 'ukit-b48-l5-inventory/1', date: new Date().toISOString().slice(0, 10), host: { platform: process.platform, arch: process.arch, node: process.version }, package: '@ngockhoale/ukit', version: prefix.version, tarballSha256: sha256(tgz), command: 'node tests/trace/b48/l5-inventory.js <ukit.tgz> <out.json>', observed: observe(base, prefix) }, null, 1)}\n`);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
