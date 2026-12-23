// @test-size small
// V5-16 w84: Cargo project and workspace discovery, toolchain/lockfile/feature policy, dependent selection and the
// cargo batch adapter's report parsing. Temp dirs only; no cargo or network needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  deriveCargoCommands, parseCargoPackageName, parseCargoFeatures, parseToolchainChannel, gatedFeatures, workspaceOwns,
  nestedCargoFingerprintEntries,
} from '../../template_project/.claude/ukit/index/verification-plan.mjs';
import {
  ADAPTERS, ADAPTER_MANIFESTS, parseCargoTestOutput, discoverCargoTargets,
} from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

let base; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w84c-'))); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
const pkg = (name, extra = '') => `[package]\nname = "${name}"\nversion = "0.1.0"\n${extra}`;
const derive = (dir, targets, opts = {}) => deriveCargoCommands({ rootDir: dir, targets, ...opts });

describe('V5-16 manifest and toolchain conventions', () => {
  // V5-16 #43
  it('the package name is read from the package section only, with single quotes and arrays before it', () => {
    expect(parseCargoPackageName("[package]\nauthors = [\"a\"]\nname = 'core-lib'\n[dependencies]\nname = \"wrong\"\n")).toBe('core-lib');
    expect(parseCargoPackageName('[workspace]\nmembers = ["a"]\n')).toBeNull();
    expect(parseCargoPackageName('[dependencies]\nname = "x"\n[package]\nversion = "1"\n')).toBeNull();
  });

  // V5-16 #49
  it('a toolchain channel is read from rust-toolchain.toml and from a legacy one line rust-toolchain file', () => {
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nchannel = "1.79.0"\ncomponents = ["clippy"]\n')).toBe('1.79.0');
    expect(parseToolchainChannel('rust-toolchain', '\nnightly-2024-05-01\n')).toBe('nightly-2024-05-01');
    expect(parseToolchainChannel('rust-toolchain', 'not a channel !\n')).toBeNull();
    expect(parseToolchainChannel('rust-toolchain.toml', '[toolchain]\nprofile = "minimal"\n')).toBeNull();
  });

  // V5-16 #84
  it('declared features come from the features section and gated features from cfg and cfg_attr attributes', () => {
    expect(parseCargoFeatures('[package]\nname = "x"\n[features]\ndefault = ["fast"]\nfast = []\nsimd-x = []\n[dependencies]\nserde = "1"\n')).toEqual(['default', 'fast', 'simd-x']);
    expect(parseCargoFeatures('[package]\nname = "x"\n')).toEqual([]);
    expect(gatedFeatures('#[cfg(feature = "fast")]\nfn a() {}\n#![cfg_attr(feature = "simd-x", allow(dead_code))]\n#[cfg(all(feature = "fast", unix))]\n').sort()).toEqual(['fast', 'simd-x']);
  });

  // V5-16 #86
  it('membership honors members globs and exclude entries and treats a manifest without a workspace as owning all', () => {
    const ws = '[workspace]\nmembers = ["crates/*", "tools/**"]\nexclude = ["crates/vendored"]\n';
    expect(workspaceOwns(ws, 'crates/core')).toBe(true);
    expect(workspaceOwns(ws, 'tools/gen/inner')).toBe(true);
    expect(workspaceOwns(ws, 'crates/vendored')).toBe(false);
    expect(workspaceOwns(ws, 'examples/demo')).toBe(false);
    expect(workspaceOwns('[package]\nname = "solo"\n', 'anything')).toBe(true);
    expect(workspaceOwns('[workspace]\nexclude = ["x"]\n', 'y')).toBe(true);
  });
});

