import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { deriveCargoCommands, parseToolchainChannel, cargoTestCommandFor } from '../../src/index/verificationPlan.js';

// V5-16 S35 audit: bin/example/bench targets, shell-safe command tokens and the cargo build-dir exclusion.
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-s35-cargo-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const write = async (rel, body) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), body, 'utf8');
};
const crate = () => write('Cargo.toml', '[package]\nname = "bc"\nversion = "0.1.0"\n');

describe('S35 cargo plan hardening', () => {
  it.each([
    ['src/bin/tool.rs', 'cargo test -p bc --bin tool'],
    ['src/bin/tool/main.rs', 'cargo test -p bc --bin tool'],
    ['src/bin/tool/args.rs', 'cargo test -p bc --bin tool'],
    ['examples/demo.rs', 'cargo test -p bc --example demo'],
    ['benches/speed.rs', 'cargo test -p bc --bench speed'],
  ])('selects the %s target harness instead of a name filter', async (file, expected) => {
    await crate();
    await write(file, 'fn main() {}\n');
    expect(await cargoTestCommandFor(root, file)).toBe(expected);
    const plan = await deriveCargoCommands({ rootDir: root, targets: [file] });
    expect(plan.commands).toEqual([expected]);
  });

  it('drops an unsafe rust-toolchain.toml channel', () => {
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nchannel = "stable; touch x"\n')).toBeNull();
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nchannel = "1.80.0"\n')).toBe('1.80.0');
  });

  it('never puts an unsafe toolchain channel into a command', async () => {
    await write('Cargo.toml', '[workspace]\nmembers = ["crates/core"]\n');
    await write('crates/core/Cargo.toml', '[package]\nname = "core-lib"\n');
    await write('crates/core/rust-toolchain.toml', '[toolchain]\nchannel = "stable; touch x"\n');
    await write('crates/core/src/parser.rs', 'pub fn parse() {}\n');
    const plan = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(plan.commands).toEqual(['cargo test -p core-lib parser']);
  });

  it('quotes a manifest path with a space', async () => {
    await write('my crate/Cargo.toml', '[package]\nname = "spaced"\n');
    await write('my crate/src/lib.rs', 'pub fn f() {}\n');
    const plan = await deriveCargoCommands({ rootDir: root, targets: ['my crate/src/lib.rs'], rootManifest: false });
    expect(plan.commands).toEqual(["cargo test -p spaced --manifest-path 'my crate/Cargo.toml'"]);
  });

  it('keeps a module dir named target but skips the cargo build dir', async () => {
    await crate();
    await write('src/target/mod.rs', 'pub fn t() {}\n');
    await write('src/lexer.rs', 'pub fn l() {}\n');
    await write('target/debug/build/out.rs', '// generated\n');
    expect(await cargoTestCommandFor(root, 'src/target/mod.rs')).toBe('cargo test -p bc');
    expect(await cargoTestCommandFor(root, 'src/lexer.rs')).toBe('cargo test -p bc lexer');
    expect(await cargoTestCommandFor(root, 'target/debug/build/out.rs')).toBeNull();
  });
});
