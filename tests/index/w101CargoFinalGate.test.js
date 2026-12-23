// @test-size medium
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveCargoCommands } from '../../template_project/.claude/ukit/index/verification-plan.mjs';
import { NATIVE_OPS } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w101-cargo-')));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
let n = 0;
function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
const pkg = (name, extra = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\n${extra}`;

const STANDALONE = { 'Cargo.toml': pkg('solo'), 'src/lib.rs': 'pub mod parser;\n', 'src/parser.rs': 'pub fn p() {}\n' };
const WORKSPACE = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': pkg('core-lib'), 'crates/core/src/lib.rs': '', 'crates/core/src/parser.rs': '',
  'crates/app/Cargo.toml': pkg('app', '[dependencies]\ncore-lib = { path = "../core" }\n'), 'crates/app/src/main.rs': '#[test]\nfn t() {}\n',
};
const MIXED = {
  'package.json': '{"name":"web"}\n', 'web/a.js': '',
  'native/Cargo.toml': pkg('accel'), 'native/src/lib.rs': '', 'native/src/hot.rs': '',
};

describe('A26 standalone, workspace and mixed Rust cases each get their own correct verification', () => {
  // V5-16 #422
  it('V5-16 #422 standalone crate: the root package is tested directly with its module filter', async () => {
    const out = await deriveCargoCommands({ rootDir: fixture(STANDALONE), targets: ['src/parser.rs'] });
    expect(out.commands).toEqual(['cargo test -p solo parser']);
    expect(out.fallbackCommands).toEqual([]);
  });

  // V5-16 #422
  it('V5-16 #422 workspace: the edited member is tested and its path dependent is added', async () => {
    const out = await deriveCargoCommands({ rootDir: fixture(WORKSPACE), targets: ['crates/core/src/parser.rs'] });
    expect(out.commands).toEqual(['cargo test -p core-lib parser', 'cargo test -p app']);
  });

  // V5-16 #422
  it('V5-16 #422 mixed language repo with no root Cargo.toml: the nested crate is addressed by manifest path', async () => {
    const out = await deriveCargoCommands({ rootDir: fixture(MIXED), targets: ['native/src/hot.rs', 'web/a.js'], rootManifest: false });
    expect(out.commands).toEqual(['cargo test -p accel --manifest-path native/Cargo.toml hot']);
  });

  // V5-16 #422
  it('V5-16 #422 the three cases yield three different command shapes for the same kind of edit', async () => {
    const a = (await deriveCargoCommands({ rootDir: fixture(STANDALONE), targets: ['src/parser.rs'] })).commands[0];
    const b = (await deriveCargoCommands({ rootDir: fixture(WORKSPACE), targets: ['crates/core/src/parser.rs'] })).commands[0];
    const c = (await deriveCargoCommands({ rootDir: fixture(MIXED), targets: ['native/src/hot.rs'], rootManifest: false })).commands[0];
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('final integrated Cargo verification', () => {
  // V5-16 #266
  it('V5-16 #266 a risky change adds the whole-workspace cargo test as the final integrated gate', async () => {
    const dir = fixture(WORKSPACE);
    const risky = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'], risky: true });
    expect(risky.fallbackCommands).toEqual(['cargo test']);
    const calm = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'] });
    expect(calm.fallbackCommands).toEqual([]);
  });

  // V5-16 #266
  it('V5-16 #266 the final gate honours a committed lockfile with --locked', async () => {
    const dir = fixture({ ...WORKSPACE, 'Cargo.lock': '' });
    const out = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'], risky: true });
    expect(out.fallbackCommands).toEqual(['cargo test --locked']);
  });

  // V5-16 #266
  it('V5-16 #266 a change with no owning crate falls back to the integrated gate instead of verifying nothing', async () => {
    const dir = fixture(WORKSPACE);
    const out = await deriveCargoCommands({ rootDir: dir, targets: ['scratch/orphan.rs'] });
    expect(out.commands).toEqual([]);
    expect(out.fallbackCommands).toEqual(['cargo test']);
  });

  // V5-16 #266
  it('V5-16 #266 a nested-toolchain crate keeps its pinned channel in the focused run', async () => {
    const dir = fixture({ ...WORKSPACE, 'crates/core/rust-toolchain.toml': '[toolchain]\nchannel = "1.80.0"\n' });
    const out = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'] });
    expect(out.commands[0]).toBe('cargo +1.80.0 test -p core-lib parser');
  });
});

describe('Rust support is separate from performance migration claims', () => {
  const matrix = fs.readFileSync(path.join(REPO, 'docs/release/v5-acceptance-matrix.md'), 'utf8');
  const row = matrix.split('\n').find((l) => l.startsWith('| V5-16 Rust first-class'));

  // V5-16 #222
  it('V5-16 #222 the acceptance row records support facts and the profiling verdict as distinct statements', () => {
    expect(row).toContain('verificationPlan');
    expect(row).toMatch(/Profile: hot path is JS I\/O, so no native replacement/);
  });

  // V5-16 #222
  it('V5-16 #222 Cargo verification plans never emit bench, release or native-migration commands', async () => {
    const out = await deriveCargoCommands({ rootDir: fixture(WORKSPACE), targets: ['crates/core/src/parser.rs'], risky: true });
    for (const c of [...out.commands, ...out.fallbackCommands]) expect(c).not.toMatch(/\b(bench|--release|ukit-native)\b/);
  });

  // V5-16 #222
  it('V5-16 #222 the native op list contains no cargo operation so Rust project support is not a native performance claim', () => {
    expect([...NATIVE_OPS].some((op) => /cargo|rust/i.test(op))).toBe(false);
  });
});