describe('V5-16 plan derivation from real manifests', () => {
  // V5-16 #48
  it('a nested crate toolchain is pinned with cargo plus channel while a root toolchain is left to rustup', async () => {
    const nested = fixture({ 'Cargo.toml': '[workspace]\nmembers = ["a"]\n', 'a/Cargo.toml': pkg('a'), 'a/rust-toolchain.toml': '[toolchain]\nchannel = "1.80.0"\n', 'a/src/x.rs': 'fn x() {}\n' });
    expect((await derive(nested, ['a/src/x.rs'])).commands).toEqual(['cargo +1.80.0 test -p a x']);
    const root = fixture({ 'Cargo.toml': '[workspace]\nmembers = ["a"]\n', 'rust-toolchain': 'stable\n', 'a/Cargo.toml': pkg('a'), 'a/src/x.rs': 'fn x() {}\n' });
    expect((await derive(root, ['a/src/x.rs'])).commands).toEqual(['cargo test -p a x']);
  });

  // V5-16 #52
  it('only rust sources select crate commands and at most four targets are inspected', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('solo'), 'src/lib.rs': '', 'README.md': '# r\n' });
    expect(await derive(dir, ['README.md', 'Cargo.toml'])).toEqual({ commands: [], fallbackCommands: ['cargo test'] });
    expect((await derive(dir, ['src/lib.rs'])).commands).toEqual(['cargo test -p solo']);
  });

  // V5-16 #55
  it('a risky change keeps the targeted command and adds the locked root fallback from observable project policy', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('solo'), 'Cargo.lock': '# l\n', 'src/parse.rs': 'fn p() {}\n' });
    expect(await derive(dir, ['src/parse.rs'], { risky: true })).toEqual({ commands: ['cargo test -p solo --locked parse'], fallbackCommands: ['cargo test --locked'] });
    expect((await derive(dir, ['src/parse.rs'])).fallbackCommands).toEqual([]);
  });

  // V5-16 #57
  it('a rust file with no owning package manifest falls back to the broad cargo test only', async () => {
    const dir = fixture({ 'Cargo.toml': '[workspace]\nmembers = []\n', 'scripts/gen.rs': 'fn main() {}\n' });
    expect(await derive(dir, ['scripts/gen.rs'])).toEqual({ commands: [], fallbackCommands: ['cargo test'] });
  });

  // V5-16 #88
  it('a mixed repo without a root manifest addresses crates by manifest path and only falls back for risky work', async () => {
    const dir = fixture({ 'package.json': '{}', 'native/Cargo.toml': pkg('nat'), 'native/src/lib.rs': '' });
    expect(await derive(dir, ['native/src/lib.rs'], { rootManifest: false })).toEqual({ commands: ['cargo test -p nat --manifest-path native/Cargo.toml'], fallbackCommands: [] });
    expect((await derive(dir, ['native/src/lib.rs'], { rootManifest: false, risky: true })).fallbackCommands).toEqual(['cargo test --manifest-path native/Cargo.toml']);
  });

  // V5-16 #108
  it('a crate inherited through a workspace path dependency is selected as a dependent of the edited library', async () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n[workspace.dependencies]\ncore-lib = { path = "crates/core" }\n',
      'crates/core/Cargo.toml': pkg('core-lib'), 'crates/core/src/parse.rs': 'pub fn p() {}\n',
      'crates/app/Cargo.toml': pkg('app', '[dependencies]\ncore-lib.workspace = true\n'),
      'crates/cli/Cargo.toml': pkg('cli', '[dependencies]\ncore-lib = { workspace = true }\n'),
      'crates/other/Cargo.toml': pkg('other', '[dependencies]\nserde = "1"\n'),
    });
    expect((await derive(dir, ['crates/core/src/parse.rs'])).commands).toEqual(['cargo test -p core-lib parse', 'cargo test -p app', 'cargo test -p cli']);
  });

  // V5-16 #109
  it('a renamed and a sub table path dependency both count as dependents while a registry dependency does not', async () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["c/*"]\n',
      'c/core/Cargo.toml': pkg('core-lib'), 'c/core/src/lexer.rs': '',
      'c/a/Cargo.toml': pkg('a', '[dependencies]\ncl = { package = "core-lib", path = "../core" }\n'),
      'c/b/Cargo.toml': pkg('b', '[dev-dependencies.core-lib]\npath = "../core"\n'),
      'c/z/Cargo.toml': pkg('z', '[dependencies]\ncore-lib = "1.0"\n'),
    });
    const r = await derive(dir, ['c/core/src/lexer.rs']);
    expect(r.commands).toEqual(['cargo test -p core-lib lexer', 'cargo test -p a', 'cargo test -p b']);
    expect(r.commands.join(' ')).not.toMatch(/-p z/);
  });

  // V5-16 #110
  it('an integration test target and a lib root never pull in dependents and use the test or crate form', async () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["c/*"]\n',
      'c/core/Cargo.toml': pkg('core-lib'), 'c/core/src/lib.rs': '', 'c/core/tests/api/main.rs': '#[test] fn t() {}\n',
      'c/a/Cargo.toml': pkg('a', '[dependencies]\ncore-lib = { path = "../core" }\n'),
    });
    expect((await derive(dir, ['c/core/tests/api/main.rs'])).commands).toEqual(['cargo test -p core-lib --test api']);
    expect((await derive(dir, ['c/core/src/lib.rs'])).commands).toEqual(['cargo test -p core-lib', 'cargo test -p a']);
  });

  // V5-16 #111
  it('a dependent gaining a lockfile between two derivations is reflected with locked on the next call', async () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["c/*"]\n',
      'c/core/Cargo.toml': pkg('core-lib'), 'c/core/src/io.rs': '',
      'c/a/Cargo.toml': pkg('a', '[dependencies]\ncore-lib = { path = "../core" }\n'),
    });
    expect((await derive(dir, ['c/core/src/io.rs'])).commands).toEqual(['cargo test -p core-lib io', 'cargo test -p a']);
    fs.writeFileSync(path.join(dir, 'Cargo.lock'), '# lock\n');
    expect((await derive(dir, ['c/core/src/io.rs'])).commands).toEqual(['cargo test -p core-lib --locked io', 'cargo test -p a --locked']);
  });

  // V5-16 #119
  it('a feature used in cfg but not declared by the crate never produces a feature run', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('solo', '[features]\nfast = []\n'), 'src/hot.rs': '#[cfg(feature = "fast")]\nfn a() {}\n#[cfg(feature = "ghost")]\nfn b() {}\n' });
    expect((await derive(dir, ['src/hot.rs'])).commands).toEqual(['cargo test -p solo hot', 'cargo test --features fast -p solo hot']);
  });

  // V5-16 #233
  it('a manifest feature removed between decision and execution drops the feature run on the next derivation', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('solo', '[features]\nfast = []\n'), 'src/hot.rs': '#[cfg(feature = "fast")]\nfn a() {}\n' });
    expect((await derive(dir, ['src/hot.rs'])).commands).toHaveLength(2);
    fs.writeFileSync(path.join(dir, 'Cargo.toml'), pkg('solo'));
    expect((await derive(dir, ['src/hot.rs'])).commands).toEqual(['cargo test -p solo hot']);
  });

  // V5-16 #138
  it('a crate excluded from the root workspace is never addressed with a bare package flag from the root', async () => {
    const dir = fixture({ 'Cargo.toml': '[workspace]\nmembers = ["c/*"]\nexclude = ["c/vend"]\n', 'c/vend/Cargo.toml': pkg('vend'), 'c/vend/src/lib.rs': '' });
    const r = await derive(dir, ['c/vend/src/lib.rs'], { risky: true });
    expect(r.commands).toEqual(['cargo test -p vend --manifest-path c/vend/Cargo.toml']);
    expect(r.commands.some((c) => c === 'cargo test -p vend')).toBe(false);
  });

  // V5-16 #257
  it('the same crate edited in several files yields one default command and one feature run, never duplicates', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('solo', '[features]\nf = []\n'), 'src/lib.rs': '#[cfg(feature = "f")]\nmod a;\n', 'src/main.rs': '#[cfg(feature = "f")]\nfn m() {}\n' });
    const r = await derive(dir, ['src/lib.rs', 'src/main.rs', 'src/lib.rs']);
    expect(r.commands).toEqual(['cargo test -p solo', 'cargo test --features f -p solo']);
  });
});

