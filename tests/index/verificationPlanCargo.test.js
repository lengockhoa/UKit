import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { deriveVerificationPlan, deriveCargoCommands, parseCargoPackageName, parseToolchainChannel, parseCargoFeatures, gatedFeatures } from '../../src/index/verificationPlan.js';

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cargo-plan-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const write = async (rel, body) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), body, 'utf8');
};

describe('cargo verification plan', () => {
  it('parses the [package] name and ignores virtual workspaces', () => {
    expect(parseCargoPackageName('[package]\nname = "demo"\nversion = "0.1.0"\n')).toBe('demo');
    expect(parseCargoPackageName('[workspace]\nmembers = ["a"]\n')).toBeNull();
  });

  it('routes an integration test file to cargo test --test', async () => {
    await write('Cargo.toml', '[package]\nname = "demo"\nversion = "0.1.0"\n');
    await write('tests/api.rs', '#[test]\nfn works() {}\n');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'tests/api.rs', taskType: 'simple' });
    expect(plan.commands).toContain('cargo test -p demo --test api');
    expect(plan.verdictKind['cargo test -p demo --test api']).toBe('test-verified');
  });

  it('routes a src module to a crate-scoped filter inside a workspace member', async () => {
    await write('Cargo.toml', '[workspace]\nmembers = ["crates/core"]\n');
    await write('crates/core/Cargo.toml', '[package]\nname = "core-lib"\n');
    await write('crates/core/src/parser.rs', 'pub fn parse() {}\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands).toEqual(['cargo test -p core-lib parser']);
  });

  it('falls back to plain cargo test when no crate owns the target', async () => {
    await write('Cargo.toml', '[workspace]\nmembers = []\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['x/y.rs'] });
    expect(cmds).toEqual({ commands: [], fallbackCommands: ['cargo test'] });
  });

  // V5-16: real manifests put arrays before name, use single quotes, or end without a trailing newline.
  it.each([
    ['[package]\nauthors = ["x"]\nname = "a-b"\n', 'a-b'],
    ["[package]\nname = 'q'\n", 'q'],
    ['[package]\r\nname = "crlf"\r\n', 'crlf'],
    ['[package]\nname="last"', 'last'],
    ['[package]\nversion = "1"\n[dependencies]\nname = "wrong"\n', null],
  ])('parses a tolerant [package] name: %j', (toml, name) => {
    expect(parseCargoPackageName(toml)).toBe(name);
  });

  it('a mixed repo (no root Cargo.toml) verifies the nested crate through --manifest-path', async () => {
    await write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    await write('native/Cargo.toml', '[package]\nauthors = ["x"]\nname = "fastcore"\n');
    await write('native/src/hash.rs', 'pub fn h() {}\n');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'native/src/hash.rs', taskType: 'simple' });
    expect(plan.commands).toContain('cargo test -p fastcore --manifest-path native/Cargo.toml hash');
    // A bare `cargo test` from the repo root would fail without a root manifest.
    expect([...plan.commands, ...plan.fallbackCommands]).not.toContain('cargo test');
  });

  it('a nested crate under risk falls back to its own manifest, never the root', async () => {
    await write('native/Cargo.toml', "[package]\nname = 'fastcore'\n");
    await write('native/tests/it.rs', '#[test]\nfn t() {}\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['native/tests/it.rs'], risky: true, rootManifest: false });
    expect(cmds).toEqual({
      commands: ['cargo test -p fastcore --manifest-path native/Cargo.toml --test it'],
      fallbackCommands: ['cargo test --manifest-path native/Cargo.toml'],
    });
  });

  // V5-16 L063/L067: lockfile, toolchain and feature policy.
  it('a committed Cargo.lock makes every cargo command --locked, including the fallback', async () => {
    await write('Cargo.toml', '[package]\nname = "demo"\n');
    await write('Cargo.lock', '# lock\n');
    await write('tests/api.rs', '#[test]\nfn works() {}\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['tests/api.rs'], risky: true });
    expect(cmds).toEqual({ commands: ['cargo test -p demo --locked --test api'], fallbackCommands: ['cargo test --locked'] });
  });

  it('a nested crate pins its own rust-toolchain channel; a root toolchain is left to rustup', async () => {
    await write('native/Cargo.toml', '[package]\nname = "fastcore"\n');
    await write('native/rust-toolchain.toml', '[toolchain]\nchannel = "1.79.0"\ncomponents = ["clippy"]\n');
    await write('native/src/hash.rs', 'pub fn h() {}\n');
    const nested = await deriveCargoCommands({ rootDir: root, targets: ['native/src/hash.rs'], rootManifest: false });
    expect(nested.commands).toEqual(['cargo +1.79.0 test -p fastcore --manifest-path native/Cargo.toml hash']);
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'native/src/hash.rs', taskType: 'simple' });
    expect(plan.verdictKind[nested.commands[0]]).toBe('test-verified');
    await write('Cargo.toml', '[package]\nname = "top"\n');
    await write('rust-toolchain', 'stable\n');
    await write('src/x.rs', 'pub fn x() {}\n');
    expect((await deriveCargoCommands({ rootDir: root, targets: ['src/x.rs'] })).commands).toEqual(['cargo test -p top x']);
  });

  it('feature-gated code gets one extra run with exactly its declared features, never --all-features', async () => {
    await write('Cargo.toml', '[package]\nname = "demo"\n\n[features]\ndefault = []\nsimd = []\nserde = ["dep:serde"]\n');
    await write('src/fast.rs', '#[cfg(feature = "simd")]\npub fn f() {}\n#[cfg(all(feature = "serde", not(feature = "undeclared")))]\npub fn g() {}\n');
    await write('src/plain.rs', 'pub fn p() {}\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['src/fast.rs'] });
    expect(cmds.commands).toEqual(['cargo test -p demo fast', 'cargo test --features serde,simd -p demo fast']);
    expect(cmds.commands.join(' ')).not.toContain('--all-features');
    expect((await deriveCargoCommands({ rootDir: root, targets: ['src/plain.rs'] })).commands).toEqual(['cargo test -p demo plain']);
  });

  it('parses toolchain channels and declared features', () => {
    expect(parseToolchainChannel('rust-toolchain', 'nightly-2024-05-01\n')).toBe('nightly-2024-05-01');
    expect(parseToolchainChannel('rust-toolchain', '[toolchain]\nchannel = "beta"\n')).toBe('beta');
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nprofile = "minimal"\n')).toBeNull();
    expect(parseCargoFeatures('[package]\nname="a"\n[features]\nx = []\ny=["x"]\n[dependencies]\nz = "1"\n')).toEqual(['x', 'y']);
    expect(gatedFeatures('#![cfg_attr(feature = "nightly", feature(test))]\n#[cfg(feature="a")]')).toEqual(['nightly', 'a']);
  });

  it('adds nothing for a non-Rust project', async () => {
    await write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'src/a.js', taskType: 'simple' });
    expect([...plan.commands, ...plan.fallbackCommands].some((c) => c.startsWith('cargo'))).toBe(false);
  });
});
