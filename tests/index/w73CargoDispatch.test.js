// Wave 7 (N=3): V5-06 Rust workflow dispatch. deriveCargoCommands is the single deriver used by verify-context (Claude Code,
// omp) and route-task (Codex). Temp fixtures only; cargo itself is never run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveCargoCommands, gatedFeatures, parseToolchainChannel } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w73-cargo-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const fixture = (files) => {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
};
const WS = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
  'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n[features]\nfast = []\n',
  'crates/core/src/lib.rs': 'pub mod parser;\n',
  'crates/core/src/parser.rs': 'pub fn parse() {}\n#[cfg(feature = "fast")]\npub fn fast() {}\n',
  'crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n[dependencies]\ncore-lib = { path = "../core" }\n',
  'crates/app/src/main.rs': 'fn main() {}\n#[cfg(test)]\nmod tests {\n  #[test]\n  fn starts() {}\n}\n',
};
const PARSER = 'crates/core/src/parser.rs';

describe('cargo dispatch derived from real manifests', () => {
  // V5-06 #192
  it('dependents that must be checked before the change is safe are derived from path dependencies', async () => {
    const dir = fixture(WS);
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands).toContain('cargo test -p app');
    expect(commands[0]).toBe('cargo test -p core-lib parser');
  });

  // V5-06 #192
  it('a crate with no dependents derives no dependent command', async () => {
    const dir = fixture({ ...WS, 'crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n' });
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands.some((c) => c.includes('-p app'))).toBe(false);
  });

  // V5-06 #198
  it('adding a lockfile after the first derivation changes the next plan: the environment change invalidates the old commands', async () => {
    const dir = fixture(WS);
    const first = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(first.commands.every((c) => !c.includes('--locked'))).toBe(true);
    fs.writeFileSync(path.join(dir, 'Cargo.lock'), '');
    const second = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(second.commands.every((c) => c.includes('--locked'))).toBe(true);
  });

  // V5-06 #198
  it('a standalone crate without a root manifest and a workspace member get different commands for the same file', async () => {
    const dir = fixture(WS);
    const ws = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    const solo = await deriveCargoCommands({ rootDir: dir, targets: [PARSER], rootManifest: false });
    expect(ws.commands[0]).toBe('cargo test -p core-lib parser');
    expect(solo.commands[0]).toBe('cargo test -p core-lib --manifest-path crates/core/Cargo.toml parser');
  });

  // V5-06 #194
  it('a nested toolchain pin is applied as an explicit cargo +channel because rustup ignores it from the repo root', async () => {
    const dir = fixture({ ...WS, 'crates/core/rust-toolchain.toml': '[toolchain]\nchannel = "1.80.0"\n' });
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands[0]).toBe('cargo +1.80.0 test -p core-lib parser');
    expect(commands.find((c) => c.includes('-p app'))).toBe('cargo test -p app');
  });

  // V5-06 #194
  it('a root toolchain pin is left to rustup and not duplicated into the command', async () => {
    const dir = fixture({ ...WS, 'rust-toolchain.toml': '[toolchain]\nchannel = "1.80.0"\n' });
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands[0]).toBe('cargo test -p core-lib parser');
  });

  // V5-06 #194
  it('the legacy plain-text rust-toolchain file and the toml table both yield the channel, and a channel-less file yields none', () => {
    expect(parseToolchainChannel('rust-toolchain', 'nightly-2024-01-01\n')).toBe('nightly-2024-01-01');
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nchannel = "stable"\n')).toBe('stable');
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\ncomponents = ["clippy"]\n')).toBeNull();
  });

  // V5-06 #184
  it('feature gates are read from the Rust source attributes and a gated feature adds a feature run', async () => {
    expect(gatedFeatures('#[cfg(feature = "fast")]\nfn a(){}\n#![cfg_attr(feature = "serde", derive(X))]')).toEqual(['fast', 'serde']);
    const dir = fixture(WS);
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands).toContain('cargo test --features fast -p core-lib parser');
  });

  // V5-06 #184
  it('a feature named in source but not declared in the manifest is not passed to cargo', async () => {
    const dir = fixture({ ...WS, 'crates/core/src/parser.rs': '#[cfg(feature = "ghost")]\nfn x(){}\n' });
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    expect(commands.some((c) => c.includes('--features'))).toBe(false);
  });

  it('existing callers keep working: a non-Rust target derives nothing and an integration test targets only its own test binary', async () => {
    const dir = fixture({ ...WS, 'crates/core/tests/api.rs': 'fn t(){}\n' });
    expect((await deriveCargoCommands({ rootDir: dir, targets: ['README.md', 'src/x.ts'] })).commands).toEqual([]);
    const it_ = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/tests/api.rs'] });
    expect(it_.commands).toEqual(['cargo test -p core-lib --test api']);
  });

  it('a Rust file that no crate owns derives no cargo command instead of guessing a package', async () => {
    const dir = fixture({ ...WS, 'scripts/stray.rs': 'fn main(){}\n' });
    const res = await deriveCargoCommands({ rootDir: dir, targets: ['scripts/stray.rs'] });
    expect(res.commands).toEqual([]);
  });

  it('a risky change hands the next caller a precise project-wide fallback next to the targeted commands', async () => {
    const dir = fixture(WS);
    const calm = await deriveCargoCommands({ rootDir: dir, targets: [PARSER] });
    const risky = await deriveCargoCommands({ rootDir: dir, targets: [PARSER], risky: true });
    expect(calm.fallbackCommands).toEqual([]);
    expect(risky.fallbackCommands).toEqual(['cargo test']);
    expect(risky.commands).toEqual(calm.commands);
  });

  it('the plan stays bounded: at most two default runs, one feature run and two dependents however many files change', async () => {
    const files = { ...WS };
    for (let i = 0; i < 4; i += 1) {
      files[`crates/c${i}/Cargo.toml`] = `[package]\nname = "c${i}"\nversion = "0.1.0"\n[dependencies]\ncore-lib = { path = "../core" }\n`;
      files[`crates/c${i}/src/lib.rs`] = '';
    }
    const dir = fixture(files);
    const { commands } = await deriveCargoCommands({ rootDir: dir, targets: [PARSER, 'crates/core/src/lib.rs', 'crates/app/src/main.rs'] });
    expect(commands.filter((c) => c.includes('--features')).length).toBeLessThanOrEqual(1);
    expect(commands.length).toBeLessThanOrEqual(5);
  });
});
