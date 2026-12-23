// V5-16 wave-3 (N=6): Cargo discovery, policy-aware cached plans, vendored crates and the Rust route through the
// ordinary CLI entry points (verify-context.mjs, route-task.mjs, the cargo batch adapter). Temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { deriveCargoCommands, workspaceOwns } from '../../template_project/.claude/ukit/index/verification-plan.mjs';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(REPO, 'template_project/.claude/ukit/index');
const SKILL = path.join(REPO, 'template_project/.claude/skills/rust/SKILL.md');
const HAS_CARGO = spawnSync('cargo', ['--version'], { encoding: 'utf8' }).status === 0;

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w36c-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function fixture(files) {
  const dir = path.join(base, `fx${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
const write = (dir, rel, body) => fs.writeFileSync(path.join(dir, rel), body);
function cli(script, args, cwd) {
  const r = spawnSync(process.execPath, [path.join(INDEX, script), ...args], { cwd, encoding: 'utf8', timeout: 60000 });
  return `${r.stdout}\n${r.stderr}`;
}
const line = (out, key) => (out.split('\n').find((l) => l.startsWith(`${key}:`)) ?? '').slice(key.length + 1).trim();
const PLAN = 'cargo test -p core-lib parser, cargo test --features fast -p core-lib parser, +1 more';
const LOCKED = 'cargo test -p core-lib --locked parser, cargo test --features fast -p core-lib --locked parser, +1 more';
const verify = (dir, target, { cwdOnly = false } = {}) => cli('verify-context.mjs', [...(cwdOnly ? [] : ['--root', dir]), '--target', target, 'fix parser bug'], dir);

const WORKSPACE = {
  'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\nexclude = ["vendor/old"]\n',
  'crates/core/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n[features]\nfast = []\n',
  'crates/core/src/lib.rs': 'pub mod parser;\n',
  'crates/core/src/parser.rs': 'pub fn parse() {}\n#[cfg(feature = "fast")]\npub fn fast() {}\n',
  'crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n[dependencies]\ncore-lib = { path = "../core" }\n',
  'crates/app/src/main.rs': 'fn main() {}\n#[test]\nfn t() {}\n',
  'crates/other/Cargo.toml': '[package]\nname = "other"\nversion = "0.1.0"\n',
  'crates/other/src/lib.rs': 'pub fn o() {}\n',
  'vendor/old/Cargo.toml': '[package]\nname = "old"\nversion = "0.1.0"\n[dependencies]\ncore-lib = { path = "../../crates/core" }\n',
  'vendor/old/src/shim.rs': 'pub fn shim() {}\n',
};

describe('V5-16 workspace discovery and vendored crates', () => {
  // V5-16 #45
  it('a vendored crate excluded from the workspace is addressed by its own manifest, not as a workspace member', async () => {
    const dir = fixture(WORKSPACE);
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['vendor/old/src/shim.rs'] });
    expect(plan.commands).toEqual(['cargo test -p old --manifest-path vendor/old/Cargo.toml shim']);
    expect(workspaceOwns(fs.readFileSync(path.join(dir, 'Cargo.toml'), 'utf8'), 'vendor/old')).toBe(false);
    expect(workspaceOwns(fs.readFileSync(path.join(dir, 'Cargo.toml'), 'utf8'), 'crates/core')).toBe(true);
  });

  // V5-16 #45 #46 #65 #404
  it('dependents come from real path dependencies of workspace members only, never the excluded vendored crate', async () => {
    const dir = fixture(WORKSPACE);
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['crates/core/src/parser.rs'] });
    expect(plan.commands).toEqual([
      'cargo test -p core-lib parser',
      'cargo test --features fast -p core-lib parser',
      'cargo test -p app',
    ]);
    expect(plan.commands.join(' ')).not.toMatch(/-p old|-p other/);
  });

  // V5-16 #45
  it('membership follows members globs: a crate outside every member pattern is not a workspace target', () => {
    const toml = '[workspace]\nmembers = ["crates/*", "tools/cli"]\n';
    expect(workspaceOwns(toml, 'crates/a')).toBe(true);
    expect(workspaceOwns(toml, 'tools/cli')).toBe(true);
    expect(workspaceOwns(toml, 'third_party/x')).toBe(false);
    expect(workspaceOwns(toml, 'crates/a/nested')).toBe(false);
    expect(workspaceOwns('[package]\nname = "solo"\n', 'sub')).toBe(true);
  });
});

describe('V5-16 verification through the ordinary verify-context command', () => {
  // V5-16 #248 #271 #42
  it('run from the project directory without --root, the CLI resolves the cwd workspace and prints crate scoped commands', () => {
    const dir = fixture(WORKSPACE);
    const out = verify(dir, 'crates/core/src/parser.rs', { cwdOnly: true });
    expect(line(out, 'commands')).toBe(PLAN);
    expect(line(out, 'reasons')).toMatch(/cargoProject/);
  });

  // V5-16 #50 #56 #63
  it('adding or removing Cargo.lock between two runs changes the plan instead of serving the cached one', () => {
    const dir = fixture(WORKSPACE);
    expect(line(verify(dir, 'crates/core/src/parser.rs'), 'commands')).toBe(PLAN);
    expect(fs.existsSync(path.join(dir, '.claude/ukit/verify-context-cache.json'))).toBe(true);
    write(dir, 'Cargo.lock', '# lock\n');
    expect(line(verify(dir, 'crates/core/src/parser.rs'), 'commands')).toBe(LOCKED);
    fs.rmSync(path.join(dir, 'Cargo.lock'));
    expect(line(verify(dir, 'crates/core/src/parser.rs'), 'commands')).toBe(PLAN);
  });

  // V5-16 #274
  it('a lockfile change only adds --locked: crate, test filter and feature run of the unaffected plan stay the same', () => {
    const dir = fixture(WORKSPACE);
    const before = line(verify(dir, 'crates/core/src/parser.rs'), 'commands').split(', ');
    write(dir, 'Cargo.lock', '# lock\n');
    const after = line(verify(dir, 'crates/core/src/parser.rs'), 'commands').split(', ');
    expect(after.map((c) => c.replace(' --locked', ''))).toEqual(before);
    expect(after.filter((c) => c.startsWith('cargo ')).every((c) => c.includes(' --locked'))).toBe(true);
    expect(after).toHaveLength(3);
  });

  // V5-16 #272 #50
  it('an injected broken member manifest yields the broad cargo fallback, never a guessed package name', () => {
    const dir = fixture({ ...WORKSPACE, 'crates/core/Cargo.toml': '[package\nname = broken\n' });
    const out = verify(dir, 'crates/core/src/parser.rs');
    expect(line(out, 'commands')).toBe('none');
    expect(line(out, 'fallback')).toBe('cargo test');
  });
});

describe('V5-16 Rust guidance through the ordinary router', () => {
  const rustRepo = () => fixture({
    'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n',
    'src/lib.rs': 'pub fn add(a: i32, b: i32) -> i32 { a + b }\n',
    'web/app.js': 'export const label = "Save";\n',
    'package.json': '{"name":"mixed"}\n',
    '.claude/skills/rust/SKILL.md': fs.readFileSync(SKILL, 'utf8'),
  });

  // V5-16 #282 #283 #285 #265 #294
  it('route-task activates the installed rust skill for a cargo prompt and not for an unrelated prompt in the same repo', () => {
    const dir = rustRepo();
    const rust = cli('route-task.mjs', ['--root', dir, '--adapter', 'claude', 'fix the cargo test failure in src/lib.rs'], dir);
    const other = cli('route-task.mjs', ['--root', dir, '--adapter', 'claude', 'rename the button label in web/app.js'], dir);
    expect(line(rust, 'skills')).toBe('rust');
    expect(line(rust, 'next')).toBe('cargo test -p demo');
    expect(line(other, 'skills')).not.toMatch(/rust/);
  });

  // V5-16 #286 #83
  it('the commands the skill documents are the ones the plan really emits for lockfile, nested crate and feature policy', async () => {
    const skill = fs.readFileSync(SKILL, 'utf8');
    expect(skill).toContain('`cargo test --features x -p <crate>`');
    expect(skill).toContain('`--manifest-path <dir>/Cargo.toml`');
    expect(skill).toMatch(/Committed `Cargo\.lock` -> add `--locked`/);
    const dir = fixture({
      'Cargo.lock': '# lock\n',
      'rs/Cargo.toml': '[package]\nname = "x"\n[features]\nx = []\n',
      'rs/src/gate.rs': '#[cfg(feature = "x")]\npub fn g() {}\n',
    });
    const plan = await deriveCargoCommands({ rootDir: dir, targets: ['rs/src/gate.rs'], rootManifest: false });
    expect(plan.commands).toEqual([
      'cargo test -p x --manifest-path rs/Cargo.toml --locked gate',
      'cargo test --features x -p x --manifest-path rs/Cargo.toml --locked gate',
    ]);
  });

  // V5-16 #83 #84 #85
  it('the skill names cargo metadata and installed target discovery and checks tool availability before falling back to grep', () => {
    const skill = fs.readFileSync(SKILL, 'utf8');
    const discovery = skill.split('## Target discovery')[1].split('## Source inspection')[0];
    expect(discovery).toContain('cargo metadata --format-version 1 --no-deps');
    expect(discovery).toContain('rustup target list --installed');
    const inspection = skill.split('## Source inspection')[1].split('## Review')[0];
    expect(inspection).toMatch(/Start with grep \/ the UKit outline/);
    expect(inspection).toMatch(/only when installed/);
    expect(inspection).toMatch(/`command -v`\), and fall back to grep\/outline when absent/);
  });
});

describe.skipIf(!HAS_CARGO)('V5-16 real cargo run through the batch adapter', () => {
  // V5-16 #207 #403 #247
  it('a real failing test and an ignored test are reported as failed and skipped with the observed toolchain', () => {
    const dir = fixture({
      'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub fn add(a: i32, b: i32) -> i32 { a + b }\n#[cfg(test)]\nmod tests {\n  #[test] fn ok() { assert_eq!(super::add(1, 1), 2); }\n  #[test] #[ignore] fn slow() {}\n}\n',
      'tests/it.rs': '#[test]\nfn bad() { assert_eq!(demo::add(1, 1), 3); }\n#[test]\nfn good() {}\n',
    });
    const ctx = { root: dir, extra: ['--offline'] };
    const disc = ADAPTERS.cargo.discover(ctx);
    expect(disc.ok).toBe(true);
    expect(disc.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(disc.files).toEqual(['src/lib.rs', 'tests/it.rs']);
    const report = path.join(dir, 'report.txt');
    const cmd = ADAPTERS.cargo.batchCommand(ctx, disc.files, report);
    expect(cmd.args.slice(3)).toEqual(['test', '--no-fail-fast', '-p', 'demo', '--test', 'it', '--lib', '--offline']);
    const r = spawnSync(cmd.cmd, cmd.args, { cwd: dir, encoding: 'utf8', env: { ...process.env, CARGO_TARGET_DIR: path.join(dir, 'target') }, timeout: 240000 });
    expect(r.status).toBe(1);
    const parsed = ADAPTERS.cargo.parseReport(ctx, disc.files, report);
    expect(parsed.ok).toBe(true);
    const outcomes = Object.fromEntries(parsed.results.map((x) => [x.id, x.outcome]));
    expect(outcomes).toEqual({
      'src/lib.rs::tests::ok': 'passed',
      'src/lib.rs::tests::slow': 'skipped',
      'tests/it.rs::bad': 'failed',
      'tests/it.rs::good': 'passed',
    });
    expect(parsed.fileErrors.map((e) => e.file)).toEqual(['tests/it.rs']);
  }, 300000);

  // V5-16 #272 #210
  it('a real compile error is reported as a failed run with the cargo error, never as zero failures', () => {
    const dir = fixture({
      'Cargo.toml': '[package]\nname = "broke"\nversion = "0.1.0"\nedition = "2021"\n',
      'tests/it.rs': '#[test]\nfn t() { let x: i32 = "no"; }\n',
    });
    const ctx = { root: dir, extra: ['--offline'] };
    const report = path.join(dir, 'report.txt');
    const cmd = ADAPTERS.cargo.batchCommand(ctx, ['tests/it.rs'], report);
    const r = spawnSync(cmd.cmd, cmd.args, { cwd: dir, encoding: 'utf8', env: { ...process.env, CARGO_TARGET_DIR: path.join(dir, 'target') }, timeout: 240000 });
    expect(r.status).not.toBe(0);
    const parsed = ADAPTERS.cargo.parseReport(ctx, ['tests/it.rs'], report);
    expect(parsed.ok).toBe(false);
    expect(parsed.results).toEqual([]);
    expect(parsed.error).toMatch(/cargo test did not run any test: could not compile `broke`/);
  }, 300000);
});
