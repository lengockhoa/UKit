// W5-8: cargo verification through the installed CLI entry points; cached plans re-derive when a member crate's
// manifest, lockfile or toolchain changes (not only the root files). Temp dirs only; no cargo needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deriveCargoCommands, deriveVerificationPlan, nestedCargoFingerprintEntries } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(REPO, 'template_project/.claude/ukit/index');

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w58c-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
const write = (dir, rel, body) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); };
function cli(script, args, cwd) {
  const r = spawnSync(process.execPath, [path.join(INDEX, script), ...args], { cwd, encoding: 'utf8', timeout: 60000 });
  return `${r.stdout}\n${r.stderr}`;
}
const line = (out, key) => (out.split('\n').find((l) => l.startsWith(`${key}:`)) ?? '').slice(key.length + 1).trim();
const verify = (dir, target, extra = []) => cli('verify-context.mjs', ['--root', dir, '--target', target, ...extra, 'fix parser bug'], dir);
const dep = (name) => `[package]\nname = "${name}"\nversion = "0.1.0"\n[dependencies]\ncore-lib = { path = "../core" }\n`;
const plain = (name) => `[package]\nname = "${name}"\nversion = "0.1.0"\n`;

const WS = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n[features]\nfast = []\n',
  'crates/core/src/lib.rs': 'pub mod parser;\n',
  'crates/core/src/parser.rs': 'pub fn parse() {}\n#[cfg(feature = "fast")]\npub fn fast() {}\n',
  'crates/app/Cargo.toml': dep('app'),
  'crates/app/src/lib.rs': 'pub fn a() {}\n#[test]\nfn t() {}\n',
  'crates/tool/Cargo.toml': dep('tool'),
  'crates/tool/src/lib.rs': 'pub fn t() {}\n#[test]\nfn works() {}\n',
  'crates/util/Cargo.toml': plain('util'),
  'crates/util/src/lib.rs': 'pub fn u() {}\n',
};

describe('V5-16 cached cargo plans follow member crate inputs', () => {
  // V5-16 #268
  it('V5-16 #268 a member crate gaining a path dependency is reflected on the next CLI run instead of the cached plan', () => {
    const dir = fixture(WS);
    const first = verify(dir, 'crates/core/src/parser.rs');
    expect(line(first, 'notes')).not.toMatch(/util/);
    write(dir, 'crates/util/Cargo.toml', dep('util'));
    const second = verify(dir, 'crates/core/src/parser.rs');
    expect(line(second, 'notes')).toBe('More dependent crates not in this plan (run before release): util');
    write(dir, 'crates/util/Cargo.toml', plain('util'));
    expect(line(verify(dir, 'crates/core/src/parser.rs'), 'notes')).not.toMatch(/util/);
  });

  // V5-16 #275
  it('V5-16 #275 a nested crate lockfile or toolchain added between runs re-derives the resumed plan', () => {
    const dir = fixture({
      'web/package.json': '{"name":"web"}\n',
      'engine/Cargo.toml': plain('engine'),
      'engine/src/lib.rs': 'pub mod core;\n',
      'engine/src/core.rs': 'pub fn c() {}\n',
    });
    const t = 'engine/src/core.rs';
    expect(line(verify(dir, t), 'commands')).toBe('cargo test -p engine --manifest-path engine/Cargo.toml core');
    write(dir, 'engine/Cargo.lock', '# lock\n');
    expect(line(verify(dir, t), 'commands')).toBe('cargo test -p engine --manifest-path engine/Cargo.toml --locked core');
    write(dir, 'engine/rust-toolchain.toml', '[toolchain]\nchannel = "1.80.0"\n');
    expect(line(verify(dir, t), 'commands')).toBe('cargo +1.80.0 test -p engine --manifest-path engine/Cargo.toml --locked core');
  });

  // V5-16 #297
  it('V5-16 #297 a feature declared in a member manifest after a first run adds the feature run while the default run is kept', () => {
    const dir = fixture({ ...WS, 'crates/core/Cargo.toml': plain('core-lib') });
    const before = line(verify(dir, 'crates/core/src/parser.rs'), 'commands');
    expect(before.startsWith('cargo test -p core-lib parser, cargo test -p app')).toBe(true);
    expect(before).not.toMatch(/--features/);
    write(dir, 'crates/core/Cargo.toml', WS['crates/core/Cargo.toml']);
    const after = line(verify(dir, 'crates/core/src/parser.rs'), 'commands');
    expect(after.startsWith('cargo test -p core-lib parser, cargo test --features fast -p core-lib parser')).toBe(true);
  });

  // V5-16 #268
  it('V5-16 #268 the in-process plan cache also keys on member manifests', async () => {
    const dir = fixture(WS);
    const args = { rootDir: dir, targetFile: 'crates/core/src/parser.rs', taskType: 'simple', uvePlan: undefined, resolveContext: async () => ({ taskType: 'simple', relatedTests: [] }) };
    const a = await deriveVerificationPlan(args);
    expect(a.notes.join('\n')).not.toMatch(/util/);
    write(dir, 'crates/util/Cargo.toml', dep('util'));
    const b = await deriveVerificationPlan(args);
    expect(b.notes).toContain('More dependent crates not in this plan (run before release): util');
  });

  it('V5-16 #268 the nested fingerprint walk is bounded, skips target and dot dirs, and lists member files', async () => {
    const dir = fixture({ ...WS, 'target/debug/x/Cargo.toml': plain('x'), '.hidden/Cargo.toml': plain('h'), 'crates/core/Cargo.lock': '#\n' });
    const files = (await nestedCargoFingerprintEntries(dir)).map((e) => e.filePath);
    expect(files).toEqual(['crates/app/Cargo.toml', 'crates/core/Cargo.lock', 'crates/core/Cargo.toml', 'crates/tool/Cargo.toml', 'crates/util/Cargo.toml']);
    expect((await nestedCargoFingerprintEntries(dir, { maxEntries: 2 })).length).toBe(2);
  });
});

