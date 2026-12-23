// Wave 8 (N=3) V5-06: language Skill and normal Cargo dispatch through the installed CLI entry points
// (verify-context.mjs for Claude Code / omp, route-task.mjs for Codex). Temp dirs only; cargo itself is never run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveCargoCommands } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(REPO, 'template_project/.claude/ukit/index');

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w83-cargo-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const write = (dir, rel, body) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); };
function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) write(dir, rel, body);
  return dir;
}
const cli = (script, args, cwd) => { const r = spawnSync(process.execPath, [path.join(INDEX, script), ...args], { cwd, encoding: 'utf8', timeout: 60000 }); return `${r.stdout}\n${r.stderr}`; };
const cliAsync = (script, args, cwd) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(INDEX, script), ...args], { cwd });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', () => resolve(out));
});
const line = (out, key) => (out.split('\n').find((l) => l.startsWith(`${key}:`)) ?? '').slice(key.length + 1).trim();
const verify = (dir, target, intent = 'fix the tokenizer bug') => cli('verify-context.mjs', ['--root', dir, '--target', target, intent], dir);
const route = (dir, target, intent = 'fix the tokenizer bug in core-lib') => cli('route-task.mjs', ['--root', dir, '--adapter', 'codex', '--target', target, intent], dir);
const pkg = (name, deps = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\n${deps}`;
const onCore = (section = 'dependencies') => `[${section}]\ncore-lib = { path = "../core" }\n`;
const TOK = 'crates/core/src/tokenizer.rs';

const WS = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': pkg('core-lib'),
  'crates/core/src/lib.rs': 'pub mod tokenizer;\n',
  [TOK]: 'pub fn tokenize() {}\n',
  'crates/core/tests/golden.rs': '#[test]\nfn g() {}\n',
  'crates/app/Cargo.toml': pkg('app', onCore()),
  'crates/app/src/main.rs': 'fn main() {}\n#[test]\nfn t() {}\n',
  'crates/bench/Cargo.toml': pkg('bench', onCore('dev-dependencies')),
  'crates/bench/src/lib.rs': 'pub fn b() {}\n#[test]\nfn t() {}\n',
  'crates/unrelated/Cargo.toml': pkg('unrelated'),
  'crates/unrelated/src/lib.rs': 'pub fn u() {}\n',
  'web/package.json': '{"name":"web"}\n',
  'web/widget.js': 'export const w = 1;\n',
};
const snapshot = (dir) => {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8'); } };
  walk(dir);
  return out;
};

describe('the current Cargo dispatch for a Rust edit (installed entry points)', () => {
  // V5-06 #181
  it('a Rust source edit is verified by the crate scoped cargo test with its module filter, auto-run and tagged cargoProject', () => {
    const dir = fixture(WS);
    const out = verify(dir, TOK);
    expect(line(out, 'commands')).toBe('cargo test -p core-lib tokenizer, cargo test -p app, +1 more');
    expect(line(out, 'reasons')).toMatch(/cargoProject/);
    expect(line(out, 'policy')).toBe('auto-run-targeted');
  });

  // V5-06 #181
  it('a JavaScript edit in the same mixed repo gets no cargo command as its primary verification', () => {
    const dir = fixture(WS);
    const out = verify(dir, 'web/widget.js', 'fix the widget');
    expect(line(out, 'commands')).not.toMatch(/cargo/);
    expect(line(out, 'reasons')).not.toMatch(/cargoProject/);
  });

  // V5-06 #383
  it('the edited crate is selected by package name with its path dependents, while the unrelated crate is left out', async () => {
    const dir = fixture(WS);
    const plan = await deriveCargoCommands({ rootDir: dir, targets: [TOK] });
    expect(plan.commands).toEqual(['cargo test -p core-lib tokenizer', 'cargo test -p app', 'cargo test -p bench']);
    expect(plan.commands.join('\n')).not.toMatch(/unrelated/);
    expect(plan.omittedDependents).toBeUndefined();
  });

  // V5-06 #383
  it('a crate that depends on the edited one only as a dev-dependency is still a relevant dependent check', async () => {
    const dir = fixture({ ...WS, 'crates/app/Cargo.toml': pkg('app') });
    const plan = await deriveCargoCommands({ rootDir: dir, targets: [TOK] });
    expect(plan.commands).toEqual(['cargo test -p core-lib tokenizer', 'cargo test -p bench']);
  });

  // V5-06 #383
  it('editing a leaf crate selects that crate alone: nothing depends on it, so no dependent check is added', async () => {
    const dir = fixture(WS);
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/app/src/main.rs'] });
    expect(plan.commands).toEqual(['cargo test -p app']);
  });

  // V5-06 #383
  it('an integration test edit runs that test target only, without the dependent crates', async () => {
    const dir = fixture(WS);
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/tests/golden.rs'] });
    expect(plan.commands).toEqual(['cargo test -p core-lib --test golden']);
  });
});

describe('ownership of the effect and agreement between callers', () => {
  // V5-06 #195
  it('deriving the cargo plan writes nothing to the project: the deriver is read-only and runs no cargo', async () => {
    const dir = fixture(WS);
    const before = snapshot(dir);
    await deriveCargoCommands({ rootDir: dir, targets: [TOK], risky: true });
    expect(snapshot(dir)).toEqual(before);
    expect(fs.existsSync(path.join(dir, 'target'))).toBe(false);
  });

  // V5-06 #195
  it('the persistent effect belongs to verify-context: it stores the derived cargo plan in its own cache file', () => {
    const dir = fixture(WS);
    verify(dir, TOK);
    const cache = JSON.parse(fs.readFileSync(path.join(dir, '.claude/ukit/verify-context-cache.json'), 'utf8'));
    expect(cache.entries).toHaveLength(1);
    expect(cache.entries[0].result.commands.slice(0, 2)).toEqual(['cargo test -p core-lib tokenizer', 'cargo test -p app']);
    expect(fs.existsSync(path.join(dir, 'target'))).toBe(false);
  });

  // V5-06 #196
  it('the Codex route and the verify entry give the same first cargo command for the same edit', () => {
    const dir = fixture(WS);
    const first = line(verify(dir, TOK), 'commands').split(', ')[0];
    expect(first).toBe('cargo test -p core-lib tokenizer');
    expect(line(route(dir, TOK), 'next')).toBe(first);
  });

  // V5-06 #196
  it('the Codex route activates the rust skill for the cargo prompt while the verify plan keeps the cargo command', () => {
    const dir = fixture({ ...WS, '.claude/skills/rust/SKILL.md': fs.readFileSync(path.join(REPO, 'template_project/.claude/skills/rust/SKILL.md'), 'utf8') });
    const out = cli('route-task.mjs', ['--root', dir, '--adapter', 'codex', '--target', TOK, 'fix the cargo test failure in crates/core/src/tokenizer.rs'], dir);
    expect(line(out, 'skills').split(', ')).toContain('rust');
    expect(line(out, 'next')).toBe('cargo test -p core-lib tokenizer');
  });

  // V5-06 #197
  it('two concurrent verify runs on one project agree and leave a single valid cache entry for the request', async () => {
    const dir = fixture(WS);
    const args = ['--root', dir, '--target', TOK, 'fix the tokenizer bug'];
    const [a, b] = await Promise.all([cliAsync('verify-context.mjs', args, dir), cliAsync('verify-context.mjs', args, dir)]);
    expect(line(a, 'commands')).toBe(line(b, 'commands'));
    expect(line(a, 'commands').startsWith('cargo test -p core-lib tokenizer')).toBe(true);
    const cache = JSON.parse(fs.readFileSync(path.join(dir, '.claude/ukit/verify-context-cache.json'), 'utf8'));
    expect(new Set(cache.entries.map((e) => e.requestKey)).size).toBe(cache.entries.length);
    expect(cache.entries).toHaveLength(1);
  });
});

describe('mismatched source identity is reconciled before the plan is used', () => {
  // V5-06 #199
  it('renaming the crate in its manifest after a first run makes the next run use the new package name, not the cached plan', () => {
    const dir = fixture(WS);
    expect(line(verify(dir, TOK), 'commands').startsWith('cargo test -p core-lib tokenizer')).toBe(true);
    write(dir, 'crates/core/Cargo.toml', pkg('core-next'));
    const after = line(verify(dir, TOK), 'commands');
    expect(after.startsWith('cargo test -p core-next tokenizer')).toBe(true);
    expect(after).not.toMatch(/core-lib/);
  });

  // V5-06 #199
  it('a dependent crate dropping its path dependency removes its check from the next run', () => {
    const dir = fixture(WS);
    expect(line(verify(dir, TOK), 'commands')).toBe('cargo test -p core-lib tokenizer, cargo test -p app, +1 more');
    write(dir, 'crates/app/Cargo.toml', pkg('app'));
    write(dir, 'crates/bench/Cargo.toml', pkg('bench'));
    expect(line(verify(dir, TOK), 'commands')).toBe('cargo test -p core-lib tokenizer');
  });

  // V5-06 #199
  it('a crate moved out of the workspace members is addressed by its own manifest on the next run', () => {
    const dir = fixture(WS);
    expect(line(verify(dir, TOK), 'commands')).not.toMatch(/--manifest-path/);
    write(dir, 'Cargo.toml', '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/core"]\n');
    expect(line(verify(dir, TOK), 'commands').split(', ')[0]).toBe('cargo test -p core-lib --manifest-path crates/core/Cargo.toml tokenizer');
  });
});

describe('the result handed to the next caller', () => {
  // V5-06 #200
  it('dependents beyond the bound are handed on as a named outstanding check, not dropped', () => {
    const extra = Object.fromEntries(['d1', 'd2', 'd3'].flatMap((d) => [[`crates/${d}/Cargo.toml`, pkg(d, onCore())], [`crates/${d}/src/lib.rs`, '\n']]));
    const dir = fixture({ ...WS, ...extra });
    const out = verify(dir, TOK);
    expect(line(out, 'notes')).toBe('More dependent crates not in this plan (run before release): d1, d2, d3');
    expect(line(out, 'commands')).toBe('cargo test -p core-lib tokenizer, cargo test -p app, +1 more');
    expect(JSON.parse(fs.readFileSync(path.join(dir, '.claude/ukit/verify-context-cache.json'), 'utf8')).entries[0].result.commands).toEqual(['cargo test -p core-lib tokenizer', 'cargo test -p app', 'cargo test -p bench']);
  });

  // V5-06 #200
  it('a Rust file no crate owns hands on no guessed command: no primary run, the broad fallback only, recommend-only', () => {
    const dir = fixture({ ...WS, 'scratch/loose.rs': 'fn x() {}\n' });
    const out = verify(dir, 'scratch/loose.rs', 'fix the loose helper');
    expect(line(out, 'commands')).toBe('none');
    expect(line(out, 'fallback')).toBe('cargo test');
    expect(line(out, 'policy')).toBe('recommend-only');
    expect(line(out, 'autoRunPrimary')).toBe('no');
  });

  // V5-06 #200
  it('a risky Rust change hands on the targeted run first and the workspace wide run as the follow-up', () => {
    const dir = fixture(WS);
    const out = cli('verify-context.mjs', ['--root', dir, '--target', TOK, '--type', 'non-trivial', 'fix the tokenizer bug'], dir);
    expect(line(out, 'commands').startsWith('cargo test -p core-lib tokenizer')).toBe(true);
    expect(line(out, 'fallback')).toBe('cargo test');
    expect(line(out, 'policy')).toBe('auto-run-targeted-then-fallback');
  });
});