describe('V5-16 fingerprint walk keeps resume state exact', () => {
  // V5-16 #252
  it('a nested toolchain file added after a first walk appears in the next fingerprint so a resumed plan re-derives', async () => {
    const dir = fixture({ 'Cargo.toml': '[workspace]\nmembers = ["a"]\n', 'a/Cargo.toml': pkg('a') });
    const first = (await nestedCargoFingerprintEntries(dir)).map((e) => e.filePath);
    expect(first).toEqual(['a/Cargo.toml']);
    fs.writeFileSync(path.join(dir, 'a/rust-toolchain'), 'stable\n');
    expect((await nestedCargoFingerprintEntries(dir)).map((e) => e.filePath)).toEqual(['a/Cargo.toml', 'a/rust-toolchain']);
  });

  // V5-16 #239
  it('build output and hidden dirs that hold generated copies of manifests are not part of the fingerprint', async () => {
    const dir = fixture({ 'a/Cargo.toml': pkg('a'), 'target/debug/build/x/Cargo.toml': pkg('gen'), '.cargo/registry/y/Cargo.toml': pkg('y'), 'node_modules/m/Cargo.toml': pkg('m') });
    expect((await nestedCargoFingerprintEntries(dir)).map((e) => e.filePath)).toEqual(['a/Cargo.toml']);
  });

  // V5-16 #254
  it('the root manifest is not listed by the nested walk and each entry carries its size for change detection', async () => {
    const dir = fixture({ 'Cargo.toml': pkg('root'), 'Cargo.lock': '#', 'sub/Cargo.lock': '# abc\n' });
    const e = await nestedCargoFingerprintEntries(dir);
    expect(e.map((x) => x.filePath)).toEqual(['sub/Cargo.lock']);
    expect(e[0].size).toBe(6);
    expect(Number.isFinite(e[0].mtimeMs)).toBe(true);
  });
});