describe('V5-16 dependents, operation counts and the installed entry', () => {
  // V5-16 #278 #70
  it('V5-16 #278 #70 a library source change verifies its path dependents and names the ones beyond the bound', async () => {
    const dir = fixture({ ...WS, 'crates/util/Cargo.toml': dep('util') });
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'] });
    expect(plan.commands).toEqual([
      'cargo test -p core-lib parser',
      'cargo test --features fast -p core-lib parser',
      'cargo test -p app',
      'cargo test -p tool',
    ]);
    expect(plan.omittedDependents).toEqual(['util']);
  });

  // V5-16 #279
  it('V5-16 #279 an integration test change runs only that test target, with no dependent or module filter', async () => {
    const dir = fixture({ ...WS, 'crates/core/tests/api.rs': '#[test]\nfn t() {}\n' });
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/tests/api.rs'] });
    expect(plan.commands).toEqual(['cargo test -p core-lib --test api']);
    expect(plan.fallbackCommands).toEqual([]);
  });

  // V5-16 #280
  it('V5-16 #280 two targets in one crate never emit the same cargo command twice and dependents appear once', async () => {
    const dir = fixture({ ...WS, 'crates/core/src/lexer.rs': 'pub fn l() {}\n' });
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs', 'crates/core/src/lexer.rs', 'crates/core/src/parser.rs'] });
    expect(new Set(plan.commands).size).toBe(plan.commands.length);
    expect(plan.commands.filter((c) => c === 'cargo test -p app')).toHaveLength(1);
    expect(plan.commands.slice(0, 2)).toEqual(['cargo test -p core-lib parser', 'cargo test -p core-lib lexer']);
  });

  // V5-16 #256
  it('V5-16 #256 a crate outside the members globs is reached by its manifest while a member uses -p, in the same repo', async () => {
    const dir = fixture({ ...WS, 'tools/gen/Cargo.toml': plain('gen'), 'tools/gen/src/main.rs': 'fn main() {}\n', 'tools/gen/src/emit.rs': 'pub fn e() {}\n' });
    const outside = await deriveCargoCommands({ rootDir: dir, targets: ['tools/gen/src/emit.rs'] });
    expect(outside.commands).toEqual(['cargo test -p gen --manifest-path tools/gen/Cargo.toml emit']);
    const member = await deriveCargoCommands({ rootDir: dir, targets: ['crates/app/src/lib.rs'] });
    expect(member.commands).toEqual(['cargo test -p app']);
  });

  // V5-16 #79 #270 #80
  it('V5-16 #79 #270 #80 route-task from the installed index dir carries the cargo plan derived from the real manifests', () => {
    const dir = fixture(WS);
    const out = cli('route-task.mjs', ['--root', dir, '--target', 'crates/core/src/parser.rs', 'fix the parser bug in core-lib'], dir);
    expect(out).toMatch(/cargo test -p core-lib parser/);
    const v = verify(dir, 'crates/core/src/parser.rs');
    expect(line(v, 'commands')).toBe('cargo test -p core-lib parser, cargo test --features fast -p core-lib parser, +2 more');
    expect(line(v, 'policy')).toBe('auto-run-targeted');
  });

  // V5-16 #64
  it('V5-16 #64 a risky change keeps the targeted cargo commands and adds the project-wide cargo test convention as fallback', () => {
    const dir = fixture({ ...WS, 'Cargo.lock': '# lock\n' });
    const out = verify(dir, 'crates/core/src/parser.rs', ['--type', 'non-trivial']);
    expect(line(out, 'commands').startsWith('cargo test -p core-lib --locked parser')).toBe(true);
    expect(line(out, 'fallback')).toBe('cargo test --locked');
    expect(line(out, 'policy')).toBe('auto-run-targeted-then-fallback');
  });
});
