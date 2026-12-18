// @test-size small
// b29 lane B3 (CT row V5-16:089): legitimate custom settings stay effective along Rust language
// guidance and deterministic inspection — the router still routes Rust work through the managed rust
// catalog skill (catalog signals, real SKILL.md presence), the project's techIntel.autoRoute setting
// gates the requiresConfig entry through the real config reader while rust is untouched, the managed
// rust skill id is excluded from custom trigger routing (an unmanaged dir with the same declared
// trigger fires, proving the exclusion is load-bearing, not dead code), and the cargo verification
// plan is deterministic inspection bound to real project files: --locked only while Cargo.lock exists,
// the toolchain channel from a crate-level rust-toolchain.toml, the exact crate and target filter from
// the manifest and changed source. Real files in a temp project; the router and plan engine are the
// real entry points. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routeTask } from '../../../template_project/.claude/ukit/index/route-task.mjs';
import { deriveVerificationPlan, resetVerificationPlanCache } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';

let root;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29-rust-')));
  const skill = (id, body) => {
    const p = path.join(root, '.claude', 'skills', id, 'SKILL.md');
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  };
  // the managed rust skill ships its own catalog signals; its frontmatter triggers are NOT custom routes
  skill('rust', '---\nname: rust\ndescription: rust guidance\ntriggers:\n  - zebra-lantern-quorum\n---\n# rust\n');
  // an unmanaged skill dir with the same declared trigger — the ownership control
  skill('custom-rust-tools', '---\ntriggers:\n  - zebra-lantern-quorum\n---\n# custom\n');
  // the requiresConfig entry needs its skill file present so the config gate is what decides it
  skill('technical-intelligence', '---\n---\n# technical-intelligence\n');
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), '{}');
  fs.mkdirSync(path.join(root, 'crates', 'core', 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Cargo.toml'), '[workspace]\nmembers = ["crates/*"]\n');
  fs.writeFileSync(path.join(root, 'crates', 'core', 'Cargo.toml'), '[package]\nname = "core-lib"\nversion = "0.1.0"\n');
  fs.writeFileSync(path.join(root, 'crates', 'core', 'src', 'parser.rs'), 'pub fn parse() {}\n');
  fs.writeFileSync(path.join(root, 'Cargo.lock'), 'version = 3\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const setConfig = (techIntel) => fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ techIntel }));
const routeIds = async (promptText, targetFile) =>
  (await routeTask({ rootDir: root, promptText, targetFile, modeOnly: true })).routeSummary.activeSkillIds;
const ctx = () => ({ taskType: 'simple', relatedTests: [] });
const planFor = async (targetFile) => {
  resetVerificationPlanCache();
  return deriveVerificationPlan({ rootDir: root, targetFile, taskType: 'simple', resolveContext: ctx, uvePlan: undefined });
};

describe('b29 B3: settings stay effective along Rust guidance and deterministic inspection', () => {
  it('[V5-16-089-routing-settings] rust routes by its catalog signals, the autoRoute setting gates only its entry, and the managed rust id ignores declared custom triggers', async () => {
    // Rust language guidance: the managed rust skill fires on real rust signals (.rs target, cargo words)
    expect(await routeIds('fix the cargo build in this file', 'crates/core/src/parser.rs')).toContain('rust');
    expect(await routeIds('upgrade our rust-toolchain pins')).toContain('rust');
    // custom settings along the guidance: the requiresConfig entry obeys techIntel.autoRoute from the
    // real project config while the rust route itself is untouched by that setting
    expect(await routeIds('what exactly is inside the binary?')).toContain('technical-intelligence');
    setConfig({ autoRoute: false });
    expect(await routeIds('what exactly is inside the binary?')).toEqual([]);
    expect(await routeIds('fix the cargo build in this file', 'crates/core/src/parser.rs')).toContain('rust');
    setConfig(undefined);
    expect(await routeIds('what exactly is inside the binary?')).toContain('technical-intelligence');
    // ownership protection: the managed rust id's frontmatter trigger never becomes a custom route —
    // a prompt with ONLY that phrase does not fire rust. The identical trigger on an unmanaged dir
    // does fire, so the trigger parser works and the managed-id exclusion is the load-bearing guard.
    expect(await routeIds('please follow zebra-lantern-quorum today')).toEqual(['custom-rust-tools']);
    expect(await routeIds('please follow zebra-lantern-quorum today')).not.toContain('rust');
  });

  it('[V5-16-089-deterministic-inspection] the cargo verification commands are deterministic and bound to the real manifest, lockfile and toolchain files', async () => {
    // baseline: the exact crate + changed-source test filter, locked because Cargo.lock exists
    expect((await planFor('crates/core/src/parser.rs')).commands).toEqual(['cargo test -p core-lib --locked parser']);
    // toolchain channel: a crate-level rust-toolchain.toml is read and lands in the command
    fs.writeFileSync(path.join(root, 'crates', 'core', 'rust-toolchain.toml'), '[toolchain]\nchannel = "1.78.0"\n');
    expect((await planFor('crates/core/src/parser.rs')).commands).toEqual(['cargo +1.78.0 test -p core-lib --locked parser']);
    // lockfile binding: remove Cargo.lock and the --locked flag disappears from the same plan
    fs.rmSync(path.join(root, 'Cargo.lock'));
    expect((await planFor('crates/core/src/parser.rs')).commands).toEqual(['cargo +1.78.0 test -p core-lib parser']);
    // unchanged inputs re-derive the identical command (deterministic inspection, not per-run invention)
    expect((await planFor('crates/core/src/parser.rs')).commands).toEqual(['cargo +1.78.0 test -p core-lib parser']);
  });
});
