import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { deriveVerificationPlan, deriveCargoCommands } from '../../src/index/verificationPlan.js';

// V5-16 Rust verification: dependents, unrelated crates, material input changes, corrupt manifests.
let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cargo-dep-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
const write = async (rel, body) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), body, 'utf8');
};
const workspace = async () => {
  await write('Cargo.toml', '[workspace]\nmembers = ["crates/core", "crates/app", "crates/cli", "crates/other"]\n');
  await write('crates/core/Cargo.toml', '[package]\nname = "core-lib"\n');
  await write('crates/core/src/parser.rs', 'pub fn parse() {}\n');
  await write('crates/app/Cargo.toml', '[package]\nname = "app"\n\n[dependencies]\ncore-lib = { path = "../core" }\n');
  await write('crates/app/src/lib.rs', 'pub fn run() {}\n#[test]\nfn runs() {}\n');
  await write('crates/cli/Cargo.toml', '[package]\nname = "cli"\n\n[dev-dependencies.core-lib]\npath = "../core"\n');
  await write('crates/other/Cargo.toml', '[package]\nname = "other"\n\n[dependencies]\nserde = "1"\n[package.metadata]\nnote = "core-lib = { path = ../core }"\n');
  await write('crates/other/src/lib.rs', 'pub fn o() {}\n');
};

describe('cargo dependents and unrelated crates', () => {
  it('an interface change in a crate also verifies the workspace crates that depend on it by path', async () => {
    await workspace();
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands[0]).toBe('cargo test -p core-lib parser');
    expect(cmds.commands).toContain('cargo test -p app');
  });

  it('table-form and workspace-inherited path dependencies are dependents too', async () => {
    await workspace();
    await write('Cargo.toml', '[workspace]\nmembers = ["crates/*"]\n\n[workspace.dependencies]\ncore-lib = { path = "crates/core" }\n');
    await write('crates/wsd/Cargo.toml', '[package]\nname = "wsd"\n\n[dependencies]\ncore-lib.workspace = true\n');
    await write('crates/wsd2/Cargo.toml', '[package]\nname = "wsd2"\n\n[dependencies]\ncore-lib = { workspace = true }\n');
    const deps = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    const all = [...deps.commands];
    // bounded plan (2 dependents max): every named dependent must be one of the detected ones, never `other`
    expect(all.filter((c) => /^cargo test -p (?:app|cli|wsd|wsd2)$/.test(c))).toHaveLength(2);
    expect(all.join(' ')).not.toMatch(/-p other/);
    // 2026-12-10 review minor: dependents past the bound are named, never dropped silently.
    const planned = all.map((c) => (/^cargo test -p (\S+)$/.exec(c) || [])[1]).filter(Boolean);
    expect([...planned, ...(deps.omittedDependents || [])].sort()).toEqual(['app', 'cli', 'wsd', 'wsd2']);
  });

  it('a workspace-inherited dependency is not a path dependent when the workspace entry is a registry version', async () => {
    await write('Cargo.toml', '[workspace]\nmembers = ["crates/*"]\n\n[workspace.dependencies]\ncore-lib = "1.0"\n');
    await write('crates/core/Cargo.toml', '[package]\nname = "core-lib"\n');
    await write('crates/core/src/parser.rs', 'pub fn parse() {}\n');
    await write('crates/wsd/Cargo.toml', '[package]\nname = "wsd"\n\n[dependencies]\ncore-lib.workspace = true\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands).toEqual(['cargo test -p core-lib parser']);
  });

  it('an unrelated nested crate is never selected for a change in another crate', async () => {
    await workspace();
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands.join(' ')).not.toMatch(/-p other/);
    const own = await deriveCargoCommands({ rootDir: root, targets: ['crates/other/src/lib.rs'] });
    expect(own.commands).toEqual(['cargo test -p other']);
  });

  it('a dependency section mention that is not a path dependency does not make a dependent', async () => {
    await workspace();
    await write('crates/other/Cargo.toml', '[package]\nname = "other"\n\n[dependencies]\ncore-lib = "1.0"\n');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands).not.toContain('cargo test -p other');
  });

  it('a dependent verification is part of the full plan with a test-verified verdict', async () => {
    await workspace();
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core/src/parser.rs', taskType: 'simple' });
    expect(plan.commands).toContain('cargo test -p app');
    expect(plan.verdictKind['cargo test -p app']).toBe('test-verified');
  });

  it('changing a material input (Cargo.toml dependency) changes the plan while an unaffected crate keeps its command', async () => {
    await workspace();
    const before = await deriveCargoCommands({ rootDir: root, targets: ['crates/other/src/lib.rs', 'crates/core/src/parser.rs'] });
    await write('crates/app/Cargo.toml', '[package]\nname = "app"\n\n[dependencies]\nserde = "1"\n');
    const after = await deriveCargoCommands({ rootDir: root, targets: ['crates/other/src/lib.rs', 'crates/core/src/parser.rs'] });
    expect(before.commands).toContain('cargo test -p app');
    expect(after.commands).not.toContain('cargo test -p app');
    expect(after.commands).toContain('cargo test -p other');
    expect(after.commands).toContain('cargo test -p core-lib parser');
  });

  it('a corrupt manifest in one crate degrades to the broad fallback instead of throwing or losing the other crate', async () => {
    await workspace();
    await write('crates/core/Cargo.toml', '[package\nname = ');
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs', 'crates/other/src/lib.rs'] });
    expect(cmds.commands).toEqual(['cargo test -p other']);
    const only = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(only).toEqual({ commands: [], fallbackCommands: ['cargo test'] });
  });

  it('manifest-path arguments always use forward slashes', async () => {
    await workspace();
    const cmds = await deriveCargoCommands({ rootDir: root, targets: ['crates/core/src/parser.rs'] });
    expect(cmds.commands[0]).toBe('cargo test -p core-lib parser');
    const manifest = await deriveCargoCommands({ rootDir: root, targets: ['crates/other/src/lib.rs'], rootManifest: false });
    expect(manifest.commands[0]).toBe('cargo test -p other --manifest-path crates/other/Cargo.toml');
    expect(manifest.commands[0]).not.toContain('\\');
  });
});
