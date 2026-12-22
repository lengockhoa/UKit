// b48 lane 5: Cargo workspaces with a really installed UKit. The commands under test are read from the project's
// installed verify-context.mjs, run by real cargo through the installed `ukit mission verify … --run`, and judged from
// the mission journal the installed package writes.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { commitAll, mkBase, packPrefix, project, ukit, write } from './l5-installed.js';

export const cargo = spawnSync('cargo', ['--version'], { encoding: 'utf8' }).status === 0;
const crate = (name, extra = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n${extra}`;
export const PARSER = `pub fn parse(s: &str) -> usize { s.split(',').count() }
#[cfg(feature = "fast")]
pub fn fast(s: &str) -> usize { s.bytes().filter(|b| *b == b',').count() + 1 }
pub fn limit() -> usize { if cfg!(debug_assertions) { 10 } else { 1000 } }
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn parses() { assert_eq!(parse("a,b"), 2); }
    #[cfg(feature = "fast")]
    #[test] fn fast_agrees() { assert_eq!(fast("a,b"), 2); }
    #[cfg(not(debug_assertions))]
    #[test] fn release_limit() { assert_eq!(limit(), 1000); }
}
`;
// Each defect compiles and passes every planned run except the one named.
export const DEFECTS = {
  feature: [".count() + 1 }", ".count() }"],
  release: ['{ 1000 }', '{ 10 }'],
  dependent: ["s.split(',').count()", "s.split(',').filter(|p| !p.is_empty()).count()"],
};
export const FILES = {
  '.gitignore': 'target\n.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n',
  'Cargo.toml': '[workspace]\nresolver = "2"\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': crate('core-lib', '[features]\nfast = []\n'),
  'crates/core/src/lib.rs': 'pub mod parser;\npub mod plain;\n',
  'crates/core/src/parser.rs': PARSER,
  'crates/core/src/plain.rs': 'pub fn one() -> usize { 1 }\n#[cfg(test)]\nmod tests { #[test] fn one() { assert_eq!(super::one(), 1); } }\n',
  'crates/app/Cargo.toml': crate('app', '[dependencies]\ncore-lib = { path = "../core" }\n'),
  'crates/app/src/main.rs': 'fn columns(l: &str) -> usize { core_lib::parser::parse(l) }\nfn main() { println!("{}", columns("a,b,c")); }\n#[cfg(test)]\nmod tests { #[test] fn trailing_comma_is_a_column() { assert_eq!(super::columns("a,b,"), 3); } }\n',
  'crates/other/Cargo.toml': crate('other'),
  'crates/other/src/lib.rs': 'pub fn o() -> usize { 7 }\n#[cfg(test)]\nmod tests { #[test] fn o() { assert_eq!(super::o(), 7); } }\n',
};
export const TARGET = 'crates/core/src/parser.rs';
export const PLAN = {
  target: 'cargo test -p core-lib --locked parser', feature: 'cargo test --features fast -p core-lib --locked parser',
  release: 'cargo test --release -p core-lib --locked parser', dependent: 'cargo test -p app --locked',
};

/** One packed UKit, one installed template workspace; `fresh()` hands every case its own committed copy. */
export function cargoSuite(name) {
  const s = { base: mkBase(name), n: 0 };
  s.prefix = packPrefix(s.base);
  s.seed = project(s.base, 'seed', FILES, s.prefix);
  const lock = spawnSync('cargo', ['generate-lockfile', '--offline'], { cwd: s.seed, encoding: 'utf8', timeout: 120_000 });
  if (lock.status !== 0) throw new Error(lock.stderr);
  commitAll(s.seed);
  s.fresh = (files = {}) => {
    const root = path.join(s.base, `c${s.n += 1}`);
    fs.cpSync(s.seed, root, { recursive: true, verbatimSymlinks: true });
    for (const [rel, text] of Object.entries(files)) write(root, rel, text);
    if (Object.keys(files).length) { spawnSync('cargo', ['generate-lockfile', '--offline'], { cwd: root, timeout: 120_000 }); commitAll(root); }
    return root;
  };
  // the same installed payload over another project shape
  s.bare = (files) => {
    const root = project(s.base, `b${s.n += 1}`, { '.gitignore': FILES['.gitignore'], ...files }, s.prefix);
    for (const m of ['Cargo.toml', 'native/Cargo.toml']) if (files[m] || files[`./${m}`]) spawnSync('cargo', ['generate-lockfile', '--offline', '--manifest-path', m], { cwd: root, timeout: 120_000 });
    commitAll(root);
    return root;
  };
  s.ukit = (root, args, env) => { const r = ukit(s.prefix, root, args, { CARGO_NET_OFFLINE: 'true', ...env }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  s.mission = (root, args, env) => s.ukit(root, ['mission', ...args], env);
  return s;
}

/** The commands and notes the installed verify-context prints for `target`. */
export function planFor(root, target, prompt = 'fix parser bug') {
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/verify-context.mjs'), '--target', target, prompt], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  const line = (k) => (new RegExp(`^${k}: (.*)$`, 'm').exec(r.stdout) || [])[1] || '';
  const split = (t) => t.split(/ \| |, (?=cargo|cross|\+)/).map((c) => c.trim()).filter((c) => /^(\S*\/)?(cargo|cross)\b/.test(c));
  return { commands: [...split(line('commands')), ...split(line('moreCommands'))], notes: line('notes'), out: r.stdout + r.stderr };
}
export const sh = (root, command) => { const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', timeout: 170_000, env: { ...process.env, CARGO_NET_OFFLINE: 'true' } }); const out = `${r.stdout}${r.stderr}`; return { code: r.status, out, passed: [...out.matchAll(/(\d+) passed/g)].reduce((n, m) => n + Number(m[1]), 0) }; };
export const edit = (root, rel, [from, to]) => { const f = path.join(root, rel); const t = fs.readFileSync(f, 'utf8'); if (t.split(from).length !== 2) throw new Error(`anchor: ${from}`); fs.writeFileSync(f, t.replace(from, () => to)); };
/** Mission events of the project's only mission. */
export function events(root, kind) {
  const dir = path.join(root, '.ukit/storage/mission');
  const id = fs.readdirSync(dir).find((n) => /^M-/.test(n));
  return fs.readFileSync(path.join(dir, id, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === kind);
}
export const closeCheck = (s, root) => { const r = s.mission(root, ['close-check', '--json']); return { code: r.code, ...JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)) }; };
