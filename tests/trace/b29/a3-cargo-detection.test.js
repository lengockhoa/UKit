// @test-size medium
// b29 lane A3 — V5-16:059: legitimate custom settings and ownership protections stay effective along
// Cargo metadata, manifests and normal UKit detection. The crate-level toolchain pin and the lockfile
// change the derived cargo command, and the workspace-ownership boundary decides whether a crate is
// verified from the root or through its own manifest — all reached through the real triageBug path
// (index detection -> cargo command). 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, clearIndexArtifactCache, triageBug } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

let root;
const write = (rel, content) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
};

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-cargo-')));
  // root manifest: a workspace that does NOT own the nested crate
  write('Cargo.toml', '[workspace]\nresolver = "2"\nmembers = []\n');
  write('crates/app/Cargo.toml', '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n');
  write('crates/app/src/lib.rs', 'pub fn parse_refund(raw: &str) -> u32 {\n    raw.parse().unwrap_or(0)\n}\n');
  write('crates/app/Cargo.lock', 'version = 3\n');
  write('crates/app/rust-toolchain.toml', '[toolchain]\nchannel = "nightly"\n');
  await buildCodeIndex({ rootDir: root });
});
afterEach(() => {
  clearIndexArtifactCache(root);
  fs.rmSync(root, { recursive: true, force: true });
});
const cmd = async () => {
  const t = await triageBug({ rootDir: root, signature: 'parse_refund panics on bad refund input' });
  return { triage: t, command: t.recommendedTestCommand };
};

describe('V5-16:059 custom settings and ownership protections along Cargo detection', () => {
  it('[A3-V516059-pin] the crate toolchain pin and the lockfile reach the derived cargo command through real detection', async () => {
    const { triage, command } = await cmd();
    // normal UKit detection actually found the Rust source
    expect(triage.suspectFiles[0]).toBe('crates/app/src/lib.rs');
    expect(command).toContain('cargo +nightly test');
    expect(command).toContain('--locked');
    // the pin removed: the same detection falls back to the plain toolchain (setting effective, restore checked)
    fs.rmSync(path.join(root, 'crates/app/rust-toolchain.toml'));
    clearIndexArtifactCache(root);
    const unpinned = await cmd();
    expect(unpinned.command).not.toContain('+nightly');
    expect(unpinned.command).toContain('cargo test');
    // the lockfile removed: --locked disappears too.
    fs.rmSync(path.join(root, 'crates/app/Cargo.lock'));
    clearIndexArtifactCache(root);
    const unlocked = await cmd();
    expect(unlocked.command).not.toContain('--locked');
    // restore both pins: they take effect again.
    write('crates/app/Cargo.lock', 'version = 3\n');
    write('crates/app/rust-toolchain.toml', '[toolchain]\nchannel = "nightly"\n');
    clearIndexArtifactCache(root);
    const restored = await cmd();
    expect(restored.command).toContain('cargo +nightly test');
    expect(restored.command).toContain('--locked');
  });

  it('[A3-V516059-ownership] a crate the root workspace does not own is verified through its own manifest, never commandeered from the root', async () => {
    const { command } = await cmd();
    // unowned crate: cargo cannot select it from the repo root, so its own manifest is named
    expect(command).toContain('--manifest-path crates/app/Cargo.toml');
    expect(command).toContain('-p app');

    // the workspace takes ownership of the crate: the same crate is verified from the root without
    // the manifest-path override — the ownership boundary moved with the manifest.
    write('Cargo.toml', '[workspace]\nresolver = "2"\nmembers = ["crates/app"]\n');
    clearIndexArtifactCache(root);
    const owned = await cmd();
    expect(owned.command).toContain('-p app');
    expect(owned.command).not.toContain('--manifest-path');
    // back to the unowned state: the boundary holds again.
    write('Cargo.toml', '[workspace]\nresolver = "2"\nmembers = []\n');
    clearIndexArtifactCache(root);
    const unowned = await cmd();
    expect(unowned.command).toContain('--manifest-path crates/app/Cargo.toml');
  });

  it('[A3-V516059-manifest] the crate manifest metadata names the package the command targets', async () => {
    // rename the crate in its manifest: the derived command follows the manifest metadata
    write('crates/app/Cargo.toml', '[package]\nname = "refund-core"\nversion = "0.1.0"\nedition = "2021"\n');
    clearIndexArtifactCache(root);
    const { command } = await cmd();
    expect(command).toContain('-p refund-core');
    expect(command).not.toContain('-p app');
  });
});
