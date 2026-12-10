import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';
import { deriveVerificationPlan, deriveCargoCommands } from '../../src/index/verificationPlan.js';

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-v506-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
const write = async (rel, body) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), body, 'utf8');
};
const cmds = (plan) => [...plan.commands, ...plan.fallbackCommands];

describe('V5-06 rust workflow selection from real manifests', () => {
  // V5-06 #182: Rust structure is detected through real manifest metadata
  it('a source file under a crate with a manifest yields cargo verification', async () => {
    await write('Cargo.toml', '[package]\nname = "demo"\nversion = "0.1.0"\n');
    await write('src/engine.rs', 'pub fn go() {}\n');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'src/engine.rs', taskType: 'simple' });
    expect(plan.commands).toContain('cargo test -p demo engine');
  });

  // V5-06 #264 / #265: a non-Rust fixture sharing vocabulary (a crate or cargo word) gets no cargo workflow
  it('a JS project with a crate-named file and cargo wording in text never gets a cargo command', async () => {
    await write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    await write('src/crate.js', '// cargo manifest crate rust notes\nexport const crate = 1;\n');
    await write('docs/Cargo.md', 'cargo test everything\n');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'src/crate.js', taskType: 'simple' });
    expect(cmds(plan).some((c) => /\bcargo\b/.test(c))).toBe(false);
  });

  // V5-06 #265: a .rs file without any manifest does not invent a crate
  it('a stray .rs file without a Cargo manifest names no package', async () => {
    await write('scratch/x.rs', 'fn main() {}\n');
    const out = await deriveCargoCommands({ rootDir: root, targets: ['scratch/x.rs'] });
    expect(out.commands).toEqual([]);
    expect(out.commands.join(' ')).not.toMatch(/-p /);
  });

  // V5-06 #265 / #183: the route catalog keys language on file evidence, not on plain label words
  it('rust file signals need real Rust paths, so generic labels and lookalikes do not match', () => {
    const rust = ROUTE_CATALOG.find((e) => e.id === 'rust');
    const fileHit = (f) => rust.signals.filter((s) => s.type === 'file').some((s) => new RegExp(s.regex.source, s.regex.flags).test(f));
    for (const f of ['Cargo.toml', 'crates/a/src/lib.rs', 'rust-toolchain']) expect(fileHit(f)).toBe(true);
    for (const f of ['docs/rust.md', 'src/cargo.js', 'crate/readme.txt', 'Cargo.toml.bak', 'src/rs']) expect(fileHit(f), f).toBe(false);
  });

  // V5-06 #183: workspace member selection scopes the check to the owning package
  it('two workspace members get distinct package scoped commands', async () => {
    await write('Cargo.toml', '[workspace]\nmembers = ["a", "b"]\n');
    await write('a/Cargo.toml', '[package]\nname = "pkg-a"\n');
    await write('b/Cargo.toml', '[package]\nname = "pkg-b"\n');
    await write('a/src/one.rs', 'pub fn one() {}\n');
    await write('b/tests/it.rs', '#[test] fn t() {}\n');
    const out = await deriveCargoCommands({ rootDir: root, targets: ['a/src/one.rs', 'b/tests/it.rs'] });
    expect(out.commands).toEqual(['cargo test -p pkg-a one', 'cargo test -p pkg-b --test it']);
  });

  // V5-06 #183: a feature declared by the crate and gated in the edited file gets an exact-feature run
  it('undeclared feature gates are ignored while declared ones add one run', async () => {
    await write('Cargo.toml', '[package]\nname = "f"\n[features]\nfast = []\n');
    await write('src/a.rs', '#[cfg(feature = "fast")]\nfn x() {}\n#[cfg(feature = "ghost")]\nfn y() {}\n');
    const out = await deriveCargoCommands({ rootDir: root, targets: ['src/a.rs'] });
    expect(out.commands).toContain('cargo test --features fast -p f a');
    expect(out.commands.join(' ')).not.toMatch(/ghost/);
  });
});