describe('V5-16 cargo batch adapter discovery and reports', () => {
  // V5-16 #53
  it('libtest output keeps each result attributed to its target file and doc tests with spaced names to their crate', () => {
    const out = 'Running unittests src/lib.rs (target/debug/deps/demo-1)\nrunning 1 test\ntest tests::a ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured\nRunning tests/it.rs (target/debug/deps/it-2)\ntest b ... FAILED\nDoc-tests demo\ntest src/lib.rs - add (line 3) ... ignored\n';
    expect(parseCargoTestOutput(out).results).toEqual([
      { id: 'src/lib.rs::tests::a', file: 'src/lib.rs', outcome: 'passed' },
      { id: 'tests/it.rs::b', file: 'tests/it.rs', outcome: 'failed' },
      { id: 'doctest:demo::src/lib.rs - add (line 3)', file: 'doctest:demo', outcome: 'skipped' },
    ]);
  });

  // V5-16 #250
  it('a summary that reports failures without matching rows records unnamed failures instead of a pass', () => {
    const r = parseCargoTestOutput('Running tests/x.rs (t)\ntest result: FAILED. 0 passed; 2 failed; 0 ignored; 0 measured\n');
    expect(r.results.map((x) => x.id)).toEqual(['tests/x.rs::<unnamed failure 1>', 'tests/x.rs::<unnamed failure 2>']);
    expect(r.results.every((x) => x.outcome === 'failed')).toBe(true);
  });

  // V5-16 #54
  it('target discovery lists integration tests with a test attribute and the unit entry only when sources hold tests', () => {
    const dir = fixture({
      'Cargo.toml': pkg('demo'),
      'src/main.rs': 'fn main() {}\n', 'src/util.rs': '#[cfg(test)] mod t { #[test] fn u() {} }\n',
      'tests/real.rs': '#[tokio::test]\nasync fn r() {}\n', 'tests/helpers.rs': 'pub fn h() {}\n', 'tests/suite/main.rs': '#[test] fn s() {}\n',
    });
    const t = discoverCargoTargets(dir, { dir, name: 'demo' }).map((x) => `${x.kind}:${x.name}:${x.file}`).sort();
    expect(t).toEqual(['bin:demo:src/main.rs', 'test:real:tests/real.rs', 'test:suite:tests/suite/main.rs']);
  });

  // V5-16 #60
  it('a batch command selects only its own crates and targets and appends operator extras last', () => {
    const dir = fixture({
      'Cargo.toml': '[workspace]\nmembers = ["a", "b"]\n',
      'a/Cargo.toml': pkg('a'), 'a/src/lib.rs': '#[test] fn x() {}\n', 'a/tests/t1.rs': '#[test] fn y() {}\n',
      'b/Cargo.toml': pkg('b'), 'b/tests/t2.rs': '#[test] fn z() {}\n',
    });
    const cmd = ADAPTERS.cargo.batchCommand({ root: dir, extra: ['--offline'] }, ['a/tests/t1.rs', 'a/src/lib.rs'], path.join(dir, 'r.txt'));
    expect(cmd.cmd).toBe(process.execPath);
    expect(cmd.args.slice(3)).toEqual(['test', '--no-fail-fast', '-p', 'a', '--test', 't1', '--lib', '--offline']);
  });

  // V5-16 #311
  it('a batch whose report file was never written is a failed batch with an exact reason', () => {
    const dir = fixture({ 'Cargo.toml': pkg('a') });
    expect(ADAPTERS.cargo.parseReport({ root: dir }, [], path.join(dir, 'missing.txt'))).toEqual({ ok: false, results: [], fileErrors: [], error: 'no result file written (cargo died before finishing?)' });
  });

  // V5-16 #288
  it('a permission denied cargo spawn is diagnosed as an unavailable toolchain with the next step', () => {
    const dir = fixture({ 'r.txt': '\nerror: spawnSync cargo EACCES\n' });
    const r = ADAPTERS.cargo.parseReport({ root: dir }, [], path.join(dir, 'r.txt'));
    expect(r.ok).toBe(false);
    expect(r.error).toBe('cargo toolchain unavailable (EACCES): install Rust via rustup and make cargo reachable on PATH');
  });

  // V5-16 #273
  it('a rustup without a default toolchain is reported as unavailable instead of zero failures', () => {
    const dir = fixture({ 'r.txt': 'error: rustup could not choose a version of cargo to run, because one wasn’t specified explicitly\n' });
    const r = ADAPTERS.cargo.parseReport({ root: dir }, [], path.join(dir, 'r.txt'));
    expect(r).toMatchObject({ ok: false, results: [] });
    expect(r.error).toMatch(/^cargo toolchain unavailable: rustup could not choose a version of cargo.*; run rustup default stable/);
  });

  // V5-16 #57
  it('a workspace with no package crate is refused at discovery with the exact missing condition', () => {
    const dir = fixture({ 'Cargo.toml': '[workspace]\nmembers = []\n' });
    // Stub the toolchain probe: a real rustup shim can stall `cargo --version` for the whole probe timeout.
    const bin = path.join(dir, 'fakebin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'cargo'), '#!/bin/sh\necho "cargo 1.80.0"\n', { mode: 0o755 });
    const oldPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
    try {
      expect(ADAPTERS.cargo.discover({ root: dir })).toMatchObject({ ok: false, error: 'no Cargo package found (Cargo.toml with a [package] name)' });
    } finally { process.env.PATH = oldPath; }
  });

  // V5-16 #293
  it('the cargo capability manifest states conservative isolation and that metadata and coverage are not wired', () => {
    const m = ADAPTER_MANIFESTS.cargo;
    expect(m.isolation).toMatchObject({ reuseSafe: false, fileIsolation: 'process-per-test-binary' });
    expect(m.instrumentation).toEqual({ coverage: 'llvm-cov (not wired)', learning: false, dependencyGraph: 'cargo metadata (not wired)' });
    expect(m.control.structuredResult).toBe('stdout-scrape');
    expect(Object.isFrozen(m.isolation)).toBe(true);
  });
});
